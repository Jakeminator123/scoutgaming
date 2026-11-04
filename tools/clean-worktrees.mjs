#!/usr/bin/env node
// Reports agent worktrees and local branches left behind after delivery, and with --apply removes
// only what it can prove is finished; anything that may be someone else's ongoing work is kept.
//
// A worktree is removed only when it is clean, not locked, not mid-bisect/rebase/merge, all its
// commits are on origin, its handoff (.worktrees/.handoffs/<name>.{json,md}, or any JSON handoff
// whose `worktree` is this path) is missing or `status: done`, and one of these holds:
//   - it is directly under .worktrees/ or in the temp folder and its PR is MERGED (HEAD in origin/main or equal to a merged PR
//     head) or CLOSED;
//   - it is directly under .worktrees/ or in the temp folder, its upstream is [gone] (the branch had a remote) and HEAD is
//     reachable from origin/main;
//   - it is a detached copy in the system temp folder whose last activity is older than 6 hours.
// Kept with a reason: the main checkout, worktrees elsewhere (only listed), never pushed branches,
// detached worktrees under .worktrees/, open PRs, protected and environment branches.
// Before removal a .cache/ with files is moved to <recovery>/<YYYY-MM-DD>/worktree-cache/<name>/
// with a README line; if the move fails the worktree is kept. Links leaving the worktree (shared
// node_modules junctions) are unlinked without being followed. A registration whose folder is
// missing is removed per path with `git worktree remove <path>`; `git worktree prune` is never run.
// Local branches are deleted with `git branch -d` only when merged into origin/main and either
// removed together with their worktree or known on origin (remote branch or [gone] upstream).
//
// Report mode (no --apply) writes nothing: it runs `git worktree list`, `rev-parse`,
// `for-each-ref`, `merge-base --is-ancestor`, `rev-list --count` and, per worktree,
// `git --no-optional-locks status --porcelain` (no index refresh, no index.lock); reads gitdir
// files, handoffs and .cache/ through the file system; and runs read-only `gh pr list`. It does
// not fetch, so remote state is as fresh as the last fetch. --apply first runs
// `git fetch --prune origin`.
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync,
  rmSync, statSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isEnvironmentBranch, isProtectedBranch } from './check-push-target.mjs';

export const DETACHED_MAX_AGE_MS = 6 * 3600_000;
export const HANDOFF_EXTENSIONS = Object.freeze(['.json', '.md']);
const LINK_SCAN_DEPTH = 5;
const SCAN_LIMIT = 20_000;
const HANDOFF_MAX_BYTES = 64 * 1024;
const GITDIR_ACTIVITY = Object.freeze(['HEAD', 'index', 'ORIG_HEAD', join('logs', 'HEAD')]);
const IN_PROGRESS = Object.freeze([['BISECT_LOG', 'bisect'], ['rebase-merge', 'rebase'], ['rebase-apply', 'rebase'],
  ['MERGE_HEAD', 'merge'], ['CHERRY_PICK_HEAD', 'cherry-pick'], ['REVERT_HEAD', 'revert']]);
const LOCKED = /permission denied|access is denied|resource busy|used by another process/i;
const USAGE = 'usage: node tools/clean-worktrees.mjs [--apply] [--json] [--recovery-dir <path>]';

export function parseCommand(argv) {
  const { values } = parseArgs({ args: argv, strict: true, allowPositionals: false, options: {
    apply: { type: 'boolean', default: false }, json: { type: 'boolean', default: false }, help: { type: 'boolean', default: false },
    'recovery-dir': { type: 'string' },
  } });
  return { apply: values.apply, json: values.json, help: values.help, recoveryDir: values['recovery-dir'] ?? null };
}

// `git worktree list --porcelain`: blocks separated by blank lines; the first is the main checkout.
export function parseWorktrees(text) {
  const entries = [];
  for (const block of String(text).split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/).filter(Boolean);
    if (!lines.length || !lines[0].startsWith('worktree ')) continue;
    const entry = { path: lines[0].slice('worktree '.length), head: null, branch: null, detached: false, bare: false, locked: false, prunable: false };
    for (const line of lines.slice(1)) {
      if (line.startsWith('HEAD ')) entry.head = line.slice(5);
      else if (line.startsWith('branch ')) entry.branch = line.slice(7).replace(/^refs\/heads\//, '');
      else if (line === 'detached') entry.detached = true;
      else if (line === 'bare') entry.bare = true;
      else if (line === 'locked' || line.startsWith('locked ')) entry.locked = true;
      else if (line === 'prunable' || line.startsWith('prunable ')) entry.prunable = true;
    }
    entries.push({ ...entry, main: entries.length === 0 });
  }
  return entries;
}

