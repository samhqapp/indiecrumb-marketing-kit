import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute, createRouter, Link, Navigate, Outlet, RouterProvider, useNavigate, useParams } from '@tanstack/react-router';
import { hosted, local, useApps, useKitState, useLive, usePlan, useProjects } from './data.js';
import { Menu, Scroll } from './ui.jsx';
import { ChannelsStep, PlanStep, TrackStep, AssetsStep } from './steps.jsx';
import { GalleryStep } from './tools.jsx';
import './styles.css';
import logo from './indiecrumb.svg';

const STEPS = [
  { id: 'channels', n: '1', label: 'Channels' },
  { id: 'plan', n: '2', label: 'Plan' },
  { id: 'track', n: '3', label: 'Track' },
  { id: 'assets', n: '', label: 'Assets' },
  { id: 'gallery', n: '', label: 'Gallery' },
];
const IC_KEYS = 'https://indiecrumb.samhq.app/dash/account';
const remember = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const store = (k, v) => { try { localStorage.setItem(k, v); } catch {} };

// ---------- Desktop alerts: a browser notification per due row, once a day, while the dashboard is open ----------
const canNotify = typeof Notification !== 'undefined';
function useDueAlerts() {
  const [perm, setPerm] = useState(canNotify ? Notification.permission : 'denied');
  const { data: due = [] } = useQuery({ queryKey: ['due'], queryFn: local.due, refetchInterval: 5 * 60000 });
  useEffect(() => {
    if (perm !== 'granted') return;
    for (const d of due) {
      const k = `alerted:${d.app}:${d.channel}:${new Date().toISOString().slice(0, 10)}`;
      if (remember(k)) continue;
      store(k, '1');
      new Notification(`${d.name}: due today`, { body: `${d.appName}. ${d.next || 'The next step is due.'}`, tag: `${d.app}:${d.channel}` });
    }
  }, [due, perm]);
  const ask = () => Notification.requestPermission().then(setPerm);
  return { perm, ask, count: due.length };
}

function AlertsRow() {
  const { perm, ask, count } = useDueAlerts();
  return (
    <div className="side-foot-row">
      <span className="side-foot-label">Desktop alerts</span>
      {perm === 'granted' && <span className="side-foot-val">{count ? `${count} due today` : 'On'}</span>}
      {perm === 'default' && <button type="button" className="btn" onClick={ask}>Turn on</button>}
      {perm === 'denied' && <span className="side-foot-val" title="Allow notifications for this page in the browser's site settings">Blocked</span>}
    </div>
  );
}

// The app's real icon (plan.json "icon", or the one the server found on the app's site); a letter tile without one.
function AppIcon({ app, className }) {
  const [bad, setBad] = useState(false);
  if (!app.icon || bad) return <span className={`${className} letter`} aria-hidden>{app.name.slice(0, 1).toUpperCase()}</span>;
  return <img className={className} src={app.icon} alt="" onError={() => setBad(true)} />;
}

function Sidebar() {
  const { data: apps = [] } = useApps();
  const { data: state } = useKitState();
  const { appId } = useParams({ strict: false });
  return (
    <aside className="sidebar">
      <div className="brand"><img src={logo} alt="" /><span>IndieCrumb</span><span className="brand-sub">Marketing</span></div>
      <div className="side-head">Apps</div>
      <Scroll className="side-scroll">
        <nav className="src-list">
          {apps.map((a) => (
            <Link key={a.id} to="/app/$appId/$step" params={(p) => ({ appId: a.id, step: p.step || 'channels' })} className="src-row" data-on={a.id === appId || undefined}>
              <AppIcon key={a.icon} app={a} className="src-icon" />
              <span className="src-name">{a.name}</span>
            </Link>
          ))}
          {!apps.length && <div className="side-empty">No apps yet.</div>}
          {apps.length > 0 && (
            <Link to="/add" className="src-row" activeProps={{ 'data-on': true }}>
              <span className="src-icon blank add" aria-hidden>+</span>
              <span className="src-name">Add app</span>
            </Link>
          )}
        </nav>
      </Scroll>
      <div className="side-foot">
        <Link to="/setup" className="side-foot-row link">
          <span className="side-foot-label">IndieCrumb</span>
          <span className="side-foot-val">{state?.key ? state.key : 'Not connected'}</span>
        </Link>
        <AlertsRow />
      </div>
    </aside>
  );
}

