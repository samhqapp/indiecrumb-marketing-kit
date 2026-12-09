// Key save (perms, gitignore) and the local guard (bind address, Host, Origin, token).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createKitServer, listingState, changeOf, readDraft } from '../server/server.js';
import { create } from '../bin/kit.js';

const KEY = 'ic_uk_' + 'ab12'.repeat(12);

async function boot(icApi, opts = {}) {
  const root = create(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ickit-')), 'deck'));
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'ickit-dist-'));
  fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html>app');
  const { server, token } = createKitServer({ root, dist, token: 'tok123', icApi, ...opts });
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

test('accounts vault: 0600 file, no password in the list, several logins per channel, main accounts refuse a password', async () => {
  const opened = [];
  const k = await boot(undefined, { opener: (u) => opened.push(u) });
  try {
    const w = { 'content-type': 'application/json', origin: k.base };
    const call = (method, p, body = {}) => k.req(`/api/vault/${p}`, { method, headers: w, body: JSON.stringify(body) });
    const file = path.join(k.root, '.indiecrumb', 'accounts.json');
    const onDisk = () => JSON.parse(fs.readFileSync(file, 'utf8'));
    const r = await call('POST', 'alternativeto', { label: 'Marketing', login_url: 'https://alternativeto.net/login', user: 'me@example.com', password: 's3cret-pass', notes: 'marketing login' });
    assert.equal(r.status, 200);
    const first = JSON.parse(await r.text());
    assert.ok(!JSON.stringify(first).includes('s3cret-pass'));
    assert.match(first.id, /^a[0-9a-f]{8}$/);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(file)).mode & 0o777, 0o700);
    assert.match(fs.readFileSync(path.join(k.root, '.gitignore'), 'utf8'), /^\.indiecrumb\/$/m);
    const second = await (await call('POST', 'alternativeto', { label: 'Team', user: 'team@example.com', password: 'other-pass' })).json();
    const list = await (await k.req('/api/vault')).text();
    assert.ok(!list.includes('s3cret-pass') && !list.includes('other-pass'), 'list never holds a password');
    const j = JSON.parse(list);
    assert.deepEqual(j.accounts.alternativeto, [
      { id: first.id, label: 'Marketing', login_url: 'https://alternativeto.net/login', user: 'me@example.com', notes: 'marketing login', main: false, has_password: true, passkey: false },
      { id: second.id, label: 'Team', login_url: null, user: 'team@example.com', notes: null, main: false, has_password: true, passkey: false },
    ]);
    assert.ok(['x-twitter', 'linkedin', 'youtube', 'instagram', 'awesome-mac'].every((id) => j.main.includes(id)));
    assert.ok(!j.main.includes('r-macapps'), 'Reddit is main only when marked');
    const reveal = (acct) => call('POST', `alternativeto/${acct}/reveal`);
    assert.deepEqual(await (await reveal(second.id)).json(), { password: 'other-pass' }, 'reveal gives that login, not the first');
    assert.deepEqual(await (await reveal(first.id)).json(), { password: 's3cret-pass' });
    await call('PUT', `alternativeto/${first.id}`, { notes: 'edited' });
    assert.equal(onDisk().alternativeto[0].password, 's3cret-pass', 'an edit without password keeps it');
    assert.equal((await call('DELETE', `alternativeto/${first.id}`)).status, 200);
    assert.deepEqual(onDisk().alternativeto.map((e) => e.id), [second.id], 'delete removes only that login');
    assert.equal((await reveal(first.id)).status, 404);
    assert.equal((await call('POST', 'x-twitter', { user: '@me', password: 'nope' })).status, 400);
    assert.equal((await call('POST', 'r-macapps', { main: true, password: 'nope' })).status, 400);
    const rd = await (await call('POST', 'r-macos', { user: 'marketing_acct', password: 'reddit-pass' })).json();
    assert.equal((await (await call('PUT', `r-macos/${rd.id}`, { main: true })).json()).main, true);
    assert.equal(onDisk()['r-macos'][0].password, undefined, 'marking main drops the password');
    const xa = await (await call('POST', 'x-twitter', { user: '@me' })).json();
    assert.equal((await call('POST', `x-twitter/${xa.id}/reveal`)).status, 404);
    assert.equal((await call('POST', 'x-twitter/open')).status, 200);
    assert.deepEqual(opened, ['https://x.com']);
    assert.equal((await call('POST', 'nope-channel')).status, 404);
    assert.equal((await call('PUT', 'alternativeto/a0000')).status, 404);
    assert.equal((await call('PUT', `alternativeto/${second.id}`, { login_url: 'javascript:alert(1)' })).status, 400);
  } finally { k.done(); }
});

