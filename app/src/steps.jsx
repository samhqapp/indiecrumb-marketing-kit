import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useAssets, useChannels, useHostedToday, useSavePlan } from './data.js';
import { Check, Dot, Field, Menu, Star, kb } from './ui.jsx';
import { STATUSES, TYPES, assetFits, nextAction, reminders, statusOf, typeRank, warnings } from './rules.js';

const remember = (key, init) => { try { return localStorage.getItem(key) ?? init; } catch { return init; } };
const store = (key, v) => { try { localStorage.setItem(key, v); } catch {} };

function useJoined(plan) {
  const { data: channels = [] } = useChannels();
  const byId = Object.fromEntries(channels.map((c) => [c.id, c]));
  const rows = Object.entries(plan.channels).filter(([id, r]) => r.in && byId[id]).map(([id, r]) => ({ id, row: r, ch: byId[id] }));
  rows.sort((a, b) => typeRank(a.ch.type) - typeRank(b.ch.type) || a.ch.name.localeCompare(b.ch.name));
  return { channels, byId, rows, focus: rows.filter((r) => r.row.focus) };
}

const hostOf = (u) => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return ''; } };

const Section = ({ title, note, children, tone }) => (
  <section className="section" data-tone={tone}>
    <header className="sec-head"><h2>{title}</h2>{note && <span className="sec-note">{note}</span>}</header>
    {children}
  </section>
);

// ---------- Step 1: pick channels ----------
export function ChannelsStep({ app, plan }) {
  const { channels } = useJoined(plan);
  const save = useSavePlan(app);
  const [type, setType] = useState(() => remember('type-filter', 'All'));
  const [q, setQ] = useState('');
  const counts = useMemo(() => Object.fromEntries(TYPES.map((t) => [t, channels.filter((c) => c.type === t).length])), [channels]);
  const shown = channels.filter((c) => (type === 'All' || c.type === type) && (!q || `${c.name} ${c.url}`.toLowerCase().includes(q.toLowerCase())));
  const types = [...new Set(channels.map((c) => c.type))].sort((a, b) => typeRank(a) - typeRank(b));
  const pick = (t) => { setType(t); store('type-filter', t); };

  return (
    <>
      <div className="filters">
        <div className="seg small" role="tablist" aria-label="Channel type">
          {['All', ...TYPES].map((t) => (
            <button type="button" key={t} role="tab" aria-selected={type === t} className="seg-item" data-on={type === t || undefined} disabled={t !== 'All' && !counts[t]} onClick={() => pick(t)}>
              <span className="seg-text" data-label={t}>{t}</span>
            </button>
          ))}
        </div>
        <input className="field search" type="search" placeholder="Search channels" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {types.map((t) => {
        const list = shown.filter((c) => c.type === t);
        if (!list.length) return null;
        const ticked = list.filter((c) => plan.channels[c.id]?.in).length;
        return (
          <Section key={t} title={t} note={`${ticked} of ${list.length} ticked`}>
            <div className="group">
              {list.map((c) => {
                const r = plan.channels[c.id] || {};
                return (
                  <div className="row ch-row" key={c.id} data-off={!r.in || undefined}>
                    <Check on={!!r.in} label={`Post on ${c.name}`} onChange={(v) => save(c.id, v ? { in: true, status: r.status || 'not-started' } : { in: false, focus: false })} />
                    <div className="ch-main">
                      <span className="ch-name">{c.name}</span>
                      <span className="ch-sub">{hostOf(c.url)}</span>
                    </div>
                    <span className="ch-type">{c.cost || ''}</span>
                    <span className="ch-num">{c.members ? `${Intl.NumberFormat('en', { notation: 'compact' }).format(c.members)} members` : ''}</span>
                    <Star on={!!r.focus} disabled={!r.in} onChange={(v) => save(c.id, { focus: v, follows: undefined })} />
                  </div>
                );
              })}
            </div>
          </Section>
        );
      })}
      {!shown.length && <div className="empty">No channel matches this filter.</div>}
    </>
  );
}

// ---------- Step 2: plan ----------
// The agent fills the form there; the user clicks Submit.
const SubmitLink = ({ ch }) => (/^(https?:|mailto:)/.test(ch.submit_url || '') ? <a className="btn" href={ch.submit_url} target="_blank" rel="noreferrer">Submit page</a> : null);

const Lines = ({ items }) => items.length ? <ul className="lines">{items.map((t) => <li key={t}>{t}</li>)}</ul> : null;

