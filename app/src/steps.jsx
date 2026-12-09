import { useEffect, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { local, useAccounts, useAssets, useChannels, useChecks, useDrafts, useKitState, useMatch, useSavePlan, useTrack } from './data.js';
import { Check, Dot, Field, Menu, Section, Star } from './ui.jsx';
import { AccountBox, CropFactory, Issues, LoginBox, RulesRecheck } from './tools.jsx';
import { DATED, PICKS, STATUSES, TIERS, TYPES, VERDICTS, assetFits, fit, nextAction, pickCount, pickPatches, reminders, statusOf, typeRank, verdictOf, warnings } from './rules.js';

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
const FIT_TEXT = { ok: 'Fits the rules', warn: 'Fits with changes', block: 'Blocked', unknown: 'Rules not checked' };
const FIT_PATH = {
  ok: 'M5 8.3l2 2 4-4.3',
  warn: 'M8 4.8v3.6M8 10.9v.1',
  block: 'M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4',
  unknown: 'M5.5 8h5',
};

// Small rules-fit icon. Hover, focus, or tap shows the reasons.
function FitIcon({ f, name }) {
  return (
    <span className="fit" data-level={f.level}>
      <button type="button" className="fit-btn" aria-label={`${name}: ${FIT_TEXT[f.level]}. ${f.reasons.join(' ')}`}>
        <svg viewBox="0 0 16 16" aria-hidden><circle cx="8" cy="8" r="6.4" /><path d={FIT_PATH[f.level]} /></svg>
      </button>
      <span className="fit-pop" role="tooltip">
        <b>{FIT_TEXT[f.level]}</b>
        <ul>{f.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      </span>
    </span>
  );
}

const CHEV = <svg className="chev" viewBox="0 0 10 16" aria-hidden><path d="M2.5 6L5 3.5 7.5 6M2.5 10L5 12.5 7.5 10" /></svg>;

// The AI's word for the channel. Hover, focus, or tap shows why and what to change.
function Verdict({ m, name }) {
  const v = m && verdictOf(m.verdict);
  if (!v) return <span className="verdict" />;
  const changes = m.changes || [];
  return (
    <span className="fit verdict">
      <button type="button" className="verdict-btn" aria-label={`AI match for ${name}: ${v.label}. ${m.why || ''} ${changes.join(' ')}`}>
        <Dot color={v.color} />{v.label}
      </button>
      <span className="fit-pop" role="tooltip">
        <b>AI match: {v.label}{m.score != null ? ` · ${m.score} of 100` : ''}</b>
        {m.why && <p className="verdict-why">{m.why}</p>}
        {changes.length > 0 && <ul>{changes.map((t) => <li key={t}>{t}</li>)}</ul>}
      </span>
    </span>
  );
}

const askPrompt = (app, plan, guide) => `Match the marketing channels to my app ${plan.name || app} (app id ${app}${plan.site ? `, site ${plan.site}` : ''}). `
  + `Follow the "Match channels to the app" section of AGENTS.md in this folder${guide ? ` (if it has none, read that section in ${guide})` : ''}. `
  + `Write apps/${app}/match.json. Do not change plan.json.`;

// Copies the prompt; the label swaps to "Prompt copied" in the same width, so nothing moves.
function AskAI({ app, plan }) {
  const { data: state } = useKitState();
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(askPrompt(app, plan, state?.guide)); setDone(true); setTimeout(() => setDone(false), 2000); } catch {}
  };
  return (
    <button type="button" className="btn round-btn" onClick={copy} title="Copies a prompt for your coding agent (Claude Code, Codex, Cursor). The kit cannot run an AI itself. Paste it in your agent; the picks show up here when it is done.">
      <span className="swap"><span data-on={!done || undefined}>Ask AI to match</span><span data-on={done || undefined}>Prompt copied</span></span>
    </button>
  );
}

const DETAIL_LINK = (href, label) => /^(https?:|mailto:)/.test(href || '') && <a className="btn" href={href} target="_blank" rel="noreferrer">{label}</a>;

