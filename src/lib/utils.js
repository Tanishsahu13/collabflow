// ── Date / formatting / misc helpers ────────────────────────────────────────
// Dates are always derived from the live system clock — never hardcoded.

export const STATUSES = [
  { key: 'pending', label: 'Pending', short: 'To Do' },
  { key: 'in_progress', label: 'In Progress', short: 'In Progress' },
  { key: 'completed', label: 'Completed', short: 'Done' },
];

export const statusLabel = (key) => STATUSES.find((s) => s.key === key)?.label || key;

export function todayISO(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysISO(iso, days) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  return todayISO(d);
}

export function greeting(d = new Date()) {
  const h = d.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

export const DATE_FORMATS = [
  { key: 'dmy', label: '31 Dec 2026 (DD MMM YYYY)' },
  { key: 'mdy', label: 'Dec 31, 2026 (MMM DD, YYYY)' },
  { key: 'iso', label: '2026-12-31 (YYYY-MM-DD)' },
];

export function formatDate(iso, fmt = 'dmy') {
  if (!iso) return '—';
  const d = new Date(`${String(iso).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '—';
  if (fmt === 'iso') return todayISO(d);
  const opts = fmt === 'mdy'
    ? { month: 'short', day: 'numeric', year: 'numeric' }
    : { day: 'numeric', month: 'short', year: 'numeric' };
  return d.toLocaleDateString('en-GB', opts);
}

export function formatDateTime(ts, fmt = 'dmy') {
  if (!ts) return '—';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '—';
  return `${formatDate(todayISO(d), fmt)}, ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
}

export function longDate(d = new Date()) {
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function uid() {
  if (crypto?.randomUUID) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

// The date a task "belongs" to for calendar/today purposes.
export function taskDay(task) {
  return task.due_date || task.task_date || todayISO(new Date(task.created_at || Date.now()));
}

export function matchesKeyword(task, projectName, q) {
  if (!q) return true;
  const hay = `${task.title} ${task.description || ''} ${task.remarks || ''} ${projectName || ''}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
}

export function applyFilters(tasks, projectById, f) {
  return tasks.filter((t) => {
    const pName = t.project_id ? projectById[t.project_id]?.project_name : '';
    if (!matchesKeyword(t, pName, f.q || '')) return false;
    if (f.projectId && t.project_id !== f.projectId) return false;
    if (f.status && t.status !== f.status) return false;
    if (f.from && taskDay(t) < f.from) return false;
    if (f.to && taskDay(t) > f.to) return false;
    return true;
  });
}

// ── CSV export ───────────────────────────────────────────────────────────────
function csvCell(v) {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportTasksCsv(tasks, projectById) {
  const header = ['Title', 'Description', 'Remarks', 'Project', 'Status', 'Date', 'Start Date', 'Due Date', 'Created At', 'Completed At'];
  const rows = tasks.map((t) => [
    t.title,
    t.description || '',
    t.remarks || '',
    t.project_id ? projectById[t.project_id]?.project_name || '' : '',
    statusLabel(t.status),
    t.task_date || '',
    t.start_date || '',
    t.due_date || '',
    t.created_at || '',
    t.completed_at || '',
  ]);
  const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `collabflow-tasks-${todayISO()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
