import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard, CheckSquare, FolderOpen, History, CalendarDays,
  Settings as SettingsIcon, Plus, Search, LogOut, Users, ShieldCheck,
} from 'lucide-react';
import { StoreProvider, useStore } from './lib/store';
import { greeting, longDate } from './lib/utils';
import { QuickAdd, TaskEdit, SearchOverlay } from './components/modals';
import { Dashboard, TasksPage } from './components/tasks';
import { ProjectsPage, HistoryPage, CalendarPage, SettingsPage, TeamsPage, AdminPage } from './components/pages';

const NAV = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'tasks', label: 'My Tasks', icon: CheckSquare },
  { key: 'projects', label: 'Projects', icon: FolderOpen },
  { key: 'teams', label: 'Teams', icon: Users },
  { key: 'history', label: 'Activity History', icon: History },
  { key: 'calendar', label: 'Calendar', icon: CalendarDays },
  { key: 'admin', label: 'Admin', icon: ShieldCheck, adminOnly: true },
  { key: 'settings', label: 'Settings', icon: SettingsIcon },
];

function Logo() {
  return (
    <div className="logo">
      <svg viewBox="0 0 64 64" className="logo-mark" aria-hidden="true">
        <circle cx="32" cy="22" r="13" fill="#e8833a" />
        <circle cx="22" cy="40" r="13" fill="#7fb069" />
        <circle cx="42" cy="40" r="13" fill="#e9c46a" />
        <circle cx="32" cy="32" r="7" fill="#fff7ea" />
      </svg>
      <span>CollabFlow</span>
    </div>
  );
}

function AuthScreen() {
  const { signIn, signInTotp, signUp } = useStore();
  const [tab, setTab] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [totp, setTotp] = useState(null); // { temp_token }
  const [code, setCode] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setBusy(true);
    const fn = tab === 'signin' ? signIn : signUp;
    const result = await fn(email.trim(), password);
    setBusy(false);
    if (result.error) { setError(result.error.message); return; }
    if (result.totp_required) setTotp({ temp_token: result.temp_token });
  };

  const submitTotp = async (e) => {
    e.preventDefault();
    setError(''); setBusy(true);
    const { error } = await signInTotp(totp.temp_token, code.trim());
    setBusy(false);
    if (error) { setError(error.message); return; }
    setTotp(null); setCode('');
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <Logo />
        <p className="auth-tag">Record an activity in seconds. Keep a history of everything you do.</p>
        {totp ? (
          <form onSubmit={submitTotp}>
            <p className="hint">Two-factor authentication is on for this account. Enter the 6-digit code from your authenticator app.</p>
            <label className="field"><span>Authenticator code</span>
              <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" autoFocus /></label>
            {error && <div className="form-error">{error}</div>}
            <button className="btn primary block" disabled={busy || code.length < 6}>{busy ? 'Please wait…' : 'Verify & Sign In'}</button>
            <div className="modal-actions"><button type="button" className="btn ghost" onClick={() => { setTotp(null); setError(''); }}>Back to sign in</button></div>
          </form>
        ) : (
          <>
            <div className="auth-tabs">
              <button className={tab === 'signin' ? 'active' : ''} onClick={() => setTab('signin')}>Sign In</button>
              <button className={tab === 'signup' ? 'active' : ''} onClick={() => setTab('signup')}>Create Account</button>
            </div>
            <form onSubmit={submit}>
              <label className="field"><span>Email</span>
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoFocus /></label>
              <label className="field"><span>Password</span>
                <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" /></label>
              {error && <div className="form-error">{error}</div>}
              <button className="btn primary block" disabled={busy}>{busy ? 'Please wait…' : tab === 'signin' ? 'Sign In' : 'Create Account'}</button>
            </form>
          </>
        )}
        <p className="hint center">Self-hosted CollabFlow — your account and data stay on your own server, with optional TOTP two-factor authentication (Settings).</p>
      </div>
    </div>
  );
}

