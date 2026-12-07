function checkTitle(title, format, report) {
  const segments = format.match(/\b(name|tagline)\s*\(max\s+([\d,]+)(?:\s+chars?(?:acters?)?)?\)/gi) || [];
  if (segments.length === 2) {
    const parts = title.split(/\s+(?:[-–—|+:])\s+|\n/);
    if (parts.length < 2) report('warn', 'title', 'Put the name and tagline in separate fields when you submit.');
    for (const [index, segment] of segments.entries()) {
      const [, field, limit] = segment.match(/(\w+)\s*\(max\s+([\d,]+)/i);
      const value = index === 0 ? parts[0] : parts.slice(1).join(' ');
      if ([...value].length > Number(limit.replaceAll(',', ''))) report('error', 'title', `Shorten the ${field.toLowerCase()} to ${limit} characters or fewer.`);
    }
    return;
  }

  const max = format.match(/(?:max(?:imum)?|up to|at most|no more than)\s+([\d,]+)\s+char|([\d,]+)\s+char(?:acter)?s?\s+(?:max(?:imum)?|or fewer)/i);
  if (max && [...title].length > Number((max[1] || max[2]).replaceAll(',', ''))) {
    report('error', 'title', `Shorten the title to ${max[1] || max[2]} characters or fewer.`);
  }
  const words = format.match(/\b(\d+)\s*(?:[-–]|to)\s*(\d+)\s+words\b/i);
  const count = title.split(/\s+/).length;
  if (words && (count < Number(words[1]) || count > Number(words[2]))) {
    report('error', 'title', `Use ${words[1]} to ${words[2]} words in the title.`);
  }
  const tags = /start with|prefix/i.test(format) ? format.match(/\[[A-Z]+\]/g) : null;
  if (tags && !tags.some((tag) => title.startsWith(tag))) {
    if (/\bif\b|open source/i.test(format)) report('warn', 'title', `Start the title with ${tags[0]} if the rule applies to your app.`);
    else report('error', 'title', `Start the title with one of these tags (${tags.join(', ')}).`);
  } else if (/^Add \[AI\].*start/i.test(format) && !title.startsWith('[AI]')) {
    report('warn', 'title', 'Start the title with [AI] if you used AI to build the app.');
  }

  if (/^Show HN:/i.test(format)) {
    if (!/^Show HN: .+ [-–—] .+$/.test(title)) report('error', 'title', 'Use “Show HN: App name - plain description” for the title.');
    if (/[A-Z]{2,}/.test(title.replace(/^Show HN: /, ''))) report('warn', 'title', 'Use normal sentence case for the text after “Show HN”.');
  } else if (/^Add <[^>]+> to <[^>]+>/i.test(format)) {
    if (!/^Add .+ to .+$/i.test(title)) report('error', 'title', 'Use “Add App Name to Category” for the title.');
  } else if (/^Add <[^>]+>/i.test(format)) {
    if (!/^Add .+$/i.test(title)) report('error', 'title', 'Start the title with “Add” followed by the app name.');
  } else if (/^\[[^\]]+\]\s+-\s+\[[^\]]+\]/.test(format) && !/^.+ [-–—] .+$/.test(title)) {
    report('error', 'title', 'Separate the project name and short description with a dash.');
  } else if (/\bapp name in the title\b|^full app name only/i.test(format)) {
    report('warn', 'title', 'Check that the title uses the full app name as specified.');
  }
  if (/no exclamation points/i.test(format) && title.includes('!')) report('error', 'title', 'Remove exclamation points from the title.');
}