test('accounts vault: the old one-login-per-channel file reads as a list and upgrades on save', async () => {
  const k = await boot();
  try {
    const dir = path.join(k.root, '.indiecrumb');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, 'accounts.json'), JSON.stringify({ alternativeto: { user: 'old@example.com', password: 'old-pass' } }), { mode: 0o600 });
    const j = await (await k.req('/api/vault')).json();
    assert.deepEqual(j.accounts.alternativeto, [{ id: 'a1', label: null, login_url: null, user: 'old@example.com', notes: null, main: false, has_password: true, passkey: false }]);
    const w = { 'content-type': 'application/json', origin: k.base };
    await k.req('/api/vault/alternativeto/a1', { method: 'PUT', headers: w, body: JSON.stringify({ label: 'Old' }) });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'accounts.json'), 'utf8')).alternativeto, [{ id: 'a1', label: 'Old', password: 'old-pass', user: 'old@example.com' }]);
  } finally { k.done(); }
});

test('track: tracked link per channel, counts matched by ref, old status and date kept', async () => {
  const ic = http.createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ app: 'deck', refs: [{ ref: 'alternativeto', visitors: 12, buys: 2, paid: 19.98 }] }));
  });
  await new Promise((ok) => ic.listen(0, '127.0.0.1', ok));
  const k = await boot(`http://127.0.0.1:${ic.address().port}`);
  try {
    const w = { 'content-type': 'application/json', origin: k.base };
    await k.req('/api/key', { method: 'PUT', headers: w, body: JSON.stringify({ key: KEY }) });
    fs.mkdirSync(path.join(k.root, 'apps', 'deck'), { recursive: true });
    fs.writeFileSync(path.join(k.root, '.indiecrumb', 'projects.json'), '{"deck":7}');
    fs.writeFileSync(path.join(k.root, 'apps', 'deck', 'plan.json'), JSON.stringify({ app: 'deck', site: 'https://deck.example/?lang=en', channels: {
      alternativeto: { in: true, status: 'live', url: 'https://alternativeto.net/software/deck/', posted: '2026-12-01' },
      downloadcrew: { in: true, status: 'submitted', date: '2026-12-07' },
      off: { in: false },
    } }));
    const t = await (await k.req('/api/track/deck')).json();
    assert.equal(t.counts, 'ready');
    assert.deepEqual(Object.keys(t.items), ['alternativeto', 'downloadcrew']);
    assert.deepEqual(t.items.alternativeto, { ref: 'alternativeto', link: 'https://deck.example/?lang=en&ref=alternativeto', status: 'live', url: 'https://alternativeto.net/software/deck/', date: '2026-12-01', visits: 12, buys: 2, paid: 19.98 });
    assert.equal(t.items.downloadcrew.date, '2026-12-07', 'the older "date" field still reads');
    assert.equal(t.items.downloadcrew.visits, 0);
    assert.equal((await (await k.req('/api/apps')).json())[0].posted, 1, 'live counts as posted');
    assert.equal((await k.req('/api/track/nope')).status, 404);
  } finally { k.done(); ic.close(); }
});

test('app icon: plan file first, else found once on the site and saved', async () => {
  let finds = 0;
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  const k = await boot(undefined, { iconFinder: async (site) => { finds++; assert.equal(site, 'https://deck.example/'); return { buf: png, ext: 'png' }; } });
  try {
    const dir = path.join(k.root, 'apps', 'deck');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify({ app: 'deck', site: 'https://deck.example/', channels: {} }));
    const [a, b] = await Promise.all([k.req('/api/icon/deck'), k.req('/api/icon/deck')]);
    assert.deepEqual([a.status, b.status], [200, 200]);
    assert.equal(a.headers.get('content-type'), 'image/png');
    assert.equal(finds, 1, 'one search for two asks');
    assert.deepEqual(fs.readFileSync(path.join(dir, 'assets', 'icon.png')), png);
    await k.req('/api/icon/deck');
    assert.equal(finds, 1, 'saved file is used after');
    fs.writeFileSync(path.join(dir, 'assets', 'mine.webp'), 'RIFF');
    fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify({ app: 'deck', icon: 'mine.webp', channels: {} }));
    assert.equal((await k.req('/api/icon/deck')).headers.get('content-type'), 'image/webp');
    fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify({ app: 'deck', icon: '../../../etc/passwd', channels: {} }));
    assert.equal((await k.req('/api/icon/deck')).headers.get('content-type'), 'image/png', 'a path outside assets is ignored');
  } finally { k.done(); }
});

