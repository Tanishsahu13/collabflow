import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Search, FolderOpen, CheckCircle2 } from 'lucide-react';
import { useStore } from '../lib/store';
import { STATUSES, statusLabel, todayISO, formatDate, applyFilters } from '../lib/utils';

function ModalShell({ title, onClose, children, wide }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ── Quick Add — the heart of the app: title only, everything else optional ──
export function QuickAdd({ defaults = {}, onClose }) {
  const { projects, createTask, toast } = useStore();
  const [form, setForm] = useState({
    title: '', description: '', remarks: '',
    project_id: defaults.project_id || '',
    status: defaults.status || 'pending',
    task_date: defaults.task_date || todayISO(),
  });
  const [showMore, setShowMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const titleRef = useRef(null);
  useEffect(() => { titleRef.current?.focus(); }, []);

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const save = async (after) => {
    if (!form.title.trim() || busy) return;
    setBusy(true);
    const status = after === 'completed' ? 'completed' : form.status;
    const created = await createTask({ ...form, status });
    setBusy(false);
    if (!created) return;
    if (after === 'another') {
      toast('Task saved — add another');
      setForm((f) => ({ ...f, title: '', description: '', remarks: '' }));
      titleRef.current?.focus();
    } else {
      toast(after === 'completed' ? 'Task saved as completed' : 'Task saved');
      onClose();
    }
  };

  return (
    <ModalShell title="Quick Add Task" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save('another'); }}>
        <label className="field">
          <span>Task title *</span>
          <input
            ref={titleRef}
            value={form.title}
            onChange={(e) => set('title', e.target.value)}
            placeholder="e.g. Send email to client"
          />
        </label>
        <div className="field-row">
          <label className="field">
            <span>Date</span>
            <input type="date" value={form.task_date} onChange={(e) => set('task_date', e.target.value)} />
          </label>
          <label className="field">
            <span>Status</span>
            <select value={form.status} onChange={(e) => set('status', e.target.value)}>
              {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Project (optional)</span>
            <select value={form.project_id} onChange={(e) => set('project_id', e.target.value)}>
              <option value="">No project</option>
              {projects.filter((p) => p.status !== 'archived').map((p) => (
                <option key={p.id} value={p.id}>{p.project_name}</option>
              ))}
            </select>
          </label>
        </div>
        {showMore ? (
          <>
            <label className="field">
              <span>Description (optional)</span>
              <textarea rows={2} value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="A few details…" />
            </label>
            <label className="field">
              <span>Remark (optional)</span>
              <input value={form.remarks} onChange={(e) => set('remarks', e.target.value)} placeholder="Any note to remember later" />
            </label>
          </>
        ) : (
          <button type="button" className="link-btn" onClick={() => setShowMore(true)}>+ Add description / remark</button>
        )}
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn soft" disabled={!form.title.trim() || busy} onClick={() => save('completed')}>
            <CheckCircle2 size={16} /> Save as Completed
          </button>
          <button type="button" className="btn soft" disabled={!form.title.trim() || busy} onClick={() => save('close')}>Save</button>
          <button type="submit" className="btn primary" disabled={!form.title.trim() || busy}>Save &amp; Add Another</button>
        </div>
        <p className="hint">Enter = Save &amp; Add Another · Esc = close</p>
      </form>
    </ModalShell>
  );
}

// ── Full task editor ─────────────────────────────────────────────────────────
export function TaskEdit({ task, onClose }) {
  const { projects, updateTask, deleteTasks } = useStore();
  const [form, setForm] = useState({
    title: task.title, description: task.description || '', remarks: task.remarks || '',
    project_id: task.project_id || '', status: task.status,
    task_date: task.task_date || todayISO(),
    start_date: task.start_date || '', due_date: task.due_date || '',
  });
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const save = async () => {
    if (!form.title.trim()) return;
    await updateTask(task.id, { ...form, project_id: form.project_id || null, start_date: form.start_date || null, due_date: form.due_date || null });
    onClose();
  };
  return (
    <ModalShell title="Edit Task" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label className="field"><span>Task title *</span>
          <input value={form.title} onChange={(e) => set('title', e.target.value)} /></label>
        <label className="field"><span>Description</span>
          <textarea rows={3} value={form.description} onChange={(e) => set('description', e.target.value)} /></label>
        <label className="field"><span>Remark</span>
          <input value={form.remarks} onChange={(e) => set('remarks', e.target.value)} /></label>
        <div className="field-row">
          <label className="field"><span>Status</span>
            <select value={form.status} onChange={(e) => set('status', e.target.value)}>
              {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select></label>
          <label className="field"><span>Project</span>
            <select value={form.project_id} onChange={(e) => set('project_id', e.target.value)}>
              <option value="">No project</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.project_name}</option>)}
            </select></label>
        </div>
        <div className="field-row">
          <label className="field"><span>Date</span>
            <input type="date" value={form.task_date} onChange={(e) => set('task_date', e.target.value)} /></label>
          <label className="field"><span>Start date</span>
            <input type="date" value={form.start_date} onChange={(e) => set('start_date', e.target.value)} /></label>
          <label className="field"><span>Due date</span>
            <input type="date" value={form.due_date} onChange={(e) => set('due_date', e.target.value)} /></label>
        </div>
        <div className="modal-actions split">
          <button type="button" className="btn danger-ghost" onClick={async () => { await deleteTasks([task.id]); onClose(); }}>Delete task</button>
          <div className="modal-actions">
            <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn primary" disabled={!form.title.trim()}>Save changes</button>
          </div>
        </div>
      </form>
    </ModalShell>
  );
}

