import React, { useMemo, useState } from 'react';
import { Plus, Pencil, Archive, Trash2, Download, ShieldCheck, KeyRound, User as UserIcon, Palette, CalendarClock } from 'lucide-react';
import { useStore } from '../lib/store';
import { STATUSES, statusLabel, formatDate, formatDateTime, applyFilters, exportTasksCsv, DATE_FORMATS } from '../lib/utils';
import { ProjectForm, ConfirmDialog } from './modals';
import { TaskRow, MonthCalendar } from './tasks';

// ── Projects ─────────────────────────────────────────────────────────────────
export function ProjectsPage({ goTasks, openQuickAdd }) {
  const { projects, tasks, updateProject, deleteProject, settings } = useStore();
  const [formFor, setFormFor] = useState(undefined); // undefined=closed, null=new, obj=edit
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [showArchived, setShowArchived] = useState(false);

  const visible = projects.filter((p) => showArchived || p.status !== 'archived');
  return (
    <div>
      <div className="toolbar">
        <span className="toolbar-note">Projects are simple containers for related tasks — nothing complicated.</span>
        <label className="check-inline"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Show archived</label>
        <button className="btn primary sm" onClick={() => setFormFor(null)}><Plus size={15} /> New Project</button>
      </div>
      {visible.length === 0 && <section className="panel"><div className="empty-note">No projects yet. Create your first project to group related tasks.</div></section>}
      <div className="project-grid">
        {visible.map((p) => {
          const pt = tasks.filter((t) => t.project_id === p.id);
          const done = pt.filter((t) => t.status === 'completed').length;
          const pend = pt.filter((t) => t.status === 'pending').length;
          const prog = pt.filter((t) => t.status === 'in_progress').length;
          const pct = pt.length ? Math.round((done / pt.length) * 100) : 0;
          return (
            <div key={p.id} className="project-card">
              <div className="project-top">
                <strong onClick={() => goTasks(p.id)} className="project-name">{p.project_name}</strong>
                <span className={`status-pill proj-${p.status}`}>{p.status}</span>
              </div>
              {(p.team_name || p.team_id) && <div className="task-meta"><span className="meta-chip">Team: {p.team_name || 'Shared'}</span></div>}
              {p.description && <p className="project-desc">{p.description}</p>}
              <div className="progress big"><div style={{ width: `${pct}%` }} /></div>
              <div className="project-stats">
                <span><b>{pct}%</b> complete</span>
                <span>{pt.length} total</span>
                <span>{done} done</span>
                <span>{prog} in progress</span>
                <span>{pend} pending</span>
              </div>
              <div className="project-dates">
                {formatDate(p.start_date, settings.dateFormat)} → {p.end_date ? formatDate(p.end_date, settings.dateFormat) : '…'}
              </div>
              <div className="project-actions">
                <button className="btn soft sm" onClick={() => goTasks(p.id)}>View tasks</button>
                <button className="btn soft sm" onClick={() => openQuickAdd({ project_id: p.id })}><Plus size={14} /> Task</button>
                <button className="icon-btn" title="Edit" onClick={() => setFormFor(p)}><Pencil size={15} /></button>
                {p.status !== 'archived' && (
                  <button className="icon-btn" title="Archive" onClick={() => updateProject(p.id, { status: 'archived' })}><Archive size={15} /></button>
                )}
                <button className="icon-btn" title="Delete" onClick={() => setConfirmDelete(p)}><Trash2 size={15} /></button>
              </div>
            </div>
          );
        })}
      </div>
      {formFor !== undefined && <ProjectForm project={formFor} onClose={() => setFormFor(undefined)} />}
      {confirmDelete && (
        <ConfirmDialog
          title="Delete project?"
          message={`Delete "${confirmDelete.project_name}"? The project will be removed, but its tasks will be kept (they will just have no project).`}
          onConfirm={() => deleteProject(confirmDelete.id)}
          onClose={() => setConfirmDelete(null)}
        />
      )}
    </div>
  );
}