function Shell() {
  const { user, authReady, signOut, settings, toasts, loading } = useStore();
  const [page, setPage] = useState('dashboard');
  const [tasksKey, setTasksKey] = useState(0);
  const [filterProjectId, setFilterProjectId] = useState('');
  const [quickAdd, setQuickAdd] = useState(null);
  const [editTask, setEditTask] = useState(null);
  const [searchOpen, setSearchOpen] = useState(false);

  const openQuickAdd = (defaults = {}) => setQuickAdd(defaults);
  const goTasks = (projectId = '') => { setFilterProjectId(projectId); setTasksKey((k) => k + 1); setPage('tasks'); };

  // Keyboard shortcuts: N = new task, Ctrl/Cmd+K = global search (Esc is handled by modals).
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearchOpen(true); return; }
      const tag = document.activeElement?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable;
      if (!typing && !quickAdd && !searchOpen && (e.key === 'n' || e.key === 'N')) { e.preventDefault(); setQuickAdd({}); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [quickAdd, searchOpen]);

  if (!authReady) return <div className="splash">Loading CollabFlow…</div>;
  if (!user) return <AuthScreen />;

  const pageTitle = NAV.find((n) => n.key === page)?.label;
  const name = settings.displayName || user.email?.split('@')[0] || 'there';

  return (
    <div className="layout">
      <aside className="sidebar">
        <Logo />
        <button className="btn primary block create-btn" onClick={() => openQuickAdd({})}>
          <Plus size={17} /> Quick Add Task
        </button>
        <nav>
          {NAV.filter((n) => !n.adminOnly || user.role === 'admin').map((n) => (
            <button key={n.key} className={`nav-item ${page === n.key ? 'active' : ''}`} onClick={() => setPage(n.key)}>
              <n.icon size={18} /> {n.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="user-chip">
            <div className="avatar">{(name || 'U').slice(0, 1).toUpperCase()}</div>
            <div className="user-meta"><strong>{name}</strong><small>{user.email} · {user.role || 'user'}</small></div>
            <button className="icon-btn" title="Log out" onClick={signOut}><LogOut size={16} /></button>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            {page === 'dashboard'
              ? <><h1>{greeting()}, {name} 👋</h1><p className="topbar-sub">{longDate()}</p></>
              : <><h1>{pageTitle}</h1><p className="topbar-sub">{longDate()}</p></>}
          </div>
          <div className="topbar-actions">
            <button className="search-trigger" onClick={() => setSearchOpen(true)}>
              <Search size={16} /> Search… <kbd>Ctrl K</kbd>
            </button>
            <button className="btn primary" onClick={() => openQuickAdd({})}><Plus size={16} /> Quick Add</button>
          </div>
        </header>

        {loading && <div className="loading-bar">Loading your data…</div>}

        {page === 'dashboard' && <Dashboard go={setPage} openQuickAdd={openQuickAdd} openEdit={setEditTask} />}
        {page === 'tasks' && <TasksPage key={tasksKey} filterProjectId={filterProjectId} openQuickAdd={openQuickAdd} openEdit={setEditTask} />}
        {page === 'projects' && <ProjectsPage goTasks={goTasks} openQuickAdd={openQuickAdd} />}
        {page === 'teams' && <TeamsPage />}
        {page === 'admin' && user.role === 'admin' && <AdminPage />}
        {page === 'history' && <HistoryPage openEdit={setEditTask} />}
        {page === 'calendar' && <CalendarPage openQuickAdd={openQuickAdd} openEdit={setEditTask} />}
        {page === 'settings' && <SettingsPage />}
      </main>

      {quickAdd && <QuickAdd defaults={quickAdd} onClose={() => setQuickAdd(null)} />}
      {editTask && <TaskEdit task={editTask} onClose={() => setEditTask(null)} />}
      {searchOpen && (
        <SearchOverlay
          onClose={() => setSearchOpen(false)}
          onPick={(t) => { setSearchOpen(false); setEditTask(t); }}
        />
      )}
      <div className="toasts">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.msg}</div>)}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  );
}