// ---------- Setup: which IndieCrumb app each local app reads ----------
const PICK_TEXT = {
  'key-refused': 'IndieCrumb did not accept this key. Make a new key and paste it above.',
  down: 'IndieCrumb did not answer. Try again in a minute.',
};
function AppPicker() {
  const qc = useQueryClient();
  const { data } = useProjects(true);
  const [err, setErr] = useState('');
  const pick = async (app, v) => {
    setErr('');
    try { await hosted.pick(app, v === 'none' ? null : Number(v)); } catch (x) { setErr(x.message); }
    qc.invalidateQueries({ queryKey: ['projects'] });
    qc.invalidateQueries({ queryKey: ['plan'] }); // the Track rows carry the counts
  };
  const list = data?.projects || [];
  const twoOrgs = new Set(list.map((p) => p.org)).size > 1;
  const opts = [{ id: 'none', label: 'Not picked' }, ...list.map((p) => ({ id: String(p.id), label: `${p.display || p.name}${twoOrgs ? ` · ${p.org}` : ''}` }))];
  return (
    <section className="setup-pick">
      <h3>Pick the IndieCrumb app for each app</h3>
      <p>Visits and buys come from the app you pick. The choice is saved in .indiecrumb/projects.json on this Mac.</p>
      <div className="group">
        {!data && <div className="line muted">Loading...</div>}
        {data && !data.ready && <div className="line muted">{PICK_TEXT[data.reason] || PICK_TEXT.down}</div>}
        {data?.ready && !data.apps.length && <div className="line muted">No apps in this folder yet.</div>}
        {data?.ready && !list.length && data.apps.length > 0 && <div className="line muted">Your IndieCrumb account has no apps yet.</div>}
        {data?.ready && list.length > 0 && data.apps.map((a) => (
          <div className="row pick-row" key={a.id}>
            <span className="ch-name">{a.name}</span>
            <Menu label={`IndieCrumb app for ${a.name}`} value={data.map[a.id] ? String(data.map[a.id]) : 'none'} options={opts} onChange={(v) => pick(a.id, v)} />
          </div>
        ))}
      </div>
      {err && <p className="setup-err">{err}</p>}
    </section>
  );
}

// ---------- Setup card ----------
function Setup() {
  const { data: state } = useKitState();
  const qc = useQueryClient();
  const nav = useNavigate();
  const [key, setKey] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      await local.saveKey(key);
      setKey('');
      await qc.invalidateQueries();
    } catch (x) { setErr(x.message); }
    setBusy(false);
  };
  const done = () => { store('setup-skipped', '1'); nav({ to: '/' }); };
  return (
    <main className="main">
      <header className="toolbar"><div className="tb-title"><h1>Setup</h1></div></header>
      <Scroll className="content">
        <div className="page">
          <section className="setup">
            <h2>Connect IndieCrumb</h2>
            <p className="setup-lead">Your plans and posts stay in this folder. IndieCrumb adds what has to be online: visits and buys per channel, post scores, and one inbox for every comment.</p>
            {state?.key && <div className="setup-ok"><span className="dot" style={{ background: 'var(--green)' }} />Connected with <code>{state.key}</code>. Paste a new key below to replace it.</div>}
            <ol className="setup-steps">
              <li>Open <a href={IC_KEYS} target="_blank" rel="noreferrer">IndieCrumb › Account › API keys</a>.</li>
              <li>Click <b>New key</b>, name it (say "Marketing kit"), and copy it. IndieCrumb shows it only once.</li>
              <li>Paste it here and click Save.</li>
            </ol>
            <form className="setup-form" onSubmit={save}>
              <input className="field big" type="password" name="indiecrumb-key" autoComplete="off" spellCheck={false} placeholder="ic_uk_..." aria-label="IndieCrumb API key"
                value={key} onChange={(e) => { setKey(e.target.value); setErr(''); }} />
              <button type="submit" className="btn primary big" disabled={!key.trim() || busy}>Save</button>
            </form>
            <p className={err ? 'setup-err' : 'setup-note'}>{err || 'Saved to .indiecrumb/key on this Mac. Only you can read the file, git ignores it, and the dashboard never shows it again.'}</p>
            {state?.key && <AppPicker />}
            <div className="setup-foot">
              <button type="button" className="link-btn" onClick={done}>{state?.key ? 'Back to the plan' : 'Skip for now. Use the files only.'}</button>
            </div>
          </section>
        </div>
      </Scroll>
    </main>
  );
}