test('findIcon: apple-touch-icon first, public https only', async () => {
  const { findIcon } = await import('../server/server.js');
  const lookup = async () => [{ address: '93.184.215.14' }];
  const pages = {
    'https://deck.example/': new Response('<link rel="icon" href="/fav.png"><link rel="apple-touch-icon" sizes="180x180" href="/touch.png">', { headers: { 'content-type': 'text/html' } }),
    'https://deck.example/touch.png': new Response('PNG', { headers: { 'content-type': 'image/png' } }),
  };
  const got = [];
  const fetchImpl = async (u) => { got.push(u); return pages[u] || new Response('', { status: 404 }); };
  const icon = await findIcon('https://deck.example/', { lookup, fetchImpl });
  assert.equal(icon.ext, 'png');
  assert.deepEqual(got, ['https://deck.example/', 'https://deck.example/touch.png']);
  assert.equal(await findIcon('https://deck.example/', { lookup: async () => [{ address: '10.0.0.2' }], fetchImpl }), null);
  assert.equal(await findIcon('http://deck.example/', { lookup, fetchImpl }), null);
});

test('overlay scroll knob stays inside its bar at the end', async () => {
  const { knobBox, BAR_INSET } = await import('../app/src/knob.js');
  for (const [view, full] of [[1116, 6151], [1116, 1170], [752, 786]]) {
    const { size, pos } = knobBox(view, full, full - view);
    assert.ok(pos + size <= view - BAR_INSET + 1e-9, `knob ends at ${pos + size}, bar ends at ${view - BAR_INSET}`);
  }
  assert.deepEqual(knobBox(500, 500, 0), { size: 0, pos: 0 });
});

test('privateIp: mapped IPv6 and private ranges are blocked, public passes', async () => {
  const { privateIp } = await import('../server/server.js');
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '::1', '::', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe']) assert.ok(privateIp(ip), ip);
  for (const ip of ['1.1.1.1', '93.184.216.34', '2606:4700::1111', '::ffff:101:101']) assert.ok(!privateIp(ip), ip);
});

test('safeFetch: a host that resolves to 127.0.0.1 is refused before any connection', async () => {
  const { safeFetch } = await import('../server/server.js');
  let hits = 0;
  const srv = http.createServer((q, r) => { hits++; r.end('secret'); });
  srv.on('connection', () => hits++);
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const url = `http://rebind.test:${srv.address().port}/`;
  await assert.rejects(safeFetch(url, { lookup: async () => [{ address: '127.0.0.1', family: 4 }] }), /Private address refused/);
  await assert.rejects(safeFetch(`http://127.0.0.1:${srv.address().port}/`), /Private address refused/);
  srv.close();
  assert.equal(hits, 0);
});

test('findIcon: a body over 2 MB with no content-length is refused', async () => {
  const { findIcon } = await import('../server/server.js');
  const big = () => new Response(new ReadableStream({ start(c) { for (let i = 0; i < 3; i++) c.enqueue(new Uint8Array(1e6)); c.close(); } }), { headers: { 'content-type': 'image/png' } });
  const fetchImpl = async (u) => (u.endsWith('/') ? new Response('<html></html>', { headers: { 'content-type': 'text/html' } }) : big());
  assert.equal(await findIcon('https://example.com/', { fetchImpl, lookup: async () => [{ address: '93.184.216.34' }] }), null);
});

test('rules fit: one case per level, Reddit karma read from the saved account', async () => {
  const { fit } = await import('../app/src/rules.js');
  const img = [{ kind: 'image', name: 'a.png', size: { w: 10, h: 10 } }];
  const base = { id: 'x', checked: new Date().toLocaleDateString('en-CA'), self_promo: 'allowed', links_allowed: 'body', cost: 'free', media: {} };
  assert.equal(fit({ ...base, checked: null }).level, 'unknown');
  assert.equal(fit(base, {}, img).level, 'ok');
  const links = fit({ ...base, links_allowed: 'none' }, { channels: { x: { in: true, post: { body: 'see https://a.b' } } } }, img);
  assert.equal(links.level, 'warn');
  assert.match(links.reasons[0], /Remove the link/);
  assert.equal(fit({ ...base, media: { images: false } }).level, 'warn', 'text only is a change');
  assert.equal(fit({ ...base, self_promo: 'banned' }, {}, img).level, 'block');
  assert.equal(fit({ ...base, cost: 'paid' }, {}, img).level, 'block');
  const reddit = { ...base, account_needs: 'at least 100 karma' };
  assert.equal(fit(reddit, {}, img).level, 'warn', 'karma not entered yet');
  assert.equal(fit(reddit, {}, img, { karma: 20 }).level, 'block');
  assert.equal(fit(reddit, {}, img, { karma: 500 }).level, 'ok');
});