const fitText = (f) => {
  if (f.action === 'none') return 'No images in the asset folder yet';
  const name = f.asset.name;
  if (!f.target) return `${name} fits (no size rule)`;
  if (f.action === 'fits') return `${name} fits ${f.target}`;
  return `${f.action === 'crop' ? 'Crop' : 'Resize'} ${name} (${f.asset.size.w}x${f.asset.size.h}) to ${f.target}`;
};

function StatusLabel({ status }) {
  const s = statusOf(status);
  return <span className="status"><Dot color={s.color} hollow={s.hollow} />{s.label}</span>;
}

export function PlanStep({ app, plan }) {
  const { rows, focus, byId } = useJoined(plan);
  const { data: assets = [] } = useAssets(app);
  const save = useSavePlan(app);
  const followers = rows.filter((r) => !r.row.focus);
  const focusOpts = focus.map((f) => ({ id: f.id, label: f.ch.name }));

  return (
    <>
      <Section title="Focus posts" note="Hand-written. Every other channel follows one of these.">
        {!focus.length && <div className="group"><div className="line muted">Star a ticked channel in step 1 to write its post here.</div></div>}
        {focus.map(({ id, ch, row }) => (
          <div className="group card" key={id}>
            <div className="card-head">
              <span className="ch-name">{ch.name}</span>
              <StatusLabel status={row.status} />
              <span className="grow" />
              <SubmitLink ch={ch} />
            </div>
            <div className="form">
              <label className="form-row"><span>Title</span><Field value={row.post?.title} placeholder={ch.title_format || 'Post title'} onSave={(v) => save(id, { post: { ...row.post, title: v || undefined } })} /></label>
              <label className="form-row top"><span>Body</span><Field multiline rows={6} value={row.post?.body} placeholder="Post text" onSave={(v) => save(id, { post: { ...row.post, body: v || undefined } })} /></label>
            </div>
            <Lines items={[...reminders(ch), ...assetFits(ch, assets).map(fitText)]} />
          </div>
        ))}
      </Section>
      <Section title="Following a focus post" note="Same post and assets, with these changes">
        {!followers.length && <div className="group"><div className="line muted">Tick more channels in step 1. They show up here with their changes.</div></div>}
        {followers.map(({ id, ch, row }) => {
          const follows = byId[row.follows] && plan.channels[row.follows]?.focus ? row.follows : focus[0]?.id;
          return (
            <div className="group card" key={id}>
              <div className="card-head">
                <span className="ch-name">{ch.name}</span>
                <StatusLabel status={row.status} />
                <span className="grow" />
                {focusOpts.length ? (
                  <>
                    <span className="muted">Follows</span>
                    <Menu label="Follows which focus post" value={follows} options={focusOpts} onChange={(v) => save(id, { follows: v })} />
                  </>
                ) : <span className="muted">No focus post yet</span>}
                <SubmitLink ch={ch} />
              </div>
              <Lines items={[...reminders(ch), ...assetFits(ch, assets).map(fitText)]} />
            </div>
          );
        })}
      </Section>
    </>
  );
}

// ---------- Hosted counts (IndieCrumb) ----------
const COUNT_TEXT = {
  'no-key': 'Add your IndieCrumb key to see visits and buys per channel.',
  'key-refused': 'IndieCrumb did not accept this key. Make a new key and add it again.',
  down: 'IndieCrumb did not answer. Counts come back when it does.',
};

