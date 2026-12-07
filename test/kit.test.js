// Key save (perms, gitignore) and the local guard (bind address, Host, Origin, token).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createKitServer } from '../server/server.js';
import { create } from '../bin/kit.js';

const KEY = 'ic_uk_' + 'ab12'.repeat(12);

async function boot(icApi) {
  const root = create(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ickit-')), 'deck'));
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'ickit-dist-'));
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html>app');
  const { server, token } = createKitServer({ root, dist, token: 'tok123', icApi });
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
    assert.equal((await put('ic_sk_' + 'ab12'.repeat(12))).status, 400, 'a server key is not a personal key');
    const r = await put(KEY);
    assert.equal(r.status, 200);
    const text = await r.text();
    assert.ok(!text.includes(KEY), 'reply holds only the hint');
    assert.equal(JSON.parse(text).key, 'ic_uk_…ab12');
    const file = path.join(k.root, '.indiecrumb', 'key');
    assert.equal(fs.readFileSync(file, 'utf8').trim(), KEY);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
    assert.match(fs.readFileSync(path.join(k.root, '.gitignore'), 'utf8'), /^\.indiecrumb\/$/m);
    const state = await (await k.req('/api/state')).text();
    assert.ok(!state.includes(KEY));
  } finally { k.done(); }
});

test('app picker: the user key reads projects, the pick is saved apart from the key, counts send project', async () => {
  const seen = [];
  const ic = http.createServer((req, res) => {
    seen.push({ url: req.url, auth: req.headers.authorization });
    const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.headers.authorization !== `Bearer ${KEY}`) return json(401, { error: 'unauthorized' });
    if (req.url === '/ic/v1/me/projects') return json(200, { projects: [{ org: 'samhq', id: 7, name: 'deckapp', display: 'Deck App' }] });
    if (req.url === '/ic/v1/ref/counts?project=7&days=30') return json(200, { org: 'samhq', id: 7, app: 'deckapp', days: 30, refs: [{ app: 'deckapp', ref: 'hn', visitors: 3, buys: 1, paid: 0 }] });
    return json(404, { error: 'not found' });
  });
  await new Promise((ok) => ic.listen(0, '127.0.0.1', ok));
  const k = await boot(`http://127.0.0.1:${ic.address().port}`);
  try {
    const w = { 'content-type': 'application/json', origin: k.base };
    fs.mkdirSync(path.join(k.root, 'apps', 'deck'), { recursive: true });
    fs.writeFileSync(path.join(k.root, 'apps', 'deck', 'plan.json'), '{"app":"deck","channels":{}}\n');
    assert.equal((await (await k.req('/api/hosted/today/deck')).json()).reason, 'no-key');
    await k.req('/api/key', { method: 'PUT', headers: w, body: JSON.stringify({ key: KEY }) });
    const list = await (await k.req('/api/projects')).json();
    assert.equal(list.ready, true);
    assert.deepEqual(list.projects.map((p) => p.id), [7]);
    assert.deepEqual(list.apps.map((a) => a.id), ['deck']);
    assert.equal((await (await k.req('/api/hosted/today/deck')).json()).reason, 'no-project');
    const pick = (body) => k.req('/api/projects', { method: 'PUT', headers: w, body: JSON.stringify(body) });
    assert.equal((await pick({ app: 'nope', project: 7 })).status, 404);
    assert.equal((await pick({ app: 'deck', project: '7; rm' })).status, 400);
    assert.equal((await pick({ app: 'deck', project: 7 })).status, 200);
    const file = path.join(k.root, '.indiecrumb', 'projects.json');
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { deck: 7 });
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(fs.readFileSync(path.join(k.root, '.indiecrumb', 'key'), 'utf8').trim(), KEY, 'key file untouched');
    const today = await (await k.req('/api/hosted/today/deck')).json();
    assert.deepEqual(today, { ready: true, app: 'deckapp', refs: [{ app: 'deckapp', ref: 'hn', visitors: 3, buys: 1, paid: 0 }] });
    assert.ok(seen.every((s) => s.auth === `Bearer ${KEY}`));
    assert.equal((await pick({ app: 'deck', project: null })).status, 200);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {});
  } finally { k.done(); ic.close(); }
});

