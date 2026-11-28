import React, { useMemo, useState } from 'react';
import {
  Check, Circle, Loader, Copy, Pencil, Trash2, FolderOpen, Plus,
  LayoutList, Columns3, CalendarDays, Download, Search,
} from 'lucide-react';
import { useStore } from '../lib/store';
import { STATUSES, statusLabel, todayISO, formatDate, taskDay, applyFilters, exportTasksCsv } from '../lib/utils';
import { ProjectForm, ConfirmDialog } from './modals';

// ── One task row (list style) ────────────────────────────────────────────────
export function TaskRow({ task, onEdit, selectable, selected, onSelect }) {
  const { updateTask, duplicateTask, deleteTasks, projectById, settings } = useStore();
  const done = task.status === 'completed';
  const project = task.project_id ? projectById[task.project_id] : null;
  const cycle = () => {
    const order = ['pending', 'in_progress', 'completed'];
    const next = order[(order.indexOf(task.status) + 1) % order.length];
    updateTask(task.id, { status: next });
  };
  return (
    <div className={`task-row ${done ? 'is-done' : ''}`}>
      {selectable && (
        <input type="checkbox" className="row-check" checked={!!selected} onChange={(e) => onSelect(task.id, e.target.checked)} aria-label="Select task" />
      )}
      <button
        className={`check-btn st-${task.status}`}
        onClick={() => updateTask(task.id, { status: done ? 'pending' : 'completed' })}
        title={done ? 'Reopen task' : 'Mark completed'}
        aria-label={done ? 'Reopen task' : 'Mark completed'}
      >
        {done ? <Check size={15} /> : task.status === 'in_progress' ? <Loader size={15} /> : <Circle size={15} />}
      </button>
      <div className="task-main" onClick={() => onEdit(task)}>
        <div className={`task-title ${done ? 'struck' : ''}`}>{task.title}</div>
        <div className="task-meta">
          {project && <span className="meta-chip"><FolderOpen size={12} /> {project.project_name}</span>}
          <span>{formatDate(task.task_date, settings.dateFormat)}</span>
          {task.due_date && <span>· Due {formatDate(task.due_date, settings.dateFormat)}</span>}
          {task.description && <span className="meta-desc">· {task.description}</span>}
        </div>
      </div>
      <button className={`status-pill st-${task.status}`} onClick={cycle} title="Click to change status">{statusLabel(task.status)}</button>
      <div className="row-actions">
        <button className="icon-btn" title="Duplicate" onClick={() => duplicateTask(task)}><Copy size={15} /></button>
        <button className="icon-btn" title="Edit" onClick={() => onEdit(task)}><Pencil size={15} /></button>
        <button className="icon-btn" title="Delete" onClick={() => deleteTasks([task.id])}><Trash2 size={15} /></button>
      </div>
    </div>
  );
}

function EmptyNote({ children }) {
  return <div className="empty-note">{children}</div>;
}