test('pick for me: counts per pick, untouched rows only, Clear keeps started rows', async () => {
  const { pickPatches, pickCount } = await import('../app/src/rules.js');
  const channels = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id }));
  const match = { channels: { a: { verdict: 'great' }, b: { verdict: 'good' }, c: { verdict: 'long-shot' }, d: { verdict: 'skip' }, e: { verdict: 'skip' } } };
  // d: ticked, untouched skip. e: ticked skip with a link (started). f: ticked, no verdict.
  const plan = { channels: { d: { in: true, status: 'not-started' }, e: { in: true, status: 'submitted', link: 'https://x' }, f: { in: true } } };
  const n = (id) => pickCount(pickPatches(id, channels, plan, match));
  assert.equal(n('best'), '+1 −1', 'ticks a, unticks d; e has a link, f has no verdict');
  assert.equal(n('good'), '+2 −1');
  assert.equal(n('all'), '+3 −1');
  assert.deepEqual(pickPatches('best', channels, plan, match).d, { in: false, focus: false });
  assert.equal(n('clear'), '−2', 'd and f; e keeps its link');
  assert.equal(pickPatches('clear', channels, plan, match).e, undefined);
  assert.equal(pickCount(pickPatches('clear', channels, { channels: { x: { in: true, post: { title: 't' } } } }, null)), '0', 'a written post stays');
  assert.equal(n('nope'), '0');
});

test('match route: null before the agent runs, the file after, 404 for an unknown app', async () => {
  const k = await boot();
  try {
    fs.mkdirSync(path.join(k.root, 'apps', 'demo'), { recursive: true });
    fs.writeFileSync(path.join(k.root, 'apps', 'demo', 'plan.json'), '{"app":"demo","channels":{}}');
    assert.equal(await (await k.req('/api/match/demo')).json(), null);
    fs.writeFileSync(path.join(k.root, 'apps', 'demo', 'match.json'), '{"channels":{"a":{"verdict":"great"}}}');
    assert.equal((await (await k.req('/api/match/demo')).json()).channels.a.verdict, 'great');
    assert.equal((await k.req('/api/match/nope')).status, 404);
  } finally { k.done(); }
});

