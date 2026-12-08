// Turns a channel's rules (channels.json) into plain reminder lines, warnings, and asset fits.
import { parseNeeds } from '../../lib/accounts.js';

export const STATUSES = [
  { id: 'not-started', label: 'Not started', color: 'var(--gray)' },
  { id: 'draft', label: 'Draft', color: 'var(--orange)' },
  { id: 'previewed', label: 'Previewed', color: 'var(--blue)' },
  { id: 'signed-up', label: 'Signed up', color: 'var(--blue)', hollow: true },
  { id: 'submitted', label: 'Submitted', color: 'var(--orange)', hollow: true },
  { id: 'posted', label: 'Posted', color: 'var(--green)' },
  { id: 'live', label: 'Live', color: 'var(--green)' },
  { id: 'rejected', label: 'Rejected', color: 'var(--red)' },
  { id: 'skipped', label: 'Skipped', color: 'var(--gray)', hollow: true },
];
// Statuses that set the date when picked: the day it was sent or went live.
export const DATED = new Set(['submitted', 'posted', 'live']);
export const statusOf = (id) => STATUSES.find((s) => s.id === id) || STATUSES[0];
// Free directories first: permanent links, low risk. Then communities, launches, press.
export const TYPES = ['Directory', 'Reddit', 'Launch', 'Forum', 'Community', 'GitHub', 'Social', 'Publication', 'Blog', 'Newsletter', 'Design'];
export const typeRank = (t) => { const i = TYPES.indexOf(t); return i < 0 ? TYPES.length : i; };

const DAY = 86400000;
export const today = () => new Date(new Date().toISOString().slice(0, 10));
const daysSince = (iso) => Math.floor((today() - new Date(iso)) / DAY);
const fmt = (d) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function cadenceDays(c) {
  if (!c) return null;
  const s = String(c).toLowerCase();
  if (/once|one post per (app|launch)/.test(s)) return Infinity;
  const m = s.match(/(\d+)\s*(day|week|month)/);
  if (m) return +m[1] * { day: 1, week: 7, month: 30 }[m[2]];
  if (/daily/.test(s)) return 1;
  if (/weekly|a week/.test(s)) return 7;
  if (/monthly|a month/.test(s)) return 30;
  return null;
}

export function reminders(ch) {
  const out = [];
  const add = (t) => t && !out.includes(t) && out.push(t);
  const md = ch.media || {};
  if (ch.self_promo === 'megathread') add(`Self-promo only in the ${ch.self_promo_note || 'megathread'}`);
  else if (ch.self_promo === 'no' || ch.self_promo === 'none') add('No self-promo here; post only as a user');
  else if (ch.self_promo_note) add(ch.self_promo_note);
  if (ch.title_format) add(`Title: ${ch.title_format}`);
  if (ch.flair) add(`Flair: ${ch.flair}`);
  if (ch.links_allowed === false || ch.links_allowed === 'none') add('No links in the body; put the link in a comment');
  if (md.images === false) add('No images; text only');
  else if (md.max_images) add(md.max_images === 1 ? 'One image only' : `Up to ${md.max_images} images${md.gallery === false ? ', no gallery' : ''}`);
  if (md.sizes?.length) add(`Image size: ${[].concat(md.sizes).join(', ')}`);
  if (md.video === false && md.images !== false) add('No video');
  else if (md.video_max) add(`Video: ${md.video_max}`);
  if (ch.account_needs) add(`Account: ${ch.account_needs}`);
  if (ch.cadence) add(`Cadence: ${ch.cadence}`);
  if (ch.cost && !/^free$/i.test(ch.cost)) add(`Cost: ${ch.cost}`);
  for (const r of ch.rules || []) add(r);
  return out;
}

export function warnings(ch, row = {}) {
  const out = [];
  if (!ch.checked) out.push('Rules not checked yet. Check them before posting.');
  else {
    const age = daysSince(ch.checked);
    if (age > 30) out.push(`Rules checked ${age} days ago. Check them again before posting.`);
  }
  const days = cadenceDays(ch.cadence);
  if (row.status === 'posted' && days) {
    if (!row.posted) out.push('Posted, but the date is missing. Add it so the wait time works.');
    else if (days === Infinity) out.push('Already posted. This place takes one post per app.');
    else {
      const ago = daysSince(row.posted);
      if (ago < days) out.push(`Posted ${ago} days ago. Wait until ${fmt(new Date(+new Date(row.posted) + days * DAY))}.`);
    }
  }
  if (row.status === 'posted' && !row.url) out.push('Post link is missing.');
  return out;
}

