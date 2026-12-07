import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const dimensions = /\b(\d+)\s*[x×]\s*(\d+)\b/gi;
const roles = /\b(gallery|logo|icon|thumbnail|cover|screenshots?|banner|image|photo)s?\b/i;

export function cropPlan(channel) {
  const media = channel.media || {};
  if (media.images === false) return [];

  const plan = [];
  const type = channel.type?.toLowerCase();
  const id = channel.id?.toLowerCase();
  const productHunt = id === 'product-hunt' || /^product hunt$/i.test(channel.name || '');
  const defaultName = type === 'directory' ? 'screenshot' : 'image';
  const add = (name, w, h) => {
    if (w > 0 && h > 0 && !plan.some((crop) => crop.name === name && crop.w === w && crop.h === h)) {
      plan.push({ name, w, h, fit: /^(logo|icon|screenshot)$/.test(name) ? 'contain' : 'cover' });
    }
  };

  for (const line of [].concat(typeof media === 'string' ? media : media.sizes || []).flatMap((size) => size.split(/[;\n]/))) {
    const part = line.replace(/\bolder\b.*\bnot stated now\b/i, '');
    if (/^\s*(?:video|reel|gif)\b/i.test(part)) continue;
    const matches = [...part.matchAll(dimensions)];
    for (const [index, match] of matches.entries()) {
      const start = index ? matches[index - 1].index + matches[index - 1][0].length : 0;
      const context = part.slice(start, match.index);
      if (index > 0 && /\bshown\b/i.test(context)) continue;
      const role = context.match(roles)?.[1].toLowerCase().replace(/s$/, '');
      add(role || plan.at(-1)?.name || defaultName, Number(match[1]), Number(match[2]));
    }
  }
  if (productHunt) {
    if (!plan.some(({ name }) => name === 'gallery')) add('gallery', 1270, 760);
    if (!plan.some(({ name }) => name === 'logo' || name === 'thumbnail')) add('logo', 240, 240);
  } else if (!plan.length) {
    if (/^(x|twitter|x-twitter)$/.test(id || '') || /^X(?: \/ Twitter)?$/i.test(channel.name || '')) add('image', 1600, 900);
    else if (type === 'reddit' || id?.startsWith('r-')) add('image', 1200, 628);
    else if (type === 'directory') add('screenshot', 2560, 1600);
  }
  return plan;
}

export async function renderCrops(masterPath, plan, outDir) {
  const paths = plan.map(({ name, w, h, fit }) => {
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(name) || typeof name !== 'string' ||
        !Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w < 1 || h < 1 ||
        !['cover', 'contain'].includes(fit)) throw new Error('Provide a valid crop name, size and fit.');
    return path.join(outDir, `${name}-${w}x${h}.png`);
  });
  if (!paths.length) return paths;

  const { default: sharp } = await import('sharp');
  await mkdir(outDir, { recursive: true });
  for (const [index, { w: width, h: height, fit }] of plan.entries()) {
    await sharp(masterPath).rotate().resize({
      width, height, fit, background: { r: 0, g: 0, b: 0, alpha: 0 },
    }).png().toFile(paths[index]);
  }
  return paths;
}