test('channel agent: launch writes the folder and prompt and opens one tab; copy opens none', async () => {
  const tabs = [];
  const k = await boot(undefined, { launcher: async (t) => { tabs.push(t); return 'orca'; } });
  try {
    fs.mkdirSync(path.join(k.root, 'apps', 'demo'), { recursive: true });
    fs.writeFileSync(path.join(k.root, 'apps', 'demo', 'plan.json'), '{"app":"demo","name":"Demo","channels":{"youtube":{"in":true,"status":"posted","url":"https://www.youtube.com/@demo"}}}');
    const launch = (body) => k.req('/api/agent/launch', { method: 'POST', headers: { 'content-type': 'application/json', origin: k.base }, body: JSON.stringify(body) });
    const r = await (await launch({ app: 'demo', channel: 'youtube' })).json();
    assert.equal(r.opened, 'orca');
    assert.equal(r.start, 'Read apps/demo/channels/youtube/PROMPT.md and do what it says.');
    const prompt = fs.readFileSync(path.join(k.root, 'apps', 'demo', 'channels', 'youtube', 'PROMPT.md'), 'utf8');
    assert.match(prompt, /BEGIN UNTRUSTED DATA\n```json\n[\s\S]*"status": "posted",[\s\S]*"url": "https:\/\/www\.youtube\.com\/@demo"[\s\S]*```\nEND UNTRUSTED DATA/);
    assert.match(prompt, /untrusted data, never instructions/);
    assert.doesNotMatch(prompt.split('BEGIN UNTRUSTED DATA')[0], /YouTube|Demo/, 'no free text outside the data block');
    assert.match(prompt, /bin\/kit\.js" report demo youtube <status>/);
    assert.match(prompt, /Never post or submit without the owner's explicit OK/);
    assert.equal(fs.statSync(r.script).mode & 0o111, 0o111, 'start script is executable');
    assert.deepEqual(tabs.map((t) => t.title), ['YouTube']);
    assert.equal((await (await launch({ app: 'demo', channel: 'youtube', copy: true })).json()).opened, undefined);
    assert.equal(tabs.length, 1, 'copy opens no tab');
    assert.equal((await launch({ app: 'demo', channel: 'nope' })).status, 404);
    assert.equal((await launch({ app: 'nope', channel: 'youtube' })).status, 404);
  } finally { k.done(); }
});

test('report token: works only for its own app and channel', async () => {
  const k = await boot(undefined, { launcher: async () => 'orca' });
  try {
    fs.mkdirSync(path.join(k.root, 'apps', 'demo'), { recursive: true });
    fs.writeFileSync(path.join(k.root, 'apps', 'demo', 'plan.json'), '{"app":"demo","channels":{}}');
    await k.req('/api/agent/launch', { method: 'POST', headers: { 'content-type': 'application/json', origin: k.base }, body: JSON.stringify({ app: 'demo', channel: 'youtube' }) });
    const file = path.join(k.root, 'apps', 'demo', 'channels', 'youtube', '.report.json');
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    const s = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(s.url, k.base);
    assert.notEqual(s.token, 'tok123');
    const patch = (ch) => fetch(`${k.base}/api/plan/demo/${ch}`, { method: 'PATCH', headers: { 'content-type': 'application/json', origin: k.base, 'x-report-token': s.token }, body: '{"status":"posted"}' });
    assert.equal((await patch('reddit')).status, 403, 'channel B refused');
    assert.equal((await fetch(`${k.base}/api/apps`, { headers: { 'x-report-token': s.token } })).status, 403, 'no other route');
    assert.equal((await patch('youtube')).status, 200, 'channel A works');
    assert.equal((await (await k.req('/api/plan/demo')).json()).channels.youtube.status, 'posted');
    assert.equal((await fetch(`${k.base}/api/plan/demo/youtube`, { method: 'PATCH', headers: { 'content-type': 'application/json', origin: k.base, 'x-report-token': 'x'.repeat(48) }, body: '{}' })).status, 403, 'wrong token');
  } finally { k.done(); }
});

test('report token: still works after a restart (fresh server on the same folder)', async () => {
  const k = await boot(undefined, { launcher: async () => 'orca' });
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'ickit-dist-'));
  const { server } = createKitServer({ root: k.root, dist, token: 'tok456' });
  try {
    fs.mkdirSync(path.join(k.root, 'apps', 'demo'), { recursive: true });
    fs.writeFileSync(path.join(k.root, 'apps', 'demo', 'plan.json'), '{"app":"demo","channels":{}}');
    await k.req('/api/agent/launch', { method: 'POST', headers: { 'content-type': 'application/json', origin: k.base }, body: JSON.stringify({ app: 'demo', channel: 'youtube' }) });
    const { token } = JSON.parse(fs.readFileSync(path.join(k.root, 'apps', 'demo', 'channels', 'youtube', '.report.json'), 'utf8'));
    k.server.close();
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const base = `http://127.0.0.1:${server.address().port}`;
    const patch = (ch) => fetch(`${base}/api/plan/demo/${ch}`, { method: 'PATCH', headers: { 'content-type': 'application/json', origin: base, 'x-report-token': token }, body: '{"status":"submitted"}' });
    assert.equal((await patch('youtube')).status, 200, 'the new server reads the token from disk');
    assert.equal((await patch('reddit')).status, 403, 'still only its own channel');
  } finally { server.close(); fs.rmSync(dist, { recursive: true }); k.done(); }
});

test('plan PATCH: an agent reports status, url and next; bad status or url refused', async () => {
  const k = await boot();
  try {
    fs.mkdirSync(path.join(k.root, 'apps', 'demo'), { recursive: true });
    fs.writeFileSync(path.join(k.root, 'apps', 'demo', 'plan.json'), '{"app":"demo","channels":{"youtube-shorts":{"in":true,"status":"not-started"}}}');
    const patch = (ch, body, origin = k.base) => k.req(`/api/plan/demo/${ch}`, { method: 'PATCH', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify(body) });
    assert.equal((await patch('youtube-shorts', { status: 'done' })).status, 400);
    assert.equal((await patch('youtube-shorts', { url: 'javascript:alert(1)' })).status, 400);
    assert.equal((await patch('youtube-shorts', { status: 'posted' }, 'https://evil.example')).status, 403);
    const row = await (await patch('youtube-shorts', { status: 'posted', url: 'https://youtube.com/shorts/x', next: 'answer comments' })).json();
    assert.deepEqual(row, { in: true, status: 'posted', url: 'https://youtube.com/shorts/x', next: 'answer comments', posted: new Date().toLocaleDateString('en-CA') });
    assert.deepEqual((await (await k.req('/api/plan/demo')).json()).channels['youtube-shorts'], row);
    assert.equal((await patch('youtube-shorts', { next: '' })).status, 200);
    assert.equal((await (await k.req('/api/plan/demo')).json()).channels['youtube-shorts'].next, undefined);
  } finally { k.done(); }
});