async function icMock() {
  const ic = http.createServer((req, res) => {
    const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.headers.authorization !== `Bearer ${KEY}`) return json(401, { error: 'unauthorized' });
    if (req.url === '/ic/v1/me/projects') return json(200, { projects: [{ org: 'samhq', id: 7, name: 'deckapp', display: 'Deck App' }, { org: 'samhq', id: 8, name: 'other', display: 'Other' }] });
    return json(404, { error: 'not found' });
  });
  await new Promise((ok) => ic.listen(0, '127.0.0.1', ok));
  const k = await boot(`http://127.0.0.1:${ic.address().port}`);
  const w = { 'content-type': 'application/json', origin: k.base };
  await k.req('/api/key', { method: 'PUT', headers: w, body: JSON.stringify({ key: KEY }) });
  const add = (body) => k.req('/api/apps', { method: 'POST', headers: w, body: JSON.stringify(body) });
  return { k, add, done: () => { k.done(); ic.close(); } };
}

test('project list marks which IndieCrumb apps are already local, never sends the key', async () => {
  const { k, done } = await icMock();
  try {
    fs.mkdirSync(path.join(k.root, 'apps', 'other'), { recursive: true });
    fs.writeFileSync(path.join(k.root, 'apps', 'other', 'plan.json'), '{"app":"other","channels":{}}\n');
    const text = await (await k.req('/api/projects')).text();
    assert.ok(!text.includes(KEY));
    assert.deepEqual(JSON.parse(text).projects.map((p) => [p.id, p.local]), [[7, null], [8, 'other']]);
  } finally { done(); }
});

test('add app: writes the starter plan and the pick, refuses an existing app, a bad name, a foreign project', async () => {
  const { k, add, done } = await icMock();
  try {
    const r = await add({ project: 7, app: 'deckapp' });
    assert.equal(r.status, 200);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(k.root, 'apps', 'deckapp', 'plan.json'), 'utf8')), { app: 'deckapp', channels: {}, name: 'Deck App' });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(k.root, '.indiecrumb', 'projects.json'), 'utf8')), { deckapp: 7 });
    assert.deepEqual((await (await k.req('/api/apps')).json()).map((a) => a.name), ['Deck App']);
    fs.writeFileSync(path.join(k.root, 'apps', 'deckapp', 'plan.json'), '{"app":"deckapp","channels":{"hn":{"in":true}}}\n');
    assert.equal((await add({ project: 7, app: 'deckapp' })).status, 409);
    assert.match(fs.readFileSync(path.join(k.root, 'apps', 'deckapp', 'plan.json'), 'utf8'), /"hn"/, 'existing plan untouched');
    assert.equal((await add({ project: 8, app: '../evil' })).status, 400);
    assert.equal((await add({ project: 8, app: 'Other App' })).status, 400);
    assert.equal(fs.existsSync(path.join(k.root, 'evil')), false);
    assert.equal((await add({ project: 99, app: 'nope' })).status, 404);
    assert.equal(fs.existsSync(path.join(k.root, 'apps', 'nope')), false);
  } finally { done(); }
});

test('rules fetch refuses a redirect to another host and cuts the body at 2 MB', async () => {
  const { channelFetch } = await import('../server/server.js');
  const ch = { url: 'https://example.com/', rules_url: 'https://example.com/rules' };
  const lookup = async () => [{ address: '93.184.215.14' }];
  const hop = (to) => async () => new Response(null, { status: 302, headers: { location: to } });
  await assert.rejects(channelFetch(ch, { lookup, fetchImpl: hop('https://evil.test/x') })(ch.rules_url), /Not this channel/);
  await assert.rejects(channelFetch(ch, { lookup, fetchImpl: hop('https://127.0.0.1/') })(ch.rules_url), /Not this channel/);
  await assert.rejects(channelFetch(ch, { lookup: async () => [{ address: '10.0.0.5' }], fetchImpl: hop('x') })(ch.rules_url), /Not this channel/);
  await assert.rejects(channelFetch(ch, { lookup, fetchImpl: hop('/again') })(ch.rules_url), /too many/);
  let sent = 0;
  const big = new ReadableStream({ pull(c) { sent += 65536; c.enqueue(new Uint8Array(65536).fill(97)); } });
  const text = await channelFetch(ch, { lookup, fetchImpl: async () => new Response(big) })(ch.rules_url);
  assert.equal(text.length, 2e6);
  assert.ok(sent < 2.2e6, 'stops reading soon after 2 MB');
  const declared = async () => new Response('x', { headers: { 'content-length': '3000000' } });
  await assert.rejects(channelFetch(ch, { lookup, fetchImpl: declared })(ch.rules_url), /larger than 2 MB/);
});
