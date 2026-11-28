import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { todayISO } from './utils';

const StoreCtx = createContext(null);
export const useStore = () => useContext(StoreCtx);

const LS = { settings: 'cf_settings' };

function loadJson(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}

async function api(path, options = {}) {
  let res;
  try {
    res = await fetch(path, {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
  } catch {
    return { data: null, error: { message: 'Cannot reach the server. Is it running?' } };
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) return { data: null, error: { message: data?.error || `Request failed (${res.status})`, status: res.status }, raw: data };
  return { data, error: null, raw: data };
}

const defaultSettings = { theme: 'light', dateFormat: 'dmy', displayName: '' };

export function StoreProvider({ children }) {
  const mode = 'docker';
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tasks, setTasks] = useState([]);
  const [projects, setProjects] = useState([]);
  const [teams, setTeams] = useState([]);
  const [settings, setSettings] = useState(() => ({ ...defaultSettings, ...loadJson(LS.settings, {}) }));
  const [toasts, setToasts] = useState([]);
  const toastId = useRef(0);

  const toast = useCallback((msg, kind = 'success') => {
    const id = ++toastId.current;
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);

  useEffect(() => {
    localStorage.setItem(LS.settings, JSON.stringify(settings));
    document.documentElement.dataset.theme = settings.theme;
  }, [settings]);
  const updateSettings = useCallback((patch) => setSettings((s) => ({ ...s, ...patch })), []);

  useEffect(() => {
    api('/api/auth/me').then(({ data }) => {
      if (data?.user) {
        setUser(data.user);
        if (data.user.display_name) setSettings((s) => ({ ...s, displayName: data.user.display_name }));
      }
      setAuthReady(true);
    });
  }, []);

  const reload = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    const [pr, tk, tm] = await Promise.all([api('/api/projects'), api('/api/tasks'), api('/api/teams')]);
    setLoading(false);
    if (pr.error) toast(pr.error.message, 'error');
    if (tk.error) toast(tk.error.message, 'error');
    if (pr.data) setProjects(pr.data.projects || []);
    if (tk.data) setTasks(tk.data.tasks || []);
    if (tm.data) setTeams(tm.data.teams || []);
  }, [user, toast]);

  useEffect(() => { if (user) reload(); }, [user, reload]);

  const signIn = async (email, password) => {
    const { data, error } = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    if (error) return { error };
    if (data.totp_required) return { error: null, totp_required: true, temp_token: data.temp_token };
    setUser(data.user);
    return { error: null };
  };
  const signInTotp = async (temp_token, code) => {
    const { data, error } = await api('/api/auth/login/totp', { method: 'POST', body: JSON.stringify({ temp_token, code }) });
    if (error) return { error };
    setUser(data.user);
    return { error: null };
  };
  const signUp = async (email, password) => {
    const { data, error } = await api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ email, password }) });
    if (error) return { error };
    setUser(data.user);
    return { error: null };
  };
  const signOut = async () => {
    await api('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setTasks([]); setProjects([]); setTeams([]);
  };
  const changePassword = async (newPassword) => {
    const { error } = await api('/api/auth/change-password', { method: 'POST', body: JSON.stringify({ password: newPassword }) });
    if (!error) toast('Password updated');
    return { error };
  };
  const updateProfile = async (displayName) => {
    const { data, error } = await api('/api/auth/profile', { method: 'PATCH', body: JSON.stringify({ display_name: displayName }) });
    if (!error && data?.user) setUser(data.user);
    return { error };
  };

  const getTotpStatus = async () => (await api('/api/auth/totp/status')).data;
  const enrollTotp = async () => (await api('/api/auth/totp/enroll', { method: 'POST' }));
  const verifyTotp = async (code) => (await api('/api/auth/totp/verify', { method: 'POST', body: JSON.stringify({ code }) }));
  const disableTotp = async () => (await api('/api/auth/totp/disable', { method: 'POST' }));

  const createTask = async (input) => {
    const row = {
      title: input.title.trim(),
      description: input.description || '',
      remarks: input.remarks || '',
      project_id: input.project_id || null,
      status: input.status || 'pending',
      task_date: input.task_date || todayISO(),
      start_date: input.start_date || null,
      due_date: input.due_date || null,
    };
    const { data, error } = await api('/api/tasks', { method: 'POST', body: JSON.stringify(row) });
    if (error) { toast(error.message, 'error'); return null; }
    setTasks((prev) => [data.task, ...prev]);
    return data.task;
  };

  const updateTask = async (id, patch) => {
    const { data, error } = await api(`/api/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) });
    if (error) { toast(error.message, 'error'); return; }
    setTasks((prev) => prev.map((t) => (t.id === id ? data.task : t)));
  };

  const deleteTasks = async (ids) => {
    const { error } = await api('/api/tasks/delete', { method: 'POST', body: JSON.stringify({ ids }) });
    if (error) { toast(error.message, 'error'); return; }
    setTasks((prev) => prev.filter((t) => !ids.includes(t.id)));
    toast(ids.length > 1 ? `${ids.length} tasks deleted` : 'Task deleted');
  };

  const duplicateTask = async (task) => {
    const copy = await createTask({
      title: task.title, description: task.description, remarks: task.remarks,
      project_id: task.project_id, status: 'pending', task_date: todayISO(),
      start_date: task.start_date, due_date: task.due_date,
    });
    if (copy) toast('Task duplicated');
    return copy;
  };

  const createProject = async (input) => {
    const row = {
      project_name: input.project_name.trim(),
      description: input.description || '',
      start_date: input.start_date || todayISO(),
      end_date: input.end_date || null,
      status: input.status || 'active',
      remarks: input.remarks || '',
      team_id: input.team_id || null,
    };
    const { data, error } = await api('/api/projects', { method: 'POST', body: JSON.stringify(row) });
    if (error) { toast(error.message, 'error'); return null; }
    setProjects((prev) => [data.project, ...prev]);
    toast('Project created');
    return data.project;
  };

  const updateProject = async (id, patch) => {
    const { data, error } = await api(`/api/projects/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) });
    if (error) { toast(error.message, 'error'); return; }
    setProjects((prev) => prev.map((p) => (p.id === id ? data.project : p)));
  };

  const deleteProject = async (id) => {
    const { error } = await api(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (error) { toast(error.message, 'error'); return; }
    setProjects((prev) => prev.filter((p) => p.id !== id));
    setTasks((prev) => prev.map((t) => (t.project_id === id ? { ...t, project_id: null } : t)));
    toast('Project deleted — its tasks were kept');
  };

  // ── Team actions ──────────────────────────────────────────────────────────
  const refreshTeams = async () => {
    const { data } = await api('/api/teams');
    if (data) setTeams(data.teams || []);
    return data?.teams || [];
  };
  const createTeam = async (input) => {
    const { data, error } = await api('/api/teams', { method: 'POST', body: JSON.stringify(input) });
    if (error) { toast(error.message, 'error'); return null; }
    setTeams((prev) => [...prev, data.team]);
    toast('Team created');
    return data.team;
  };
  const updateTeam = async (id, patch) => {
    const { data, error } = await api(`/api/teams/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) });
    if (error) { toast(error.message, 'error'); return; }
    setTeams((prev) => prev.map((t) => (t.id === id ? data.team : t)));
  };
  const deleteTeam = async (id) => {
    const { error } = await api(`/api/teams/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (error) { toast(error.message, 'error'); return; }
    setTeams((prev) => prev.filter((t) => t.id !== id));
    toast('Team deleted — its projects became personal to their creators');
    reload();
  };
  const addTeamMember = async (teamId, email) => {
    const { data, error } = await api(`/api/teams/${encodeURIComponent(teamId)}/members`, { method: 'POST', body: JSON.stringify({ email }) });
    if (error) { toast(error.message, 'error'); return { error }; }
    setTeams((prev) => prev.map((t) => (t.id === teamId ? data.team : t)));
    toast('Member added');
    return { error: null };
  };
  const removeTeamMember = async (teamId, userId) => {
    const { data, error } = await api(`/api/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}`, { method: 'DELETE' });
    if (error) { toast(error.message, 'error'); return; }
    setTeams((prev) => prev.map((t) => (t.id === teamId ? data.team : t)));
    toast('Member removed');
  };

  // ── Admin actions ─────────────────────────────────────────────────────────
  const adminListUsers = async () => (await api('/api/admin/users')).data?.users || [];
  const adminUpdateUser = async (id, patch) => {
    const r = await api(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) });
    if (r.error) toast(r.error.message, 'error');
    return r;
  };
  const adminDeleteUser = async (id) => {
    const r = await api(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (r.error) toast(r.error.message, 'error');
    return r;
  };

  const projectById = useMemo(() => Object.fromEntries(projects.map((p) => [p.id, p])), [projects]);
  const teamById = useMemo(() => Object.fromEntries(teams.map((t) => [t.id, t])), [teams]);

  const value = {
    mode, user, authReady, loading, tasks, projects, projectById, teams, teamById,
    settings, updateSettings, toasts, toast,
    signIn, signInTotp, signUp, signOut, changePassword, updateProfile,
    getTotpStatus, enrollTotp, verifyTotp, disableTotp,
    createTask, updateTask, deleteTasks, duplicateTask,
    createProject, updateProject, deleteProject, reload,
    createTeam, updateTeam, deleteTeam, addTeamMember, removeTeamMember, refreshTeams,
    adminListUsers, adminUpdateUser, adminDeleteUser,
  };
  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}
