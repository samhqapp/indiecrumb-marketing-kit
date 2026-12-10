// Scheduled posts: an approved draft is posted by an Orca automation at the channel's researched time.
// Orca's timer waits (no agent, no tokens); at the time it opens a Claude tab in the marketing folder.
// Safety: the post goes out only if the owner approved this exact text (sha256 of the draft file) and the
// row is not done yet. Both Orca's precheck and the agent itself run `kit due` to check that.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFile } from 'node:child_process';

export const DONE = new Set(['submitted', 'posted', 'live', 'rejected', 'skipped']);
const BYDAY = { Sunday: 'SU', Monday: 'MO', Tuesday: 'TU', Wednesday: 'WE', Thursday: 'TH', Friday: 'FR', Saturday: 'SA' };

// Where a channel's post text lives; the first that exists wins (same order the dashboard shows).
export const draftFiles = (app, id) => [`apps/${app}/channels/${id}/post.md`, `apps/${app}/channels/${id}/draft.md`, `posts/${app}/${id}.md`, `apps/${app}/posts/${id}.md`, `apps/${app}/posts/${id}.js`];
export const draftPath = (root, app, id) => draftFiles(app, id).find((f) => fs.existsSync(`${root}/${f}`)) || null;
// What an approval covers: the post text plus the preview image bytes, so a swapped image also blocks the post.
export function readApproved(root, app, id) {
  const f = draftPath(root, app, id);
  const text = f ? readText(`${root}/${f}`) : null;
  if (text == null) return null;
  const dir = `${root}/apps/${app}/channels/${id}`;
  const p = previewFiles(dir);
  if (previewProblem(p)) return null;
  return `${text}\n--preview--\n${p.length ? `${p[0]}:${fs.readFileSync(`${dir}/${p[0]}`).toString('base64')}` : ''}`;
}
// The card shows the one preview.(png|jpg|jpeg|webp|gif|mp4); approval covers exactly that file, so anything else blocks.
export const PREVIEW = /^preview\.(png|jpe?g|webp|gif|mp4)$/;
export const previewFiles = (dir) => { try { return fs.readdirSync(dir).filter((x) => /^preview\./i.test(x)).sort(); } catch { return []; } };
export const previewProblem = (files) => (files.length > 1 ? 'more than one preview file; keep one' : files.length && !PREVIEW.test(files[0]) ? `preview file ${files[0]} is not png, jpg, webp, gif or mp4` : '');
export const promptFile = (root, app, id) => `${root}/apps/${app}/channels/${id}/PROMPT.md`;

export const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');

// {days, utc: "HH:MM-HH:MM"} -> weekly RRULE at the window start (UTC) plus the window length in minutes,
// used as Orca's missed-run grace, so a Mac that wakes inside the window still posts.
export function slotRule(slot) {
  const m = /^(\d\d):(\d\d)-(\d\d):(\d\d)$/.exec(slot?.utc || '');
  const days = (slot?.days || []).map((d) => BYDAY[d]).filter(Boolean);
  if (!m || !days.length) return null;
  const len = ((+m[3] * 60 + +m[4]) - (+m[1] * 60 + +m[2]) + 1440) % 1440 || 1440;
  return { rrule: `FREQ=WEEKLY;BYDAY=${days.join(',')};BYHOUR=${+m[1]};BYMINUTE=${+m[2]}`, grace: len };
}

// Why a scheduled post must not run now, or '' when it may.
// promptText: the channel's PROMPT.md now; a scheduled row pins its sha, so an edited prompt blocks the post.
export function dueReason(row, draftText, promptText, previewIssue = '') {
  if (!row || !row.in) return 'channel is not in the plan';
  if (previewIssue) return previewIssue;
  if (DONE.has(row.status)) return `already ${row.status}`;
  if (!row.approved?.sha) return 'post is not approved';
  if (draftText == null) return 'no post file';
  if (sha(draftText) !== row.approved.sha) return 'post or preview changed after approval; approve it again';
  if (row.schedule?.prompt && (promptText == null || sha(promptText) !== row.schedule.prompt)) return 'PROMPT.md changed after scheduling; schedule it again';
  return '';
}

// Only ID-checked values ([a-z0-9-]) and server paths go in here: no free text from channels.json or drafts.
export function scheduledPrompt({ app, id, rel, file, kit }) {
  if (![app, id].every((v) => /^[a-z0-9-]+$/.test(v))) throw new Error('bad app or channel id');
  return `SCHEDULED POST for app ${app}, channel ${id}. Started by an Orca automation at the researched best time.

1. Run: node '${kit}' due ${app} ${id}
   If it exits non-zero, stop here and close this tab. It prints why.
2. Read ${rel}/PROMPT.md for the channel's rules, login and report command.
3. The owner approved the post in ${file} ahead of time. That approval is the explicit OK for this one post.
   Post exactly that title and body. Change nothing. Attach the one preview file in ${rel} (image or .mp4 video; upload a video as a video post) only if the rules allow media.
4. Before posting:
   \`\`\`javascript
   function beforePost(site) {
     const loginWall = site.signedOut || site.noSavedAccount || site.captcha || site.codeBySmsOrEmail;
     if (!loginWall && !site.ruleForbidsToday && !site.ourPostAlreadyThere && !site.looksDifferent) return post();
     report("draft", { next: "Scheduled post stopped: <why>" }); // never post
     run(\`osascript -e 'display notification "Scheduled post stopped. See the dashboard." with title "${id}"'\`); // fixed text
     if (loginWall) {
       egoLite.open(site.loginPage); task.handOff(); // keep the tab open
       run('open -a "/Applications/ego lite.app"'); // owner sees the login page at once
     }
   }
   \`\`\`
5. After it is posted, report status "posted" with the post URL. The dashboard removes this automation.
6. Close this tab: orca terminal close --terminal "$ORCA_TERMINAL_HANDLE"`;
}

const ORCA = ['orca', '/Applications/Orca.app/Contents/Resources/bin/orca'];
export async function orca(args) {
  let last;
  for (const bin of ORCA) {
    try {
      return await new Promise((ok, fail) => execFile(bin, args, { timeout: 30000, maxBuffer: 1e7 }, (e, out, err) => (e ? fail(Object.assign(e, { out: `${out}${err}` })) : ok(out))));
    } catch (e) { last = e; if (e.code !== 'ENOENT') break; }
  }
  throw new Error(`orca ${args[0]} ${args[1]} failed: ${(last?.out || last?.message || '').slice(0, 300)}`);
}

export async function createPostJob({ app, id, root, slot, prompt, kit }) {
  const r = slotRule(slot);
  if (!r) throw new Error('this channel has no usable best time');
  const out = await orca(['automations', 'create', '--name', `Post ${app}/${id}`, '--trigger', r.rrule, '--timezone', 'UTC',
    '--provider', 'claude', '--workspace', `path:${root}`, '--precheck', `node '${kit}' due ${app} ${id}`,
    '--missed-run-grace-minutes', String(r.grace), '--prompt', prompt, '--enabled', '--json']);
  const j = JSON.parse(out);
  const job = j.result?.automation || j.result;
  if (!j.ok || !job?.id) throw new Error(j.error?.message || 'orca did not return an automation id');
  return { id: job.id, rrule: r.rrule, next: job.nextRunAt || null };
}

export const removePostJob = (jobId) => orca(['automations', 'remove', '--id', jobId]).catch(() => {});

export const readText = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };
