// Optional KeePassXC store for saved passwords through keepassxc-cli (open source, offline). The vault is
// INDIECRUMB_VAULT (one shared vault for all agent work is fine) or <folder>/.indiecrumb/vault.kdbx. The kit reads
// and writes only its own group, "IndieCrumb Marketing/<channel>/<login id>". Used only when the vault exists and
// keepassxc-cli is installed; otherwise passwords stay in accounts.json. A secret is read on demand and kept in memory
// only. Every password goes to keepassxc-cli on stdin, never in argv. The master password comes from
// KIT_KDBX_PASSWORD or a one-time dialog (~/.agents/bin/ask-input), lives in this process only, and is never logged.
// Passkeys stay in KeePassXC and its browser extension; the kit never touches them.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CLI = 'keepassxc-cli';
const GROUP = 'IndieCrumb Marketing';
export const kdbxFile = (root) => process.env.INDIECRUMB_VAULT || path.join(root, '.indiecrumb', 'vault.kdbx');
export const entryPath = (channel, acct) => `${GROUP}/${channel}/${acct}`;
export const hasCli = () => new Promise((ok) => execFile(CLI, ['--version'], (e) => ok(!e)));

let master = process.env.KIT_KDBX_PASSWORD || null;
async function masterPassword(root) {
  if (master) return master;
  const ask = path.join(os.homedir(), '.agents', 'bin', 'ask-input');
  if (!fs.existsSync(ask)) throw new Error('Set KIT_KDBX_PASSWORD to the KeePassXC master password, then start the kit again.');
  // ask-input --secret only saves to a file; read it once and delete it at once.
  const tmp = path.join(root, '.indiecrumb', `.kdbx-ask-${process.pid}`);
  await new Promise((ok, fail) => execFile(ask, ['--for', 'IndieCrumb marketing kit: open the KeePassXC vault to read or save a login', '--label', 'master password', '--secret', '--save', tmp, '--var', 'KIT_KDBX_PASSWORD', 'KeePassXC master password for the marketing kit'], (e, _out, err) => (e ? fail(new Error(`No master password given (ask-input exit ${e.code}${err ? `: ${err.trim()}` : ''}).`)) : ok())));
  try { master = fs.readFileSync(tmp, 'utf8').match(/^KIT_KDBX_PASSWORD='(.*)'$/m)?.[1] || null; } finally { fs.rmSync(tmp, { force: true }); }
  if (!master) throw new Error('No master password given.');
  return master;
}

// Runs keepassxc-cli with lines on stdin; resolves stdout, rejects with a short message (never the input).
const run = (args, lines) => new Promise((ok, fail) => {
  const p = spawn(CLI, args, { stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '', err = '';
  p.stdout.on('data', (d) => { out += d; });
  p.stderr.on('data', (d) => { err += d; }); // keepassxc-cli's own message, e.g. "Invalid credentials"; never holds stdin
  p.on('error', () => fail(new Error('keepassxc-cli did not start.')));
  p.on('close', (code) => (code === 0 ? ok(out) : fail(new Error(`keepassxc-cli ${args[0]} failed: ${err.trim().split('\n').pop() || 'no message'}`))));
  p.stdin.end(lines.join('\n') + '\n');
});

export async function create(root) {
  const pw = await masterPassword(root);
  await run(['db-create', '-q', '-p', kdbxFile(root)], [pw, pw]);
  fs.chmodSync(kdbxFile(root), 0o600);
}
export async function setPassword(root, entry, user, password) {
  const pw = await masterPassword(root);
  const db = kdbxFile(root);
  await run(['edit', '-q', '-p', db, entry], [pw, password]).catch(async () => {
    const parts = entry.split('/').slice(0, -1);
    for (let i = 1; i <= parts.length; i++) await run(['mkdir', '-q', db, parts.slice(0, i).join('/')], [pw]).catch(() => {}); // exists already
    await run(['add', '-q', '-u', user || '', '-p', db, entry], [pw, password]);
  });
}
export async function getPassword(root, entry) {
  return (await run(['show', '-q', '-s', '-a', 'Password', kdbxFile(root), entry], [await masterPassword(root)])).replace(/\n$/, '');
}
export async function removePassword(root, entry) {
  await run(['rm', '-q', kdbxFile(root), entry], [await masterPassword(root)]).catch(() => {});
}
