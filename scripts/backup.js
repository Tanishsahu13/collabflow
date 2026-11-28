// CollabFlow backup — safe, consistent snapshot of the SQLite database.
// Usage: node scripts/backup.js [dataDir] [outDir]
//   Defaults: dataDir = $DATA_DIR or ./data, outDir = <dataDir>/backups (or ./backups locally)
// Inside the container: docker compose exec app node scripts/backup.js
// Uses VACUUM INTO, which produces a consistent copy even while the app is running.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = process.argv[2] || process.env.DATA_DIR || path.join(ROOT, 'data');
const dbFile = path.join(dataDir, 'collabflow.db');
if (!fs.existsSync(dbFile)) { console.error(`No database found at ${dbFile}`); process.exit(1); }

const outDir = process.argv[3] || (process.env.DATA_DIR ? path.join(dataDir, 'backups') : path.join(ROOT, 'backups'));
fs.mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const outFile = path.join(outDir, `collabflow-${stamp}.db`);

const db = new DatabaseSync(dbFile, { readOnly: false });
try {
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  db.exec(`VACUUM INTO '${outFile.replace(/'/g, "''")}'`);
} finally { db.close(); }
console.log(outFile);