// ---------- Plan views ----------
// Back and Next sit in the step capsule. Next keeps one width for every label, so the steps never move.
function Toolbar({ app, step }) {
  const at = Math.max(0, STEPS.findIndex((s) => s.id === step));
  const prev = STEPS[at - 1];
  const next = STEPS[at + 1];
  const go = (s) => ({ to: '/app/$appId/$step', params: { appId: app?.id || '', step: s.id } });
  const arrow = (d) => <svg className="nav-arrow" viewBox="0 0 16 16" aria-hidden><path d={d} /></svg>;
  return (
    <header className="toolbar">
      <div className="tb-title">{app && <AppIcon key={app.icon} app={app} className="tb-icon" />}<h1>{app?.name || ''}</h1></div>
      <nav className="seg steps" aria-label="Steps">
        {prev ? <Link {...go(prev)} className="seg-item nav-btn" aria-label={`Back to ${prev.label}`}>{arrow('M10 3.5L5.5 8 10 12.5')}Back</Link>
          : <span className="seg-item nav-btn" aria-disabled="true">{arrow('M10 3.5L5.5 8 10 12.5')}Back</span>}
        <span className="seg-gap" aria-hidden />
        {STEPS.map((s) => (
          <Link key={s.id} {...go(s)} className="seg-item" data-on={s.id === step || undefined} aria-current={s.id === step ? 'step' : undefined}>
            {s.n && <span className="seg-n">{s.n}</span>}<span className="seg-text" data-label={s.label}>{s.label}</span>
          </Link>
        ))}
        <span className="seg-gap" aria-hidden />
        {(() => {
          const body = (
            <>
              <span className="nav-next-text">{STEPS.slice(1).map((s) => <span key={s.id} data-on={s === next || undefined}>Next: {s.label}</span>)}</span>
              {arrow('M6 3.5L10.5 8 6 12.5')}
            </>
          );
          return next ? <Link {...go(next)} className="seg-item nav-btn next">{body}</Link> : <span className="seg-item nav-btn next" aria-disabled="true">{body}</span>;
        })()}
      </nav>
      <span />
    </header>
  );
}

function AppView() {
  const { appId, step } = useParams({ from: '/app/$appId/$step' });
  const { data: apps = [] } = useApps();
  const { data: plan } = usePlan(appId);
  const app = apps.find((a) => a.id === appId);
  const View = { channels: ChannelsStep, plan: PlanStep, track: TrackStep, assets: AssetsStep, gallery: GalleryStep }[step] || ChannelsStep;
  return (
    <main className="main">
      <Toolbar app={app} step={step} />
      <Scroll className="content" key={`${appId}-${step}`}>
        <div className="page">{plan ? <View app={appId} plan={plan} /> : <div className="placeholder" />}</div>
      </Scroll>
    </main>
  );
}