// ── Dashboard ────────────────────────────────────────────────────────────────
export function Dashboard({ go, openQuickAdd, openEdit }) {
  const { tasks, projects, projectById, settings } = useStore();
  const today = todayISO();
  const todays = tasks.filter((t) => taskDay(t) === today || t.task_date === today);
  const completedToday = tasks.filter((t) => t.completed_at && todayISO(new Date(t.completed_at)) === today);
  const pending = tasks.filter((t) => t.status === 'pending');
  const inProgress = tasks.filter((t) => t.status === 'in_progress');
  const activity = useMemo(() => {
    const created = tasks.filter((t) => todayISO(new Date(t.created_at)) === today);
    const merged = [...new Map([...created, ...completedToday].map((t) => [t.id, t])).values()];
    return merged.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  }, [tasks, completedToday, today]);
  const activeProjects = projects.filter((p) => p.status === 'active');

  const cards = [
    { label: "Today's Tasks", value: todays.length, cls: 'c-peach' },
    { label: 'Completed Today', value: completedToday.length, cls: 'c-green' },
    { label: 'Pending Tasks', value: pending.length, cls: 'c-grey' },
    { label: 'In Progress', value: inProgress.length, cls: 'c-yellow' },
  ];

  return (
    <div>
      <div className="summary-grid">
        {cards.map((c) => (
          <div key={c.label} className={`summary-card ${c.cls}`}>
            <div className="summary-value">{c.value}</div>
            <div className="summary-label">{c.label}</div>
          </div>
        ))}
      </div>

      <section className="panel">
        <div className="panel-head">
          <h3>Today's Activity</h3>
          <button className="btn soft sm" onClick={() => openQuickAdd({})}><Plus size={15} /> Quick Add</button>
        </div>
        {activity.length === 0
          ? <EmptyNote>Nothing recorded yet today. Press <b>N</b> or Quick Add to log your first activity — it takes seconds.</EmptyNote>
          : activity.map((t) => <TaskRow key={t.id} task={t} onEdit={openEdit} />)}
      </section>

      <div className="dash-cols">
        <section className="panel">
          <div className="panel-head"><h3>My Tasks</h3><button className="link-btn" onClick={() => go('tasks')}>View all →</button></div>
          {[...inProgress, ...pending].slice(0, 6).length === 0
            ? <EmptyNote>No open tasks. Enjoy the calm — or add the next one.</EmptyNote>
            : [...inProgress, ...pending].slice(0, 6).map((t) => <TaskRow key={t.id} task={t} onEdit={openEdit} />)}
        </section>
        <section className="panel">
          <div className="panel-head"><h3>Projects</h3><button className="link-btn" onClick={() => go('projects')}>View all →</button></div>
          {activeProjects.length === 0
            ? <EmptyNote>No active projects yet.</EmptyNote>
            : activeProjects.slice(0, 4).map((p) => {
              const pt = tasks.filter((t) => t.project_id === p.id);
              const doneCount = pt.filter((t) => t.status === 'completed').length;
              const pct = pt.length ? Math.round((doneCount / pt.length) * 100) : 0;
              return (
                <div key={p.id} className="mini-project" onClick={() => go('projects')}>
                  <div className="mini-project-top"><strong>{p.project_name}</strong><span>{pct}%</span></div>
                  <div className="progress"><div style={{ width: `${pct}%` }} /></div>
                  <small>{doneCount} of {pt.length} tasks completed</small>
                </div>
              );
            })}
        </section>
      </div>
    </div>
  );
}

// ── My Tasks — List (default) / Board / Calendar ─────────────────────────────
export function TasksPage({ filterProjectId, openQuickAdd, openEdit }) {
  const { tasks, projects, projectById, updateTask, deleteTasks, toast, settings } = useStore();
  const [view, setView] = useState('list');
  const [q, setQ] = useState('');
  const [projectId, setProjectId] = useState(filterProjectId || '');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selected, setSelected] = useState(new Set());

  const filtered = useMemo(
    () => applyFilters(tasks, projectById, { q, projectId, status, from, to }),
    [tasks, projectById, q, projectId, status, from, to]
  );

  const toggleSelect = (id, on) => setSelected((s) => { const n = new Set(s); on ? n.add(id) : n.delete(id); return n; });
  const bulk = async (action) => {
    const ids = [...selected];
    if (!ids.length) return;
    if (action === 'delete') await deleteTasks(ids);
    else { for (const id of ids) await updateTask(id, { status: action }); toast(`${ids.length} tasks updated`); }
    setSelected(new Set());
  };

  return (
    <div>
      <div className="toolbar">
        <div className="search-inline"><Search size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tasks…" /></div>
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
        <div className="view-switch">
          <button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')} title="List view"><LayoutList size={16} /></button>
          <button className={view === 'board' ? 'active' : ''} onClick={() => setView('board')} title="Board view"><Columns3 size={16} /></button>
          <button className={view === 'calendar' ? 'active' : ''} onClick={() => setView('calendar')} title="Calendar view"><CalendarDays size={16} /></button>
        </div>
        <button className="btn soft sm" onClick={() => exportTasksCsv(filtered, projectById)}><Download size={15} /> Export CSV</button>
        <button className="btn primary sm" onClick={() => openQuickAdd({ project_id: projectId || undefined })}><Plus size={15} /> Add Task</button>
      </div>

      {selected.size > 0 && (
        <div className="bulk-bar">
          <span>{selected.size} selected</span>
          <button className="btn soft sm" onClick={() => bulk('completed')}>Mark Completed</button>
          <button className="btn soft sm" onClick={() => bulk('in_progress')}>In Progress</button>
          <button className="btn soft sm" onClick={() => bulk('pending')}>Pending</button>
          <button className="btn danger-ghost sm" onClick={() => bulk('delete')}>Delete</button>
          <button className="link-btn" onClick={() => setSelected(new Set())}>Clear</button>
        </div>
      )}

      {view === 'list' && (
        <section className="panel">
          {filtered.length === 0
            ? <EmptyNote>No tasks match. Add one with Quick Add (press <b>N</b>).</EmptyNote>
            : filtered.map((t) => (
              <TaskRow key={t.id} task={t} onEdit={openEdit} selectable selected={selected.has(t.id)} onSelect={toggleSelect} />
            ))}
        </section>
      )}

      {view === 'board' && (
        <div className="board">
          {STATUSES.map((s) => {
            const colTasks = filtered.filter((t) => t.status === s.key);
            const colLabel = { pending: 'TO DO', in_progress: 'IN PROGRESS', completed: 'DONE' }[s.key];
            return (
              <div key={s.key} className={`board-col col-${s.key}`}>
                <div className="board-col-head">{colLabel} <span className="count">{colTasks.length}</span></div>
                {colTasks.map((t) => (
                  <div key={t.id} className="board-card" onClick={() => openEdit(t)}>
                    <div className={`board-card-title ${t.status === 'completed' ? 'struck' : ''}`}>{t.title}</div>
                    <div className="task-meta">
                      {t.project_id && projectById[t.project_id] && <span className="meta-chip"><FolderOpen size={12} /> {projectById[t.project_id].project_name}</span>}
                      <span className="board-card-date">{formatDate(t.task_date, settings.dateFormat)}</span>
                    </div>
                    {t.status === 'pending' && (
                      <button className="link-btn" onClick={(e) => { e.stopPropagation(); updateTask(t.id, { status: 'in_progress' }); }}>Start →</button>
                    )}
                    {t.status === 'in_progress' && (
                      <button className="link-btn" onClick={(e) => { e.stopPropagation(); updateTask(t.id, { status: 'completed' }); }}>✓ Complete</button>
                    )}
                    {t.status === 'completed' && <span className="done-tag">✓ Completed</span>}
                  </div>
                ))}
                <button className="board-add" onClick={() => openQuickAdd({ status: s.key, project_id: projectId || undefined })}>+ Add Task</button>
              </div>
            );
          })}
        </div>
      )}

      {view === 'calendar' && <MonthCalendar tasks={filtered} onDay={(iso) => openQuickAdd({ task_date: iso })} onTask={openEdit} />}
    </div>
  );
}