function Counts({ app }) {
  const { data } = useHostedToday(true);
  const refs = (data?.refs || []).filter((r) => r.app === app);
  return (
    <Section title="Visits and buys" note="From IndieCrumb, last 30 days">
      <div className="group">
        {!data && <div className="line muted">Loading...</div>}
        {data && !data.ready && (
          <div className="row counts-off">
            <span className="muted">{COUNT_TEXT[data.reason] || COUNT_TEXT.down}</span>
            {data.reason === 'no-key' && <Link to="/setup" className="btn">Add key</Link>}
          </div>
        )}
        {data?.ready && data.app !== app && <div className="line muted">This key belongs to the IndieCrumb app {data.app}. Use that app's key here.</div>}
        {data?.ready && data.app === app && !refs.length && <div className="line muted">No visits yet. Add ?ref=&lt;channel id&gt; to the links you post.</div>}
        {refs.map((r) => (
          <div className="row ref-row" key={r.ref}><span className="ch-name">{r.ref}</span><span>{r.visitors} visits</span><span>{r.buys} buys</span><span>{r.paid} paid</span></div>
        ))}
      </div>
    </Section>
  );
}

// ---------- Step 3: track ----------
export function TrackStep({ app, plan }) {
  const { rows, focus, byId } = useJoined(plan);
  const save = useSavePlan(app);
  const attention = rows.flatMap(({ ch, row }) => row.status === 'skipped' ? [] : warnings(ch, row).map((w) => `${ch.name}: ${w}`));
  const statusOpts = STATUSES.map((s) => ({ id: s.id, label: s.label, color: s.color, hollow: s.hollow }));

  return (
    <>
      <Counts app={app} />
      {attention.length > 0 && (
        <Section title="Needs attention" tone="amber">
          <div className="group tinted">{attention.map((t) => <div className="line" key={t}>{t}</div>)}</div>
        </Section>
      )}
      <Section title="Channels" note={`${rows.length} ticked`}>
        {!rows.length && <div className="group"><div className="line muted">Tick channels in step 1 first.</div></div>}
        {rows.length > 0 && (
          <div className="group track">
            <div className="row track-row head" aria-hidden>
              <span>Channel</span><span>Status</span><span>Post link</span><span>Posted on</span><span>Next</span><span>Due</span>
            </div>
            {rows.map(({ id, ch, row }) => {
              const f = byId[row.follows]?.name || (row.focus ? null : focus[0]?.ch.name);
              return (
                <div className="row track-row" key={id}>
                  <span className="ch-name">{ch.name}</span>
                  <Menu label={`Status for ${ch.name}`} value={row.status || 'not-started'} options={statusOpts}
                    onChange={(v) => save(id, { status: v, posted: v === 'posted' && !row.posted ? new Date().toISOString().slice(0, 10) : row.posted, url: v === 'posted' ? row.url ?? null : row.url })} />
                  <Field value={row.url} placeholder="https://" onSave={(v) => save(id, { url: v || null })} />
                  <label className="date-cell"><span className="m-label">Posted on</span><input className="field date" type="date" value={row.posted || ''} onChange={(e) => save(id, { posted: e.target.value || null })} /></label>
                  <Field value={row.next} placeholder={nextAction({ ...row, next: '' }, ch, f)} onSave={(v) => save(id, { next: v })} />
                  <label className="date-cell"><span className="m-label">Due</span><input className="field date" type="date" value={row.due || ''} onChange={(e) => save(id, { due: e.target.value || undefined })} /></label>
                </div>
              );
            })}
          </div>
        )}
      </Section>
    </>
  );
}

// ---------- Assets ----------
export function AssetsStep({ app, plan }) {
  const { rows } = useJoined(plan);
  const { data: assets, isLoading } = useAssets(app);
  const list = assets || [];
  const fits = rows.flatMap(({ id, ch }) => assetFits(ch, list).map((f, i) => ({ key: `${id}-${i}`, ch, f })));
  const tone = { fits: 'var(--green)', resize: 'var(--blue)', crop: 'var(--orange)', none: 'var(--gray)' };

  return (
    <>
      <Section title="Files" note={`apps/${app}/assets/`}>
        {!isLoading && !list.length && <div className="group"><div className="line muted">No files in apps/{app}/assets/ yet. Put screenshots and videos there.</div></div>}
        <div className="thumbs">
          {list.map((a) => (
            <a className="thumb" key={a.name} href={a.url} target="_blank" rel="noreferrer">
              <div className="thumb-img">{a.kind === 'image' ? <img src={a.url} alt="" loading="lazy" /> : <video src={a.url} muted preload="metadata" />}</div>
              <div className="thumb-cap">
                <span className="thumb-name" title={a.name}>{a.name}</span>
                <span className="thumb-meta">{a.size ? `${a.size.w}x${a.size.h}` : a.kind}<span className="sep">·</span>{kb(a.bytes)}</span>
              </div>
            </a>
          ))}
        </div>
      </Section>
      <Section title="Fit per channel" note="Which file each ticked channel gets">
        {!fits.length && <div className="group"><div className="line muted">Tick channels in step 1 to see the sizes they need.</div></div>}
        {fits.length > 0 && (
          <div className="group">
            {fits.map(({ key, ch, f }) => (
              <div className="row fit-row" key={key}>
                <span className="ch-name">{ch.name}</span>
                <span className="fit-target">{f.target || 'any size'}</span>
                <span className="status"><Dot color={tone[f.action]} />{fitText(f)}</span>
              </div>
            ))}
          </div>
        )}
      </Section>
    </>
  );
}