// ---------- Add an app: from the key's IndieCrumb apps, or by the agent ----------
const appIdOf = (name) => String(name).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
function AddApps({ title }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const { data: state } = useKitState();
  const { data } = useProjects(!!state?.key);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState('');
  const agent = <>Or tell your agent: "Add my app" with its name and website. It makes <code>apps/&lt;app&gt;/plan.json</code> and the app shows up here.</>;
  if (!state?.key) {
    return (
      <div className="empty-big">
        <h2>{title}</h2>
        <p>Tell your agent: "Add my app" with its name and website. It makes <code>apps/&lt;app&gt;/plan.json</code> and the app shows up here.</p>
        <p><Link to="/setup">Connect IndieCrumb</Link> to add your IndieCrumb apps with one click.</p>
      </div>
    );
  }
  const add = async (p) => {
    const id = appIdOf(p.name);
    setBusy(p.id); setErr('');
    try {
      await hosted.addApp(p.id, id);
      await qc.invalidateQueries({ queryKey: ['apps'] });
      qc.invalidateQueries({ queryKey: ['projects'] });
      nav({ to: '/app/$appId/$step', params: { appId: id, step: 'channels' } });
    } catch (x) { setErr(x.message); }
    setBusy(null);
  };
  const list = data?.projects || [];
  return (
    <Scroll className="content">
      <div className="page">
        <section className="setup">
          <h2>{title}</h2>
          <p className="setup-lead">Add one of your IndieCrumb apps. Its plan goes in this folder, and its visits and buys come from IndieCrumb.</p>
          <div className="group">
            {!data && <div className="line muted">Loading...</div>}
            {data && !data.ready && <div className="line muted">{PICK_TEXT[data.reason] || PICK_TEXT.down}</div>}
            {data?.ready && !list.length && <div className="line muted">Your IndieCrumb account has no apps yet.</div>}
            {list.map((p) => (
              <div className="row pick-row" key={p.id}>
                <span className="ch-name">{p.display || p.name}<span className="muted"> · {p.org}</span></span>
                {p.local
                  ? <button type="button" className="btn" onClick={() => nav({ to: '/app/$appId/$step', params: { appId: p.local, step: 'channels' } })}>Open</button>
                  : <button type="button" className="btn primary" disabled={busy !== null} onClick={() => add(p)}>Add</button>}
              </div>
            ))}
          </div>
          <p className={err ? 'setup-err' : 'setup-note'}>{err || agent}</p>
        </section>
      </div>
    </Scroll>
  );
}

function Index() {
  const { data: state } = useKitState();
  const { data: apps } = useApps();
  if (!state || !apps) return <main className="main" />;
  if (!state.key && !remember('setup-skipped')) return <Navigate to="/setup" replace />;
  if (apps.length) return <Navigate to="/app/$appId/$step" params={{ appId: apps[0].id, step: 'channels' }} replace />;
  return (
    <main className="main">
      <header className="toolbar"><div className="tb-title"><h1>Marketing</h1></div></header>
      <AddApps title="No app yet" />
    </main>
  );
}

function AddView() {
  return (
    <main className="main">
      <header className="toolbar"><div className="tb-title"><h1>Add app</h1></div></header>
      <AddApps title="Add an app" />
    </main>
  );
}

function Root() {
  useLive();
  return <div className="window"><Sidebar /><Outlet /></div>;
}
const rootRoute = createRootRoute({ component: Root });
const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: Index });
const setupRoute = createRoute({ getParentRoute: () => rootRoute, path: '/setup', component: Setup });
const appRoute = createRoute({ getParentRoute: () => rootRoute, path: '/app/$appId/$step', component: AppView });
const addRoute = createRoute({ getParentRoute: () => rootRoute, path: '/add', component: AddView });
const router = createRouter({ routeTree: rootRoute.addChildren([indexRoute, setupRoute, appRoute, addRoute]) });

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: true, staleTime: 2000 } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
