// Auto-commit of the kit's own data files, so a bad edit can never lose the plan.
// Local commits only, on the current branch, never a push. Skips while a merge, rebase, or cherry-pick runs.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

// The files the kit and its channel agents write. Never .report.json (a per-run token) or other dot files.
export function dataPath(rel) {
  const p = rel.split(path.sep).join('/');
  if (p.split('/').some((s) => s.startsWith('.'))) return false;
  return p === 'channels/channels.json' || /^apps\/[a-z0-9-]+\/(plan\.json|match\.json|channels\/.+)$/.test(p);
}

// One line that says what changed. plans: [{app, before, after}] (parsed plan.json, before null when new);
// other: the other changed paths. "Plan: macnative previewed, alternativeto checked".
export function commitMessage(plans, other = []) {
  const many = plans.length > 1;
  const parts = plans.flatMap(({ app, before, after }) => {
    const old = before?.channels || {}, now = after?.channels || {};
    return [...new Set([...Object.keys(old), ...Object.keys(now)])].sort().flatMap((id) => {
      const a = old[id] || {}, b = now[id];
      const name = many ? `${app}/${id}` : id;
      if (!b) return [`${name} removed`];
      if (a.status !== b.status) return [`${name} ${b.status || 'not-started'}`];
      if (a.checked !== b.checked) return [`${name} checked`];
      return JSON.stringify(a) === JSON.stringify(b) ? [] : [`${name} edited`];
    });
  });
  const list = (xs) => (xs.length > 6 ? [...xs.slice(0, 6), `and ${xs.length - 6} more`] : xs).join(', ');
  if (parts.length) return `Plan: ${list(parts)}`;
  return `Kit data: ${list(other.length ? other : plans.map((p) => `apps/${p.app}/plan.json`))}`;
}

const git = (root, args) => new Promise((ok) => execFile('git', args, { cwd: root, timeout: 30000, maxBuffer: 1e7 }, (e, out) => ok(e ? null : out)));

// Commits every changed data file now. Resolves the commit message, or null when there was nothing to do.
export async function commitData(root) {
  const gitDir = (await git(root, ['rev-parse', '--absolute-git-dir']))?.trim();
  if (!gitDir || !(await git(root, ['symbolic-ref', '-q', 'HEAD']))) return null; // not a repo, or a detached HEAD
  if (['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply'].some((n) => fs.existsSync(path.join(gitDir, n)))) return null;
  const status = await git(root, ['status', '--porcelain', '-z', '--untracked-files=all', '--', 'apps', 'channels']);
  if (status == null) return null;
  const paths = status.split('\0').filter(Boolean).map((l) => l.slice(3)).filter(dataPath);
  if (!paths.length) return null;
  const plans = [];
  for (const p of paths.filter((x) => /^apps\/[^/]+\/plan\.json$/.test(x))) {
    const parse = (t) => { try { return JSON.parse(t); } catch { return null; } };
    const before = parse(await git(root, ['show', `HEAD:${p}`]));
    let after = null;
    try { after = JSON.parse(fs.readFileSync(path.join(root, p), 'utf8')); } catch { /* deleted or half-written */ }
    plans.push({ app: p.split('/')[1], before, after });
  }
  const msg = commitMessage(plans, paths.filter((x) => !x.endsWith('/plan.json')));
  if ((await git(root, ['add', '-A', '--', ...paths])) == null) return null;
  return (await git(root, ['commit', '--no-verify', '--only', '-q', '-m', msg, '--', ...paths])) == null ? null : msg;
}

// Watches the folder and commits 60 s after the last data change (and once 60 s after start, for older changes).
export function startAutoCommit(root, { delay = 60000, log = () => {} } = {}) {
  let timer = null;
  const later = () => { clearTimeout(timer); timer = setTimeout(() => commitData(root).then((m) => m && log(`Saved to git: ${m}`)), delay); timer.unref?.(); };
  let watcher = null;
  try { watcher = fs.watch(root, { recursive: true }, (_, name) => { if (name && dataPath(String(name))) later(); }); } catch { /* no recursive watch: commits only at start */ }
  later();
  return () => { clearTimeout(timer); watcher?.close(); };
}