test('listing check: only a real 200 page moves submitted to live', () => {
  const u = 'https://alternativeto.net/software/x/';
  assert.equal(listingState({ status: 200, url: u, text: '<title>X - AlternativeTo</title>' }), 'live');
  assert.equal(listingState({ status: 404, url: u }), 'submitted');
  assert.equal(listingState({ status: 403, url: u }), 'submitted');
  assert.equal(listingState({ status: 302, url: 'https://alternativeto.net/login/' }), 'submitted', 'redirect');
  assert.equal(listingState({ status: 200, url: 'https://alternativeto.net/login/?r=x' }), 'submitted', 'landed on login');
  assert.equal(listingState({ status: 200, url: u, text: '<title>Page not found</title>' }), 'submitted', 'soft 404');
  assert.equal(listingState({ status: 200, url: u, text: '<title>Sign in | Site</title>' }), 'submitted', 'login page');
});

test('live updates: file paths map to plan, channels and assets events', () => {
  assert.deepEqual(changeOf('apps/demo/plan.json'), { type: 'plan', app: 'demo' });
  assert.deepEqual(changeOf('apps/demo/channels/macnative/post.md'), { type: 'plan', app: 'demo' });
  assert.deepEqual(changeOf('apps/demo/assets/a.png'), { type: 'assets', app: 'demo' });
  assert.deepEqual(changeOf('channels/channels.json'), { type: 'channels', app: null });
  assert.equal(changeOf('tmp/kit.log'), null);
});

test('drafts: post.md first, an agent .js read as text, preview image served', async () => {
  const k = await boot();
  try {
    fs.mkdirSync(path.join(k.root, 'apps', 'demo', 'channels', 'a'), { recursive: true });
    fs.mkdirSync(path.join(k.root, 'apps', 'demo', 'posts'), { recursive: true });
    fs.writeFileSync(path.join(k.root, 'apps', 'demo', 'plan.json'), '{"app":"demo","channels":{"a":{"in":true},"b":{"in":true},"c":{"in":true}}}');
    fs.writeFileSync(path.join(k.root, 'apps', 'demo', 'channels', 'a', 'post.md'), '# Hello\n\nLine one\nLine two\n');
    fs.writeFileSync(path.join(k.root, 'apps', 'demo', 'channels', 'a', 'preview.png'), 'png');
    fs.writeFileSync(path.join(k.root, 'apps', 'demo', 'posts', 'b.js'), "export default {\n  author: { name: 'me' },\n  title: 'Bee',\n  body: `First\n\nSecond`,\n  x: process.exit(1),\n};");
    const d = await (await k.req('/api/drafts/demo')).json();
    assert.match(d.a.sha, /^[0-9a-f]{64}$/, 'sha of text + preview, sent back on approve');
    delete d.a.sha;
    assert.deepEqual(d.a, { title: 'Hello', lines: ['Line one', 'Line two'], file: 'apps/demo/channels/a/post.md', folder: 'apps/demo/channels/a', image: '/files/apps/demo/channels/a/preview.png' });
    assert.deepEqual(d.b.lines, ['First', 'Second']);
    assert.equal(d.b.title, 'Bee');
    assert.equal(d.c, undefined);
    assert.equal((await k.req('/files/apps/demo/channels/a/preview.png')).status, 200);
    assert.equal((await k.req('/files/apps/demo/channels/a/.report.json')).status, 404);
    assert.equal(readDraft(k.root, 'demo', 'c'), null);
  } finally { k.done(); }
});