function checkImages(images, media, report) {
  if (media.images === false) {
    if (images.length) report('error', 'images', 'Remove the images from this post.');
    return;
  }
  const max = media.max_images ?? (media.gallery === false ? 1 : Infinity);
  if (images.length > max) report('error', 'images', `Use at most ${max} image${max === 1 ? '' : 's'} in this post.`);

  const sizes = [].concat(typeof media === 'string' ? media : media.sizes || []);
  const text = sizes.join('; ');
  const gallery = text.match(/\bgallery\s+(\d+)\s*[x×]\s*(\d+)\s*\(min\s+(\d+)\s+images?\)/i);
  if (gallery) {
    const [, w, h, minimum] = gallery.map(Number);
    const count = images.filter((image) => image.w === w && image.h === h).length;
    if (count < minimum) report('error', 'images', `Include at least ${minimum} gallery image${minimum === 1 ? '' : 's'} at ${w}×${h} pixels.`);
  } else {
    const minimum = text.match(/(?:min(?:imum)?|at least)\s+(\d+)\s+(?:image|screenshot)s?\b/i)
      || text.match(/(?:^|\+\s*)(\d+)\s+(?:landscape\s+)?screenshots?\b/i);
    const min = media.min_images ?? Number(minimum?.[1] || 0);
    if (images.length < min) report('error', 'images', `Include at least ${min} image${min === 1 ? '' : 's'} in this post.`);
  }

  const rules = sizes.flatMap((size) => size.split(/[;\n]/))
    .filter((rule) => !/^\s*(?:video|reel|gif)\b/i.test(rule))
    .map((rule) => rule.replace(/\bolder\b.*\bnot stated now\b/i, '').replace(/\(shown[^)]*\)/gi, ''));
  const targets = rules.flatMap((rule) => [...rule.matchAll(/(?:(min(?:imum)?(?:\s+size)?|at least)\s+)?(\d+)\s*[x×]\s*(\d+)(\+)?/gi)]
    .map(([, min, w, h, plus]) => ({ rule, w: Number(w), h: Number(h), minimum: Boolean(min || plus) })));
  const targetRules = new Set(targets.map(({ rule }) => rule));
  const imageFits = (image, target) => target.minimum
    ? image.w >= target.w && image.h >= target.h
    : image.w === target.w && image.h === target.h;

  for (const [index, image] of images.entries()) {
    const fitting = targets.filter((target) => imageFits(image, target));
    if (targets.length && !fitting.length && !/size not stated|screenshots? optional/i.test(text)) {
      const minimum = targets.every((target) => target.minimum);
      const options = targets.map(({ w, h }) => `${w}×${h}`).join(' or ');
      report(minimum ? 'error' : 'warn', 'images', `Resize image ${index + 1} to ${minimum ? 'at least ' : ''}${options} pixels.`);
    }
    for (const rule of rules) {
      if (targetRules.size > 1 && targetRules.has(rule) && !fitting.some((target) => target.rule === rule)) continue;
      const limit = rule.match(/(?:up to|max(?:imum)?(?: of)?|at most|under)\s+(?:about\s+)?([\d,]+(?:\.\d+)?)\s*(bytes?|[KMG]B)\b/i);
      const width = rule.match(/\bmin(?:imum)? width (\d+)/i) || rule.match(/\bmin(?:imum)? (\d+)\s*px wide/i);
      const height = rule.match(/\bmin(?:imum)? height (\d+)/i);
      if (width && image.w < Number(width[1])) report('error', 'images', `Make image ${index + 1} at least ${width[1]} pixels wide.`);
      if (height && image.h < Number(height[1])) report('error', 'images', `Make image ${index + 1} at least ${height[1]} pixels tall.`);
      if (limit) {
        const bytes = Number(limit[1].replaceAll(',', '')) * ({ KB: 1e3, MB: 1e6, GB: 1e9 }[limit[2].toUpperCase()] || 1);
        if (image.bytes > bytes) report('error', 'images', `Compress image ${index + 1} to ${limit[1]} ${limit[2]} or less.`);
      }
    }
    if (image.bytes > media.max_bytes) report('error', 'images', `Compress image ${index + 1} to ${media.max_bytes} bytes or less.`);
  }
}

function bodyLabels(rules) {
  return rules.flatMap((rule) => {
    const list = rule.match(/(?:required|needs?|requires?|must (?:include|contain|use|have))\b[^:.]*\b(?:labels|headings|sections)(?:\s*:\s*|\s+are\s+)([^.!?]+)/i)?.[1];
    return list ? list.replace(/\([^)]*\)/g, '').split(/,|;|\band\b/i)
      .map((label) => label.replace(/[*#"`]/g, '').trim()).filter(Boolean) : [];
  });
}

export function checkPost(post, channel) {
  const { title = '', body = '', images = [], links = [] } = post;
  const results = [];
  const report = (level, field, msg) => results.push({ level, field, msg });
  if (!title.trim()) report('error', 'title', 'Add a title to the post.');
  else if (channel.title_format) checkTitle(title.trim(), channel.title_format, report);

  const linkRule = channel.links_allowed;
  if ((links.length || /https?:\/\/\S+/i.test(body)) && (linkRule === false || linkRule === 'none' || /^comments? only$/i.test(linkRule))) {
    report('error', 'links', linkRule && /^comments? only$/i.test(linkRule)
      ? 'Move links from the post body to a comment.'
      : 'Remove links from the post body.');
  }
  checkImages(images, channel.media || {}, report);

  if (channel.flair && !post.flair?.trim()) {
    const flair = channel.flair.split(/\.\s+Others:/i)[0].replace(/^Required[:,]?\s*/i, '').replace(/\.$/, '');
    report('warn', 'flair', flair && !/^(?:\(|e\.g\.|pick )/i.test(flair)
      ? `Choose the required flair (${flair}) before submitting.` : 'Choose a flair before submitting.');
  }

  const promo = channel.self_promo;
  if (/^(?:banned|no|none)$/.test(promo)) report('error', 'self_promo', 'Choose another channel for promoting your own app.');
  else if (/^megathread(?: only)?$/.test(promo)) report('error', 'self_promo', 'Submit your promotion in the designated megathread.');
  else if (promo === 'limited') {
    const note = channel.self_promo_note || '';
    const interval = note.match(/(?:per|every) (\d+ (?:days?|weeks?|months?))/i);
    report('warn', 'self_promo', interval
      ? `Check that you have waited ${interval[1]} since your last promotional post.`
      : 'Check the channel’s self-promotion conditions before submitting.');
  }

  const labels = new Set(body.split('\n').map((line) => line
    .replace(/^\s*(?:#{1,6}\s+|[-+>]\s+)?/, '').replace(/[*_`]/g, '').split(':')[0].trim().toLowerCase()));
  for (const label of new Set(bodyLabels([].concat(channel.rules || [])))) {
    if (!labels.has(label.toLowerCase())) report('error', 'body', `Add a “${label}” heading to the post body.`);
  }
  return results;
}