const comparable = (path, platform = process.platform) => {
  const full = resolve(path);
  return platform === 'win32' ? full.toLowerCase() : full;
};
export function isInside(child, parent) {
  const rel = relative(comparable(parent), comparable(child));
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}
const isSameOrInside = (child, parent) => comparable(child) === comparable(parent) || isInside(child, parent);

// Agent worktrees are direct children of <main>/.worktrees; review copies live under the temp folder.
export function allowedRoot(path, { mainRoot, temp }) {
  const worktrees = join(mainRoot, '.worktrees');
  if (comparable(dirname(path)) === comparable(worktrees) && !basename(path).startsWith('.')) return 'worktrees';
  if (temp && isInside(path, temp)) return 'temp';
  return null;
}

// main, protectedBranches and environmentBranches, with the push hook's own policy validation.
export const protectedBranch = (branch, policy) => Boolean(branch) && (isProtectedBranch(branch, policy) || isEnvironmentBranch(branch, policy));

// OPEN wins, then MERGED, then CLOSED; PRs from forks with the same branch name are ignored.
export function summarizePrs(rows) {
  if (!Array.isArray(rows)) return null;
  const own = rows.filter(row => row && !row.isCrossRepository && Number.isSafeInteger(row.number));
  for (const state of ['OPEN', 'MERGED', 'CLOSED']) {
    const match = own.filter(row => row.state === state).sort((a, b) => b.number - a.number)[0];
    if (match) return { state, number: match.number, heads: own.map(row => row.headRefOid).filter(Boolean),
      mergedHeads: own.filter(row => row.state === 'MERGED').map(row => row.headRefOid).filter(Boolean) };
  }
  return { state: 'NONE', number: null, heads: [], mergedHeads: [] };
}

