// CollabFlow — self-contained server (Node built-ins + qrcode for QR SVG)
// Serves the built frontend from dist/ and a JSON REST API under /api/.
// Data: SQLite (node:sqlite) at $DATA_DIR/collabflow.db — no external services.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import QRCode from 'qrcode';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 8080);
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const COOKIE_SECURE = String(process.env.COOKIE_SECURE || 'false') === 'true';

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'collabflow.db'));
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  display_name TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'user',
  is_active INTEGER NOT NULL DEFAULT 1,
  totp_secret TEXT,
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS team_members (
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_in_team TEXT NOT NULL DEFAULT 'member',
  joined_at TEXT NOT NULL,
  PRIMARY KEY (team_id, user_id)
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  team_id TEXT REFERENCES teams(id) ON DELETE SET NULL,
  project_name TEXT NOT NULL,
  description TEXT,
  start_date TEXT,
  end_date TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  remarks TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  remarks TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  task_date TEXT NOT NULL,
  start_date TEXT,
  due_date TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_user ON tasks(user_id);
CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(user_id, project_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
`);
// Upgrade path for databases created by earlier builds (fresh DBs already have these).
for (const stmt of [
  "ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'",
  'ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1',
  'ALTER TABLE projects ADD COLUMN team_id TEXT',
]) { try { db.exec(stmt); } catch { /* column already exists */ } }
db.exec('CREATE INDEX IF NOT EXISTS idx_projects_team ON projects(team_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_team_members_user ON team_members(user_id)');

// ── crypto helpers ──────────────────────────────────────────────────────────
const nowISO = () => new Date().toISOString();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}
function verifyPassword(password, salt, expected) {
  const actual = crypto.scryptSync(password, salt, 64);
  const exp = Buffer.from(expected, 'hex');
  return actual.length === exp.length && crypto.timingSafeEqual(actual, exp);
}

// ── TOTP (RFC 6238, HMAC-SHA1, window ±1) ───────────────────────────────────
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32Encode(buf) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function base32Decode(str) {
  const clean = str.replace(/=+$/, '').toUpperCase();
  let bits = 0, val = 0; const out = [];
  for (const ch of clean) { const idx = B32.indexOf(ch); if (idx < 0) continue; val = (val << 5) | idx; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
function totpCode(secret, counter) {
  const key = base32Decode(secret);
  const msg = Buffer.alloc(8); msg.writeBigInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(msg).digest();
  const off = hmac[hmac.length - 1] & 0xf;
  const bin = ((hmac[off] & 0x7f) << 24) | ((hmac[off + 1] & 0xff) << 16) | ((hmac[off + 2] & 0xff) << 8) | (hmac[off + 3] & 0xff);
  return String(bin % 1_000_000).padStart(6, '0');
}
function verifyTotp(secret, code) {
  const counter = Math.floor(Date.now() / 1000 / 30);
  const given = Buffer.from(String(code).padStart(6, '0'));
  for (const w of [-1, 0, 1]) {
    const exp = Buffer.from(totpCode(secret, counter + w));
    if (given.length === exp.length && crypto.timingSafeEqual(given, exp)) return true;
  }
  return false;
}

// ── sessions / rate limiting ────────────────────────────────────────────────
function createSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + 30 * 24 * 3600 * 1000);
  db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)')
    .run(sha256(token), userId, expires.toISOString(), nowISO());
  const parts = [`cf_session=${token}`, 'HttpOnly', 'Path=/', 'SameSite=Lax', `Expires=${expires.toUTCString()}`];
  if (COOKIE_SECURE) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}
function clearSessionCookie(res) {
  const parts = ['cf_session=', 'HttpOnly', 'Path=/', 'SameSite=Lax', 'Expires=Thu, 01 Jan 1970 00:00:00 GMT'];
  if (COOKIE_SECURE) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}
function sessionUser(req) {
  const cookie = req.headers.cookie || '';
  const m = cookie.match(/(?:^|;\s*)cf_session=([a-f0-9]{64})/);
  if (!m) return null;
  const row = db.prepare('SELECT s.user_id, s.expires_at, u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?').get(sha256(m[1]));
  if (!row || new Date(row.expires_at) <= new Date()) return null;
  if (row.is_active === 0) return null; // deactivated accounts lose access immediately
  return row;
}
const tempTokens = new Map(); // token -> {user_id, expires}
function createTempToken(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  tempTokens.set(token, { user_id: userId, expires: Date.now() + 5 * 60 * 1000 });
  return token;
}
const loginFails = new Map(); // key -> [timestamps]
function rateLimited(key) {
  const cutoff = Date.now() - 15 * 60 * 1000;
  const arr = (loginFails.get(key) || []).filter((t) => t > cutoff);
  loginFails.set(key, arr);
  return arr.length >= 10;
}
function recordFail(key) { const arr = loginFails.get(key) || []; arr.push(Date.now()); loginFails.set(key, arr); }

// ── http helpers ────────────────────────────────────────────────────────────
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > 1_000_000) throw new Error('Body too large'); chunks.push(c); }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
const publicUser = (u) => ({ id: u.id, email: u.email, display_name: u.display_name || '', role: u.role || 'user', is_active: u.is_active !== 0, totp_enabled: Boolean(u.totp_enabled), created_at: u.created_at });
const validEmail = (e) => typeof e === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

const TASK_STATUSES = ['pending', 'in_progress', 'completed'];
const PROJECT_STATUSES = ['active', 'completed', 'archived'];
const ROLES = ['admin', 'manager', 'user'];
const pick = (obj, keys) => { const o = {}; for (const k of keys) if (k in obj) o[k] = obj[k]; return o; };

// ── team / visibility helpers ───────────────────────────────────────────────
const myTeamIds = (uid) => db.prepare('SELECT team_id FROM team_members WHERE user_id=?').all(uid).map((r) => r.team_id);
const isTeamMember = (uid, teamId) => Boolean(teamId && db.prepare('SELECT 1 FROM team_members WHERE team_id=? AND user_id=?').get(teamId, uid));
const isTeamManager = (uid, teamId) => Boolean(teamId && db.prepare("SELECT 1 FROM team_members WHERE team_id=? AND user_id=? AND role_in_team='manager'").get(teamId, uid));
function getVisibleProject(id, uid) {
  if (!id) return null;
  const proj = db.prepare('SELECT * FROM projects WHERE id=?').get(id);
  if (!proj) return null;
  if (proj.user_id === uid) return proj;
  if (proj.team_id && isTeamMember(uid, proj.team_id)) return proj;
  return null;
}
function serializeTeam(team, uid) {
  const members = db.prepare(`SELECT tm.user_id, tm.role_in_team, tm.joined_at, u.email, u.display_name
    FROM team_members tm JOIN users u ON u.id=tm.user_id WHERE tm.team_id=? ORDER BY tm.joined_at`).all(team.id)
    .map((m) => ({ user_id: m.user_id, email: m.email, display_name: m.display_name || '', role_in_team: m.role_in_team, joined_at: m.joined_at }));
  const mine = members.find((m) => m.user_id === uid);
  return { ...team, members, is_manager: mine?.role_in_team === 'manager', my_role: mine?.role_in_team || null };
}

async function handleApi(req, res, url) {
  const p = url.pathname;
  const method = req.method;

  if (p === '/api/health' && method === 'GET') return sendJson(res, 200, { ok: true });

  // ── auth (public) ──
  if (p === '/api/auth/signup' && method === 'POST') {
    const { email, password } = await readJson(req);
    if (!validEmail(email)) return sendJson(res, 400, { error: 'Enter a valid email address' });
    if (!password || String(password).length < 8) return sendJson(res, 400, { error: 'Password must be at least 8 characters' });
    if (db.prepare('SELECT id FROM users WHERE email=?').get(email.toLowerCase())) return sendJson(res, 409, { error: 'An account with this email already exists' });
    const { salt, hash } = hashPassword(String(password));
    // Bootstrap: the very first account becomes admin; everyone after is a plain user.
    const role = db.prepare('SELECT COUNT(*) AS c FROM users').get().c === 0 ? 'admin' : 'user';
    const user = { id: crypto.randomUUID(), email: email.toLowerCase(), created_at: nowISO(), role };
    db.prepare('INSERT INTO users (id,email,password_hash,salt,display_name,role,is_active,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(user.id, user.email, hash, salt, '', role, 1, user.created_at);
    createSession(res, user.id);
    return sendJson(res, 201, { user: { ...user, display_name: '', is_active: true, totp_enabled: false } });
  }

  if (p === '/api/auth/login' && method === 'POST') {
    const body = await readJson(req);
    const email = String(body.email || '').toLowerCase();
    const key = `${email}|${req.socket.remoteAddress || ''}`;
    if (rateLimited(key)) return sendJson(res, 429, { error: 'Too many failed sign-in attempts. Try again in 15 minutes.' });
    const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
    if (!user || !verifyPassword(String(body.password || ''), user.salt, user.password_hash)) {
      recordFail(key);
      return sendJson(res, 401, { error: 'Invalid email or password' });
    }
    if (user.is_active === 0) return sendJson(res, 403, { error: 'This account has been deactivated. Contact an admin.' });
    loginFails.delete(key);
    if (user.totp_enabled && user.totp_secret) {
      return sendJson(res, 200, { totp_required: true, temp_token: createTempToken(user.id) });
    }
    createSession(res, user.id);
    return sendJson(res, 200, { user: publicUser(user) });
  }

  if (p === '/api/auth/login/totp' && method === 'POST') {
    const { temp_token, code } = await readJson(req);
    const entry = tempTokens.get(temp_token);
    if (!entry || entry.expires < Date.now()) { tempTokens.delete(temp_token); return sendJson(res, 401, { error: 'Sign-in session expired — sign in again' }); }
    const user = db.prepare('SELECT * FROM users WHERE id=?').get(entry.user_id);
    if (!user || user.is_active === 0 || !user.totp_secret || !verifyTotp(user.totp_secret, String(code || ''))) return sendJson(res, 401, { error: 'Invalid authenticator code' });
    tempTokens.delete(temp_token);
    createSession(res, user.id);
    return sendJson(res, 200, { user: publicUser(user) });
  }

  // ── everything below requires a session ──
  const user = sessionUser(req);
  if (!user) return sendJson(res, 401, { error: 'Not signed in' });
  const uid = user.id;

  if (p === '/api/auth/me' && method === 'GET') return sendJson(res, 200, { user: publicUser(user) });

  if (p === '/api/auth/logout' && method === 'POST') {
    const m = (req.headers.cookie || '').match(/(?:^|;\s*)cf_session=([a-f0-9]{64})/);
    if (m) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha256(m[1]));
    clearSessionCookie(res);
    return sendJson(res, 200, { ok: true });
  }

  if (p === '/api/auth/change-password' && method === 'POST') {
    const { password } = await readJson(req);
    if (!password || String(password).length < 8) return sendJson(res, 400, { error: 'Password must be at least 8 characters' });
    const { salt, hash } = hashPassword(String(password));
    db.prepare('UPDATE users SET password_hash=?, salt=? WHERE id=?').run(hash, salt, uid);
    return sendJson(res, 200, { ok: true });
  }

  if (p === '/api/auth/profile' && method === 'PATCH') {
    const { display_name } = await readJson(req);
    db.prepare('UPDATE users SET display_name=? WHERE id=?').run(String(display_name || '').slice(0, 100), uid);
    return sendJson(res, 200, { user: publicUser({ ...user, display_name: String(display_name || '') }) });
  }

  // ── TOTP management ──
  if (p === '/api/auth/totp/status' && method === 'GET') return sendJson(res, 200, { enabled: Boolean(user.totp_enabled) });
  if (p === '/api/auth/totp/enroll' && method === 'POST') {
    const secret = base32Encode(crypto.randomBytes(20));
    db.prepare('UPDATE users SET totp_secret=? WHERE id=?').run(secret, uid); // pending until verify
    const otpauth = `otpauth://totp/CollabFlow:${encodeURIComponent(user.email)}?secret=${secret}&issuer=CollabFlow`;
    let qr_svg = '';
    try { qr_svg = await QRCode.toString(otpauth, { type: 'svg', margin: 1 }); } catch { /* manual entry still works */ }
    return sendJson(res, 200, { secret, otpauth_url: otpauth, qr_svg });
  }
  if (p === '/api/auth/totp/verify' && method === 'POST') {
    const { code } = await readJson(req);
    if (!user.totp_secret || !verifyTotp(user.totp_secret, String(code || ''))) return sendJson(res, 401, { error: 'Invalid authenticator code' });
    db.prepare('UPDATE users SET totp_enabled=1 WHERE id=?').run(uid);
    return sendJson(res, 200, { ok: true, enabled: true });
  }
  if (p === '/api/auth/totp/disable' && method === 'POST') {
    db.prepare('UPDATE users SET totp_enabled=0, totp_secret=NULL WHERE id=?').run(uid);
    return sendJson(res, 200, { ok: true, enabled: false });
  }

  // ── admin (role=admin only) ──
  if (p.startsWith('/api/admin/')) {
    if (user.role !== 'admin') return sendJson(res, 403, { error: 'Admin access required' });
    if (p === '/api/admin/users' && method === 'GET') {
      const users = db.prepare('SELECT * FROM users ORDER BY created_at').all().map(publicUser);
      return sendJson(res, 200, { users });
    }
    if (p === '/api/admin/backup' && method === 'GET') {
      const tmp = path.join(DATA_DIR, `.backup-${crypto.randomBytes(6).toString('hex')}.db`);
      try {
        db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
        const data = fs.readFileSync(tmp);
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment; filename="collabflow-backup.db"', 'Content-Length': data.length });
        res.end(data);
      } finally { try { fs.unlinkSync(tmp); } catch { /* already gone */ } }
      return;
    }
    const adminUserMatch = p.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (adminUserMatch && (method === 'PATCH' || method === 'DELETE')) {
      const targetId = decodeURIComponent(adminUserMatch[1]);
      const target = db.prepare('SELECT * FROM users WHERE id=?').get(targetId);
      if (!target) return sendJson(res, 404, { error: 'User not found' });
      const adminCount = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role='admin' AND is_active=1").get().c;
      const isLastAdmin = target.role === 'admin' && target.is_active === 1 && adminCount <= 1;
      if (method === 'DELETE') {
        if (targetId === uid) return sendJson(res, 400, { error: 'You cannot delete your own account' });
        if (isLastAdmin) return sendJson(res, 400, { error: 'Cannot delete the last admin' });
        // Team projects they created survive: creator set null. Personal data is deleted.
        db.prepare('UPDATE projects SET user_id=NULL WHERE user_id=? AND team_id IS NOT NULL').run(targetId);
        db.prepare('UPDATE teams SET created_by=NULL WHERE created_by=?').run(targetId);
        db.prepare('DELETE FROM projects WHERE user_id=? AND team_id IS NULL').run(targetId);
        db.prepare('DELETE FROM users WHERE id=?').run(targetId); // cascades sessions, tasks, team memberships
        return sendJson(res, 200, { ok: true });
      }
      const body = await readJson(req);
      const patch = pick(body, ['role', 'is_active']);
      if (patch.role !== undefined && !ROLES.includes(patch.role)) return sendJson(res, 400, { error: 'Invalid role' });
      if (targetId === uid && patch.role !== undefined && patch.role !== 'admin') return sendJson(res, 400, { error: 'You cannot demote yourself' });
      if (targetId === uid && patch.is_active === false) return sendJson(res, 400, { error: 'You cannot deactivate yourself' });
      if (isLastAdmin && (patch.role !== undefined && patch.role !== 'admin')) return sendJson(res, 400, { error: 'Cannot demote the last admin' });
      if (isLastAdmin && patch.is_active === false) return sendJson(res, 400, { error: 'Cannot deactivate the last admin' });
      const nextRole = patch.role !== undefined ? patch.role : target.role;
      const nextActive = patch.is_active !== undefined ? (patch.is_active ? 1 : 0) : target.is_active;
      db.prepare('UPDATE users SET role=?, is_active=? WHERE id=?').run(nextRole, nextActive, targetId);
      if (nextActive === 0) db.prepare('DELETE FROM sessions WHERE user_id=?').run(targetId);
      return sendJson(res, 200, { user: publicUser({ ...target, role: nextRole, is_active: nextActive }) });
    }
    return sendJson(res, 404, { error: 'Not found' });
  }

  // ── teams ──
  if (p === '/api/teams' && method === 'GET') {
    const teams = db.prepare('SELECT t.* FROM teams t JOIN team_members tm ON tm.team_id=t.id WHERE tm.user_id=? ORDER BY t.created_at').all(uid)
      .map((t) => serializeTeam(t, uid));
    return sendJson(res, 200, { teams });
  }
  if (p === '/api/teams' && method === 'POST') {
    if (!['manager', 'admin'].includes(user.role)) return sendJson(res, 403, { error: 'Only managers and admins can create teams' });
    const b = await readJson(req);
    if (!b.name || !String(b.name).trim()) return sendJson(res, 400, { error: 'Team name is required' });
    const ts = nowISO();
    const team = { id: crypto.randomUUID(), name: String(b.name).trim(), description: b.description || '', created_by: uid, created_at: ts, updated_at: ts };
    db.prepare('INSERT INTO teams (id,name,description,created_by,created_at,updated_at) VALUES (@id,@name,@description,@created_by,@created_at,@updated_at)').run(team);
    db.prepare("INSERT INTO team_members (team_id,user_id,role_in_team,joined_at) VALUES (?,?, 'manager', ?)").run(team.id, uid, ts);
    return sendJson(res, 201, { team: serializeTeam(team, uid) });
  }
  const teamMemberMatch = p.match(/^\/api\/teams\/([^/]+)\/members(?:\/([^/]+))?$/);
  if (teamMemberMatch && (method === 'POST' || method === 'DELETE')) {
    const teamId = decodeURIComponent(teamMemberMatch[1]);
    const team = db.prepare('SELECT * FROM teams WHERE id=?').get(teamId);
    if (!team) return sendJson(res, 404, { error: 'Team not found' });
    if (user.role !== 'admin' && !isTeamManager(uid, teamId)) return sendJson(res, 403, { error: 'Only a team manager or admin can manage members' });
    if (method === 'POST') {
      const { email } = await readJson(req);
      const member = db.prepare('SELECT * FROM users WHERE email=?').get(String(email || '').toLowerCase());
      if (!member) return sendJson(res, 404, { error: 'No registered user with that email' });
      if (isTeamMember(member.id, teamId)) return sendJson(res, 409, { error: 'That user is already a member of this team' });
      db.prepare("INSERT INTO team_members (team_id,user_id,role_in_team,joined_at) VALUES (?,?, 'member', ?)").run(teamId, member.id, nowISO());
      return sendJson(res, 201, { team: serializeTeam(team, uid) });
    }
    const memberId = decodeURIComponent(teamMemberMatch[2] || '');
    if (memberId === team.created_by) return sendJson(res, 400, { error: 'The team creator cannot be removed' });
    db.prepare('DELETE FROM team_members WHERE team_id=? AND user_id=?').run(teamId, memberId);
    return sendJson(res, 200, { team: serializeTeam(team, uid) });
  }
  const teamMatch = p.match(/^\/api\/teams\/([^/]+)$/);
  if (teamMatch && (method === 'PATCH' || method === 'DELETE')) {
    const teamId = decodeURIComponent(teamMatch[1]);
    const team = db.prepare('SELECT * FROM teams WHERE id=?').get(teamId);
    if (!team) return sendJson(res, 404, { error: 'Team not found' });
    if (user.role !== 'admin' && !isTeamManager(uid, teamId)) return sendJson(res, 403, { error: 'Only a team manager or admin can change this team' });
    if (method === 'DELETE') {
      db.prepare('UPDATE projects SET team_id=NULL, updated_at=? WHERE team_id=?').run(nowISO(), teamId);
      db.prepare('DELETE FROM teams WHERE id=?').run(teamId);
      return sendJson(res, 200, { ok: true });
    }
    const patch = pick(await readJson(req), ['name', 'description']);
    const next = { ...team, ...patch, updated_at: nowISO() };
    db.prepare('UPDATE teams SET name=@name,description=@description,updated_at=@updated_at WHERE id=@id')
      .run(pick(next, ['id', 'name', 'description', 'updated_at']));
    return sendJson(res, 200, { team: serializeTeam(next, uid) });
  }

  // ── projects (own + shared team projects) ──
  if (p === '/api/projects' && method === 'GET') {
    const teamIds = myTeamIds(uid);
    const inClause = teamIds.length ? `OR p.team_id IN (${teamIds.map(() => '?').join(',')})` : '';
    const projects = db.prepare(`SELECT p.*, t.name AS team_name FROM projects p LEFT JOIN teams t ON t.id=p.team_id
      WHERE p.user_id=? ${inClause} ORDER BY p.created_at DESC`).all(uid, ...teamIds);
    return sendJson(res, 200, { projects });
  }
  if (p === '/api/projects' && method === 'POST') {
    const b = await readJson(req);
    if (!b.project_name || !String(b.project_name).trim()) return sendJson(res, 400, { error: 'Project name is required' });
    const teamId = b.team_id || null;
    if (teamId && !isTeamMember(uid, teamId)) return sendJson(res, 403, { error: 'You are not a member of that team' });
    const row = {
      id: crypto.randomUUID(), user_id: uid, team_id: teamId,
      project_name: String(b.project_name).trim(), description: b.description || '',
      start_date: b.start_date || null, end_date: b.end_date || null,
      status: PROJECT_STATUSES.includes(b.status) ? b.status : 'active',
      remarks: b.remarks || '', created_at: nowISO(), updated_at: nowISO(),
    };
    db.prepare('INSERT INTO projects (id,user_id,team_id,project_name,description,start_date,end_date,status,remarks,created_at,updated_at) VALUES (@id,@user_id,@team_id,@project_name,@description,@start_date,@end_date,@status,@remarks,@created_at,@updated_at)').run(row);
    const teamName = teamId ? db.prepare('SELECT name FROM teams WHERE id=?').get(teamId)?.name : null;
    return sendJson(res, 201, { project: { ...row, team_name: teamName || null } });
  }
  const projMatch = p.match(/^\/api\/projects\/([^/]+)$/);
  if (projMatch && (method === 'PATCH' || method === 'DELETE')) {
    const id = decodeURIComponent(projMatch[1]);
    const existing = getVisibleProject(id, uid);
    if (!existing) return sendJson(res, 404, { error: 'Project not found' });
    const isCreator = existing.user_id === uid;
    const canManage = isCreator || user.role === 'admin' || (existing.team_id && isTeamManager(uid, existing.team_id));
    if (method === 'DELETE') {
      if (!canManage) return sendJson(res, 403, { error: 'Only the project creator, a team manager, or an admin can delete a shared project' });
      db.prepare('UPDATE tasks SET project_id=NULL, updated_at=? WHERE project_id=?').run(nowISO(), id);
      db.prepare('DELETE FROM projects WHERE id=?').run(id);
      return sendJson(res, 200, { ok: true });
    }
    if (!canManage) return sendJson(res, 403, { error: 'Only the project creator, a team manager, or an admin can edit a shared project' });
    const patch = pick(await readJson(req), ['project_name', 'description', 'start_date', 'end_date', 'status', 'remarks', 'team_id']);
    if (patch.status && !PROJECT_STATUSES.includes(patch.status)) return sendJson(res, 400, { error: 'Invalid status' });
    if (patch.team_id !== undefined && patch.team_id !== null && !isTeamMember(uid, patch.team_id)) return sendJson(res, 403, { error: 'You are not a member of that team' });
    const next = { ...existing, ...patch, updated_at: nowISO() };
    db.prepare('UPDATE projects SET project_name=@project_name,description=@description,start_date=@start_date,end_date=@end_date,status=@status,remarks=@remarks,team_id=@team_id,updated_at=@updated_at WHERE id=@id')
      .run(pick(next, ['id', 'project_name', 'description', 'start_date', 'end_date', 'status', 'remarks', 'team_id', 'updated_at']));
    const teamName = next.team_id ? db.prepare('SELECT name FROM teams WHERE id=?').get(next.team_id)?.name : null;
    return sendJson(res, 200, { project: { ...next, team_name: teamName || null } });
  }

  // ── tasks (own + tasks in shared team projects visible to me) ──
  const visibleTask = (task) => task && (task.user_id === uid || (task.project_id && getVisibleProject(task.project_id, uid)));
  if (p === '/api/tasks' && method === 'GET') {
    const teamIds = myTeamIds(uid);
    const inClause = teamIds.length ? `OR t.project_id IN (SELECT id FROM projects WHERE team_id IN (${teamIds.map(() => '?').join(',')}))` : '';
    const tasks = db.prepare(`SELECT t.* FROM tasks t WHERE t.user_id=? ${inClause} ORDER BY t.created_at DESC`).all(uid, ...teamIds);
    return sendJson(res, 200, { tasks });
  }
  if (p === '/api/tasks' && method === 'POST') {
    const b = await readJson(req);
    if (!b.title || !String(b.title).trim()) return sendJson(res, 400, { error: 'Title is required' });
    if (b.project_id && !getVisibleProject(b.project_id, uid)) return sendJson(res, 403, { error: 'You do not have access to that project' });
    const status = TASK_STATUSES.includes(b.status) ? b.status : 'pending';
    const ts = nowISO();
    const row = {
      id: crypto.randomUUID(), user_id: uid, project_id: b.project_id || null,
      title: String(b.title).trim(), description: b.description || '', remarks: b.remarks || '',
      status, task_date: b.task_date || ts.slice(0, 10), start_date: b.start_date || null, due_date: b.due_date || null,
      completed_at: status === 'completed' ? ts : null, created_at: ts, updated_at: ts,
    };
    db.prepare('INSERT INTO tasks (id,user_id,project_id,title,description,remarks,status,task_date,start_date,due_date,completed_at,created_at,updated_at) VALUES (@id,@user_id,@project_id,@title,@description,@remarks,@status,@task_date,@start_date,@due_date,@completed_at,@created_at,@updated_at)').run(row);
    return sendJson(res, 201, { task: row });
  }
  if (p === '/api/tasks/delete' && method === 'POST') {
    const { ids } = await readJson(req);
    if (!Array.isArray(ids)) return sendJson(res, 400, { error: 'ids must be an array' });
    let deleted = 0;
    for (const id of ids) {
      const t = db.prepare('SELECT * FROM tasks WHERE id=?').get(String(id));
      if (visibleTask(t)) { db.prepare('DELETE FROM tasks WHERE id=?').run(t.id); deleted++; }
    }
    return sendJson(res, 200, { ok: true, deleted });
  }
  const taskMatch = p.match(/^\/api\/tasks\/([^/]+)$/);
  if (taskMatch && method === 'PATCH') {
    const id = decodeURIComponent(taskMatch[1]);
    const found = db.prepare('SELECT * FROM tasks WHERE id=?').get(id);
    const existing = visibleTask(found) ? found : null;
    if (!existing) return sendJson(res, 404, { error: 'Task not found' });
    const patch = pick(await readJson(req), ['title', 'description', 'remarks', 'project_id', 'status', 'task_date', 'start_date', 'due_date']);
    if (patch.status && !TASK_STATUSES.includes(patch.status)) return sendJson(res, 400, { error: 'Invalid status' });
    if (patch.project_id && !getVisibleProject(patch.project_id, uid)) return sendJson(res, 403, { error: 'You do not have access to that project' });
    const next = { ...existing, ...patch, updated_at: nowISO() };
    if (patch.status) next.completed_at = patch.status === 'completed' ? (existing.status === 'completed' && existing.completed_at ? existing.completed_at : nowISO()) : null;
    db.prepare('UPDATE tasks SET title=@title,description=@description,remarks=@remarks,project_id=@project_id,status=@status,task_date=@task_date,start_date=@start_date,due_date=@due_date,completed_at=@completed_at,updated_at=@updated_at WHERE id=@id')
      .run(pick(next, ['id', 'title', 'description', 'remarks', 'project_id', 'status', 'task_date', 'start_date', 'due_date', 'completed_at', 'updated_at']));
    return sendJson(res, 200, { task: next });
  }

  return sendJson(res, 404, { error: 'Not found' });
}

// ── static frontend ─────────────────────────────────────────────────────────
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
function serveStatic(req, res, url) {
  let file = path.join(DIST, decodeURIComponent(url.pathname));
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(DIST, 'index.html');
  if (!fs.existsSync(file)) { res.writeHead(503, { 'Content-Type': 'text/plain' }); return res.end('Frontend not built yet. Run: npm run build'); }
  const ext = path.extname(file);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    return serveStatic(req, res, url);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) sendJson(res, 500, { error: 'Server error' });
  }
});
server.listen(PORT, '0.0.0.0', () => console.log(`CollabFlow listening on http://0.0.0.0:${PORT} (data: ${DATA_DIR})`));
