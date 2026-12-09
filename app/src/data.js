// Data sources. One UI, two sources:
// - local: files in the marketing folder, through the kit's local server (plans, channels, assets).
// - hosted: IndieCrumb counts (?ref visits and buys). The local server adds the key; the browser never sees it.
import { useEffect } from 'react';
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
  match: (app) => getJSON(`/api/match/${app}`),
  savePlan: (app, plan) => sendJSON('PUT', `/api/plan/${app}`, plan),
  checks: (app) => getJSON(`/api/check/${app}`),
  accounts: () => getJSON('/api/accounts'),
  saveAccount: (id, a) => sendJSON('PUT', `/api/accounts/${id}`, a),
  recheckList: () => getJSON('/api/recheck'),
  recheck: (id) => sendJSON('POST', `/api/recheck/${id}`, {}),
  reviewed: (id, hash) => sendJSON('POST', `/api/recheck/${id}/reviewed`, { hash }),
  cropPlans: (app) => getJSON(`/api/crops/${app}`),
  track: (app) => getJSON(`/api/track/${app}`),
  vault: () => getJSON('/api/vault'),
  addLogin: (ch, a) => sendJSON('POST', `/api/vault/${ch}`, a),
  saveLogin: (ch, id, a) => sendJSON('PUT', `/api/vault/${ch}/${id}`, a),
  deleteLogin: (ch, id) => sendJSON('DELETE', `/api/vault/${ch}/${id}`, {}),
  revealLogin: (ch, id) => sendJSON('POST', `/api/vault/${ch}/${id}/reveal`, {}),
  openLogin: (ch, id) => sendJSON('POST', id ? `/api/vault/${ch}/${id}/open` : `/api/vault/${ch}/open`, {}),
  makeCrops: (app, body) => sendJSON('POST', `/api/crops/${app}`, body),
  drafts: (app) => getJSON(`/api/drafts/${app}`),
  openFolder: (app, channel) => sendJSON('POST', '/api/open-folder', { app, channel }),
  statusCheck: () => sendJSON('POST', '/api/status-check', {}),
  approve: (app, channel, on, sha) => sendJSON('POST', '/api/approve', { app, channel, on, sha }),
  schedule: (app, channel, on, rank) => sendJSON('POST', '/api/schedule', { app, channel, on, rank }),
  launchAgent: (app, channel, copy) => sendJSON('POST', '/api/agent/launch', { app, channel, copy }),
};

export const hosted = {
  projects: () => getJSON('/api/projects'),
  pick: (app, project) => sendJSON('PUT', '/api/projects', { app, project }),
  addApp: (project, app) => sendJSON('POST', '/api/apps', { project, app }),
};

export const useKitState = () => useQuery({ queryKey: ['state'], queryFn: local.state });
export const useApps = () => useQuery({ queryKey: ['apps'], queryFn: local.apps });
export const useChannels = () => useQuery({ queryKey: ['channels'], queryFn: local.channels });
export const useAssets = (app) => useQuery({ queryKey: ['assets', app], queryFn: () => local.assets(app) });
// Agents write plan.json and match.json while the dashboard is open. useLive() refetches on each change;
// the slow poll only covers a dropped event stream.
export const usePlan = (app) => useQuery({ queryKey: ['plan', app], queryFn: () => local.plan(app), enabled: !!app, refetchInterval: 30000 });
export const useMatch = (app) => useQuery({ queryKey: ['match', app], queryFn: () => local.match(app), enabled: !!app, refetchInterval: 30000 });
// Under ['plan', app] so a change in the channel folders re-reads the drafts.
export const useDrafts = (app) => useQuery({ queryKey: ['plan', app, 'drafts'], queryFn: () => local.drafts(app), enabled: !!app });

// One event stream for the whole dashboard: a file change refetches what it shows, a new kit build reloads the tab.
export function useLive() {
  const qc = useQueryClient();
  useEffect(() => {
    let build = null;
    const es = new EventSource('/api/events');
    es.addEventListener('hello', (e) => {
      const b = JSON.parse(e.data).build;
      if (build && b && b !== build) return location.reload();
      if (build) qc.invalidateQueries(); // reconnected: catch up on anything missed while away
      build = b;
    });
    es.addEventListener('change', (e) => {
      const { type, app } = JSON.parse(e.data);
      if (type === 'plan') { qc.invalidateQueries({ queryKey: app ? ['plan', app] : ['plan'] }); qc.invalidateQueries({ queryKey: app ? ['match', app] : ['match'] }); qc.invalidateQueries({ queryKey: ['apps'] }); qc.invalidateQueries({ queryKey: ['due'] }); }
      if (type === 'channels') { qc.invalidateQueries({ queryKey: ['channels'] }); qc.invalidateQueries({ queryKey: ['recheck'] }); }
      if (type === 'assets') qc.invalidateQueries({ queryKey: ['assets', app] });
    });
    return () => es.close();
  }, [qc]);
}
export const useProjects =(on) => useQuery({ queryKey: ['projects'], queryFn: hosted.projects, enabled: on });
// Under ['plan', app] so every plan save re-runs the checks.
export const useChecks = (app) => useQuery({ queryKey: ['plan', app, 'checks'], queryFn: () => local.checks(app), enabled: !!app });
export const useAccounts = () => useQuery({ queryKey: ['accounts'], queryFn: local.accounts });
export const useRecheckList = () => useQuery({ queryKey: ['recheck'], queryFn: local.recheckList });
// Under ['plan', app] so a status or link change re-reads the tracked rows.
export const useTrack = (app) => useQuery({ queryKey: ['plan', app, 'track'], queryFn: () => local.track(app), enabled: !!app });
export const useVault = () => useQuery({ queryKey: ['vault'], queryFn: local.vault });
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
  // save.many({id: fields, ...}) writes several rows in one plan save ("Pick for me").
  const many = (patches) => {
    const plan = qc.getQueryData(['plan', app]) || { app, channels: {} };
    const channels = { ...plan.channels };
    for (const [id, fields] of Object.entries(patches)) {
      const row = clean({ ...plan.channels[id], ...fields });
      // A row that is not ticked and holds no post data goes away.
      if (!row.in && !row.url && !row.posted && !row.post) delete channels[id];
      else channels[id] = row;
    }
    m.mutate({ ...plan, channels });
  };
  const save = (id, fields) => many({ [id]: fields });
  save.many = many;
  return save;
}
