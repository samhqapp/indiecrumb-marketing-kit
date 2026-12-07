import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { checkPost } from '../lib/check.js';
import { accountReady, parseNeeds } from '../lib/accounts.js';
import { dueForRecheck, loadState, recheck, saveState } from '../lib/rules-recheck.js';
import { cropPlan, renderCrops } from '../lib/crops.js';

const channels = JSON.parse(fs.readFileSync(new URL('../template/channels/channels.json', import.meta.url), 'utf8'));
const channel = (id) => channels.find((entry) => entry.id === id);
const post = { title: 'A file organiser', body: '', images: [], links: [] };

function tempDir(t) {
  const tmp = new URL('../tmp/', import.meta.url);
  fs.mkdirSync(tmp, { recursive: true });
  const dir = fs.mkdtempSync(fileURLToPath(new URL('lib-test-', tmp)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('post checks read title formats and body labels from channel rules', () => {
  assert.ok(checkPost(post, channel('hacker-news')).some(({ field, level }) => field === 'title' && level === 'error'));
  const hnPost = { ...post, title: 'Show HN: tidy files - keep folders in order' };
  assert.ok(checkPost(hnPost, channel('hacker-news')).every(({ field }) => field !== 'title'));
  assert.deepEqual(checkPost({ ...post, title: 'a'.repeat(101) }, { title_format: 'Max 100 characters' }), [
    { level: 'error', field: 'title', msg: 'Shorten the title to 100 characters or fewer.' },
  ]);
  assert.ok(checkPost(post, channel('r-indiebiz')).some(({ field, level }) => field === 'title' && level === 'error'));
  assert.ok(checkPost(post, channel('launching-next')).some(({ field, level }) => field === 'title' && level === 'error'));

  const macapps = channel('r-macapps');
  const incomplete = { ...post, body: '**Problem:** Files pile up.\n\n## Comparison\n\n**Pricing**: Free.' };
  const issues = checkPost(incomplete, macapps);
  assert.deepEqual(issues.filter(({ field }) => field === 'body'), [
    { level: 'error', field: 'body', msg: 'Add a “Trust” heading to the post body.' },
  ]);
  assert.ok(issues.some(({ field }) => field === 'flair'));
  assert.ok(issues.some(({ field, msg }) => field === 'self_promo' && msg.includes('30 days')));
  const complete = { ...incomplete, body: incomplete.body + '\n\nTrust: Mac App Store.', flair: 'Free' };
  assert.ok(checkPost(complete, macapps).every(({ field }) => !['body', 'flair'].includes(field)));
});

test('post checks enforce link, upload and self-promotion limits', () => {
  const logo = { w: 240, h: 240, bytes: 2_100_000 };
  const gallery = { w: 1270, h: 760, bytes: 2_100_000 };
  const restricted = { links_allowed: 'comment only', self_promo: 'megathread only', media: { images: false } };
  const issues = checkPost({ ...post, links: ['https://example.com'], images: [logo] }, restricted);
  assert.deepEqual(issues.map(({ field, level }) => [field, level]), [
    ['links', 'error'], ['images', 'error'], ['self_promo', 'error'],
  ]);
  assert.ok(checkPost(post, { self_promo: 'banned' }).some(({ field, level }) => field === 'self_promo' && level === 'error'));
  assert.ok(checkPost({ ...post, images: [gallery, logo] }, { media: { max_images: 1 } }).some(({ msg }) => msg.includes('at most 1 image')));
  const productHunt = channel('product-hunt');
  const phPost = { ...post, title: 'File Organiser - Keep folders in order' };
  assert.ok(checkPost(phPost, productHunt).some(({ msg }) => msg.includes('at least 1')));
  const logoOnly = checkPost({ ...phPost, images: [logo] }, productHunt);
  assert.ok(logoOnly.some(({ msg }) => msg.includes('2 MB')));
  assert.ok(logoOnly.some(({ msg }) => msg.includes('at least 1 gallery image')));
  assert.deepEqual(checkPost({ ...phPost, images: [gallery] }, productHunt), []);
  assert.ok(checkPost({ ...phPost, images: [{ ...gallery, w: 900 }] }, productHunt).some(({ msg }) => msg.includes('1270×760')));
  assert.ok(checkPost(post, channel('macpip')).some(({ msg }) => msg.includes('at least 3 images')));
  const thumbnail = checkPost({ ...post, images: [{ w: 639, h: 360, bytes: 50_000_001 }] }, channel('youtube'));
  assert.ok(thumbnail.some(({ msg }) => msg.includes('640 pixels wide')));
  assert.ok(thumbnail.some(({ msg }) => msg.includes('50 MB')));
});

test('account checks parse numeric limits and keep unfamiliar requirements for manual review', () => {
  const requirements = '200+ karma, 60+ days old, verified email';
  assert.deepEqual(parseNeeds(requirements), { karma: 200, ageDays: 60, emailVerified: true, other: [] });
  assert.deepEqual(parseNeeds('Karma over 1,000; account 2+ months old'), { karma: 1001, ageDays: 60, other: [] });
  assert.deepEqual(parseNeeds('Bluesky account; verified email for video'), { other: ['Bluesky account', 'verified email for video'] });
  assert.deepEqual(parseNeeds('None; email only'), { other: ['email only'] });

  const account = { karma: 200, ageDays: 60, emailVerified: true };
  assert.deepEqual(accountReady({ account_needs: requirements }, account), { ready: true, missing: [] });
  assert.equal(accountReady({ account_needs: requirements }).missing.length, 3);
  const macapps = accountReady(channel('r-macapps'), account);
  assert.equal(macapps.ready, false);
  assert.equal(macapps.missing.length, 2);
  assert.ok(macapps.missing.every((message) => message.startsWith('Check by hand')));
});

test('rules are due after the threshold and on missing or invalid dates', () => {
  const rows = [
    { id: 'missing' }, { id: 'old', checked: '2026-01-01' }, { id: 'boundary', checked: '2026-01-02' },
    { id: 'recent', checked: '2026-01-31' }, { id: 'invalid', checked: 'unknown' },
  ];
  assert.deepEqual(dueForRecheck(rows, new Date('2026-02-01T15:45:00Z')), ['missing', 'old', 'invalid']);
});

test('rule recheck compares normalized text to the saved baseline', async (t) => {
  const entry = { ...channel('r-macapps'), rulesDir: path.join(tempDir(t), 'channels') };
  assert.deepEqual(loadState(entry.rulesDir), {});
  const first = await recheck(entry, async (url) => {
    assert.equal(url, entry.source[0]);
    return '<p>No ads &amp; no spam</p><script>volatile()</script>';
  });
  assert.equal(first.changed, false);
  assert.match(first.hash, /^[a-f0-9]{64}$/);
  assert.equal(first.excerpt, 'No ads & no spam');
  saveState(entry.rulesDir, { [entry.id]: { hash: first.hash } });
  assert.deepEqual(await recheck(entry, async () => '  No ads  & no spam\r\n'), first);
  const page = '<!DOCTYPE html><html><!-- x --><head><style>a{}</style></head><body><p>No ads &amp; no spam</p></body></html>';
  assert.deepEqual(await recheck(entry, async () => page), first);
  const changed = await recheck(entry, async () => '<p>One ad is permitted</p>');
  assert.equal(changed.changed, true);
  assert.notEqual(changed.hash, first.hash);
  assert.equal(loadState(entry.rulesDir)[entry.id].hash, first.hash);
  await assert.rejects(recheck(entry, async () => '<style>body {}</style>'), /no text/);
  assert.equal((await recheck(entry, async () => '<br/>Rules<img src="x" />')).excerpt, 'Rules');
});

test('rule recheck stays fast on 2 MB of unclosed tags', async (t) => {
  const entry = { ...channel('r-macapps'), rulesDir: path.join(tempDir(t), 'channels') };
  const start = performance.now();
  await recheck(entry, async () => '<a '.repeat(700_000));
  assert.ok(performance.now() - start < 1000, `took ${Math.round(performance.now() - start)} ms`);
});

test('crop plans use the named image sizes and defaults for each channel', () => {
  assert.deepEqual(cropPlan(channel('product-hunt')), [
    { name: 'gallery', w: 1270, h: 760, fit: 'cover' },
    { name: 'logo', w: 240, h: 240, fit: 'contain' },
  ]);
  assert.deepEqual(cropPlan(channel('x-twitter')), [{ name: 'image', w: 1600, h: 900, fit: 'cover' }]);
  assert.deepEqual(cropPlan(channel('r-macapps')), [{ name: 'image', w: 1200, h: 628, fit: 'cover' }]);
  assert.deepEqual(cropPlan({ type: 'Directory' }), [{ name: 'screenshot', w: 2560, h: 1600, fit: 'contain' }]);
  assert.deepEqual(cropPlan(channel('hacker-news')), []);
  assert.deepEqual(cropPlan({ media: 'banner 610 × 320; video 1080x1920' }), [{ name: 'banner', w: 610, h: 320, fit: 'cover' }]);
  assert.deepEqual(cropPlan(channel('behance')), [{ name: 'cover', w: 808, h: 632, fit: 'cover' }]);
  assert.deepEqual(cropPlan(channel('dribbble')), []);
});

test('crop rendering writes PNG files with the requested dimensions and fit', async (t) => {
  const root = tempDir(t);
  const master = path.join(root, 'master.png');
  await sharp({ create: { width: 32, height: 16, channels: 3, background: 'red' } }).png().toFile(master);
  const outDir = path.join(root, 'crops');
  const plan = [
    { name: 'gallery', w: 20, h: 20, fit: 'cover' },
    { name: 'logo', w: 16, h: 16, fit: 'contain' },
  ];
  const files = await renderCrops(master, plan, outDir);
  assert.deepEqual(files, [path.join(outDir, 'gallery-20x20.png'), path.join(outDir, 'logo-16x16.png')]);
  for (const [index, file] of files.entries()) {
    const { format, width, height } = await sharp(file).metadata();
    assert.deepEqual([format, width, height], ['png', plan[index].w, plan[index].h]);
  }
  assert.equal((await sharp(files[1]).raw().toBuffer())[3], 0);
  await assert.rejects(renderCrops(master, [{ ...plan[0], name: '../outside' }], outDir), /valid crop/);
});
