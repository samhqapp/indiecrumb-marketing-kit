#!/usr/bin/env node
// create-indiecrumb-marketing <folder>   makes a marketing folder
// create-indiecrumb-marketing start [dir] runs the local dashboard for that folder
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createKitServer } from '../server/server.js';
import * as kp from '../lib/keepass.js';
import { startAutoCommit } from '../lib/autocommit.js';
import { execFileSync } from 'node:child_process';
import { dueReason, previewFiles, previewProblem, promptFile, readApproved, readText } from '../lib/schedule.js';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(fs.readFileSync(path.join(KIT, 'package.json'), 'utf8')).version;
const PORT = 5299;

export function create(target) {
  const dir = path.resolve(target);
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error(`${dir} is not empty. Pick a new folder name.`);
  const t = path.join(KIT, 'template');
  fs.mkdirSync(dir, { recursive: true });
  for (const d of ['apps', 'posts', 'channels']) fs.mkdirSync(path.join(dir, d), { recursive: true });
  fs.copyFileSync(path.join(t, 'AGENTS.md'), path.join(dir, 'AGENTS.md'));
  fs.copyFileSync(path.join(t, 'gitignore'), path.join(dir, '.gitignore')); // npm drops files named .gitignore from packages
  fs.copyFileSync(path.join(t, 'channels', 'channels.json'), path.join(dir, 'channels', 'channels.json'));
  // From a local checkout (not installed by npm), "npm start" runs this checkout; else the published package.
  const fromNpm = KIT.split(path.sep).includes('node_modules');
  const start = fromNpm ? `npx --yes create-indiecrumb-marketing@${VERSION} start .` : `node ${JSON.stringify(path.join(KIT, 'bin', 'kit.js'))} start .`;
  const pkg = { name: path.basename(dir).toLowerCase().replace(/[^a-z0-9-]/g, '-'), private: true, scripts: { start } };
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  return dir;
}

function listen(server, port) {
  return new Promise((ok, fail) => {
    server.once('error', (e) => (e.code === 'EADDRINUSE' && port ? listen(server, 0).then(ok, fail) : fail(e)));
    server.listen(port, '127.0.0.1', () => ok(server.address().port));
  });
}

export async function start(target) {
  const root = path.resolve(target);
  if (!fs.existsSync(path.join(root, 'AGENTS.md'))) throw new Error(`${root} is not a marketing folder (no AGENTS.md). Run create-indiecrumb-marketing <folder> first.`);
  const dist = path.join(KIT, 'dist');
  if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error(`The dashboard is not built. Run "npm install && npm run build" in ${KIT}.`);
  // One token per folder, kept across restarts, so the browser cookie from the first open keeps working
  // and the plain address is enough after that.
  const tf = path.join(root, '.indiecrumb', 'session');
  let token = fs.existsSync(tf) ? fs.readFileSync(tf, 'utf8').trim() : '';
  if (!/^[0-9a-f]{48}$/.test(token)) {
    token = (await import('node:crypto')).randomBytes(24).toString('hex');
    fs.mkdirSync(path.dirname(tf), { recursive: true, mode: 0o700 });
    fs.writeFileSync(tf, token + '\n', { mode: 0o600 });
  }
  const { server, checkSubmitted } = createKitServer({ root, dist, token });
  const port = await listen(server, PORT);
  // Submitted listings: check once now, then every 6 hours, whether the site shows them yet.
  const check = () => checkSubmitted().catch(() => {});
  setTimeout(check, 5000).unref();
  setInterval(check, 6 * 3600000).unref();
  // In a git folder, the plan and channel files are committed 60 s after the last change (local only, never pushed).
  startAutoCommit(root, { log: console.log });
  // The only place the token is printed. The IndieCrumb key is never printed.
  console.log(`Marketing dashboard for ${path.basename(root)}:\n  http://127.0.0.1:${port}\nFirst time in this browser, open this once:\n  http://127.0.0.1:${port}/?t=${token}\nKeep this running. Ctrl-C stops it.`);
  return server;
}