// portable-workflows writes JSON with status active|paused|done; a Markdown handoff counts only
// with an explicit `status:` line. Anything else is an unreadable status and keeps the worktree.
export function parseHandoff(file, text) {
  if (text === null || text === undefined) return { file, status: 'unknown', next: null, owner: null };
  if (file.endsWith('.json')) {
    try {
      const record = JSON.parse(text);
      const status = ['active', 'paused', 'done'].includes(record?.status) ? record.status : 'unknown';
      return { file, status, next: typeof record.next === 'string' ? record.next : null, owner: typeof record.owner === 'string' ? record.owner : null,
        worktree: typeof record.worktree === 'string' ? record.worktree : null };
    } catch { return { file, status: 'unknown', next: null, owner: null }; }
  }
  const status = /^[\s>*_-]*status[*_]*\s*:[\s*_`]*(active|paused|done)\b/im.exec(text)?.[1]?.toLowerCase() ?? 'unknown';
  const next = /^[\s>*_-]*(?:next|nästa steg)[*_]*\s*:[\s*_]*(.+)$/im.exec(text)?.[1]?.trim() ?? null;
  return { file, status, next, owner: null };
}

// The strictest status wins: active, paused, unreadable, done.
export function summarizeHandoffs(records) {
  if (!records.length) return null;
  const rank = { active: 0, paused: 1, unknown: 2, done: 3 };
  const first = [...records].sort((a, b) => rank[a.status] - rank[b.status])[0];
  return { status: first.status, next: first.next, owner: first.owner, file: first.file, files: records.map(record => record.file) };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const shorten = (text, max = 120) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

// One decision per worktree. `remove` and `prune` are the only writing actions.
export function decideWorktree(info, { policy, maxAgeMs = DETACHED_MAX_AGE_MS } = {}) {
  const keep = reason => ({ action: 'keep', reason });
  // Removal needs a finished handoff (or none) in addition to the finished PR or branch.
  const finished = reason => {
    const handoff = info.handoff;
    if (!handoff || handoff.status === 'done') return { action: 'remove', reason };
    if (handoff.status === 'unknown') return keep(`överlämning utan läsbar status: ${basename(handoff.file)}`);
    return keep(`överlämning ${handoff.status}: ${shorten(handoff.next || '(inget nästa steg)')}`);
  };
  if (info.main) return keep('huvudcheckout');
  if (!info.root) return { action: 'list', reason: 'utanför .worktrees/ och temp: listas bara' };
  if (info.locked) return keep('låst worktree');
  if (info.prunable) return { action: 'prune', reason: 'mappen saknas: registreringen tas bort för just denna sökväg' };
  if (info.current) return keep('verktyget körs härifrån');
  if (info.gitdir === null) return keep('gitdir oläsbar');
  if (info.inProgress) return keep(`pågående ${info.inProgress}`);
  if (info.dirty === null) return keep('git status oläsbar');
  if (info.dirty > 0) return keep(`ocommittade ändringar: ${plural(info.dirty, 'fil', 'filer')}`);
  if (info.detached || !info.branch) {
    if (info.root === 'worktrees') return keep('detached under .worktrees/ (bisect, rebase eller switch --detach): behålls alltid');
    if (info.ageMs === null) return keep('detached, ålder oläsbar');
    if (info.ageMs < maxAgeMs) return keep('detached, aktiv senaste 6 timmarna');
    if (info.unpushed !== 0) return keep(info.unpushed === null ? 'detached, kan inte avgöra om HEAD finns på origin' : `detached, ${plural(info.unpushed, 'commit', 'commits')} finns inte på origin`);
    return finished('detached kopia i temp, ingen aktivitet på 6 timmar');
  }
  if (protectedBranch(info.branch, policy)) return keep('skyddad branch eller miljöbranch');
  if (info.pr?.state === 'OPEN') return keep(`öppen PR #${info.pr.number}`);
  if (info.unpushed !== 0) return keep(info.unpushed === null ? 'kan inte avgöra om commits finns på GitHub' : `${plural(info.unpushed, 'commit', 'commits')} finns inte på GitHub`);
  // Commits pushed after a merged PR (and in no PR yet) keep the worktree.
  if (info.pr?.state === 'MERGED') return info.merged === true || info.pr.mergedHeads?.includes(info.head)
    ? finished(`PR #${info.pr.number} mergad`) : keep(`nya commits efter mergad PR #${info.pr.number}`);
  if (info.pr?.state === 'CLOSED') return finished(`PR #${info.pr.number} stängd`);
  // Without a PR only a [gone] upstream proves the branch was pushed and later deleted on origin.
  if (info.gone) return info.merged === true ? finished('fjärrbranch borta ([gone]) och HEAD nådd från origin/main')
    : keep('fjärrbranch borta men HEAD finns inte i origin/main');
  if (info.remote === false) return keep('aldrig pushad');
  if (!info.pr) return keep('PR-status oläsbar');
  if (info.merged !== true) return keep('branch utan PR och inte mergad');
  return keep('branch utan PR, fjärrbranchen finns kvar');
}

export function decideBranch(branch, { policy, checkedOut, merged, mainTip = null }) {
  if (protectedBranch(branch.name, policy)) return { action: 'keep', reason: 'skyddad branch eller miljöbranch' };
  const where = checkedOut.get(branch.name);
  if (where) return { action: 'keep', reason: `utcheckad i ${where}` };
  // A branch exactly at origin/main has no own commits yet: most likely just created for new work.
  if (mainTip && branch.sha === mainTip) return { action: 'keep', reason: 'pekar på origin/main utan egna commits (ny branch?)' };
  if (!merged.has(branch.name)) return branch.gone
    ? { action: 'keep', reason: 'upstream borta men inte mergad: gör bundle-backup innan radering' }
    : { action: 'keep', reason: 'inte mergad i origin/main' };
  if (branch.worktree) return { action: 'delete', reason: 'mergad i origin/main; worktreen tas bort' };
  if (branch.gone || branch.remote) return { action: 'delete', reason: 'mergad i origin/main' };
  return { action: 'keep', reason: 'aldrig pushad' };
}

// ---- Adapters -------------------------------------------------------------------------------

function runner(command) {
  return (args, options = {}) => {
    const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 << 20, windowsHide: true, timeout: 120_000, ...options });
    return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '', error: result.error ?? null };
  };
}

// Links (symlinks and Windows junctions) are never followed; node_modules and .git are not entered.
function findLinks(root, depth = LINK_SCAN_DEPTH) {
  const links = [];
  const walk = (dir, level) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (entry.name === '.git') continue;
      const path = join(dir, entry.name);
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      let stat;
      try { stat = lstatSync(path); } catch { continue; }
      if (stat.isSymbolicLink()) {
        let target = null;
        try { target = resolve(dirname(path), readlinkSync(path)); } catch {}
        links.push({ path, target });
      } else if (stat.isDirectory() && entry.name !== 'node_modules' && level < depth) walk(path, level + 1);
    }
  };
  walk(root, 1);
  return links;
}

