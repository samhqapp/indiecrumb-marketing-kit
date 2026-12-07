// Key save (perms, gitignore) and the local guard (bind address, Host, Origin, token).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createKitServer } from '../server/server.js';
import { create } from '../bin/kit.js';

const KEY = 'ic_sk_' + 'ab12'.repeat(12);

async function boot() {
  const root = create(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ickit-')), 'deck'));
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'ickit-dist-'));
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html>app');
  const { server, token } = createKitServer({ root, dist, token: 'tok123' });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const { port, address } = server.address();
  const base = `http://127.0.0.1:${port}`;
  const cookie = `ickit_${port}=${token}`;
  const req = (p, { headers = {}, ...o } = {}) => fetch(base + p, { redirect: 'manual', ...o, headers: { cookie, ...headers } });
  return { root, server, base, port, address, cookie, req, done: () => { server.close(); fs.rmSync(path.dirname(root), { recursive: true }); fs.rmSync(dist, { recursive: true }); } };
}

test('scaffold writes AGENTS.md only, the channels, and ignores the key', () => {
  const root = create(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ickit-')), 'deck'));
  const names = fs.readdirSync(root).sort();
  assert.deepEqual(names, ['.gitignore', 'AGENTS.md', 'apps', 'channels', 'package.json', 'posts']);
  assert.match(fs.readFileSync(path.join(root, '.gitignore'), 'utf8'), /^\.indiecrumb\/$/m);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'channels', 'channels.json'), 'utf8')).length, 118);
  fs.rmSync(path.dirname(root), { recursive: true });
});

test('guard: loopback only, token, Host and Origin', async () => {
  const k = await boot();
  try {
    assert.equal(k.address, '127.0.0.1');
    assert.equal((await fetch(k.base + '/api/apps')).status, 401, 'no token');
    assert.equal((await fetch(k.base + '/?t=wrong', { redirect: 'manual' })).status, 401, 'wrong token');
    const ok = await fetch(k.base + '/?t=tok123', { redirect: 'manual' });
    assert.equal(ok.status, 302);
    assert.match(ok.headers.get('set-cookie'), new RegExp(`^ickit_${k.port}=tok123; HttpOnly; SameSite=Strict`));
    assert.equal((await k.req('/api/apps')).status, 200, 'with cookie');
    // fetch drops a custom Host header, so this one goes through node:http.
    const rebind = await new Promise((ok) => http.get({ host: '127.0.0.1', port: k.port, path: '/api/apps', headers: { host: `evil.example:${k.port}`, cookie: k.cookie } }, (r) => { r.resume(); ok(r.statusCode); }));
    assert.equal(rebind, 403, 'DNS rebinding Host');
    assert.equal((await k.req('/api/apps', { headers: { origin: 'https://evil.example' } })).status, 403, 'other site');
    const put = (origin) => k.req('/api/key', { method: 'PUT', headers: { 'content-type': 'application/json', ...(origin && { origin }) }, body: JSON.stringify({ key: KEY }) });
    assert.equal((await put('https://evil.example')).status, 403, 'cross-site write');
    assert.equal((await put(null)).status, 403, 'write without Origin');
    assert.equal(fs.existsSync(path.join(k.root, '.indiecrumb')), false);
  } finally { k.done(); }
});

test('key save: 0600 file, 0700 folder, gitignored, never sent back in full', async () => {
  const k = await boot();
  try {
    fs.writeFileSync(path.join(k.root, '.gitignore'), 'node_modules/\n'); // a user who removed the line
    const put = (key) => k.req('/api/key', { method: 'PUT', headers: { 'content-type': 'application/json', origin: k.base }, body: JSON.stringify({ key }) });
    assert.equal((await put('sk_live_nope')).status, 400);
    const r = await put(KEY);
    assert.equal(r.status, 200);
    const text = await r.text();
    assert.ok(!text.includes(KEY), 'reply holds only the hint');
    assert.equal(JSON.parse(text).key, 'ic_sk_…ab12');
    const file = path.join(k.root, '.indiecrumb', 'key');
    assert.equal(fs.readFileSync(file, 'utf8').trim(), KEY);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
    assert.match(fs.readFileSync(path.join(k.root, '.gitignore'), 'utf8'), /^\.indiecrumb\/$/m);
    const state = await (await k.req('/api/state')).text();
    assert.ok(!state.includes(KEY));
  } finally { k.done(); }
});