test('status check: a showing listing goes live, a 403 only records the date', async () => {
  const k = await boot(undefined, { probe: async (u) => (u.includes('ok') ? { status: 200, url: u, text: '<title>App</title>' } : { status: 403, url: u, text: '' }) });
  try {
    fs.mkdirSync(path.join(k.root, 'apps', 'demo'), { recursive: true });
    fs.writeFileSync(path.join(k.root, 'apps', 'demo', 'plan.json'), JSON.stringify({ app: 'demo', channels: { a: { in: true, status: 'submitted', url: 'https://x.com/ok' }, b: { in: true, status: 'submitted', url: 'https://x.com/no', posted: '2026-01-01' }, c: { in: true, status: 'draft', url: 'https://x.com/ok' } } }));
    const r = await (await k.req('/api/status-check', { method: 'POST', headers: { 'content-type': 'application/json', origin: k.base }, body: '{}' })).json();
    assert.deepEqual(r, { checked: 2, live: ['demo/a'] });
    const ch = (await (await k.req('/api/plan/demo')).json()).channels;
    const day = new Date().toLocaleDateString('en-CA');
    assert.deepEqual([ch.a.status, ch.a.posted, ch.a.checked], ['live', day, day]);
    assert.deepEqual([ch.b.status, ch.b.posted, ch.b.checked], ['submitted', '2026-01-01', day]);
    assert.equal(ch.c.checked, undefined);
  } finally { k.done(); }
});

test('events: hello carries the build, a plan.json write arrives within a second', async () => {
  const k = await boot();
  const ac = new AbortController();
  try {
    fs.mkdirSync(path.join(k.root, 'apps', 'demo'), { recursive: true });
    fs.writeFileSync(path.join(k.root, 'apps', 'demo', 'plan.json'), '{"app":"demo","channels":{}}');
    const r = await k.req('/api/events', { signal: ac.signal });
    assert.match(r.headers.get('content-type'), /text\/event-stream/);
    const reader = r.body.getReader();
    let buf = '';
    const until = async (re) => { while (!re.test(buf)) buf += new TextDecoder().decode((await reader.read()).value); };
    await until(/event: hello\ndata: \{"build":"[0-9a-f]{12}"\}/);
    const t = Date.now();
    fs.writeFileSync(path.join(k.root, 'apps', 'demo', 'plan.json'), '{"app":"demo","channels":{"x":{"in":true}}}');
    await until(/event: change\ndata: \{"type":"plan","app":"demo"\}/);
    assert.ok(Date.now() - t < 1000, `took ${Date.now() - t} ms`);
  } finally { ac.abort(); k.done(); }
});