// A channel agent reports to the running dashboard: report <app> <channel> <status> [url] [next].
// It uses the report token that launch wrote for this one channel; it cannot touch other channels.
export async function report(root, [app, channel, status, url, next]) {
  if (!/^[a-z0-9-]+$/.test(`${app}`) || !/^[a-z0-9-]+$/.test(`${channel}`)) throw new Error('Usage: report <app> <channel> <status> [url] [next]');
  const s = JSON.parse(fs.readFileSync(path.join(root, 'apps', app, 'channels', channel, '.report.json'), 'utf8'));
  const body = JSON.stringify({ status, ...(url && { url }), ...(next && { next }) });
  const r = await fetch(`${s.url}/api/plan/${app}/${channel}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Origin: s.url, 'X-Report-Token': s.token }, body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `The dashboard answered ${r.status}. Is it running?`);
  return j;
}

const isMain =process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const [cmd, arg] = process.argv.slice(2);
  try {
    if (cmd === 'start') await start(arg || '.');
    else if (cmd === 'report') {
      // Agents often run from a subfolder (tmp/...); walk up to the folder that holds apps/.
      let root = process.cwd();
      while (!fs.existsSync(path.join(root, 'apps')) && path.dirname(root) !== root) root = path.dirname(root);
      console.log(JSON.stringify(await report(root, process.argv.slice(3))));
    }
    else if (cmd === 'due') {
      // Exit 0 only when the scheduled post for <app> <channel> may go out now (Orca precheck and agent step 1).
      const [app, ch] = process.argv.slice(3);
      if (!/^[a-z0-9-]+$/.test(`${app}`) || !/^[a-z0-9-]+$/.test(`${ch}`)) throw new Error('Usage: due <app> <channel>');
      let root = process.cwd();
      while (!fs.existsSync(path.join(root, 'apps')) && path.dirname(root) !== root) root = path.dirname(root);
      const plan = JSON.parse(readText(path.join(root, 'apps', app, 'plan.json')) || '{}');
      const why = dueReason(plan.channels?.[ch], readApproved(root, app, ch), readText(promptFile(root, app, ch)), previewProblem(previewFiles(`${root}/apps/${app}/channels/${ch}`)));
      console.log(why ? `not due: ${why}` : 'due: approved post, not posted yet');
      // A scheduled post that is blocked by a change would skip silently (no tab opens): tell the owner. Fixed text only.
      if (why && plan.channels?.[ch]?.schedule && /changed|preview|no post file/.test(why) && process.platform === 'darwin') {
        try { execFileSync('osascript', ['-e', `display notification "Scheduled post skipped: the post changed after approval. Approve it again on the dashboard." with title "${ch}"`], { timeout: 10000 }); } catch { /* no alert is not a reason to fail */ }
      }
      process.exit(why ? 1 : 0);
    }
    else if (cmd === 'keepass') {
      if (!(await kp.hasCli())) throw new Error('Install KeePassXC first (it brings keepassxc-cli).');
      if (fs.existsSync(kp.kdbxFile(path.resolve(arg || '.')))) console.log(`Already set up: ${kp.kdbxFile(path.resolve(arg || '.'))}`);
      else { await kp.create(path.resolve(arg || '.')); console.log(`Made ${kp.kdbxFile(path.resolve(arg || '.'))}. New passwords go there.`); }
    }
    else if (cmd && !cmd.startsWith('-') && cmd !== 'help') { // "help" printed usage before, not a new folder named help
      const dir = create(cmd);
      console.log(`Made ${dir}\nNext: open that folder with your coding agent (Claude Code, Codex, Cursor) and say "start".`);
    } else console.log('Usage:\n  npm create indiecrumb-marketing <folder>\n  create-indiecrumb-marketing start [folder]\n  create-indiecrumb-marketing report <app> <channel> <status> [url] [next]\n  create-indiecrumb-marketing keepass [folder]   (optional KeePassXC vault)');
  } catch (e) { console.error(e.message); process.exit(1); }
}
