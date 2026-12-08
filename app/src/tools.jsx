// Kit tools: post checks, "Your account", logins, rules recheck, crop factory, gallery with preview.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { local, useAccounts, useAssets, useChannels, useCropPlans, useRecheckList, useVault } from './data.js';
import { Check, Dot, Field, Section, kb } from './ui.jsx';

// ---------- Post checker ----------
export function Issues({ items }) {
  if (!items) return null;
  if (!items.length) return <div className="issues ok"><Dot color="var(--green)" /><span>All checks pass for this channel.</span></div>;
  const sorted = [...items].sort((a, b) => (a.level === 'error' ? 0 : 1) - (b.level === 'error' ? 0 : 1));
  return (
    <ul className="issues">
      {sorted.map((i, k) => (
        <li key={k} data-level={i.level}>
          <span className="issue-kind"><Dot color={i.level === 'error' ? 'var(--red)' : 'var(--orange)'} />{i.level === 'error' ? 'Fix' : 'Check'}</span>
          <span>{i.msg}</span>
        </li>
      ))}
    </ul>
  );
}

// ---------- Your account ----------
const NEED_FIELDS = [
  { key: 'karma', unit: 'karma', label: 'Karma' },
  { key: 'ageDays', unit: 'days old', label: 'Account age in days' },
];

export function AccountBox({ ch }) {
  const { data } = useAccounts();
  const qc = useQueryClient();
  const a = data?.[ch.id];
  const [err, setErr] = useState('');
  if (!a) return null;
  const needs = a.needs || {};
  const fields = NEED_FIELDS.filter((f) => needs[f.key] != null);
  if (!fields.length && !needs.emailVerified) return null;
  const save = async (fields) => {
    setErr('');
    try { const r = await local.saveAccount(ch.id, { ...a.account, ...fields }); qc.setQueryData(['accounts'], (d) => ({ ...d, [ch.id]: r })); } catch (x) { setErr(x.message); }
  };
  return (
    <div className="acct">
      <div className="acct-row">
        <span className="acct-label">Your account</span>
        {fields.map((f) => (
          <label className="acct-f" key={f.key}>
            <Field type="number" min="0" inputMode="numeric" aria-label={f.label} value={a.account[f.key] ?? ''} placeholder="?" onSave={(v) => save({ [f.key]: v })} />
            <span className="muted">{f.unit}</span>
          </label>
        ))}
        {needs.emailVerified && (
          <label className="acct-f">
            <Check on={!!a.account.emailVerified} label="Email verified" onChange={(v) => save({ emailVerified: v })} />
            <span className="muted">Email verified</span>
          </label>
        )}
        <span className="grow" />
        <span className="status acct-state"><Dot color={a.ready ? 'var(--green)' : 'var(--red)'} />{a.ready ? 'Ready to post' : 'Not ready'}</span>
      </div>
      {!a.ready && a.missing?.length > 0 && <ul className="acct-missing">{a.missing.map((m) => <li key={m}>{m}</li>)}</ul>}
      {err && <div className="acct-missing err">{err}</div>}
    </div>
  );
}

// ---------- Logins: .indiecrumb/accounts.json, several per channel ----------
// The password never comes back in a list; Reveal asks for that one login's password and hides it again after 20 s.
function PasswordField({ ch, login, save }) {
  const [v, setV] = useState('');
  const [shown, setShown] = useState(false);
  useEffect(() => { if (!shown) return; const t = setTimeout(() => { setShown(false); setV(''); }, 20000); return () => clearTimeout(t); }, [shown]);
  const reveal = async () => {
    if (shown) { setShown(false); setV(''); return; }
    try { const r = await local.revealLogin(ch.id, login.id); setV(r.password); setShown(true); } catch {}
  };
  const commit = () => { if (v && !shown) { save({ password: v }); setV(''); } };
  return (
    <span className="pw">
      <input className="field" type={shown ? 'text' : 'password'} autoComplete="new-password" spellCheck={false} aria-label="Password"
        placeholder={login.has_password ? '••••••••••' : 'Password'} value={v} readOnly={shown}
        onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      {login.has_password && <button type="button" className="btn" onClick={reveal}>{shown ? 'Hide' : 'Reveal'}</button>}
    </span>
  );
}

function LoginRow({ ch, login, mainChannel, onErr }) {
  const qc = useQueryClient();
  const [sure, setSure] = useState(false);
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(false), 3000); return () => clearTimeout(t); }, [sure]);
  const refresh = () => qc.invalidateQueries({ queryKey: ['vault'] });
  const save = async (fields) => { onErr(''); try { await local.saveLogin(ch.id, login.id, fields); } catch (x) { onErr(x.message); } refresh(); };
  const del = async () => { if (!sure) return setSure(true); onErr(''); try { await local.deleteLogin(ch.id, login.id); } catch (x) { onErr(x.message); } refresh(); };
  const open = () => local.openLogin(ch.id, login.id).catch((x) => onErr(x.message));
  return (
    <div className="login">
      <div className="login-head">
        <Field className="field login-label" aria-label="Login name" value={login.label} placeholder="Login name" onSave={(v) => save({ label: v })} />
        {!mainChannel && (
          <label className="acct-f"><Check on={login.main} label="Main account" onChange={(v) => save({ main: v })} /><span className="muted">Main account</span></label>
        )}
        <label className="acct-f" title="The passkey stays in KeePassXC and its browser extension. The kit only notes that it is there."><Check on={login.passkey} label="Passkey in vault" onChange={(v) => save({ passkey: v })} /><span className="muted">Passkey in vault</span></label>
        <span className="grow" />
        {login.main && <button type="button" className="btn primary" onClick={open}>Open in your browser</button>}
        <button type="button" className={sure ? 'btn danger' : 'btn'} onClick={del}>{sure ? 'Delete this login' : 'Delete'}</button>
      </div>
      <div className="login-grid">
        <label><span>Login URL</span><Field value={login.login_url} placeholder={ch.url || 'https://'} onSave={(v) => save({ login_url: v })} /></label>
        <label><span>Username</span><Field value={login.user} placeholder="Email or username" autoComplete="off" onSave={(v) => save({ user: v })} /></label>
        <label><span>Password</span>{login.main ? <span className="muted pw-none">Never saved for a main account</span> : <PasswordField ch={ch} login={login} save={save} />}</label>
        <label><span>Notes</span><Field value={login.notes} placeholder="2FA, recovery hints" onSave={(v) => save({ notes: v })} /></label>
      </div>
    </div>
  );
}

export function LoginBox({ ch }) {
  const { data } = useVault();
  const qc = useQueryClient();
  const [err, setErr] = useState('');
  if (!data) return null;
  const logins = data.accounts?.[ch.id] || [];
  const mainChannel = data.main?.includes(ch.id);
  const add = async () => {
    setErr('');
    try { await local.addLogin(ch.id, { label: logins.length ? `Login ${logins.length + 1}` : undefined }); } catch (x) { setErr(x.message); }
    qc.invalidateQueries({ queryKey: ['vault'] });
  };
  const openChannel = () => local.openLogin(ch.id).catch((x) => setErr(x.message));
  return (
    <div className="logins">
      <div className="logins-head">
        <span className="acct-label">{logins.length > 1 ? 'Logins' : 'Login'}</span>
        <span className="muted">{logins.length ? 'Saved on this Mac only, in .indiecrumb/ (passwords in KeePassXC when set up)' : mainChannel ? '' : 'None saved yet'}</span>
        <span className="grow" />
        <button type="button" className="btn" onClick={add}>Add login</button>
      </div>
      {mainChannel && (
        <div className="login-main">
          <Dot color="var(--blue)" />
          <span><b>Main account.</b> <span className="muted">The agent never logs in here. It opens in your own browser and you act.</span></span>
          <span className="grow" />
          {!logins.length && <button type="button" className="btn primary" onClick={openChannel}>Open in your browser</button>}
        </div>
      )}
      {logins.map((l) => <LoginRow key={l.id} ch={ch} login={mainChannel ? { ...l, main: true } : l} mainChannel={mainChannel} onErr={setErr} />)}
      {err && <div className="acct-missing err">{err}</div>}
    </div>
  );
}

// ---------- Rules recheck ----------
const ago = (iso) => {
  if (!iso) return 'Never checked';
  const d = Math.floor((Date.now() - new Date(iso)) / 86400000);
  return `Checked ${d} days ago`;
};