function ChannelDetails({ ch, row, f, m, track }) {
  const link = track?.items?.[ch.id]?.link;
  const v = m && verdictOf(m.verdict);
  return (
    <div className="ch-more">
      <div className="ch-more-head">
        <span className="status"><Dot color={`var(--fit-${f.level})`} />{FIT_TEXT[f.level]}</span>
        {ch.tier && <span className="muted">{ch.tier} · {TIERS[ch.tier] || ''}</span>}
        {ch.cadence && <span className="muted">{ch.cadence}</span>}
        <span className="grow" />
        {DETAIL_LINK(ch.url, 'Open site')}
        {DETAIL_LINK(ch.submit_url, 'Submit page')}
      </div>
      <Lines items={f.reasons} />
      {v && (
        <>
          <h4 className="ch-more-title">AI match: {v.label}</h4>
          <Lines items={[m.why, ...(m.changes || [])].filter(Boolean)} />
        </>
      )}
      <h4 className="ch-more-title">Rules</h4>
      <Lines items={reminders(ch)} />
      {row.in && link && <div className="ch-more-row"><span className="acct-label">Tracked link</span><CopyLink link={link} /></div>}
      {ch.source?.length > 0 && (
        <div className="ch-more-row">
          <span className="acct-label">Sources</span>
          {ch.source.map((s) => <a key={s} className="src-link" href={s} target="_blank" rel="noreferrer">{hostOf(s) + new URL(s).pathname.replace(/\/$/, '')}</a>)}
        </div>
      )}
      <AccountBox ch={ch} />
      <LoginBox ch={ch} />
    </div>
  );
}