// Files, bytes and newest mtime below dir without following links; null when dir is missing.
function scanTree(dir, limit = SCAN_LIMIT) {
  let root;
  try { root = lstatSync(dir); } catch { return null; }
  if (!root.isDirectory()) return null;
  const totals = { files: 0, bytes: 0, newestMs: root.mtimeMs, truncated: false };
  const stack = [dir];
  let seen = 0;
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try { entries = readdirSync(current, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (++seen > limit) { totals.truncated = true; return totals; }
      const path = join(current, entry.name);
      let stat;
      try { stat = lstatSync(path); } catch { continue; }
      totals.newestMs = Math.max(totals.newestMs, stat.mtimeMs);
      if (stat.isDirectory()) stack.push(path);
      else { totals.files += 1; totals.bytes += stat.size; }
    }
  }
  return totals;
}

// Newest mtime among the worktree's top-level entries (not following links, .git excluded).
function topLevelNewestMs(root) {
  let newest = null;
  let entries;
  try { entries = readdirSync(root); } catch { return null; }
  for (const name of entries) {
    if (name === '.git') continue;
    try { const mtime = lstatSync(join(root, name)).mtimeMs; newest = newest === null ? mtime : Math.max(newest, mtime); } catch {}
  }
  return newest;
}

function move(source, target) {
  mkdirSync(dirname(target), { recursive: true });
  try { renameSync(source, target); }
  catch (error) {
    if (error.code !== 'EXDEV') throw error;
    cpSync(source, target, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true });
    rmSync(source, { recursive: true });
  }
}

export const realFs = {
  mtimeMs: path => { try { return statSync(path).mtimeMs; } catch { return null; } },
  exists: path => existsSync(path),
  isFile: path => { try { const stat = lstatSync(path); return stat.isFile() && !stat.isSymbolicLink(); } catch { return false; } },
  readText: (path, maxBytes = HANDOFF_MAX_BYTES) => {
    try { if (lstatSync(path).size > maxBytes) return null; return readFileSync(path, 'utf8'); } catch { return null; }
  },
  listDir: path => { try { return readdirSync(path); } catch { return []; } },
  scanTree,
  topLevelNewestMs,
  findLinks,
  unlink: path => unlinkSync(path),
  move,
  appendText: (path, text) => { mkdirSync(dirname(path), { recursive: true }); appendFileSync(path, text, 'utf8'); },
};

// ---- Inspection -----------------------------------------------------------------------------

const ok = result => !result.error && result.status === 0;
const firstLine = result => (result.error?.message || result.stderr || result.stdout || '').trim().split(/\r?\n/)[0] || `status ${result.status}`;

