#!/usr/bin/env node
// create-indiecrumb-marketing <folder>   makes a marketing folder
// create-indiecrumb-marketing start [dir] runs the local dashboard for that folder
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createKitServer } from '../server/server.js';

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
  const { server, token } = createKitServer({ root, dist });
  const port = await listen(server, PORT);
  // The only place the token is printed. The IndieCrumb key is never printed.
  console.log(`Marketing dashboard for ${path.basename(root)}:\n  http://127.0.0.1:${port}/?t=${token}\nKeep this running. Ctrl-C stops it.`);
  return server;
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const [cmd, arg] = process.argv.slice(2);
  try {
    if (cmd === 'start') await start(arg || '.');
    else if (cmd && !cmd.startsWith('-')) {
      const dir = create(cmd);
      console.log(`Made ${dir}\nNext: open that folder with your coding agent (Claude Code, Codex, Cursor) and say "start".`);
    } else console.log('Usage:\n  npm create indiecrumb-marketing <folder>\n  create-indiecrumb-marketing start [folder]');
  } catch (e) { console.error(e.message); process.exit(1); }
}
