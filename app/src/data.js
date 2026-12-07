// Data sources. One UI, two sources:
// - local: files in the marketing folder, through the kit's local server (plans, channels, assets).
// - hosted: IndieCrumb counts (?ref visits and buys). The local server adds the key; the browser never sees it.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

const getJSON = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); });
const sendJSON = (method, u, body) => fetch(u, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  .then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || `${r.status}`); return j; });

export const local = {
  state: () => getJSON('/api/state'),
  saveKey: (key) => sendJSON('PUT', '/api/key', { key }),
  apps: () => getJSON('/api/apps'),
  due: () => getJSON('/api/due'),
  channels: () => getJSON('/api/channels'),
  assets: (app) => getJSON(`/api/assets/${app}`),
  plan: (app) => getJSON(`/api/plan/${app}`),
  savePlan: (app, plan) => sendJSON('PUT', `/api/plan/${app}`, plan),
  checks: (app) => getJSON(`/api/check/${app}`),
  accounts: () => getJSON('/api/accounts'),
  saveAccount: (id, a) => sendJSON('PUT', `/api/accounts/${id}`, a),
  recheckList: () => getJSON('/api/recheck'),
  recheck: (id) => sendJSON('POST', `/api/recheck/${id}`, {}),
  reviewed: (id, hash) => sendJSON('POST', `/api/recheck/${id}/reviewed`, { hash }),
  cropPlans: (app) => getJSON(`/api/crops/${app}`),
  makeCrops: (app, body) => sendJSON('POST', `/api/crops/${app}`, body),
};

export const hosted = {
  today: (app) => getJSON(`/api/hosted/today/${app}`),
  projects: () => getJSON('/api/projects'),
  pick: (app, project) => sendJSON('PUT', '/api/projects', { app, project }),
  addApp: (project, app) => sendJSON('POST', '/api/apps', { project, app }),
};

export const useKitState = () => useQuery({ queryKey: ['state'], queryFn: local.state });
export const useApps = () => useQuery({ queryKey: ['apps'], queryFn: local.apps });
export const useChannels = () => useQuery({ queryKey: ['channels'], queryFn: local.channels });
export const useAssets = (app) => useQuery({ queryKey: ['assets', app], queryFn: () => local.assets(app) });
export const usePlan = (app) => useQuery({ queryKey: ['plan', app], queryFn: () => local.plan(app), enabled: !!app });
export const useHostedToday = (app) => useQuery({ queryKey: ['hosted-today', app], queryFn: () => hosted.today(app), enabled: !!app, staleTime: 60000 });
export const useProjects = (on) => useQuery({ queryKey: ['projects'], queryFn: hosted.projects, enabled: on });
// Under ['plan', app] so every plan save re-runs the checks.
export const useChecks = (app) => useQuery({ queryKey: ['plan', app, 'checks'], queryFn: () => local.checks(app), enabled: !!app });
export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: local.accounts });
export const useRecheckList = () => useQuery({ queryKey: ['recheck'], queryFn: local.recheckList });
export const useCropPlans = (app) => useQuery({ queryKey: ['plan', app, 'crops'], queryFn: () => local.cropPlans(app) });

// Drop empty fields so plan.json stays small; url and posted keep an explicit null.
const clean = (row) => Object.fromEntries(Object.entries(row).filter(([k, v]) => v !== undefined && v !== '' && v !== false && !(v === null && k !== 'url' && k !== 'posted')));

export function useSavePlan(app) {
  const qc = useQueryClient();
  const m = useMutation({
    mutationFn: (plan) => local.savePlan(app, plan),
    onMutate: (plan) => qc.setQueryData(['plan', app], plan),
    onSettled: () => { qc.invalidateQueries({ queryKey: ['plan', app] }); qc.invalidateQueries({ queryKey: ['apps'] }); },
  });
  return (id, fields) => {
    const plan = qc.getQueryData(['plan', app]) || { app, channels: {} };
    const row = clean({ ...plan.channels[id], ...fields });
    const channels = { ...plan.channels };
    // A row that is not ticked and holds no post data goes away.
    if (!row.in && !row.url && !row.posted && !row.post) delete channels[id];
    else channels[id] = row;
    m.mutate({ ...plan, channels });
  };
}
