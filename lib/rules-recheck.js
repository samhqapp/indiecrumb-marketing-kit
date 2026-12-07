import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DAY = 86_400_000;
const statePath = (dir) => path.join(dir, '.rules-state.json');

export function dueForRecheck(channels, today = new Date(), days = 30) {
  const cutoff = Date.parse(today.toISOString().slice(0, 10)) - days * DAY;
  return channels.filter(({ checked }) => {
    const date = Date.parse(checked);
    return !Number.isFinite(date) || date < cutoff;
  }).map(({ id }) => id);
}

export function loadState(dir) {
  try {
    return JSON.parse(fs.readFileSync(statePath(dir), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
}

export function saveState(dir, state) {
  fs.mkdirSync(dir, { recursive: true });
  const file = statePath(dir);
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(state, null, 2) + '\n', { flag: 'wx' });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function site(url) {
  return URL.canParse(url) ? new URL(url).hostname.replace(/^(www|old)\./, '') : null;
}

function normalize(text) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return text
    .replace(/<!doctype[^>]*>|<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<\/?[a-z][\w-]*(?:\s[^<>]*)?\s*\/?>/gi, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (raw, entity) => {
      if (!entity.startsWith('#')) return entities[entity.toLowerCase()];
      const code = /^#x/i.test(entity) ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
      return code <= 0x10ffff ? String.fromCodePoint(code) : raw;
    })
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function recheck(channel, fetchText) {
  const sources = [].concat(channel.source || []);
  const url = channel.rules_url || sources.find((source) => site(source) && (!channel.url || site(source) === site(channel.url)))
    || channel.url || channel.submit_url;
  if (!url) throw new Error('Add a rules page URL for this channel.');
  const rules = normalize(await fetchText(url));
  if (!rules) throw new Error('The rules page returned no text.');
  const hash = createHash('sha256').update(rules).digest('hex');
  // The caller saves the new baseline after handling the result.
  const previous = loadState(channel.rulesDir ?? 'channels')?.[channel.id]?.hash;
  return { changed: Boolean(previous && previous !== hash), hash, excerpt: rules.slice(0, 500) };
}