export function nextAction(row, ch, focusName) {
  if (row.next) return row.next;
  switch (row.status) {
    case 'draft': return 'Read the draft';
    case 'previewed': return 'You click Post';
    case 'posted': return row.url ? 'Answer the comments' : 'Add the post link';
    case 'signed-up': return 'Submit the listing';
    case 'submitted': return 'Wait for the review';
    case 'live': return row.url ? 'Check the listing' : 'Add the listing link';
    case 'rejected': case 'skipped': return '';
    default: return row.focus ? 'Write the post' : focusName ? `Adapt the ${focusName} post` : 'Pick a focus post to follow';
  }
}

// media.sizes is free text in channels.json ("icon 280x280+ square; screenshot 1270x760"); take every WxH in it.
const sizesOf = (md) => [...[].concat(md.sizes || []).join(' ').matchAll(/(\d+)\s*[x×]\s*(\d+)/g)].map((m) => ({ w: +m[1], h: +m[2] }));

// For each target size of the channel: the closest image and what to do with it.
export function assetFits(ch, assets) {
  const md = ch.media || {};
  if (md.images === false) return [];
  const imgs = assets.filter((a) => a.kind === 'image' && a.size);
  if (!imgs.length) return [{ target: null, asset: null, action: 'none' }];
  const targets = sizesOf(md);
  if (!targets.length) return [{ target: null, asset: imgs[0], action: 'fits' }];
  return targets.map((t) => {
    const ratio = t.w / t.h;
    const score = (a) => Math.abs(Math.log((a.size.w / a.size.h) / ratio));
    const best = [...imgs].sort((a, b) => score(a) - score(b) || b.size.w * b.size.h - a.size.w * a.size.h)[0];
    const exact = best.size.w === t.w && best.size.h === t.h;
    const action = exact ? 'fits' : score(best) < 0.02 ? 'resize' : 'crop';
    return { target: `${t.w}x${t.h}`, asset: best, action };
  });
}

// The owner's priority tiers (channels.json "tier", optional). The kit's own channel list has none.
export const TIERS = { P0: 'Must post', P1: 'High priority', P2: 'Worth posting', P3: 'Nice to have', P4: 'Low priority', P5: 'Later' };