export function ChannelsStep({ app, plan }) {
  const { channels } = useJoined(plan);
  const save = useSavePlan(app);
  const { data: assets = [] } = useAssets(app);
  const { data: accounts = {} } = useAccounts();
  const { data: track } = useTrack(app);
  const tickedCount = channels.filter((c) => plan.channels[c.id]?.in).length;
  // "Ticked" is the first view, so every channel in the plan shows in one list.
  const [type, setType] = useState(() => remember('channel-view', Object.values(plan.channels).some((r) => r.in) ? 'Ticked' : 'All'));
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const counts = useMemo(() => Object.fromEntries(TYPES.map((t) => [t, channels.filter((c) => c.type === t).length])), [channels]);
  const fits = useMemo(() => Object.fromEntries(channels.map((c) => [c.id, fit(c, plan, ownAssets(assets, c.id), accounts[c.id]?.account)])), [channels, plan, assets, accounts]);
  const { data: match } = useMatch(app);
  const mOf = (id) => match?.channels?.[id];
  const [vf, setVf] = useState(() => remember('verdict-view', 'any'));
  const inView = (c) => type === 'All' || (type === 'Ticked' ? plan.channels[c.id]?.in : c.type === type);
  const shown = channels.filter((c) => inView(c) && (!match || vf === 'any' || mOf(c.id)?.verdict === vf) && (!q ||`${c.name} ${c.url}`.toLowerCase().includes(q.toLowerCase())));
  const types = [...new Set(channels.map((c) => c.type))].sort((a, b) => typeRank(a) - typeRank(b));
  const pick = (t) => { setType(t); store('channel-view', t); };
  const more = TYPES.slice(TAB_TYPES).filter((t) => counts[t]).map((t) => ({ id: t, label: t, note: counts[t] }));
  const pickVf = (v) => { setVf(v); store('verdict-view', v); };
  const picks = PICKS.map((p) => ({ id: p.id, label: p.label, desc: p.desc, note: match || p.clear ? pickCount(pickPatches(p.id, channels, plan, match)) : '', disabled: !match && !p.clear }));
  const runPick = (id) => { const patches = pickPatches(id, channels, plan, match); if (Object.keys(patches).length) save.many(patches); };
  const vfOpts = [{ id: 'any', label: 'Every AI match' }, ...VERDICTS.map((v) => ({ id: v.id, label: v.label, color: v.color, note: channels.filter((c) => mOf(c.id)?.verdict === v.id).length }))];
  const byScore = (a, b) => (mOf(b.id)?.score ?? -1) - (mOf(a.id)?.score ?? -1);

  return (
    <>
      <div className="filters">
        {/* The first types as tabs; the rest sit behind the "…" segment, joined to the strip as its last tab. */}
        <div className="seg small" role="tablist" aria-label="Channel type">
          {['All', 'Ticked', ...TYPES.slice(0, TAB_TYPES)].map((t) => (
            <button type="button" key={t} role="tab" aria-selected={type === t} className="seg-item" data-on={type === t || undefined} disabled={t !== 'All' && !(t === 'Ticked' ? tickedCount : counts[t])} onClick={() => pick(t)}>
              <span className="seg-text" data-label={t}>{t}</span>
              {t === 'Ticked' && <span className="seg-count">{tickedCount}</span>}
            </button>
          ))}
          <Menu label={more.some((o) => o.id === type) ? `More channel types, showing ${type}` : 'More channel types'} button={<span aria-hidden>…</span>} buttonClass="seg-item seg-more"
            on={more.some((o) => o.id === type)} value={type} options={more} onChange={pick} />
        </div>
        <span className="menu-wrap" title={match ? undefined : 'Ask AI to match first'}>
          <Menu label="Pick for me: tick the places the AI matched to your app" buttonClass="btn round-btn" value={null} options={picks.map((p) => p.disabled ? { ...p, desc: 'Ask AI to match first' } : p)} onChange={runPick}
            button={<>Pick for me{CHEV}</>} />
        </span>
        <AskAI app={app} plan={plan} />
        <span className="menu-wrap" title={match ? 'Show only one AI verdict' : 'Ask AI to match first'}>
          <Menu label="Filter by AI match" buttonClass="btn round-btn" value={match ? vf : 'any'} options={vfOpts} onChange={pickVf} disabled={!match}
            button={<>{match && vf !== 'any' ? <><Dot color={verdictOf(vf).color} />{verdictOf(vf).label}</> : 'Every AI match'}{CHEV}</>} />
        </span>
        <input className="field search" type="search" placeholder="Search channels" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {types.map((t) => {
        const list = shown.filter((c) => c.type === t);
        if (match) list.sort(byScore); // best match first inside each type
        if (!list.length) return null;
        const ticked = list.filter((c) => plan.channels[c.id]?.in).length;
        return (
          <Section key={t} title={t} note={type === 'Ticked' ? `${ticked} ticked` : `${ticked} of ${list.length} ticked`}>
            <div className="group">
              {list.map((c) => {
                const r = plan.channels[c.id] || {};
                const isOpen = open === c.id;
                const toggle = () => setOpen(isOpen ? null : c.id);
                return (
                  <div className="ch-item" key={c.id} data-open={isOpen || undefined}
                    onKeyDown={(e) => { if (e.key === 'Escape' && isOpen) { e.stopPropagation(); setOpen(null); e.currentTarget.firstChild.focus(); } }}>
                    {/* The whole row opens the details; the check box, star, and fit icon keep their own clicks. */}
                    <div className="row ch-row" data-off={!r.in || undefined} tabIndex={0} aria-expanded={isOpen}
                      onClick={(e) => { if (!e.target.closest('button, a, input')) toggle(); }}
                      onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) toggle(); }}>
                      <Check on={!!r.in} label={`Post on ${c.name}`} onChange={(v) => save(c.id, v ? { in: true, status: r.status || 'not-started' } : { in: false, focus: false })} />
                      <div className="ch-main">
                        <span className="ch-name">{c.name}{r.in && r.status && r.status !== 'not-started' && <StatusLabel status={r.status} />}</span>
                        <span className="ch-sub">{hostOf(c.url)}{c.tier && <> · {c.tier} {TIERS[c.tier] || ''}</>}</span>
                      </div>
                      <span className="ch-match"><FitIcon f={fits[c.id]} name={c.name} /><Verdict m={mOf(c.id)} name={c.name} /></span>
                      <span className="ch-type">{c.cost || ''}</span>
                      <span className="ch-num">{c.members ? `${Intl.NumberFormat('en', { notation: 'compact' }).format(c.members)} members` : ''}</span>
                      <Star on={!!r.focus} disabled={!r.in} onChange={(v) => save(c.id, { focus: v, follows: undefined })} />
                      <span className="disclose" aria-hidden><svg viewBox="0 0 16 16"><path d="M6 3.5L10.5 8 6 12.5" /></svg></span>
                    </div>
                    {isOpen && <ChannelDetails ch={c} row={r} f={fits[c.id]} m={mOf(c.id)} track={track} />}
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

// The status picker of the Plan cards and the Track rows. Picking a dated status sets the date once.
const STATUS_OPTS = STATUSES.map((s) => ({ id: s.id, label: s.label, color: s.color, hollow: s.hollow }));
function StatusMenu({ id, ch, row, save }) {
  return (
    <Menu label={`Status for ${ch.name}`} value={row.status || 'not-started'} options={STATUS_OPTS}
      onChange={(v) => save(id, { status: v, posted: DATED.has(v) && !(row.posted || row.date) ? new Date().toISOString().slice(0, 10) : row.posted || row.date, date: undefined, url: v === 'posted' ? row.url ?? null : row.url })} />
  );
}

// What the channel agent wrote, read-only: title, first lines, preview image, and its folder.
function Draft({ app, id, d }) {
  if (!d) return <div className="draft muted">The agent writes the post. Click Do it for me.</div>;
  return (
    <div className="draft">
      {d.image && (/\.mp4(\?|$)/.test(d.image) ? <video className="draft-img" src={d.image} muted loop controls playsInline /> : <img className="draft-img" src={d.image} alt="" />)}
      <div className="draft-text">
        {d.title && <div className="draft-title">{d.title}</div>}
        {d.lines.map((l, i) => <div className="draft-line" key={i}>{l}</div>)}
        <button type="button" className="btn small" onClick={() => local.openFolder(app, id)} title={d.file || d.folder}>Open folder</button>
      </div>
    </div>
  );
}

// Under a Submitted status: when the kit last looked at the listing page, and a button to look now.
const shortDay = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
function Checked({ row }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  if (row.status !== 'submitted' || !row.url) return null;
  const run = async () => { setBusy(true); try { await local.statusCheck(); qc.invalidateQueries({ queryKey: ['plan'] }); } finally { setBusy(false); } };
  return (
    <span className="checked muted">
      {row.checked ? `Checked ${shortDay(row.checked)}` : 'Not checked yet'}
      <button type="button" className="link-btn" onClick={run} disabled={busy}>{busy ? 'Checking' : 'Check now'}</button>
    </span>
  );
}

// Done cards (submitted, posted, live) sort after open ones, so the next job is on top.
const DONE = new Set(['submitted', 'posted', 'live']);
// The researched slots (channels.json best_time: best, backup, third, in UTC), shown in the viewer's own time
// zone with how long until each one opens. Hover or focus the pill for all three and the reasons.
const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const RANKS = [['best', 'Best'], ['backup', '2nd'], ['third', '3rd']];
// Next window of one slot: the soonest {start, end} for any of its days whose end is still ahead of now.
function nextWindow(slot, now) {
  const m = /^(\d\d):(\d\d)-(\d\d):(\d\d)$/.exec(slot?.utc || '');
  if (!m) return null;
  const len = ((+m[3] * 60 + +m[4]) - (+m[1] * 60 + +m[2]) + 1440) % 1440 || 1440; // a window may cross midnight
  let out = null;
  for (const day of slot.days || []) {
    const wd = WD.indexOf(day);
    if (wd < 0) continue;
    for (let k = -1; k <= 7; k++) {
      const d = new Date(now); d.setUTCHours(+m[1], +m[2], 0, 0);
      d.setUTCDate(d.getUTCDate() + ((wd - d.getUTCDay() + 7) % 7) + 7 * k);
      const end = new Date(d.getTime() + len * 60000);
      if (end > now) { if (!out || d < out.start) out = { start: d, end }; break; }
    }
  }
  return out;
}
// How far a window is, in calendar days in the viewer's time zone: today/tomorrow green, 2-4 days blue, 5+ red.
const dayGap = (d, now) => Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86400000);
const nearness = (d, now) => { const g = dayGap(d, now); return g <= 1 ? 'near' : g <= 4 ? 'mid' : 'far'; };
const hm = (d) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const wday = (d) => d.toLocaleDateString([], { weekday: 'short' });
function until(w, now) {
  if (w.start <= now) return `open now, ${Math.ceil((w.end - now) / 60000)} min left`;
  const min = Math.round((w.start - now) / 60000);
  return min < 60 ? `in ${min} min` : min < 1440 ? `in ${Math.floor(min / 60)} h ${min % 60} min` : `in ${Math.floor(min / 1440)} d ${Math.floor((min % 1440) / 60)} h`;
}
function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60000); return () => clearInterval(t); }, []);
  return now;
}
export const slotsOf = (ch, now) => RANKS.map(([k, label]) => ({ label, slot: ch.best_time?.[k], w: nextWindow(ch.best_time?.[k], now) })).filter((x) => x.w);
// Approve the post text, then let an Orca job post it at the best time while the owner is away.
// The job posts only this exact text (the server keeps its sha256) and only if the row is not done yet.
function AutoPost({ app, id, ch, row, d }) {
  const qc = useQueryClient();
  const now = useNow();
  const [err, setErr] = useState('');
  const run = async (f) => { setErr(''); try { await f(); qc.invalidateQueries({ queryKey: ['plan'] }); } catch (x) { setErr(x.message); } };
  const s = row.schedule;
  const changed = !!(row.approved && d?.sha && d.sha !== row.approved.sha);
  const w = s && nextWindow(ch.best_time?.[s.rank || 'best'], now);
  return (
    <div className="autopost">
      {changed && <span className="agent-err">The post changed after approval. It will not go out until you approve it again.</span>}
      {!row.approved || changed
        ? <button type="button" className="btn small" onClick={() => run(() => local.approve(app, id, true, d.sha))} title="Freezes this post text. A scheduled post only goes out with exactly this text.">Approve post</button>
        : <span className="ap-ok">Approved <button type="button" className="link-btn" onClick={() => run(() => local.approve(app, id, false).then(() => s && local.schedule(app, id, false)))}>Undo</button></span>}
      {row.approved && !changed && !s && <button type="button" className="btn small" onClick={() => run(() => local.schedule(app, id, true, 'best'))} title="An Orca tab opens at that time and posts the approved text, then reports back.">Post at best time</button>}
      {s && <span className="ap-when">Posts by itself {w ? <><span className="bt-day" data-near={nearness(w.start, now)}>{wday(w.start)}</span> {hm(w.start)} · {until(w, now)}</> : 'at the next slot'} <button type="button" className="link-btn" onClick={() => run(() => local.schedule(app, id, false))}>Cancel</button></span>}
      {err && <span className="agent-err">{err}</span>}
    </div>
  );
}

function BestTime({ ch, row }) {
  const now = useNow();
  const slots = slotsOf(ch, now);
  if (!slots.length || DONE.has(row.status)) return null;
  const soon = slots.find((x) => x.w.start <= now) || slots[0]; // the best slot, unless a lower one is open right now
  const open = soon.w.start <= now;
  const bt = ch.best_time;
  return (
    <span className="besttime" tabIndex={0} data-open={open || undefined}>
      <span className="bt-when">{open ? `Good time now${soon.label === 'Best' ? '' : ` (${soon.label} best)`}` : <>{soon.label === 'Best' ? 'Best' : soon.label + ' best'}: <span className="bt-day" data-near={nearness(soon.w.start, now)}>{dayGap(soon.w.start, now) === 0 ? 'Today' : dayGap(soon.w.start, now) === 1 ? 'Tomorrow' : wday(soon.w.start)}</span> {hm(soon.w.start)}</>}</span>
      <span className="bt-in">{until(soon.w, now)}</span>
      <span className="bt-pop" role="tooltip">
        {slots.map(({ label, slot, w }) => (
          <span className="bt-row" key={label} data-on={w === soon.w || undefined}>
            <b>{label}</b>
            <span>{(slot.days || []).filter((d) => WD.includes(d)).map((d, i) => { const dw = nextWindow({ ...slot, days: [d] }, now); return <span key={d}>{i > 0 && ', '}<span className="bt-day" data-near={nearness(dw.start, now)}>{wday(dw.start)}</span></span>; })} {hm(w.start)}-{hm(w.end)}</span>
            <span className="muted">{until(w, now)}</span>
          </span>
        ))}
        {bt.why && <span className="bt-note">{bt.why}</span>}
        {bt.avoid && <span className="bt-note"><b>Avoid</b> {bt.avoid}</span>}
        {bt.rules && <span className="bt-note"><b>Rules</b> {bt.rules}</span>}
      </span>
    </span>
  );
}

const doneTone = (row) => (row.status === 'submitted' ? 'amber' : DONE.has(row.status) ? 'green' : undefined);

// One agent per channel, in its own terminal tab. It checks for an earlier post, makes the assets, shows a
// preview, guides the login, and reports the status back here. "Copy prompt" is the same start line for any agent.
const STARTED = new Set(['draft', 'previewed', 'signed-up']);
function AgentButtons({ app, id, row, submit }) {
  const [state, setState] = useState(''); // '', 'opening', 'opened', 'copied', or an error
  const flash = (s) => { setState(s); setTimeout(() => setState(''), 2500); };
  const launch = async () => {
    setState('opening');
    try { const r = await local.launchAgent(app, id); flash(r.opened ? 'opened' : 'No terminal opened. Use Copy prompt.'); } catch (x) { flash(x.message); }
  };
  const copy = async () => {
    try { const r = await local.launchAgent(app, id, true); await navigator.clipboard.writeText(r.start); flash('copied'); } catch (x) { flash(x.message); }
  };
  const err = state && !['opening', 'opened', 'copied'].includes(state);
  const done = DONE.has(row.status);
  // Done (submitted, posted, live): "Redo" stays in the menu so nobody posts twice by accident.
  const more = done ? [{ id: 'redo', label: 'Redo', desc: 'Starts the agent for this channel again' }] : [];
  // One row in the card header, lightest to heaviest: status text, "…", Submit page, then the main action.
  return (
    <>
      {state === 'opened' && done && <span className="muted">Tab opened</span>}
      {state === 'copied' && <span className="muted">Prompt copied</span>}
      {err && <span className="agent-err">{state}</span>}
      <Menu label="More actions" button="…" buttonClass="btn icon" options={[...more, { id: 'copy', label: 'Copy prompt', desc: 'The start line for your own coding agent (Claude Code, Codex, Cursor)' }]}
        onChange={(v) => (v === 'redo' ? launch() : copy())} />
      {submit}
      {done
        ? /^https:\/\//.test(row.url || '') && <a className="btn primary" href={row.url} target="_blank" rel="noreferrer">{row.status === 'posted' ? 'Open post' : 'Open listing'}</a>
        : <button type="button" className="btn primary" onClick={launch} disabled={state === 'opening'}
            title="Opens a new terminal tab with an agent for this channel. It checks for an earlier post, makes the assets, shows you a preview, guides you through the login, and reports back here.">
            <span className="swap"><span data-on={state !== 'opened' || undefined}>{STARTED.has(row.status) ? 'Continue' : 'Do it for me'}</span><span data-on={state === 'opened' || undefined}>Tab opened</span></span>
          </button>}
    </>
  );
}

// Plan order: open jobs first, by priority tier (P0 first), then by the soonest best-time window.
// Submitted rows wait for review below them, then posted and live ones.
const tierRank = (ch) => +(/^P(\d)$/.exec(ch.tier || '')?.[1] ?? 9);
const doneRank = (row) => (row.status === 'submitted' ? 0 : 1);

export function PlanStep({ app, plan }) {
  const { rows, focus, byId, channels } = useJoined(plan);
  const { data: checks = {} } = useChecks(app);
  const { data: drafts = {} } = useDrafts(app);
  const save = useSavePlan(app);
  const now = useNow();
  const focusOpts = focus.map((f) => ({ id: f.id, label: f.ch.name }));
  const soonest = (ch) => Math.min(...slotsOf(ch, now).map((x) => +x.w.start), Infinity);
  const todo = rows.filter((r) => !DONE.has(r.row.status)).sort((a, b) => tierRank(a.ch) - tierRank(b.ch) || soonest(a.ch) - soonest(b.ch));
  const done = rows.filter((r) => DONE.has(r.row.status)).sort((a, b) => doneRank(a.row) - doneRank(b.row) || tierRank(a.ch) - tierRank(b.ch));

  const card = ({ id, ch, row }) => {
    const follows = byId[row.follows] && plan.channels[row.follows]?.focus ? row.follows : focus[0]?.id;
    return (
      <div className="group card" key={id} data-done={doneTone(row)}>
        <div className="card-head">
          <span className="ch-name">{ch.name}</span>
          {ch.tier && <span className="tier" title={TIERS[ch.tier]}>{ch.tier}</span>}
          <StatusMenu id={id} ch={ch} row={row} save={save} />
          <Checked row={row} />
          <BestTime ch={ch} row={row} />
          <span className="grow" />
          {row.focus ? <span className="muted">Focus post</span> : focusOpts.length ? (
            <>
              <span className="muted">Follows</span>
              <Menu label="Follows which focus post" value={follows} options={focusOpts} onChange={(v) => save(id, { follows: v })} />
            </>
          ) : <span className="muted">No focus post yet</span>}
          <AgentButtons app={app} id={id} row={row} submit={<SubmitLink ch={ch} issues={checks[id]} />} />
        </div>
        <Draft app={app} id={id} d={drafts[id]} />
        {!DONE.has(row.status) && drafts[id] && <AutoPost app={app} id={id} ch={ch} row={row} d={drafts[id]} />}
        {!DONE.has(row.status) && <AccountBox ch={ch} />}
        <Issues items={checks[id]} />
      </div>
    );
  };

  return (
    <>
      <Section title="Next up" note="Highest priority first, then the soonest good time to post. Starred channels write the focus posts the others follow.">
        {!todo.length && channels.length > 0 && <div className="group"><div className="line muted">Nothing left to post. Tick more channels in step 1.</div></div>}
        {todo.map(card)}
      </Section>
      {done.length > 0 && <Section title="Submitted and posted" note="Waiting for review first, then the ones that are out.">{done.map(card)}</Section>}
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
                    <StatusMenu id={id} ch={ch} row={row} save={save} />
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