export function RulesRecheck({ rows }) {
  const { data } = useRecheckList();
  const qc = useQueryClient();
  const [res, setRes] = useState({});
  const due = rows.filter((r) => data?.due?.includes(r.id) || res[r.id]);
  if (!due.length) return null;
  const step = async (id, call, busy) => {
    setRes((s) => ({ ...s, [id]: { ...s[id], busy } }));
    try {
      const r = await call();
      setRes((s) => ({ ...s, [id]: r }));
      qc.invalidateQueries({ queryKey: ['channels'] });
      qc.invalidateQueries({ queryKey: ['recheck'] });
    } catch (x) { setRes((s) => ({ ...s, [id]: { error: x.message } })); }
  };
  const run = (id) => step(id, () => local.recheck(id), 'check');
  const review = (id) => step(id, async () => { await local.reviewed(id, res[id].hash); return { reviewed: true }; }, 'review');
  return (
    <Section title="Rules to recheck" note="Checked more than 30 days ago, or never">
      <div className="group">
        {due.map(({ id, ch }) => {
          const r = res[id] || {};
          return (
            <div className="recheck" key={id}>
              <div className="row recheck-row">
                <span className="ch-name">{ch.name}</span>
                <span className="muted">{r.reviewed || (r.changed === false && !r.first) ? 'Checked today' : ago(ch.checked)}</span>
                <button type="button" className="btn" disabled={!!r.busy} onClick={() => run(id)}>{r.busy === 'check' ? 'Checking...' : 'Recheck'}</button>
              </div>
              {r.error && <p className="recheck-out"><span className="status"><Dot color="var(--red)" />Failed</span> {r.error}</p>}
              {r.changed === false && !r.first && <p className="recheck-out"><span className="status"><Dot color="var(--green)" />No change</span> The rules page is the same as last time, so the rules are marked as checked today.</p>}
              {r.reviewed && <p className="recheck-out"><span className="status"><Dot color="var(--green)" />Reviewed</span> This page is saved to compare next time, and the rules are marked as checked today.</p>}
              {(r.changed || r.first) && (
                <div className="recheck-out">
                  <p><span className="status"><Dot color="var(--orange)" />{r.first ? 'First check' : 'Changed'}</span> {r.first ? 'Ask your agent to read the rules and update this channel, then click Reviewed.' : 'The rules page changed. Ask your agent to read it and update this channel, then click Reviewed.'}</p>
                  {r.excerpt && <blockquote className="excerpt">{r.excerpt}</blockquote>}
                  <div className="recheck-actions"><button type="button" className="btn" disabled={!!r.busy} onClick={() => review(id)}>{r.busy === 'review' ? 'Saving...' : 'Reviewed'}</button></div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Section>
  );
}

// ---------- Crop factory ----------
const isCrop = (a) => a.name.startsWith('crops/');
const FIT = { cover: 'fills the frame, edges cut', contain: 'whole image, margins added' };

export function CropFactory({ app, rows }) {
  const { data: assets = [] } = useAssets(app);
  const { data: plans = {} } = useCropPlans(app);
  const qc = useQueryClient();
  const originals = assets.filter((a) => a.kind === 'image' && !isCrop(a));
  const [master, setMaster] = useState(null);
  const [off, setOff] = useState({});
  const [out, setOut] = useState(null);
  const [busy, setBusy] = useState(false);
  const area = (a) => (a.size ? a.size.w * a.size.h : 0);
  const pick = master && originals.some((a) => a.name === master) ? master : [...originals].sort((a, b) => area(b) - area(a))[0]?.name;
  const withPlan = rows.filter((r) => plans[r.id]?.length);
  const chosen = withPlan.filter((r) => !off[r.id]);
  const count = chosen.reduce((n, r) => n + plans[r.id].length, 0);
  const make = async () => {
    setBusy(true); setOut(null);
    try {
      const r = await local.makeCrops(app, { master: pick, channels: chosen.map((c) => c.id) });
      setOut({ ok: `Made ${r.files.length} files in apps/${app}/assets/crops/.` });
      qc.invalidateQueries({ queryKey: ['assets', app] });
    } catch (x) { setOut({ err: x.message }); }
    setBusy(false);
  };

  return (
    <>
      <Section title="Master image" note="The crops are cut from this file">
        {!originals.length && <div className="group"><div className="line muted">No images in apps/{app}/assets/ yet. Put a large screenshot there.</div></div>}
        <div className="thumbs">
          {originals.map((a) => (
            <button type="button" className="thumb" key={a.name} data-on={a.name === pick || undefined} aria-pressed={a.name === pick} onClick={() => setMaster(a.name)}>
              <div className="thumb-img"><img src={a.url} alt="" loading="lazy" /></div>
              <div className="thumb-cap">
                <span className="thumb-name" title={a.name}>{a.name}</span>
                <span className="thumb-meta">{a.size ? `${a.size.w}x${a.size.h}` : 'image'}<span className="sep">·</span>{kb(a.bytes)}</span>
              </div>
            </button>
          ))}
        </div>
      </Section>
      <Section title="Crops per channel" note="Sizes each ticked channel asks for">
        {!withPlan.length && <div className="group"><div className="line muted">None of the ticked channels asks for a set image size.</div></div>}
        {withPlan.length > 0 && (
          <div className="group">
            {withPlan.map(({ id, ch }) => (
              <div className="row crop-row" key={id} data-off={off[id] || undefined}>
                <Check on={!off[id]} label={`Make crops for ${ch.name}`} onChange={(v) => setOff((s) => ({ ...s, [id]: !v }))} />
                <span className="ch-name">{ch.name}</span>
                <span className="crop-list">
                  {plans[id].map((c) => <span key={c.name + c.w}><b>{c.name}</b> {c.w}x{c.h}, {FIT[c.fit] || c.fit}</span>)}
                </span>
              </div>
            ))}
            <div className="row crop-foot">
              <span className={out?.err ? 'err-text' : 'muted'}>
                {out?.err || out?.ok || `${count} files from ${pick || 'no image'}`}
                {out?.ok && <> <Link to="/app/$appId/$step" params={{ appId: app, step: 'gallery' }} className="inline-link">Open Gallery</Link></>}
              </span>
              <button type="button" className="btn primary" disabled={!pick || !count || busy} onClick={make}>{busy ? 'Making...' : 'Make crops'}</button>
            </div>
          </div>
        )}
      </Section>
    </>
  );
}

// ---------- Gallery ----------
export function GalleryStep({ app }) {
  const { data: assets, isLoading } = useAssets(app);
  const { data: channels = [] } = useChannels();
  const [open, setOpen] = useState(-1);
  const list = assets || [];
  const names = Object.fromEntries(channels.map((c) => [c.id, c.name]));
  const groups = [{ id: '', title: 'Originals', note: `apps/${app}/assets/`, items: list.filter((a) => !isCrop(a)) }];
  for (const a of list.filter(isCrop)) {
    const id = a.name.split('/')[1];
    let g = groups.find((x) => x.id === id);
    if (!g) groups.push((g = { id, title: names[id] || id, note: `crops/${id}/`, items: [] }));
    g.items.push(a);
  }
  const flat = groups.flatMap((g) => g.items);
  return (
    <>
      {!isLoading && !list.length && <div className="group"><div className="line muted">No files in apps/{app}/assets/ yet. Put screenshots and videos there.</div></div>}
      {groups.filter((g) => g.items.length).map((g) => (
        <Section key={g.id || 'orig'} title={g.title} note={`${g.items.length} ${g.items.length === 1 ? 'file' : 'files'} · ${g.note}`}>
          <div className="thumbs">
            {g.items.map((a) => (
              <button type="button" className="thumb" key={a.name} onClick={() => setOpen(flat.indexOf(a))}>
                <div className="thumb-img">{a.kind === 'image' ? <img src={a.url} alt="" loading="lazy" /> : <video src={a.url} muted preload="metadata" />}</div>
                <div className="thumb-cap">
                  <span className="thumb-name" title={a.name}>{a.name.split('/').pop()}</span>
                  <span className="thumb-meta">{a.size ? `${a.size.w}x${a.size.h}` : a.kind}<span className="sep">·</span>{kb(a.bytes)}</span>
                </div>
              </button>
            ))}
          </div>
        </Section>
      ))}
      {open >= 0 && flat[open] && <Preview items={flat} at={open} onMove={setOpen} onClose={() => setOpen(-1)} />}
    </>
  );
}

function Preview({ items, at, onMove, onClose }) {
  const a = items[at];
  const n = items.length;
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') onMove((at + 1) % n);
      else if (e.key === 'ArrowLeft') onMove((at - 1 + n) % n);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [at, n]);
  // Portal: the scroll area's fade mask would trap a fixed overlay inside it.
  return createPortal(
    <div className="preview" role="dialog" aria-modal="true" aria-label={a.name} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="preview-stage" onClick={(e) => e.target === e.currentTarget && onClose()}>
        {a.kind === 'image' ? <img src={a.url} alt={a.name} /> : <video src={a.url} controls autoPlay={false} />}
      </div>
      <div className="preview-bar">
        <button type="button" className="pv-btn" aria-label="Previous" onClick={() => onMove((at - 1 + n) % n)}><svg viewBox="0 0 16 16"><path d="M10 3.5L5.5 8l4.5 4.5" /></svg></button>
        <span className="pv-cap"><b>{a.name}</b><span className="muted">{a.size ? `${a.size.w}x${a.size.h}` : a.kind} · {kb(a.bytes)} · {at + 1} of {n}</span></span>
        <button type="button" className="pv-btn" aria-label="Next" onClick={() => onMove((at + 1) % n)}><svg viewBox="0 0 16 16"><path d="M6 3.5L10.5 8 6 12.5" /></svg></button>
        <button type="button" className="pv-btn" aria-label="Close" onClick={onClose}><svg viewBox="0 0 16 16"><path d="M4 4l8 8M12 4l-8 8" /></svg></button>
      </div>
    </div>,
    document.body,
  );
}