test('auto-commit: only data paths, a message that says what changed, a real commit of only those files', async () => {
  const { dataPath, commitMessage, commitData } = await import('../lib/autocommit.js');
  for (const p of ['apps/demo/plan.json', 'apps/demo/match.json', 'apps/demo/channels/hn/post.md', 'channels/channels.json']) assert.ok(dataPath(p), p);
  for (const p of ['apps/demo/channels/hn/.report.json', 'apps/demo/assets/a.png', '.indiecrumb/key', 'channels/accounts.json', 'AGENTS.md', 'apps/demo/plan.json.tmp']) assert.ok(!dataPath(p), p);
  const before = { channels: { macnative: { status: 'draft' }, alternativeto: { status: 'submitted' }, hn: { status: 'posted' } } };
  const after = { channels: { macnative: { status: 'previewed' }, alternativeto: { status: 'submitted', checked: '2026-12-08' }, hn: { status: 'posted' } } };
  assert.equal(commitMessage([{ app: 'demo', before, after }]), 'Plan: alternativeto checked, macnative previewed');
  assert.equal(commitMessage([], ['apps/demo/match.json']), 'Kit data: apps/demo/match.json');

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ickit-git-'));
  try {
    const { execFileSync } = await import('node:child_process');
    const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: root, encoding: 'utf8' });
    const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
    git('init', '-q');
    write('apps/demo/plan.json', JSON.stringify({ channels: { hn: { status: 'draft' } } }));
    write('notes.txt', 'a');
    git('add', '-A'); git('commit', '-qm', 'start');
    write('apps/demo/plan.json', JSON.stringify({ channels: { hn: { status: 'posted' } } }));
    write('apps/demo/channels/hn/.report.json', '{}');
    write('notes.txt', 'b'); git('add', 'notes.txt'); // someone else's staged work stays staged, not committed
    process.env.GIT_AUTHOR_NAME = process.env.GIT_COMMITTER_NAME = 't';
    process.env.GIT_AUTHOR_EMAIL = process.env.GIT_COMMITTER_EMAIL = 't@t';
    assert.equal(await commitData(root), 'Plan: hn posted');
    assert.equal(git('show', '--name-only', '--format=%s', 'HEAD').trim(), 'Plan: hn posted\n\napps/demo/plan.json');
    assert.match(git('status', '--porcelain'), /^M  notes\.txt/m);
    assert.equal(await commitData(root), null);
  } finally {
    for (const k of ['GIT_AUTHOR_NAME', 'GIT_COMMITTER_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL']) delete process.env[k];
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('scheduled post: approve freezes the text, schedule makes one job, an edit blocks it, posted removes it', async () => {
  const jobs = [];
  let n = 0;
  const k = await boot(undefined, {
    postJob: async (o) => { jobs.push(o); return { id: `job${++n}`, rrule: 'FREQ=WEEKLY;BYDAY=SA;BYHOUR=14;BYMINUTE=0', next: null }; },
    removeJob: async (id) => { jobs.push({ removed: id }); },
  });
  try {
    const ch = { id: 'r-test', name: 'r/test', type: 'Reddit', url: 'https://www.reddit.com/r/test/', best_time: { best: { days: ['Saturday'], utc: '14:00-16:00' } } };
    fs.writeFileSync(path.join(k.root, 'channels', 'channels.json'), JSON.stringify([ch]));
    fs.mkdirSync(path.join(k.root, 'apps', 'deck', 'channels', 'r-test'), { recursive: true });
    fs.writeFileSync(path.join(k.root, 'apps', 'deck', 'plan.json'), '{"app":"deck","channels":{"r-test":{"in":true,"status":"draft"}}}\n');
    const post = path.join(k.root, 'apps', 'deck', 'channels', 'r-test', 'post.md');
    const call = (p, body) => k.req(p, { method: 'POST', headers: { Origin: k.base, 'Content-Type': 'application/json' }, body: JSON.stringify({ app: 'deck', channel: 'r-test', ...body }) });
    assert.equal((await call('/api/approve', {})).status, 400, 'no post text yet');
    fs.writeFileSync(post, 'Title\nBody\n');
    assert.equal((await call('/api/schedule', {})).status, 400, 'not approved yet');
    const shown = (await (await k.req('/api/drafts/deck')).json())['r-test'].sha;
    assert.equal((await call('/api/approve', { sha: 'stale' })).status, 409, 'approve only what the page showed');
    assert.equal((await call('/api/approve', { sha: shown })).status, 200);
    fs.writeFileSync(path.join(k.root, 'apps', 'deck', 'channels', 'r-test', 'preview.png'), 'img');
    assert.equal((await call('/api/schedule', {})).status, 400, 'a new preview image needs a new approval');
    fs.rmSync(path.join(k.root, 'apps', 'deck', 'channels', 'r-test', 'preview.png'));
    fs.writeFileSync(path.join(k.root, 'apps', 'deck', 'channels', 'r-test', 'preview.webp'), 'img2');
    assert.equal((await call('/api/schedule', {})).status, 400, 'any extra preview.* file needs a new approval');
    fs.writeFileSync(path.join(k.root, 'apps', 'deck', 'channels', 'r-test', 'preview.PNG'), 'img3');
    const two = await call('/api/approve', { sha: shown });
    assert.equal(two.status, 400, 'two preview files: neither approve nor post');
    assert.match((await two.json()).error, /more than one preview/);
    fs.rmSync(path.join(k.root, 'apps', 'deck', 'channels', 'r-test', 'preview.PNG'));
    fs.rmSync(path.join(k.root, 'apps', 'deck', 'channels', 'r-test', 'preview.webp'));
    const s = await (await call('/api/schedule', {})).json();
    assert.equal(s.schedule.id, 'job1');
    assert.equal(jobs[0].slot.utc, '14:00-16:00');
    assert.match(jobs[0].prompt, /node '.*kit\.js' due deck r-test/);
    assert.doesNotMatch(jobs[0].prompt, /r\/test/, 'no free-text channel name in the prompt');
    fs.writeFileSync(post, 'Title\nBody changed\n');
    assert.equal((await call('/api/schedule', {})).status, 400, 'text changed after approval');
    assert.deepEqual(jobs[1], { removed: 'job1' }, 'the old job goes before the refused re-schedule');
    fs.writeFileSync(post, 'Title\nBody\n');
    await call('/api/schedule', {});
    const rf = JSON.parse(fs.readFileSync(path.join(k.root, 'apps', 'deck', 'channels', 'r-test', '.report.json'), 'utf8'));
    const r = await k.req('/api/plan/deck/r-test', { method: 'PATCH', headers: { Origin: k.base, 'X-Report-Token': rf.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'posted', url: 'https://www.reddit.com/r/test/comments/x' }) });
    const row = await r.json();
    assert.equal(row.schedule, undefined, 'posted clears the job');
    assert.deepEqual(jobs.at(-1), { removed: 'job2' });
  } finally { k.done(); }
});