export function localDate(ms) {
  const date = new Date(ms);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

// `.git` in a linked worktree is a file `gitdir: <path>` pointing into <common>/worktrees/<id>.
function gitdirOf(path, fs) {
  const text = fs.readText(join(path, '.git'), 4096);
  const match = text && /^gitdir:\s*(.+?)\s*$/m.exec(text);
  return match ? resolve(path, match[1]) : null;
}

function loadHandoffs(mainRoot, fs) {
  const directory = join(mainRoot, '.worktrees', '.handoffs');
  const files = fs.listDir(directory)
    .filter(name => HANDOFF_EXTENSIONS.some(extension => name.endsWith(extension)) && !name.startsWith('.'))
    .map(name => join(directory, name)).filter(file => fs.isFile(file));
  return { directory, records: files.map(file => parseHandoff(file, fs.readText(file))) };
}

// Handoffs named after the worktree folder, plus JSON handoffs whose `worktree` is this path.
function handoffsFor(path, root, handoffs) {
  const names = root === 'worktrees' ? new Set(HANDOFF_EXTENSIONS.map(extension => comparable(join(handoffs.directory, `${basename(path)}${extension}`)))) : new Set();
  return summarizeHandoffs(handoffs.records.filter(record => names.has(comparable(record.file))
    || (record.worktree && comparable(resolve(record.worktree)) === comparable(path))));
}

export function inspect({ git, gh, fs, now, cwd, temp, policy, apply }) {
  const listed = git(['worktree', 'list', '--porcelain'], { cwd });
  if (!ok(listed)) throw new Error(`git worktree list misslyckades: ${firstLine(listed)}`);
  const entries = parseWorktrees(listed.stdout);
  if (!entries.length) throw new Error('git worktree list gav ingen huvudcheckout');
  const mainRoot = resolve(entries[0].path);
  const at = (args) => git(args, { cwd: mainRoot });
  const mainBranch = policy?.branch ?? 'main';

  let fetched = false;
  if (apply) {
    const fetch = at(['fetch', '--prune', 'origin']);
    if (!ok(fetch)) throw new Error(`git fetch --prune origin misslyckades: ${firstLine(fetch)}`);
    fetched = true;
  }
  const fetchMtime = fs.mtimeMs(join(mainRoot, '.git', 'FETCH_HEAD'));
  const mainRef = at(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${mainBranch}`]);
  const originMain = ok(mainRef);
  const mainTip = originMain ? mainRef.stdout.trim() || null : null;

  const remoteRefs = at(['for-each-ref', 'refs/remotes/origin', '--format=%(refname)']);
  if (!ok(remoteRefs)) throw new Error(`git for-each-ref refs/remotes/origin misslyckades: ${firstLine(remoteRefs)}`);
  const remoteBranches = new Set(remoteRefs.stdout.split(/\r?\n/).filter(Boolean).map(ref => ref.replace(/^refs\/remotes\/origin\//, '')));

  const refs = at(['for-each-ref', 'refs/heads', '--format=%(refname:short)%09%(objectname)%09%(upstream:short)%09%(upstream:track)']);
  if (!ok(refs)) throw new Error(`git for-each-ref misslyckades: ${firstLine(refs)}`);
  const localBranches = refs.stdout.split(/\r?\n/).filter(Boolean).map(line => {
    const [name, sha = '', upstream = '', track = ''] = line.split('\t');
    return { name, sha: sha || null, upstream: upstream || null, gone: track.includes('gone'), remote: remoteBranches.has(name) };
  });
  const goneBranches = new Set(localBranches.filter(branch => branch.gone).map(branch => branch.name));
  const handoffs = loadHandoffs(mainRoot, fs);

  const prCache = new Map();
  const prFor = branch => {
    if (!prCache.has(branch)) {
      const result = gh(['pr', 'list', '-R', policy.repository, '--head', branch, '--state', 'all', '--limit', '30',
        '--json', 'number,state,mergedAt,headRefOid,isCrossRepository'], { cwd: mainRoot });
      let rows = null;
      if (ok(result)) { try { rows = JSON.parse(result.stdout); } catch {} }
      prCache.set(branch, summarizePrs(rows));
    }
    return prCache.get(branch);
  };
  const mergedIntoMain = sha => {
    if (!originMain || !sha) return null;
    const result = at(['merge-base', '--is-ancestor', sha, `refs/remotes/origin/${mainBranch}`]);
    if (result.status === 0) return true;
    if (result.status === 1) return false;
    return null;
  };
  // Commits reachable from HEAD but from no origin ref; a PR head on GitHub also counts as present.
  const unpushedCount = (sha, prHeads = []) => {
    if (!sha) return null;
    if (prHeads.includes(sha)) return 0;
    const result = at(['rev-list', '--count', sha, '--not', '--remotes=origin']);
    if (!ok(result)) return null;
    const count = Number.parseInt(result.stdout.trim(), 10);
    return Number.isSafeInteger(count) ? count : null;
  };

  const worktrees = entries.map(entry => {
    const path = resolve(entry.path);
    const info = { path, display: isInside(path, mainRoot) ? relative(mainRoot, path).split('\\').join('/') : path,
      head: entry.head, branch: entry.branch, detached: entry.detached || !entry.branch, main: entry.main,
      locked: entry.locked, prunable: entry.prunable, root: entry.main ? null : allowedRoot(path, { mainRoot, temp }),
      current: !entry.main && isSameOrInside(cwd, path), gitdir: null, inProgress: null, gone: false, dirty: null, ageMs: null,
      cache: null, handoff: null, remote: null, merged: null, pr: null, unpushed: null };
    if (!entry.main && info.root && !entry.prunable) {
      info.gitdir = gitdirOf(path, fs);
      if (info.gitdir) info.inProgress = IN_PROGRESS.find(([name]) => fs.exists(join(info.gitdir, name)))?.[1] ?? null;
      // --no-optional-locks: no index refresh and no index.lock in someone else's worktree.
      const status = git(['--no-optional-locks', 'status', '--porcelain'], { cwd: path });
      info.dirty = ok(status) ? status.stdout.split(/\r?\n/).filter(Boolean).length : null;
      info.cache = fs.scanTree(join(path, '.cache'));
      // Last activity, not creation: git metadata the worktree writes, top-level entries and .cache/.
      const times = [fs.mtimeMs(join(path, '.git')), fs.topLevelNewestMs(path), info.cache?.newestMs ?? null,
        ...(info.gitdir ? GITDIR_ACTIVITY.map(name => fs.mtimeMs(join(info.gitdir, name))) : [])].filter(time => typeof time === 'number');
      info.ageMs = times.length ? Math.max(0, now() - Math.max(...times)) : null;
      info.handoff = handoffsFor(path, info.root, handoffs);
      if (info.branch) {
        info.gone = goneBranches.has(info.branch);
        info.remote = remoteBranches.has(info.branch);
        info.merged = mergedIntoMain(entry.head);
        info.pr = protectedBranch(info.branch, policy) ? null : prFor(info.branch);
      }
      info.unpushed = unpushedCount(entry.head, info.pr?.heads);
    }
    return { ...info, ...decideWorktree(info, { policy }) };
  });

  // Branches stay protected while a kept worktree has them checked out.
  const checkedOut = new Map(worktrees.filter(w => w.branch && w.action !== 'remove').map(w => [w.branch, w.display]));
  const removedWith = new Map(worktrees.filter(w => w.branch && w.action === 'remove').map(w => [w.branch, w.display]));
  const mergedList = originMain ? at(['for-each-ref', `--merged=refs/remotes/origin/${mainBranch}`, 'refs/heads', '--format=%(refname:short)']) : null;
  const merged = new Set(mergedList && ok(mergedList) ? mergedList.stdout.split(/\r?\n/).filter(Boolean) : []);
  const branches = localBranches.map(local => {
    const branch = { ...local, worktree: removedWith.get(local.name) ?? null };
    return { ...branch, ...decideBranch(branch, { policy, checkedOut, merged, mainTip }) };
  });

  return { mainRoot, apply, fetched, fetchAgeMs: fetchMtime === null ? null : Math.max(0, now() - fetchMtime),
    originMain, worktrees, branches };
}

// ---- Apply ----------------------------------------------------------------------------------

const README_HEADER = date => `# Återställning ${date}\n\nÄgare: Jakob. Syfte: ignorerat innehåll (.cache/) från worktrees som tools/clean-worktrees.mjs tog bort. `
  + 'Gallring: när Jakob har bedömt innehållet.\n\n';

// Moves a non-empty .cache/ out of the worktree before removal; returns the target or throws.
function rescueCache(worktree, { fs, recoveryDir, date, stamp }) {
  const day = join(recoveryDir, date);
  const base = join(day, 'worktree-cache', basename(worktree.path));
  let target = base;
  for (let n = 2; fs.exists(target); n++) target = `${base}-${n}`;
  fs.move(join(worktree.path, '.cache'), target);
  const readme = join(day, 'README.md');
  const line = `- \`${relative(day, target).split('\\').join('/')}/\`: .cache/ (${plural(worktree.cache.files, 'fil', 'filer')}) från ${worktree.path}`
    + ` (branch ${worktree.branch ?? 'detached'}, HEAD ${worktree.head ?? '?'}), flyttad ${stamp} före borttagning: ${worktree.reason}.\n`;
  try { fs.appendText(readme, (fs.exists(readme) ? '' : README_HEADER(date)) + line); }
  catch (error) { worktree.note = `README kunde inte skrivas (${error.code ?? error.message})`; }
  return target;
}

export function applyPlan(plan, { git, fs, recoveryDir, now = Date.now }) {
  const at = args => git(args, { cwd: plan.mainRoot });
  const failures = [];
  const removed = new Set();
  const date = localDate(now()), stamp = new Date(now()).toISOString();

  for (const worktree of plan.worktrees.filter(w => w.action === 'remove')) {
    // Unlink links that leave the worktree (shared node_modules junctions) without following them.
    try {
      for (const link of fs.findLinks(worktree.path)) {
        if (link.target && isSameOrInside(link.target, worktree.path)) continue;
        fs.unlink(link.path);
      }
    } catch (error) {
      worktree.result = `misslyckades: kunde inte lossa länk (${error.code ?? error.message})`;
      failures.push(worktree.display);
      continue;
    }
    if (worktree.cache?.files > 0 || worktree.cache?.truncated) {
      try { worktree.rescued = rescueCache(worktree, { fs, recoveryDir, date, stamp }); }
      catch (error) {
        worktree.result = `behålls: .cache/ kunde inte flyttas till ${recoveryDir} (${error.code ?? error.message})`;
        failures.push(worktree.display);
        continue;
      }
      if (worktree.note) failures.push(join(recoveryDir, date, 'README.md'));
    }
    const result = at(['worktree', 'remove', worktree.path]);
    if (!ok(result)) {
      const message = firstLine(result);
      worktree.result = LOCKED.test(message)
        ? `misslyckades: mappen är låst; kör om verktyget när processen släppt ${worktree.path}` : `misslyckades: ${message}`;
      // Put .cache/ back if the folder survived intact enough to hold it.
      if (worktree.rescued && fs.exists(worktree.path) && !fs.exists(join(worktree.path, '.cache'))) {
        try { fs.move(worktree.rescued, join(worktree.path, '.cache')); worktree.rescued = null; }
        catch (error) { worktree.result += `; .cache/ ligger kvar i ${worktree.rescued} (${error.code ?? error.message})`; }
      }
      failures.push(worktree.display);
      continue;
    }
    if (fs.exists(worktree.path)) {
      worktree.result = `avregistrerad, men mappen finns kvar; ta bort ${worktree.path} när processen släppt den`;
      failures.push(worktree.display);
    } else worktree.result = 'borttagen';
    removed.add(worktree.path);
    // Only handoffs that allowed the removal (missing or done) can be here.
    worktree.handoffs = [];
    for (const file of worktree.handoff?.files ?? []) {
      try { fs.unlink(file); worktree.handoffs.push(basename(file)); }
      catch (error) { worktree.result += `; överlämningen ${basename(file)} kunde inte raderas (${error.code ?? error.message})`; failures.push(file); }
    }
  }
  // Per path, never the repository-wide `git worktree prune`.
  for (const worktree of plan.worktrees.filter(w => w.action === 'prune')) {
    const result = at(['worktree', 'remove', worktree.path]);
    worktree.result = ok(result) ? 'avregistrerad (mappen saknades)' : `misslyckades: ${firstLine(result)}`;
    if (!ok(result)) failures.push(worktree.display);
  }
  for (const branch of plan.branches.filter(b => b.action === 'delete')) {
    const owner = branch.worktree && plan.worktrees.find(w => w.display === branch.worktree);
    if (owner && !removed.has(owner.path)) { branch.result = 'hoppad över: worktreen finns kvar'; failures.push(branch.name); continue; }
    const result = at(['branch', '-d', branch.name]);
    if (ok(result)) { branch.result = 'borttagen'; continue; }
    const message = firstLine(result);
    branch.result = /not fully merged/i.test(message)
      ? 'misslyckades: inte mergad i huvudcheckoutens HEAD; kör git pull --ff-only där och kör om'
      : `misslyckades: ${message}`;
    failures.push(branch.name);
  }
  return { failures };
}

// ---- Report ---------------------------------------------------------------------------------

export function formatAge(ms) {
  if (ms === null || ms === undefined) return '-';
  const hours = ms / 3600_000;
  if (hours < 1) return `${Math.round(ms / 60_000)} min`;
  if (hours < 48) return `${Math.round(hours)} h`;
  return `${Math.round(hours / 24)} d`;
}

function table(header, rows) {
  const widths = header.map((title, i) => Math.max(title.length, ...rows.map(row => String(row[i]).length)));
  const line = row => row.map((cell, i) => String(cell).padEnd(widths[i])).join('  ').trimEnd();
  return [line(header), line(widths.map(width => '-'.repeat(width))), ...rows.map(line)].join('\n');
}

const ACTIONS = { remove: 'TAS BORT', prune: 'AVREGISTRERAS', keep: 'behålls', list: 'listas', delete: 'TAS BORT' };
const label = item => item.result ?? ACTIONS[item.action];
const cacheCell = cache => (!cache ? '-' : `${cache.files}${cache.truncated ? '+' : ''}`);

export function formatReport(plan) {
  const out = [];
  if (plan.apply) out.push('Städning (--apply): git fetch --prune origin kördes före besluten.');
  else {
    out.push('Rapportläge: inget skrivs (ingen fetch, git status med --no-optional-locks). Kör med --apply för att hämta och städa.');
    out.push(plan.fetchAgeMs === null ? 'Fjärrinfo: ingen fetch registrerad; remote- och mergestatus kan vara gammal.'
      : `Fjärrinfo från senaste fetch för ${formatAge(plan.fetchAgeMs)} sedan; remote- och mergestatus kan vara gammal.`);
  }
  if (plan.recoveryDir) out.push(`Återställningsmapp för .cache/: ${plan.recoveryDir}`);
  if (!plan.originMain) out.push('origin/main saknas lokalt: ingen branch räknas som mergad.');
  out.push('', 'Worktrees (Ålder = senaste aktivitet; .cache = filer i arbetskopians .cache/)');
  out.push(table(['Åtgärd', 'Worktree', 'Branch', 'Ålder', 'Ändr.', '.cache', 'Remote', 'PR', 'Orsak'], plan.worktrees.map(w => [
    label(w), w.display, w.branch ?? '(detached)', formatAge(w.ageMs), w.dirty ?? '-', cacheCell(w.cache),
    w.remote === null ? '-' : w.remote ? 'ja' : w.gone ? 'gone' : 'nej', w.pr ? (w.pr.number ? `#${w.pr.number} ${w.pr.state}` : 'ingen') : '-',
    w.reason + (w.rescued ? `; .cache/ flyttad till ${w.rescued}` : '') + (w.note ? `; ${w.note}` : '')
      + (w.handoffs?.length ? `; överlämning raderad: ${w.handoffs.join(', ')}` : '')])));
  out.push('', 'Lokala brancher');
  out.push(table(['Åtgärd', 'Branch', 'Upstream', 'Orsak'], plan.branches.map(b => [
    label(b), b.name, b.upstream ? `${b.upstream}${b.gone ? ' [gone]' : ''}` : '-', b.reason])));
  const count = (list, action) => list.filter(item => item.action === action).length;
  const moving = plan.worktrees.filter(w => w.action === 'remove' && (w.cache?.files > 0 || w.cache?.truncated)).length;
  out.push('', `Sammanfattning: ${count(plan.worktrees, 'remove')} worktrees att ta bort (${moving} med .cache/ att flytta), `
    + `${count(plan.worktrees, 'prune')} registreringar utan mapp, ${count(plan.branches, 'delete')} brancher att radera, `
    + `${plan.worktrees.filter(w => w.action === 'keep' && !w.main).length} worktrees behålls, ${count(plan.worktrees, 'list')} listas bara.`);
  if (plan.failures) out.push(plan.failures.length ? `Misslyckades: ${plan.failures.join(', ')}` : 'Inga misslyckanden.');
  return out.join('\n');
}

export function toJson(plan) {
  const worktrees = plan.worktrees.map(({ pr, ...w }) => ({ ...w, pr: pr ? { state: pr.state, number: pr.number } : null }));
  return JSON.stringify({ ...plan, worktrees }, null, 2);
}

// ---- Entry ----------------------------------------------------------------------------------

export function main({ argv = process.argv.slice(2), git = runner('git'), gh = runner('gh'), fs = realFs, now = Date.now,
  cwd = process.cwd(), temp = tmpdir(), policy, log = line => console.log(line), error = line => console.error(line) } = {}) {
  let command;
  try { command = parseCommand(argv); } catch { error(USAGE); return 2; }
  if (command.help) { log(USAGE); return 0; }
  policy ??= JSON.parse(readFileSync(new URL('./repository-policy.json', import.meta.url), 'utf8'));
  let plan;
  try { plan = inspect({ git, gh, fs, now, cwd, temp, policy, apply: command.apply }); }
  catch (failure) { error(`clean-worktrees: ${failure.message}`); return command.apply ? 1 : 2; }
  // Default: the sibling folder START-HERE names (<parent-of-repo>/scoutgaming-recovery, per machine), never inside the repo.
  plan.recoveryDir = resolve(cwd, command.recoveryDir ?? join(plan.mainRoot, '..', 'scoutgaming-recovery'));
  if (isSameOrInside(plan.recoveryDir, plan.mainRoot)) { error(`clean-worktrees: --recovery-dir måste ligga utanför repot: ${plan.recoveryDir}`); return 2; }
  if (command.apply) plan.failures = applyPlan(plan, { git, fs, recoveryDir: plan.recoveryDir, now }).failures;
  log(command.json ? toJson(plan) : formatReport(plan));
  return command.apply && plan.failures.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