// ── Activity History ─────────────────────────────────────────────────────────
export function HistoryPage({ openEdit }) {
  const { tasks, projects, projectById, settings } = useStore();
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [status, setStatus] = useState('');
  const filtered = useMemo(
    () => applyFilters(tasks, projectById, { q, from, to, status }).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)),
    [tasks, projectById, q, from, to, status]
  );
  const groups = useMemo(() => {
    const map = new Map();
    filtered.forEach((t) => {
      const day = (t.created_at || '').slice(0, 10);
      if (!map.has(day)) map.set(day, []);
      map.get(day).push(t);
    });
    return [...map.entries()];
  }, [filtered]);

  return (
    <div>
      <div className="toolbar">
        <div className="search-inline"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search history…" /></div>
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option>
          {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        <label className="filter-date">From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="filter-date">To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <button className="btn soft sm" onClick={() => exportTasksCsv(filtered, projectById)}><Download size={15} /> Export CSV</button>
      </div>
      {groups.length === 0 && <section className="panel"><div className="empty-note">No activity matches. Your full work log will appear here as you record tasks.</div></section>}
      {groups.map(([day, items]) => (
        <section key={day} className="panel">
          <div className="panel-head"><h3>{formatDate(day, settings.dateFormat)}</h3><span className="count">{items.length} activities</span></div>
          {items.map((t) => (
            <div key={t.id}>
              <TaskRow task={t} onEdit={openEdit} />
              <div className="history-meta">
                Created {formatDateTime(t.created_at, settings.dateFormat)}
                {t.completed_at ? ` · Completed ${formatDateTime(t.completed_at, settings.dateFormat)}` : ''}
                {' · '}{statusLabel(t.status)}
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

// ── Calendar page ────────────────────────────────────────────────────────────
export function CalendarPage({ openQuickAdd, openEdit }) {
  const { tasks } = useStore();
  return <MonthCalendar tasks={tasks} onDay={(iso) => openQuickAdd({ task_date: iso })} onTask={openEdit} />;
}

// ── Teams ────────────────────────────────────────────────────────────────────
export function TeamsPage() {
  const { user, teams, createTeam, updateTeam, deleteTeam, addTeamMember, removeTeamMember } = useStore();
  const canCreate = user?.role === 'manager' || user?.role === 'admin';
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [emails, setEmails] = useState({});
  const [confirmDelete, setConfirmDelete] = useState(null);

  const submitTeam = async (e) => {
    e.preventDefault();
    const t = await createTeam({ name: name.trim(), description });
    if (t) { setName(''); setDescription(''); }
  };

  return (
    <div>
      {canCreate && (
        <section className="panel">
          <div className="panel-head"><h3>Create a team</h3></div>
          <form onSubmit={submitTeam}>
            <div className="field-row">
              <label className="field"><span>Team name *</span>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Design Team" /></label>
              <label className="field"><span>Description</span>
                <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this team works on" /></label>
            </div>
            <div className="modal-actions"><button className="btn primary" disabled={!name.trim()}>Create team</button></div>
          </form>
        </section>
      )}
      {!canCreate && <section className="panel"><div className="empty-note">You are a member of the teams below. Managers and admins can create teams and manage members.</div></section>}
      {teams.length === 0 && <section className="panel"><div className="empty-note">No teams yet.</div></section>}
      <div className="project-grid">
        {teams.map((t) => {
          const canManage = t.is_manager || user?.role === 'admin';
          return (
            <div key={t.id} className="project-card">
              <div className="project-top">
                <strong className="project-name">{t.name}</strong>
                <span className="status-pill">{t.my_role || ''}</span>
              </div>
              {t.description && <p className="project-desc">{t.description}</p>}
              <div className="project-stats"><span><b>{t.members.length}</b> members</span></div>
              <div>
                {t.members.map((m) => (
                  <div key={m.user_id} className="mfa-row">
                    <span>{m.display_name ? `${m.display_name} · ` : ''}{m.email} <small>({m.role_in_team})</small></span>
                    {canManage && m.user_id !== t.created_by && (
                      <button className="btn danger-ghost sm" onClick={() => removeTeamMember(t.id, m.user_id)}>Remove</button>
                    )}
                  </div>
                ))}
              </div>
              {canManage && (
                <>
                  <form onSubmit={async (e) => { e.preventDefault(); const em = (emails[t.id] || '').trim(); if (!em) return; const { error } = await addTeamMember(t.id, em); if (!error) setEmails((s) => ({ ...s, [t.id]: '' })); }}>
                    <label className="field"><span>Add member by registered email</span>
                      <input type="email" value={emails[t.id] || ''} onChange={(e) => setEmails((s) => ({ ...s, [t.id]: e.target.value }))} placeholder="teammate@example.com" /></label>
                    <div className="modal-actions"><button className="btn soft sm">Add member</button></div>
                  </form>
                  <div className="project-actions">
                    <button className="btn soft sm" onClick={async () => { const n = window.prompt('Team name', t.name); if (n && n.trim()) await updateTeam(t.id, { name: n.trim() }); }}>Rename</button>
                    <button className="icon-btn" title="Delete team" onClick={() => setConfirmDelete(t)}><Trash2 size={15} /></button>
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
      {confirmDelete && (
        <ConfirmDialog
          title="Delete team?"
          message={`Delete "${confirmDelete.name}"? Shared projects in this team will become personal projects of their creators; no tasks will be deleted.`}
          onConfirm={() => deleteTeam(confirmDelete.id)}
          onClose={() => setConfirmDelete(null)}
        />
      )}
    </div>
  );
}

// ── Admin ────────────────────────────────────────────────────────────────────
export function AdminPage() {
  const { user, adminListUsers, adminUpdateUser, adminDeleteUser, toast } = useStore();
  const [users, setUsers] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  const load = async () => setUsers(await adminListUsers());
  React.useEffect(() => { load(); }, []);

  const changeRole = async (u, role) => { const { error } = await adminUpdateUser(u.id, { role }); if (!error) { toast('Role updated'); load(); } };
  const toggleActive = async (u) => { const { error } = await adminUpdateUser(u.id, { is_active: !u.is_active }); if (!error) { toast(u.is_active ? 'User deactivated' : 'User activated'); load(); } };

  if (!users) return <section className="panel"><div className="empty-note">Loading users…</div></section>;
  return (
    <div>
      <section className="panel">
        <div className="panel-head"><h3><ShieldCheck size={17} /> User management</h3><span className="count">{users.length} users</span></div>
        <p className="hint">Roles: <b>admin</b> manages all users, <b>manager</b> can create teams, <b>user</b> is a regular account. The first account ever created is the admin. You cannot demote, deactivate or delete yourself or the last admin.</p>
        <div className="modal-actions"><a className="btn soft" href="/api/admin/backup">Download database backup (.db)</a></div>
        {users.map((u) => (
          <div key={u.id} className="mfa-row">
            <span>
              <b>{u.email}</b>{u.id === user?.id ? ' (you)' : ''}<br />
              <small>2FA: {u.totp_enabled ? 'on' : 'off'} · Created {formatDateTime(u.created_at, 'dmy')} · {u.is_active ? 'Active' : 'Deactivated'}</small>
            </span>
            <select value={u.role} onChange={(e) => changeRole(u, e.target.value)} disabled={u.id === user?.id} title="Role">
              <option value="admin">admin</option>
              <option value="manager">manager</option>
              <option value="user">user</option>
            </select>
            <button className="btn soft sm" onClick={() => toggleActive(u)} disabled={u.id === user?.id}>{u.is_active ? 'Deactivate' : 'Activate'}</button>
            <button className="btn danger-ghost sm" onClick={() => setConfirmDelete(u)} disabled={u.id === user?.id}>Delete</button>
          </div>
        ))}
      </section>
      {confirmDelete && (
        <ConfirmDialog
          title="Delete user?"
          message={`Delete ${confirmDelete.email}? Their personal tasks, projects and sessions will be permanently deleted. Team projects they created will be kept (creator cleared).`}
          onConfirm={async () => { const { error } = await adminDeleteUser(confirmDelete.id); if (!error) { toast('User deleted'); load(); } }}
          onClose={() => setConfirmDelete(null)}
        />
      )}
    </div>
  );
}

// ── Settings ─────────────────────────────────────────────────────────────────
export function SettingsPage() {
  const { user, settings, updateSettings, changePassword, updateProfile, signOut, toast } = useStore();
  const [displayName, setDisplayName] = useState(settings.displayName || user?.display_name || '');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');

  const saveProfile = async () => {
    const { error } = await updateProfile(displayName);
    if (error) { toast(error.message, 'error'); return; }
    updateSettings({ displayName });
    toast('Profile saved');
  };
  const savePassword = async () => {
    if (newPw.length < 8) { toast('Password must be at least 8 characters', 'error'); return; }
    if (newPw !== confirmPw) { toast('Passwords do not match', 'error'); return; }
    const { error } = await changePassword(newPw);
    if (error) toast(error.message, 'error');
    else { setNewPw(''); setConfirmPw(''); }
  };

  return (
    <div className="settings-grid">
      <section className="panel">
        <div className="panel-head"><h3><UserIcon size={17} /> Profile</h3></div>
        <label className="field"><span>Display name</span>
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Your name" /></label>
        <label className="field"><span>Email (login)</span>
          <input value={user?.email || ''} disabled /></label>
        <div className="modal-actions"><button className="btn primary" onClick={saveProfile}>Save profile</button></div>
        <p className="hint">Mode: Self-hosted (Docker) — your data is stored on your own server.</p>
      </section>

      <section className="panel">
        <div className="panel-head"><h3><KeyRound size={17} /> Change Password</h3></div>
        <label className="field"><span>New password</span>
          <input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} placeholder="At least 8 characters" /></label>
        <label className="field"><span>Confirm new password</span>
          <input type="password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} /></label>
        <div className="modal-actions"><button className="btn primary" onClick={savePassword}>Update password</button></div>
      </section>

      <section className="panel">
        <div className="panel-head"><h3><Palette size={17} /> Appearance &amp; Dates</h3></div>
        <label className="field"><span>Theme</span>
          <select value={settings.theme} onChange={(e) => updateSettings({ theme: e.target.value })}>
            <option value="light">Light (warm pastel)</option>
            <option value="dark">Dark</option>
          </select></label>
        <label className="field"><span>Date format</span>
          <select value={settings.dateFormat} onChange={(e) => updateSettings({ dateFormat: e.target.value })}>
            {DATE_FORMATS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select></label>
        <p className="hint"><CalendarClock size={13} /> Dates and times always use your device clock and timezone automatically.</p>
      </section>

      <section className="panel">
        <div className="panel-head"><h3><ShieldCheck size={17} /> Two-Factor Authentication (TOTP)</h3></div>
        <MfaManager />
      </section>

      <section className="panel">
        <div className="panel-head"><h3>Session</h3></div>
        <p className="hint">You are signed in as {user?.email}. Sessions are managed securely by your own CollabFlow server (30-day cookie session).</p>
        <div className="modal-actions"><button className="btn danger-ghost" onClick={signOut}>Log out</button></div>
      </section>
    </div>
  );
}

// TOTP enrolment via the CollabFlow server API (RFC 6238 TOTP, server-side).
function MfaManager() {
  const { getTotpStatus, enrollTotp, verifyTotp, disableTotp, toast } = useStore();
  const [enabled, setEnabled] = useState(null);
  const [enroll, setEnroll] = useState(null); // {secret, otpauth_url, qr_svg}
  const [code, setCode] = useState('');

  const load = async () => {
    const data = await getTotpStatus();
    setEnabled(Boolean(data?.enabled));
  };
  React.useEffect(() => { load(); }, []);

  const startEnroll = async () => {
    const { data, error } = await enrollTotp();
    if (error) { toast(error.message, 'error'); return; }
    setEnroll(data);
  };
  const verifyEnroll = async () => {
    const { error } = await verifyTotp(code.trim());
    if (error) { toast(error.message, 'error'); return; }
    toast('Two-factor authentication enabled');
    setEnroll(null); setCode(''); load();
  };
  const remove = async () => {
    const { error } = await disableTotp();
    if (error) { toast(error.message, 'error'); return; }
    toast('Authenticator removed');
    load();
  };

  if (enabled === null) return <p className="hint">Loading authenticators…</p>;
  return (
    <div>
      {enabled
        ? (
          <div className="mfa-row">
            <span>✓ Authenticator app enabled (TOTP)</span>
            <button className="btn danger-ghost sm" onClick={remove}>Remove</button>
          </div>
        )
        : <p className="hint">No authenticator enrolled yet. Add one to require a 6-digit code at sign-in, using Google Authenticator, Microsoft Authenticator or Authy.</p>}
      {!enabled && !enroll && <div className="modal-actions"><button className="btn soft" onClick={startEnroll}>Enroll authenticator app</button></div>}
      {enroll && (
        <div className="mfa-enroll">
          <p className="hint">Scan this QR code with your authenticator app — or enter the secret manually:</p>
          {enroll.qr_svg && <div className="mfa-qr" dangerouslySetInnerHTML={{ __html: enroll.qr_svg }} />}
          <code className="mfa-secret">{enroll.secret}</code>
          <p className="hint">{enroll.otpauth_url}</p>
          <label className="field"><span>Enter the 6-digit code to confirm</span>
            <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" placeholder="123456" /></label>
          <div className="modal-actions">
            <button className="btn ghost" onClick={() => setEnroll(null)}>Cancel</button>
            <button className="btn primary" onClick={verifyEnroll} disabled={code.length < 6}>Verify &amp; enable</button>
          </div>
        </div>
      )}
    </div>
  );
}