// ── Month calendar (shared by My Tasks calendar view + Calendar page) ───────
export function MonthCalendar({ tasks, onDay, onTask }) {
  const { settings } = useStore();
  const [cursor, setCursor] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const first = new Date(cursor.y, cursor.m, 1);
  const startOffset = (first.getDay() + 6) % 7; // Monday start
  const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  while (cells.length % 7) cells.push(null);
  const monthName = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  const move = (delta) => setCursor((c) => { const d = new Date(c.y, c.m + delta, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const byDay = useMemo(() => {
    const map = {};
    tasks.forEach((t) => { const k = taskDay(t); (map[k] = map[k] || []).push(t); });
    return map;
  }, [tasks]);
  return (
    <section className="panel">
      <div className="panel-head">
        <h3>{monthName}</h3>
        <div className="cal-nav">
          <button className="btn soft sm" onClick={() => move(-1)}>← Prev</button>
          <button className="btn soft sm" onClick={() => { const d = new Date(); setCursor({ y: d.getFullYear(), m: d.getMonth() }); }}>Today</button>
          <button className="btn soft sm" onClick={() => move(1)}>Next →</button>
        </div>
      </div>
      <div className="cal-grid cal-head-row">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <div key={d} className="cal-dow">{d}</div>)}</div>
      <div className="cal-grid">
        {cells.map((d, i) => {
          if (!d) return <div key={i} className="cal-cell empty" />;
          const iso = `${cursor.y}-${String(cursor.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          const dayTasks = byDay[iso] || [];
          return (
            <div key={i} className={`cal-cell ${iso === todayISO() ? 'today' : ''}`} onClick={() => onDay(iso)}>
              <div className="cal-daynum">{d}</div>
              {dayTasks.slice(0, 3).map((t) => (
                <button key={t.id} className={`cal-chip st-${t.status}`} onClick={(e) => { e.stopPropagation(); onTask(t); }} title={t.title}>{t.title}</button>
              ))}
              {dayTasks.length > 3 && <div className="cal-more">+{dayTasks.length - 3} more</div>}
            </div>
          );
        })}
      </div>
      <p className="hint">Click a date to quickly add a task for that day. Dates use {settings.dateFormat === 'iso' ? 'YYYY-MM-DD' : 'your chosen format'} in lists.</p>
    </section>
  );
}