// ── Project create / edit ────────────────────────────────────────────────────
export function ProjectForm({ project, onClose }) {
  const { createProject, updateProject, toast, teams } = useStore();
  const [form, setForm] = useState({
    project_name: project?.project_name || '',
    description: project?.description || '',
    start_date: project?.start_date || todayISO(),
    end_date: project?.end_date || '',
    status: project?.status || 'active',
    remarks: project?.remarks || '',
    team_id: project?.team_id || '',
  });
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const save = async () => {
    if (!form.project_name.trim()) return;
    const payload = { ...form, end_date: form.end_date || null, team_id: form.team_id || null };
    if (project) { await updateProject(project.id, payload); toast('Project updated'); }
    else await createProject(payload);
    onClose();
  };
  return (
    <ModalShell title={project ? 'Edit Project' : 'New Project'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label className="field"><span>Project name *</span>
          <input value={form.project_name} onChange={(e) => set('project_name', e.target.value)} placeholder="e.g. Website Security Audit" autoFocus /></label>
        <label className="field"><span>Description</span>
          <textarea rows={2} value={form.description} onChange={(e) => set('description', e.target.value)} /></label>
        <div className="field-row">
          <label className="field"><span>Start date</span>
            <input type="date" value={form.start_date} onChange={(e) => set('start_date', e.target.value)} /></label>
          <label className="field"><span>End date</span>
            <input type="date" value={form.end_date} onChange={(e) => set('end_date', e.target.value)} /></label>
          <label className="field"><span>Status</span>
            <select value={form.status} onChange={(e) => set('status', e.target.value)}>
              <option value="active">Active</option>
              <option value="completed">Completed</option>
              <option value="archived">Archived</option>
            </select></label>
        </div>
        <label className="field"><span>Team (optional)</span>
          <select value={form.team_id} onChange={(e) => set('team_id', e.target.value)}>
            <option value="">None — personal project</option>
            {(teams || []).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select></label>
        <p className="hint">A team project is shared: every team member can see it and work on its tasks.</p>
        <label className="field"><span>Remarks</span>
          <input value={form.remarks} onChange={(e) => set('remarks', e.target.value)} /></label>
        <div className="modal-actions">
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={!form.project_name.trim()}>{project ? 'Save changes' : 'Create project'}</button>
        </div>
      </form>
    </ModalShell>
  );
}

// ── Confirm dialog ───────────────────────────────────────────────────────────
export function ConfirmDialog({ title, message, confirmLabel = 'Delete', onConfirm, onClose }) {
  return (
    <ModalShell title={title} onClose={onClose}>
      <p className="confirm-msg">{message}</p>
      <div className="modal-actions">
        <button className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn danger" onClick={async () => { await onConfirm(); onClose(); }}>{confirmLabel}</button>
      </div>
    </ModalShell>
  );
}

// ── Global search (Ctrl/Cmd + K) ─────────────────────────────────────────────
export function SearchOverlay({ onClose, onPick }) {
  const { tasks, projects, projectById, settings } = useStore();
  const [q, setQ] = useState('');
  const [projectId, setProjectId] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const inputRef = useRef(null);
  useEffect(() => { inputRef.current?.focus(); }, []);
  const results = useMemo(
    () => applyFilters(tasks, projectById, { q, projectId, status, from, to }).slice(0, 50),
    [tasks, projectById, q, projectId, status, from, to]
  );
  return (
    <ModalShell title="Search" onClose={onClose} wide>
      <div className="search-box">
        <Search size={18} />
        <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks, descriptions, remarks, projects…" />
      </div>
      <div className="filter-bar">
        <select value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">All projects</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.project_name}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Any status</option>
          {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
        </select>
        <label className="filter-date">From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="filter-date">To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <div className="search-results">
        {results.length === 0 && <p className="empty-note">No tasks match. Try a different keyword or clear the filters.</p>}
        {results.map((t) => (
          <button key={t.id} className="search-row" onClick={() => onPick(t)}>
            <span className={`status-dot st-${t.status}`} />
            <span className="search-row-main">
              <strong className={t.status === 'completed' ? 'struck' : ''}>{t.title}</strong>
              <small>
                {t.project_id ? <><FolderOpen size={12} /> {projectById[t.project_id]?.project_name} · </> : null}
                {formatDate(t.task_date, settings.dateFormat)} · {statusLabel(t.status)}
              </small>
            </span>
          </button>
        ))}
      </div>
    </ModalShell>
  );
}
