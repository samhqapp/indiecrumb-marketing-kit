import { useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useAssets, useChannels, useChecks, useSavePlan, useTrack } from './data.js';
import { Check, Dot, Field, Menu, Section, Star } from './ui.jsx';
import { AccountBox, CropFactory, Issues, LoginBox, RulesRecheck } from './tools.jsx';
import { DATED, STATUSES, TYPES, assetFits, nextAction, reminders, statusOf, typeRank, warnings } from './rules.js';

const remember = (key, init) => { try { return localStorage.getItem(key) ?? init; } catch { return init; } };
const store = (key, v) => { try { localStorage.setItem(key, v); } catch {} };

function useJoined(plan) {
  const { data: channels = [] } = useChannels();
  const byId = Object.fromEntries(channels.map((c) => [c.id, c]));
  const rows = Object.entries(plan.channels).filter(([id, r]) => r.in && byId[id]).map(([id, r]) => ({ id, row: r, ch: byId[id] }));
  rows.sort((a, b) => typeRank(a.ch.type) - typeRank(b.ch.type) || a.ch.name.localeCompare(b.ch.name));
  return { channels, byId, rows, focus: rows.filter((r) => r.row.focus) };
}

// A channel's fit looks at the originals plus its own crops, never another channel's.
const ownAssets = (list, id) => list.filter((a) => !a.name.startsWith('crops/') || a.name.startsWith(`crops/${id}/`));

const hostOf = (u) => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return ''; } };


// ---------- Step 1: pick channels ----------
const TAB_TYPES = 3;
export function ChannelsStep({ app, plan }) {
  const { channels } = useJoined(plan);
  const save = useSavePlan(app);
  const [type, setType] = useState(() => remember('type-filter', 'All'));
  const [q, setQ] = useState('');
  const counts = useMemo(() => Object.fromEntries(TYPES.map((t) => [t, channels.filter((c) => c.type === t).length])), [channels]);
  const shown = channels.filter((c) => (type === 'All' || c.type === type) && (!q || `${c.name} ${c.url}`.toLowerCase().includes(q.toLowerCase())));
  const types = [...new Set(channels.map((c) => c.type))].sort((a, b) => typeRank(a) - typeRank(b));
  const pick = (t) => { setType(t); store('type-filter', t); };
  const more = TYPES.slice(TAB_TYPES).filter((t) => counts[t]).map((t) => ({ id: t, label: t, note: counts[t] }));

  return (
    <>
      <div className="filters">
        {/* The first types as tabs; the rest sit behind the "…" segment, joined to the strip as its last tab. */}
        <div className="seg small" role="tablist" aria-label="Channel type">
          {['All', ...TYPES.slice(0, TAB_TYPES)].map((t) => (
            <button type="button" key={t} role="tab" aria-selected={type === t} className="seg-item" data-on={type === t || undefined} disabled={t !== 'All' && !counts[t]} onClick={() => pick(t)}>
              <span className="seg-text" data-label={t}>{t}</span>
            </button>
          ))}
          <Menu label={more.some((o) => o.id === type) ? `More channel types, showing ${type}` : 'More channel types'} button={<span aria-hidden>…</span>} buttonClass="seg-item seg-more"
            on={more.some((o) => o.id === type)} value={type} options={more} onChange={pick} />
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
// Closed while the post check has errors.
const SubmitLink = ({ ch, issues }) => {
  if (!/^(https?:|mailto:)/.test(ch.submit_url || '')) return null;
  const errors = (issues || []).filter((i) => i.level === 'error').length;
  if (errors) return <button type="button" className="btn" disabled title={`Fix the ${errors === 1 ? 'red item' : `${errors} red items`} first`}>Submit page</button>;
  return <a className="btn" href={ch.submit_url} target="_blank" rel="noreferrer">Submit page</a>;
};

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
  const { data: checks = {} } = useChecks(app);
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
              <SubmitLink ch={ch} issues={checks[id]} />
            </div>
            <div className="form">
              <label className="form-row"><span>Title</span><Field value={row.post?.title} placeholder={ch.title_format || 'Post title'} onSave={(v) => save(id, { post: { ...row.post, title: v || undefined } })} /></label>
              <label className="form-row top"><span>Body</span><Field multiline rows={6} value={row.post?.body} placeholder="Post text" onSave={(v) => save(id, { post: { ...row.post, body: v || undefined } })} /></label>
            </div>
            <Issues items={checks[id]} />
            <AccountBox ch={ch} />
            <LoginBox ch={ch} />
            <Lines items={[...reminders(ch), ...assetFits(ch, ownAssets(assets, id)).map(fitText)]} />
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
                <SubmitLink ch={ch} issues={checks[id]} />
              </div>
              <Issues items={checks[id]} />
              <AccountBox ch={ch} />
              <LoginBox ch={ch} />
              <Lines items={[...reminders(ch), ...assetFits(ch, ownAssets(assets, id)).map(fitText)]} />
            </div>
          );
        })}
      </Section>
    </>
  );
}

// ---------- Step 3: track ----------
const COUNT_TEXT = {
  'no-key': 'Add your IndieCrumb key to see visits and buys per channel.',
  'key-refused': 'IndieCrumb did not accept this key. Make a new key and add it again.',
  'no-project': 'Pick which IndieCrumb app this app reads.',
  down: 'IndieCrumb did not answer. Counts come back when it does.',
};
const money = (n) => `$${(+n || 0).toFixed(2)}`;
const shortLink = (u) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/\?/, '/?');