// Rules fit for one channel: does our app and post fit its rules?
// level: 'ok' (fits), 'warn' (fits with changes), 'block' (cannot post as it stands), 'unknown' (rules not checked).
// `account` is the saved "Your account" values for this channel ({karma, ageDays, emailVerified}), if any.
export function fit(ch, plan = {}, assets = [], account = {}) {
  if (!ch.checked) return { level: 'unknown', reasons: ['Rules not checked yet. Check them before posting.'] };
  const block = [];
  const warn = [];
  const promo = String(ch.self_promo || '').toLowerCase();
  if (/^(banned|no|none)$/.test(promo)) block.push('Self-promotion is banned here. Post only as a user, or pick another channel.');
  else if (/megathread/.test(promo)) warn.push(`Post only in the megathread${ch.self_promo_note ? `: ${ch.self_promo_note}` : '.'}`);
  else if (promo === 'limited') warn.push(ch.self_promo_note ? `Self-promo has conditions: ${ch.self_promo_note}` : 'Self-promo has conditions. Read them before posting.');
  else if (promo === 'unknown') warn.push('Self-promo rules are not clear. Read them before posting.');
  if (/^paid$/i.test(ch.cost || '')) block.push('Paid only. There is no free way to post here.');

  const needs = parseNeeds(ch.account_needs);
  if (needs.karma !== undefined) {
    if (account.karma == null || account.karma === '') warn.push(`Needs ${needs.karma}+ karma. Enter your karma in Plan to check it.`);
    else if (+account.karma < needs.karma) block.push(`Your account has ${account.karma} karma. It needs ${needs.karma}.`);
  }
  if (needs.ageDays !== undefined) {
    if (account.ageDays == null || account.ageDays === '') warn.push(`Needs an account ${needs.ageDays}+ days old. Enter its age in Plan to check it.`);
    else if (+account.ageDays < needs.ageDays) block.push(`Your account is ${account.ageDays} days old. It needs ${needs.ageDays}.`);
  }
  if (needs.emailVerified && account.emailVerified !== true) warn.push('Verify the email on your account.');
  // Plain needs such as "GitHub account" are not a change to the post; they stay in the details' rules list.

  const row = plan.channels?.[ch.id] || {};
  const post = row.post || plan.channels?.[row.follows]?.post || {};
  const links = ch.links_allowed;
  if (links === false || links === 'none' || /^comments? only$/i.test(links || '')) {
    warn.push(/https?:\/\//i.test(post.body || '') ? 'Remove the link from the post body. Put it in a comment.' : 'No links in the body. Put the link in a comment.');
  }
  if (ch.flair) warn.push(`Add the flair: ${ch.flair}`);
  if (ch.media?.images === false) warn.push('Text only. Leave the images out.');
  for (const f of assetFits(ch, assets)) {
    if (f.action === 'none') warn.push('No image in the asset folder yet.');
    else if (f.action !== 'fits') warn.push(`${f.action === 'crop' ? 'Crop' : 'Resize'} ${f.asset.name} to ${f.target}.`);
  }
  const age = daysSince(ch.checked);
  if (age > 30) warn.push(`Rules checked ${age} days ago. Check them again.`);

  if (block.length) return { level: 'block', reasons: [...block, ...warn] };
  if (warn.length) return { level: 'warn', reasons: warn };
  return { level: 'ok', reasons: ['Our app and post fit the rules as they stand.'] };
}

// ---------- AI match (apps/<app>/match.json, written by the user's coding agent) ----------
export const VERDICTS = [
  { id: 'great', label: 'Great', color: 'var(--green)' },
  { id: 'good', label: 'Good', color: 'var(--blue)' },
  { id: 'long-shot', label: 'Long shot', color: 'var(--orange)' },
  { id: 'skip', label: 'Skip', color: 'var(--gray)' },
];
export const verdictOf = (id) => VERDICTS.find((v) => v.id === id);

// A row the user has not worked on yet: no post, no link, no status past "not started".
export const untouched = (r) => !r || (!r.post && !r.url && !r.link && !r.posted && (!r.status || r.status === 'not-started'));

// "Pick for me": each pick ticks the channels the AI put in its set and unticks untouched channels the AI
// rated lower. "Clear my picks" unticks every untouched channel. Rows with a post, link, or status stay.
export const PICKS = [
  { id: 'best', label: 'Best matches only', desc: 'Only the places the AI says fit your app best.', keep: ['great'] },
  { id: 'good', label: 'Good matches', desc: 'The best places, plus good ones that are worth a post.', keep: ['great', 'good'] },
  { id: 'all', label: 'Try everything that could work', desc: 'Also the long shots. Leaves out only the skips.', keep: ['great', 'good', 'long-shot'] },
  { id: 'clear', label: 'Clear my picks', desc: 'Unticks every place you have not started. Keeps the rest.', clear: true },
];

export function pickPatches(pickId, channels, plan, match) {
  const p = PICKS.find((x) => x.id === pickId);
  const out = {};
  if (!p) return out;
  for (const c of channels) {
    const r = plan.channels?.[c.id];
    const v = match?.channels?.[c.id]?.verdict;
    if (p.clear) { if (r?.in && untouched(r)) out[c.id] = { in: false, focus: false }; continue; }
    if (!v) continue; // the AI said nothing about it: leave it as it is
    if (p.keep.includes(v)) { if (!r?.in) out[c.id] = { in: true, status: r?.status || 'not-started' }; }
    else if (r?.in && untouched(r)) out[c.id] = { in: false, focus: false };
  }
  return out;
}

// "+6 −3" for the menu.
export const pickCount = (patches) => {
  const vals = Object.values(patches);
  const add = vals.filter((x) => x.in).length;
  const drop = vals.length - add;
  return [add && `+${add}`, drop && `−${drop}`].filter(Boolean).join(' ') || '0';
};