function CopyLink({ link }) {
  const [done, setDone] = useState(false);
  if (!link) return <span className="muted" title='Add "site" to plan.json to get tracked links'>No site in plan.json</span>;
  const copy = () => navigator.clipboard.writeText(link).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); });
  return (
    <span className="link-cell">
      <code className="link-text" title={link}>{shortLink(link)}</code>
      <button type="button" className="btn icon-btn" aria-label={done ? 'Copied' : 'Copy the tracked link'} title={done ? 'Copied' : 'Copy'} onClick={copy}>
        {done
          ? <svg viewBox="0 0 16 16" aria-hidden><path d="M3.5 8.5l3 3 6-6.5" /></svg>
          : <svg viewBox="0 0 16 16" aria-hidden><rect x="5.5" y="5.5" width="8" height="8" rx="1.8" /><path d="M10.5 3.6V3.5a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 3.5V9A1.5 1.5 0 0 0 4 10.5h.1" /></svg>}
      </button>
    </span>
  );
}

export function TrackStep({ app, plan }) {
  const { rows, focus, byId } = useJoined(plan);
  const { data: track } = useTrack(app);
  const save = useSavePlan(app);
  const [open, setOpen] = useState(null);
  // Rule-age warnings live in "Rules to recheck" below, with a button.
  const attention = rows.flatMap(({ ch, row }) => row.status === 'skipped' ? [] : warnings(ch, row).filter((w) => !w.startsWith('Rules ')).map((w) => `${ch.name}: ${w}`));
  const statusOpts = STATUSES.map((s) => ({ id: s.id, label: s.label, color: s.color, hollow: s.hollow }));
  const counted = track?.counts === 'ready';
  const num = (v, fmt = String) => (counted ? fmt(v || 0) : <span title={COUNT_TEXT[track?.counts] || COUNT_TEXT.down}>N/A</span>);

  return (
    <>
      {attention.length > 0 && (
        <Section title="Needs attention" tone="amber">
          <div className="group tinted">{attention.map((t) => <div className="line" key={t}>{t}</div>)}</div>
        </Section>
      )}
      <RulesRecheck rows={rows} />
      <Section title="Channels" note={counted ? 'Visits and buys from IndieCrumb, last 30 days. Click a row for its listing link and dates.' : 'Click a row for its listing link and dates.'}>
        {!rows.length && <div className="group"><div className="line muted">Tick channels in step 1 first.</div></div>}
        {rows.length > 0 && (
          <div className="group track">
            {track && !counted && (
              <div className="row counts-off">
                <span className="muted">{COUNT_TEXT[track.counts] || COUNT_TEXT.down}</span>
                {track.counts === 'no-key' && <Link to="/setup" className="btn">Add key</Link>}
                {track.counts === 'no-project' && <Link to="/setup" className="btn">Pick app</Link>}
              </div>
            )}
            <div className="row track-row head" aria-hidden>
              <span>Channel</span><span>Status</span><span>Tracked link</span><span className="num">Visits</span><span className="num">Buys</span><span className="num">Paid</span><span />
            </div>
            {rows.map(({ id, ch, row }) => {
              const f = byId[row.follows]?.name || (row.focus ? null : focus[0]?.ch.name);
              const t = track?.items?.[id] || {};
              const isOpen = open === id;
              const toggle = () => setOpen(isOpen ? null : id);
              return (
                <div className="track-item" key={id} data-open={isOpen || undefined}>
                  {/* A click on the row's empty space opens it; the controls inside keep their own clicks. */}
                  <div className="row track-row" onClick={(e) => { if (e.target === e.currentTarget || e.target.classList.contains('ch-name')) toggle(); }}>
                    <span className="ch-name">{ch.name}</span>
                    <Menu label={`Status for ${ch.name}`} value={row.status || 'not-started'} options={statusOpts}
                      onChange={(v) => save(id, { status: v, posted: DATED.has(v) && !(row.posted || row.date) ? new Date().toISOString().slice(0, 10) : row.posted || row.date, date: undefined, url: v === 'posted' ? row.url ?? null : row.url })} />
                    <CopyLink link={t.link} />
                    <span className="num" data-label="Visits" data-zero={counted && !t.visits || undefined}>{num(t.visits)}</span>
                    <span className="num" data-label="Buys" data-zero={counted && !t.buys || undefined}>{num(t.buys)}</span>
                    <span className="num" data-label="Paid" data-zero={counted && !t.paid || undefined}>{num(t.paid, money)}</span>
                    <button type="button" className="disclose" aria-expanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} details for ${ch.name}`} onClick={toggle}>
                      <svg viewBox="0 0 16 16" aria-hidden><path d="M6 3.5L10.5 8 6 12.5" /></svg>
                    </button>
                  </div>
                  {isOpen && (
                    <div className="track-more">
                      <label><span>{row.status === 'posted' ? 'Post link' : 'Listing link'}</span><Field value={row.url} placeholder="https://" onSave={(v) => save(id, { url: v || null })} /></label>
                      <label><span>{row.status === 'posted' ? 'Posted on' : 'Date'}</span><input className="field date" type="date" value={row.posted || row.date || ''} onChange={(e) => save(id, { posted: e.target.value || null, date: undefined })} /></label>
                      <label><span>Next</span><Field value={row.next} placeholder={nextAction({ ...row, next: '' }, ch, f)} onSave={(v) => save(id, { next: v })} /></label>
                      <label><span>Due</span><input className="field date" type="date" value={row.due || ''} onChange={(e) => save(id, { due: e.target.value || undefined })} /></label>
                    </div>
                  )}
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
  const { data: assets } = useAssets(app);
  const list = assets || [];
  const fits = rows.flatMap(({ id, ch }) => assetFits(ch, ownAssets(list, id)).map((f, i) => ({ key: `${id}-${i}`, ch, f })));
  const tone = { fits: 'var(--green)', resize: 'var(--blue)', crop: 'var(--orange)', none: 'var(--gray)' };

  return (
    <>
      <CropFactory app={app} rows={rows} />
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
