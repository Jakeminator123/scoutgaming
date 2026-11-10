#!/usr/bin/env node
// Reports agent worktrees and local branches left behind after delivery, and with --apply removes
// only what it can prove is finished; anything that may be someone else's ongoing work is kept.
//
// A worktree is removed only when it is clean, not locked, not mid-bisect/rebase/merge, all its
// commits are on origin, its handoff (.worktrees/.handoffs/<name>.{json,md}, or any JSON handoff
// whose `worktree` is this path) is missing or `status: done`, nothing in it changed during the last
// 60 minutes, and one of these holds:
//   - it is directly under .worktrees/ or in the temp folder and its PR is MERGED (HEAD in origin/main or equal to a merged PR
//     head) or CLOSED (not with --auto);
//   - it is directly under .worktrees/ or in the temp folder, its upstream is its own name on origin and [gone] (the
//     branch was pushed under its own name) and HEAD is reachable from origin/main;
//   - it is a detached copy in the system temp folder whose last activity is older than 6 hours.
// An upstream that is another branch (borrowed from another agent) proves nothing: that branch's merge
// says nothing about this worktree. `--finished <name>` (the owner's explicit word) lifts the 60-minute
// and own-name rules for .worktrees/<name> only, and then also removes a never pushed branch whose HEAD
// is in origin/main or a detached copy whose HEAD is in origin/main; it never lifts the other conditions.
// `--merged-pr <nr> --merged-branch <branch>` (tools/merge-pr.mjs, right after a merge) counts as --finished
// for the worktree on that branch and the merger's detached copy merge-<nr>-*, and touches nothing else: no
// other worktree, branch or leftover folder. With --apply it also fast-forwards the main checkout, because
// `git branch -d` compares with its HEAD once the upstream is gone.
// Kept with a reason: the main checkout, worktrees elsewhere (only listed), never pushed branches,
// detached worktrees under .worktrees/ not named so, open PRs, protected and environment branches.
// Untracked empty files whose names are shell fragments (parentheses, quotes, |, <, >, ;, &, `, $) are
// leftovers of a broken shell line: they do not count as changes and are unlinked before removal.
// Folders directly under .worktrees/ that no worktree registration owns are listed; one that holds no
// files (only empty folders and links) is removed with --apply, unlinking links without following them.
// Before removal a .cache/ with files is moved to <recovery>/<YYYY-MM-DD>/worktree-cache/<name>/
// with a README line; if the move fails the worktree is kept. A .cache/ whose top-level entries are all tool output
// (REGENERABLE_CACHE: Atlas and check-all reports) is not moved: it goes with the worktree. A moved .cache/ is kept
// RESCUE_MAX_AGE_DAYS days: --apply (not --merged-pr) removes <recovery>/<YYYY-MM-DD>/worktree-cache/<name>/ once the
// date folder is that old, with its README line, the README when only this tool's header is left and the date folder
// when it is empty. Nothing else in the recovery folder is ever removed; date folders that old with other content
// are listed. Links leaving the worktree (shared
// node_modules junctions) are unlinked without being followed, also when they
// dangle. A registration whose folder is missing is removed per path with `git worktree remove <path>`;
// `git worktree prune` is never run.
// Local branches are deleted with `git branch -d` only when merged into origin/main and either
// removed together with their worktree or known on origin under their own name (remote branch or
// [gone] own upstream).
// Untracked files count whatever status.showUntrackedFiles says: the check runs `status --untracked-files=all`
// and the removal `git -c status.showUntrackedFiles=all worktree remove`, which refuses a file that appeared since.
// `git worktree remove` deletes ignored files without asking: the same status call lists them (--ignored=matching),
// and a manual --apply prints a warning that counts the files each removal deletes.
// `--protect <path>` keeps the worktree at or around that path ("skyddad"), like the folder the tool runs from.
// `--log <file>` appends one line per removal (worktree, rest folder, registration, branch) as it happens, so an
// interrupted run leaves a trace.
// `--auto` is the unattended run that .githooks/pre-commit starts through tools/auto-clean.mjs, from the main
// checkout with `--protect <the committing worktree>`. Nobody's word is behind it, so it takes neither --finished
// nor --merged-pr, and it removes less than a manual --apply:
//   - the 60-minute rule also counts the newest mtime among the tracked files (`git ls-files`), the ignored entries
//     and the folders that hold them;
//   - an ignored entry that is not in REGENERABLE (below) keeps the worktree, and so does an unreadable list; a
//     top-level .cache/ follows its move rule but keeps the worktree when it exceeds 200 MB or 5 000 entries;
//   - a PR closed without merge proves nothing: only a merged PR, or an own-name [gone] upstream with HEAD in
//     origin/main;
//   - a `git fetch --prune` that fails on a held lock (another fetch, e.g. the merge train) is tried once more after
//     5 seconds; if it fails again the run stops before any removal.
// Everything else, the unlinking of links included, is the same code as a manual --apply.
//
// Report mode (no --apply) writes nothing: it runs `git worktree list`, `rev-parse`,
// `for-each-ref`, `merge-base --is-ancestor`, `rev-list --count` and, per worktree,
// `git --no-optional-locks status --porcelain --untracked-files=all --ignored=matching` (no index refresh, no
// index.lock) and, with --auto, `git ls-files`; reads gitdir files, handoffs, .cache/ and the ignored entries through
// the file system; and runs read-only `gh pr list`. It does not fetch, so remote state is as fresh as the last fetch.
// --apply first runs `git fetch --prune origin`.
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmdirSync,
  rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isEnvironmentBranch, isProtectedBranch } from './check-push-target.mjs';

export const DETACHED_MAX_AGE_MS = 6 * 3600_000;
export const RECENT_ACTIVITY_MS = 60 * 60_000;
// --auto: a .cache/ larger than this stays with its worktree instead of growing the recovery folder.
export const CACHE_MAX_BYTES = 200 * 1024 * 1024;
export const CACHE_MAX_ENTRIES = 5000;
export const FETCH_RETRY_MS = 5000;
// Top-level names in a worktree's .cache/ that tools write again (tools/system-map, tools/check-all.mjs): never moved.
export const REGENERABLE_CACHE = Object.freeze(['system-map', 'check-all']);
// A moved .cache/ stays this many days in the recovery folder, counted from its date folder's name.
export const RESCUE_MAX_AGE_DAYS = 7;
// Another git process holds a ref or packed-refs lock (the merge train fetches too).
const LOCK_CONTENTION = /cannot lock ref|unable to create '[^']*\.lock'|another git process seems to be running/i;
// Ignored entries --auto may delete with a worktree, because tracked files or commands recreate them. Anything else
// ignored (test-results/, playwright-report/, apps/admin/data/, .env*, *.log, .claude/, .vercel/, a nested .cache/ …)
// keeps the worktree in --auto. `.turbo/` and a bare `dist/` are not ignored in this repository (they would show as
// untracked and keep the worktree anyway), so they are not listed.
export const REGENERABLE = Object.freeze({
  folders: Object.freeze({
    node_modules: 'npm ci recreates it from the tracked package-lock.json; links to shared dependencies are unlinked, not followed',
    '.next': 'Next.js build output and cache; next build and next dev write it again',
    coverage: 'coverage report that the next test run writes again',
    __pycache__: 'Python bytecode, written again on the next import',
    '.venv': 'Python environment, rebuilt from the tracked requirements.txt',
  }),
  // TypeScript's incremental build cache; Python bytecode outside __pycache__ (not .pyd, a compiled extension).
  files: /\.(?:tsbuildinfo|pyc|pyo)$/,
  paths: Object.freeze({
    'apps/web/tools/dist/': 'written by the tracked apps/web/tools/player-ui-build.mjs',
    'apps/web/next-env.d.ts': 'written by next dev and next build',
  }),
});
const STATUS = Object.freeze(['--no-optional-locks', 'status', '--porcelain', '-z', '--untracked-files=all', '--ignored=matching']);
const ALL_UNTRACKED = Object.freeze(['-c', 'status.showUntrackedFiles=all']);
export const HANDOFF_EXTENSIONS = Object.freeze(['.json', '.md']);
// A name a broken shell line leaves behind, e.g. `console.log(p.number` or `>`.
export const SHELL_FRAGMENT = /[()"'|<>;&`$]/;
const LINK_SCAN_DEPTH = 5;
const SCAN_LIMIT = 20_000;
const HANDOFF_MAX_BYTES = 64 * 1024;
const GITDIR_ACTIVITY = Object.freeze(['HEAD', 'index', 'ORIG_HEAD', join('logs', 'HEAD')]);
const IN_PROGRESS = Object.freeze([['BISECT_LOG', 'bisect'], ['rebase-merge', 'rebase'], ['rebase-apply', 'rebase'],
  ['MERGE_HEAD', 'merge'], ['CHERRY_PICK_HEAD', 'cherry-pick'], ['REVERT_HEAD', 'revert']]);
const LOCKED = /permission denied|access is denied|resource busy|used by another process/i;
const USAGE = 'usage: node tools/clean-worktrees.mjs [--apply] [--auto] [--json] [--recovery-dir <path>] [--protect <path>]... [--log <file>] '
  + '[--finished <name>]... [--merged-pr <nr> --merged-branch <branch>]';

export function parseCommand(argv) {
  const { values } = parseArgs({ args: argv, strict: true, allowPositionals: false, options: {
    apply: { type: 'boolean', default: false }, auto: { type: 'boolean', default: false }, json: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false }, 'recovery-dir': { type: 'string' }, finished: { type: 'string', multiple: true },
    'merged-pr': { type: 'string' }, 'merged-branch': { type: 'string' }, protect: { type: 'string', multiple: true }, log: { type: 'string' },
  } });
  if ((values.protect ?? []).some(path => !path) || values.log === '') throw new Error('--protect and --log take a path');
  const finished = values.finished ?? [];
  if (finished.some(name => !/^[\w.-]+$/.test(name) || name.startsWith('.'))) throw new Error('--finished takes a folder name under .worktrees/');
  const number = values['merged-pr'], branch = values['merged-branch'];
  if ((number === undefined) !== (branch === undefined) || (number !== undefined && !/^[1-9]\d*$/.test(number))) throw new Error('--merged-pr <nr> and --merged-branch <branch> go together');
  if (values.auto && (finished.length || number !== undefined)) throw new Error('--auto takes neither --finished nor --merged-pr');
  return { apply: values.apply, auto: values.auto, json: values.json, help: values.help, recoveryDir: values['recovery-dir'] ?? null, finished,
    afterMerge: number === undefined ? null : { number, branch }, protect: values.protect ?? [], log: values.log ?? null };
}

// An ignored entry of `git status --ignored=matching` ("apps/x/.next/", "a.tsbuildinfo") that a removal may delete in --auto.
export function regenerable(entry) {
  const path = String(entry).split('\\').join('/');
  const segments = path.replace(/\/+$/, '').split('/');
  if (segments.some(segment => Object.hasOwn(REGENERABLE.folders, segment))) return true;
  if (!path.endsWith('/') && REGENERABLE.files.test(segments.at(-1))) return true;
  return Object.keys(REGENERABLE.paths).some(known => (known.endsWith('/') ? path.startsWith(known) || `${path}/` === known : path === known));
}

// The worktree's own top-level .cache/ is moved to the recovery folder, not deleted: it follows its own rule.
export const inWorktreeCache = entry => String(entry).split('\\').join('/').split('/')[0] === '.cache';

// Ignored entries that are neither regenerable nor the moved .cache/: what `git worktree remove` would lose.
export const ignoredMaterial = entries => entries.filter(entry => !inWorktreeCache(entry) && !regenerable(entry));

// `git status --porcelain -z`: entries "XY path"; a rename or copy carries its old path as the next field.
export function parseStatus(text) {
  const fields = String(text).split('\0');
  const entries = [];
  for (let i = 0; i < fields.length; i++) {
    if (fields[i].length < 4) continue;
    const code = fields[i].slice(0, 2);
    entries.push({ code, path: fields[i].slice(3) });
    if (/[RC]/.test(code)) i++;
  }
  return entries;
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
const listSome = (items, max = 3) => items.slice(0, max).join(', ') + (items.length > max ? ` och ${items.length - max} till` : '');
const megabytes = bytes => Math.round(bytes / (1024 * 1024));

// One decision per worktree. `remove` and `prune` are the only writing actions.
export function decideWorktree(info, { policy, auto = false, maxAgeMs = DETACHED_MAX_AGE_MS, recentMs = RECENT_ACTIVITY_MS } = {}) {
  const keep = reason => ({ action: 'keep', reason });
  const strays = info.strays?.length ? `; tom skalrest raderas: ${info.strays.join(', ')}` : '';
  // Removal needs a finished handoff (or none) and an hour of quiet, in addition to the finished PR or branch.
  const finished = reason => {
    const handoff = info.handoff;
    if (handoff && handoff.status === 'unknown') return keep(`överlämning utan läsbar status: ${basename(handoff.file)}`);
    if (handoff && handoff.status !== 'done') return keep(`överlämning ${handoff.status}: ${shorten(handoff.next || '(inget nästa steg)')}`);
    if (!info.explicit) {
      if (typeof info.ageMs !== 'number') return keep('senaste aktivitet oläsbar');
      if (info.ageMs < recentMs) return keep(`aktivitet för ${formatAge(info.ageMs)} sedan (under ${Math.round(recentMs / 60_000)} min): kan vara pågående arbete; `
        + `--finished ${basename(info.path ?? '')} om den är din och klar`);
    }
    // Unattended: `git worktree remove` would delete ignored work without asking, and .cache/ moves must stay bounded.
    if (auto) {
      if (!Array.isArray(info.ignored)) return keep('ignorerade filer kunde inte listas');
      const material = info.material ?? ignoredMaterial(info.ignored);
      if (material.length) return keep(`ignorerat material som git worktree remove raderar utan att fråga: ${listSome(material)}; `
        + 'flytta det som behövs till återställningsmappen, eller kör --apply för hand');
      const cache = info.cache;
      if (cache && (cache.truncated || cache.entries > CACHE_MAX_ENTRIES || cache.bytes > CACHE_MAX_BYTES)) {
        return keep(`.cache/ för stor för återställningsmappen (${cache.entries ?? '?'}${cache.truncated ? '+' : ''} poster, ${megabytes(cache.bytes)} MB; `
          + `gräns ${CACHE_MAX_ENTRIES} poster och ${megabytes(CACHE_MAX_BYTES)} MB): flytta eller radera den för hand`);
      }
    }
    return { action: 'remove', reason: reason + strays };
  };
  if (info.main) return keep('huvudcheckout');
  if (!info.root) return { action: 'list', reason: 'utanför .worktrees/ och temp: listas bara' };
  if (info.locked) return keep('låst worktree');
  if (info.prunable) return { action: 'prune', reason: 'mappen saknas: registreringen tas bort för just denna sökväg' };
  if (info.current) return keep('verktyget körs härifrån');
  if (info.protect) return keep('skyddad (--protect): worktreen där städningen startades');
  if (info.gitdir === null) return keep('gitdir oläsbar');
  if (info.inProgress) return keep(`pågående ${info.inProgress}`);
  if (info.dirty === null) return keep('git status oläsbar');
  if (info.dirty > 0) return keep(`ocommittade ändringar: ${plural(info.dirty, 'fil', 'filer')}`);
  if (info.detached || !info.branch) {
    if (info.root === 'worktrees') return info.explicit && info.merged === true ? finished('uttryckligen klar: detached kopia vars HEAD finns i origin/main')
      : keep('detached under .worktrees/ (bisect, rebase eller switch --detach): behålls alltid');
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
  // A PR closed without merge is the owner's word in a manual run; unattended only merged work counts.
  if (info.pr?.state === 'CLOSED') {
    if (!auto) return finished(`PR #${info.pr.number} stängd`);
    return info.gone && info.merged === true ? finished(`PR #${info.pr.number} stängd, fjärrbranch borta ([gone]) och HEAD nådd från origin/main`)
      : keep(`PR #${info.pr.number} stängd utan merge: --auto tar bara bort mergat arbete; kör --apply för hand om det är klart`);
  }
  // Without a PR only an own-name [gone] upstream proves the branch was pushed and later deleted on origin.
  if (info.gone) return info.merged === true ? finished('fjärrbranch borta ([gone]) och HEAD nådd från origin/main')
    : keep('fjärrbranch borta men HEAD finns inte i origin/main');
  if (info.remote === false) {
    if (info.explicit && info.merged === true) return finished('uttryckligen klar (--finished): HEAD nådd från origin/main, branchen aldrig pushad under eget namn');
    if (info.borrowed) return keep(`aldrig pushad under eget namn (upstream ${info.borrowed} är borta); att HEAD nås från origin/main bevisar inte att arbetet är klart`);
    return keep('aldrig pushad');
  }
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
  if (branch.borrowed) return { action: 'keep', reason: `aldrig pushad under eget namn (upstream ${branch.borrowed} är borta)` };
  return { action: 'keep', reason: 'aldrig pushad' };
}

// A folder directly under .worktrees/ without a registration: removed only when it holds no files.
export function decideRest(rest) {
  if (!rest.scan) return { action: 'keep', reason: 'kunde inte läsas' };
  if (rest.scan.truncated) return { action: 'keep', reason: 'för stor att gå igenom: flytta eller radera för hand' };
  if (rest.scan.files > 0) return { action: 'keep', reason: `${plural(rest.scan.files, 'fil', 'filer')} utan worktree: flytta det som behövs till återställningsmappen, radera sedan för hand` };
  return { action: 'remove', reason: `tom rest${rest.scan.links.length ? ` med ${plural(rest.scan.links.length, 'länk', 'länkar')} som lossas utan att följas` : ''}` };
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

// Files, entries (files, folders and links), bytes and newest mtime below dir without following links; null when dir
// is missing. `truncated` once more than `limit` entries were seen.
function scanTree(dir, limit = SCAN_LIMIT) {
  let root;
  try { root = lstatSync(dir); } catch { return null; }
  if (!root.isDirectory()) return null;
  const totals = { files: 0, entries: 0, bytes: 0, newestMs: root.mtimeMs, truncated: false };
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try { entries = readdirSync(current, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (totals.entries >= limit) { totals.truncated = true; return totals; }
      totals.entries += 1;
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

// What `git worktree remove` deletes among the ignored entries: files below each folder or the file itself; a link
// is unlinked (or removed as a link by git), never followed, so it counts as nothing.
function countIgnored(root, entries, limit = SCAN_LIMIT) {
  const totals = { files: 0, truncated: false, entries: [] };
  for (const entry of entries) {
    const path = join(root, entry.replace(/[\\/]+$/, ''));
    let stat;
    try { stat = lstatSync(path); } catch { continue; }
    if (stat.isSymbolicLink()) continue;
    const scan = stat.isDirectory() ? scanTree(path, limit) : { files: 1, truncated: false };
    if (!scan) continue;
    totals.files += scan.files;
    totals.truncated ||= scan.truncated;
    totals.entries.push({ path: entry, files: scan.files, truncated: scan.truncated });
  }
  return totals;
}

// A folder without registration: files (anything but folders and links) and links, never following a link.
function scanRest(dir, limit = SCAN_LIMIT) {
  try { if (!lstatSync(dir).isDirectory()) return null; } catch { return null; }
  const totals = { files: 0, links: [], truncated: false };
  const stack = [dir];
  let seen = 0;
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try { entries = readdirSync(current, { withFileTypes: true }); } catch { totals.truncated = true; return totals; }
    for (const entry of entries) {
      if (++seen > limit) { totals.truncated = true; return totals; }
      const path = join(current, entry.name);
      let stat;
      try { stat = lstatSync(path); } catch { totals.files += 1; continue; }
      if (stat.isSymbolicLink()) totals.links.push(path);
      else if (stat.isDirectory()) stack.push(path);
      else totals.files += 1;
    }
  }
  return totals;
}

// Removes a tree of empty folders bottom-up; links are unlinked (a junction's target is untouched) and any
// file stops the removal before it is touched.
function removeEmptyTree(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    const stat = lstatSync(path);
    if (stat.isSymbolicLink()) unlinkSync(path);
    else if (stat.isDirectory()) removeEmptyTree(path);
    else throw Object.assign(new Error(`fil i resten: ${path}`), { code: 'ENOTEMPTY' });
  }
  rmdirSync(dir);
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

// --auto: newest mtime among the given paths (tracked files, ignored entries) and the folders that hold them, not
// following links.
function trackedNewestMs(root, paths) {
  let newest = null;
  const look = path => { try { const mtime = lstatSync(join(root, path)).mtimeMs; newest = newest === null ? mtime : Math.max(newest, mtime); } catch {} };
  const folders = new Set();
  for (const path of paths) { look(path); folders.add(dirname(path)); }
  for (const folder of folders) look(folder);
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
  // A real folder: a link or junction to a folder is not one.
  isFolder: path => { try { const stat = lstatSync(path); return stat.isDirectory() && !stat.isSymbolicLink(); } catch { return false; } },
  readText: (path, maxBytes = HANDOFF_MAX_BYTES) => {
    try { if (lstatSync(path).size > maxBytes) return null; return readFileSync(path, 'utf8'); } catch { return null; }
  },
  listDir: path => { try { return readdirSync(path); } catch { return []; } },
  fileSize: path => { try { const stat = lstatSync(path); return stat.isFile() ? stat.size : null; } catch { return null; } },
  scanTree,
  countIgnored,
  scanRest,
  removeEmptyTree,
  // Links are removed as links, never followed.
  removeTree: path => rmSync(path, { recursive: true, force: true, maxRetries: 2 }),
  writeText: (path, text) => writeFileSync(path, text, 'utf8'),
  topLevelNewestMs,
  trackedNewestMs,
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

const sleepSync = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function inspect({ git, gh, fs, now, cwd, temp, policy, apply, auto = false, finished = [], afterMerge = null, protect = [], sleep = sleepSync }) {
  const listed = git(['worktree', 'list', '--porcelain'], { cwd });
  if (!ok(listed)) throw new Error(`git worktree list misslyckades: ${firstLine(listed)}`);
  const entries = parseWorktrees(listed.stdout);
  if (!entries.length) throw new Error('git worktree list gav ingen huvudcheckout');
  const mainRoot = resolve(entries[0].path);
  const at = (args) => git(args, { cwd: mainRoot });
  const mainBranch = policy?.branch ?? 'main';
  const shielded = protect.map(path => resolve(cwd, path));

  let fetched = false;
  if (apply) {
    let fetch = at(['fetch', '--prune', 'origin']);
    // Unattended: a fetch running at the same moment (the merge train) holds a ref lock; wait once and try again.
    if (!ok(fetch) && auto && LOCK_CONTENTION.test(`${fetch.stderr}\n${fetch.stdout}`)) {
      sleep(FETCH_RETRY_MS);
      fetch = at(['fetch', '--prune', 'origin']);
    }
    if (!ok(fetch)) {
      const reason = String(fetch.stderr).split(/\r?\n/).find(line => /^(?:error|fatal):/.test(line.trim()))?.trim() ?? firstLine(fetch);
      throw new Error(`git fetch --prune origin misslyckades${auto ? ' (inget togs bort)' : ''}: ${reason}`);
    }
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
  // [gone] proves an earlier push only when the upstream is the branch's own name on origin; an upstream
  // borrowed from another branch (git worktree add -b x origin/y) is gone when y is merged, not x.
  const localBranches = refs.stdout.split(/\r?\n/).filter(Boolean).map(line => {
    const [name, sha = '', upstream = '', track = ''] = line.split('\t');
    const gone = track.includes('gone'), own = upstream === `origin/${name}`;
    return { name, sha: sha || null, upstream: upstream || null, gone: gone && own, borrowed: gone && !own ? upstream : null, remote: remoteBranches.has(name) };
  });
  const byName = new Map(localBranches.map(branch => [branch.name, branch]));
  const handoffs = loadHandoffs(mainRoot, fs);
  const worktreesDir = join(mainRoot, '.worktrees');
  const explicit = new Set(finished.map(name => comparable(join(worktreesDir, name))));
  const missing = finished.filter(name => !entries.some(entry => comparable(resolve(entry.path)) === comparable(join(worktreesDir, name))));
  if (missing.length) throw Object.assign(new Error(`--finished: ingen worktree ${missing.map(name => `.worktrees/${name}`).join(', ')}`), { usage: true });
  // The just merged PR's own work: the worktree on its branch and the merger's detached copy.
  const mergedCopy = afterMerge ? new RegExp(`^merge-${afterMerge.number}(-|$)`) : null;
  const mergedWork = (entry, path) => Boolean(afterMerge) && (entry.branch === afterMerge.branch || (!entry.branch && mergedCopy.test(basename(path))));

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
      current: !entry.main && isSameOrInside(cwd, path), protect: !entry.main && shielded.some(shield => isSameOrInside(shield, path)),
      gitdir: null, inProgress: null, gone: false, borrowed: null, dirty: null, ageMs: null,
      cache: null, ignored: null, material: null, handoff: null, remote: null, merged: null, pr: null, unpushed: null, strays: [], explicit: false };
    info.explicit = info.root === 'worktrees' && (explicit.has(comparable(path)) || mergedWork(entry, path));
    if (!entry.main && info.root && !entry.prunable) {
      info.gitdir = gitdirOf(path, fs);
      if (info.gitdir) info.inProgress = IN_PROGRESS.find(([name]) => fs.exists(join(info.gitdir, name)))?.[1] ?? null;
      // --no-optional-locks: no index refresh and no index.lock in someone else's worktree. --untracked-files=all:
      // status.showUntrackedFiles=no in someone's config must not hide an untracked file. --ignored=matching: the
      // entries an ignore pattern matches ("!!"), each folder once and not entered, which `git worktree remove`
      // deletes without asking (`git ls-files -o -i --directory` would also list plain folders that only hold such
      // entries, such as tools/ around tools/__pycache__/, and hide what they are).
      const status = git(STATUS, { cwd: path });
      if (ok(status)) {
        const entries = parseStatus(status.stdout);
        const changes = entries.filter(entry => entry.code !== '!!');
        // An empty untracked file named like a shell fragment carries nothing: listed, unlinked before removal.
        info.strays = changes.filter(change => change.code === '??' && !change.path.endsWith('/') && SHELL_FRAGMENT.test(basename(change.path))
          && fs.fileSize(join(path, change.path)) === 0).map(change => change.path);
        info.dirty = changes.length - info.strays.length;
        info.ignored = entries.filter(entry => entry.code === '!!').map(entry => entry.path);
        info.material = ignoredMaterial(info.ignored);
      }
      info.cache = fs.scanTree(join(path, '.cache'));
      if (info.cache) {
        const names = fs.listDir(join(path, '.cache'));
        info.cache.regenerable = names.length > 0 && names.every(name => REGENERABLE_CACHE.includes(name));
      }
      // Last activity, not creation: git metadata the worktree writes, top-level entries and .cache/.
      const times = [fs.mtimeMs(join(path, '.git')), fs.topLevelNewestMs(path), info.cache?.newestMs ?? null,
        ...(info.gitdir ? GITDIR_ACTIVITY.map(name => fs.mtimeMs(join(info.gitdir, name))) : [])].filter(time => typeof time === 'number');
      // --auto also looks deep in the tree (tracked files and ignored entries, e.g. a fresh .next/ of a running dev
      // server); an unreadable file list makes the activity unreadable, which keeps.
      const tracked = auto ? git(['ls-files', '-z'], { cwd: path }) : null;
      const deep = tracked && ok(tracked) ? fs.trackedNewestMs(path, tracked.stdout.split('\0').filter(Boolean)) : null;
      if (typeof deep === 'number') times.push(deep);
      const fresh = auto && info.ignored?.length ? fs.trackedNewestMs(path, info.ignored.map(entry => entry.replace(/\/+$/, ''))) : null;
      if (typeof fresh === 'number') times.push(fresh);
      info.ageMs = times.length && !(tracked && !ok(tracked)) ? Math.max(0, now() - Math.max(...times)) : null;
      info.handoff = handoffsFor(path, info.root, handoffs);
      if (info.branch) {
        info.gone = byName.get(info.branch)?.gone ?? false;
        info.borrowed = byName.get(info.branch)?.borrowed ?? null;
        info.remote = remoteBranches.has(info.branch);
        info.merged = mergedIntoMain(entry.head);
        info.pr = protectedBranch(info.branch, policy) ? null : prFor(info.branch);
      } else if (info.explicit) info.merged = mergedIntoMain(entry.head);
      info.unpushed = unpushedCount(entry.head, info.pr?.heads);
    }
    return { ...info, ...decideWorktree(info, { policy, auto }) };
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

  // Folders under .worktrees/ that no registration owns (a failed removal, an aborted worktree add).
  const registered = new Set(entries.map(entry => comparable(resolve(entry.path))));
  const rests = fs.listDir(worktreesDir).filter(name => !name.startsWith('.')).map(name => join(worktreesDir, name))
    .filter(path => !registered.has(comparable(path))).map(path => ({ path, display: relative(mainRoot, path).split('\\').join('/'), scan: fs.scanRest(path) }))
    .filter(rest => rest.scan).map(rest => ({ ...rest, ...decideRest(rest) }));

  // The main checkout stays on main: other agents read code there.
  const mainEntry = entries[0];
  const mainCheckout = mainEntry.branch === mainBranch ? null : { branch: mainEntry.branch, head: mainEntry.head };

  return { mainRoot, apply, auto, fetched, fetchAgeMs: fetchMtime === null ? null : Math.max(0, now() - fetchMtime),
    originMain, mainCheckout, worktrees, branches, rests };
}

// After a merge only the PR's own work is touched; everything else waits for a full run, whatever its state.
export function limitToMergedWork(plan) {
  const hold = item => ({ ...item, action: 'keep', reason: `rörs inte efter merge: ${item.reason}` });
  const targets = new Set(plan.worktrees.filter(w => w.explicit && w.action === 'remove').map(w => w.display));
  return { ...plan, worktrees: plan.worktrees.map(w => (['remove', 'prune'].includes(w.action) && !w.explicit ? hold(w) : w)),
    branches: plan.branches.map(b => (b.action === 'delete' && !targets.has(b.worktree) ? hold(b) : b)),
    rests: plan.rests.map(r => (r.action === 'remove' ? hold(r) : r)) };
}

// The ignored files each removal deletes (the moved .cache/ and links aside), for the warning and the result.
export function countIgnoredForRemoval(plan, fs) {
  for (const worktree of plan.worktrees) {
    if (worktree.action === 'remove' && worktree.ignored?.length) worktree.ignoredFiles = fs.countIgnored(worktree.path, worktree.ignored.filter(entry => !inWorktreeCache(entry)));
  }
  return plan;
}

// ---- Apply ----------------------------------------------------------------------------------

const README_PURPOSE = 'Ägare: Jakob. Syfte: ignorerat innehåll (.cache/) från worktrees som tools/clean-worktrees.mjs tog bort.';
const README_HEADER = date => `# Återställning ${date}\n\n${README_PURPOSE} `
  + `Gallring: tools/clean-worktrees.mjs --apply raderar worktree-cache/ ${RESCUE_MAX_AGE_DAYS} dagar efter datumet.\n\n`;

// A .cache/ with files that tools do not write again is moved before the worktree goes.
const needsRescue = worktree => Boolean((worktree.cache?.files > 0 || worktree.cache?.truncated) && !worktree.cache.regenerable);

// The recovery folder's date folders that are RESCUE_MAX_AGE_DAYS old: each moved .cache/ in them (`rescues`, removed
// by --apply) and the folders that hold anything else (`stale`, only listed: their own README says when they go).
// A date folder or a worktree-cache/ that is a link is skipped, so nothing is ever removed through a link.
export function agedRecovery(recoveryDir, { fs, now = Date.now }) {
  const today = Date.parse(`${localDate(now())}T00:00:00Z`);
  const rescues = [], stale = [];
  for (const day of [...fs.listDir(recoveryDir)].sort()) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    const days = Math.round((today - Date.parse(`${day}T00:00:00Z`)) / 86_400_000);
    if (!(days >= RESCUE_MAX_AGE_DAYS) || !fs.isFolder(join(recoveryDir, day))) continue;
    for (const name of fs.isFolder(join(recoveryDir, day, 'worktree-cache')) ? fs.listDir(join(recoveryDir, day, 'worktree-cache')) : []) {
      rescues.push({ day, name, path: join(recoveryDir, day, 'worktree-cache', name), display: `${day}/worktree-cache/${name}`, action: 'remove',
        reason: `flyttad .cache/ äldre än ${RESCUE_MAX_AGE_DAYS} dagar (${days} d)` });
    }
    const other = fs.listDir(join(recoveryDir, day)).filter(name => name !== 'worktree-cache' && name !== 'README.md');
    if (other.length) stale.push({ day, days, entries: other });
  }
  return { rescues, stale };
}

// Removes the aged moved caches, then what only described them: their README lines, a README with nothing but this
// tool's header, an empty worktree-cache/ and an empty date folder.
function expireRescues(rescues, { fs, recoveryDir, note, failures }) {
  for (const rescue of rescues) {
    try { fs.removeTree(rescue.path); rescue.result = 'borttagen'; }
    catch (error) { rescue.result = `misslyckades: ${error.code ?? error.message}`; failures.push(rescue.display); }
    note(`sparad .cache ${rescue.display}: ${rescue.result}`);
  }
  for (const day of new Set(rescues.filter(rescue => rescue.result === 'borttagen').map(rescue => rescue.day))) {
    const folder = join(recoveryDir, day), caches = join(folder, 'worktree-cache'), readme = join(folder, 'README.md');
    try {
      const gone = rescues.filter(rescue => rescue.day === day && rescue.result === 'borttagen').map(rescue => `- \`worktree-cache/${rescue.name}/\`:`);
      const left = fs.listDir(caches).length;
      const text = fs.readText(readme);
      if (typeof text === 'string') {
        const lines = text.split('\n');
        const kept = lines.filter(line => !gone.some(start => line.startsWith(start)));
        const onlyHeader = kept.every(line => !line.trim() || line.startsWith('# Återställning ') || line.startsWith(README_PURPOSE));
        if (onlyHeader && !left) fs.unlink(readme);
        else if (kept.length !== lines.length) fs.writeText(readme, kept.join('\n'));
      }
      if (!left && fs.exists(caches)) fs.removeEmptyTree(caches);
      if (!fs.listDir(folder).length) fs.removeEmptyTree(folder);
    } catch (error) { failures.push(`${day}/README.md`); note(`återställningsmappen ${day}: kunde inte städas (${error.code ?? error.message})`); }
  }
}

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

// --log: one line per step as it happens; a line that cannot be written never stops the cleanup.
function journal(fs, file, now) {
  return line => {
    if (!file) return;
    try { fs.appendText(file, `${new Date(now()).toISOString()} clean-worktrees: ${String(line).replace(/\r?\n/g, ' ')}\n`); } catch {}
  };
}

export function applyPlan(plan, { git, fs, recoveryDir, now = Date.now, logFile = null }) {
  const at = args => git(args, { cwd: plan.mainRoot });
  // `git worktree remove` checks cleanliness with `git status`, which status.showUntrackedFiles=no would blind.
  const removeRegistration = path => at([...ALL_UNTRACKED, 'worktree', 'remove', path]);
  const note = journal(fs, logFile, now);
  const failures = [];
  const removed = new Set();
  const date = localDate(now()), stamp = new Date(now()).toISOString();
  const planned = [[plan.worktrees, 'remove', 'worktrees'], [plan.rests ?? [], 'remove', 'restmappar'], [plan.worktrees, 'prune', 'registreringar utan mapp'],
    [plan.branches, 'delete', 'brancher'], [plan.rescues ?? [], 'remove', 'sparade .cache']].map(([list, action, label]) => [list.filter(item => item.action === action).length, label]).filter(([count]) => count);
  if (planned.length) note(`börjar ta bort ${planned.map(([count, label]) => `${count} ${label}`).join(', ')}`);

  const removeWorktree = worktree => {
    // Unlink links that leave the worktree (shared node_modules junctions) without following them.
    try {
      for (const link of fs.findLinks(worktree.path)) {
        if (link.target && isSameOrInside(link.target, worktree.path)) continue;
        fs.unlink(link.path);
      }
    } catch (error) {
      worktree.result = `misslyckades: kunde inte lossa länk (${error.code ?? error.message})`;
      failures.push(worktree.display);
      return;
    }
    // Empty shell-fragment files would make `git worktree remove` refuse; they hold nothing.
    try { for (const stray of worktree.strays ?? []) fs.unlink(join(worktree.path, stray)); }
    catch (error) {
      worktree.result = `misslyckades: kunde inte radera skalresten (${error.code ?? error.message})`;
      failures.push(worktree.display);
      return;
    }
    if (needsRescue(worktree)) {
      try { worktree.rescued = rescueCache(worktree, { fs, recoveryDir, date, stamp }); }
      catch (error) {
        worktree.result = `behålls: .cache/ kunde inte flyttas till ${recoveryDir} (${error.code ?? error.message})`;
        failures.push(worktree.display);
        return;
      }
      if (worktree.note) failures.push(join(recoveryDir, date, 'README.md'));
    }
    const result = removeRegistration(worktree.path);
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
      return;
    }
    if (fs.exists(worktree.path)) {
      worktree.result = `avregistrerad, men mappen finns kvar; ta bort ${worktree.path} när processen släppt den`;
      failures.push(worktree.display);
    } else worktree.result = 'borttagen';
    if (worktree.ignoredFiles?.files) worktree.result += `; ${worktree.ignoredFiles.files}${worktree.ignoredFiles.truncated ? '+' : ''} ignorerade filer raderade med den`;
    removed.add(worktree.path);
    // Only handoffs that allowed the removal (missing or done) can be here.
    worktree.handoffs = [];
    for (const file of worktree.handoff?.files ?? []) {
      try { fs.unlink(file); worktree.handoffs.push(basename(file)); }
      catch (error) { worktree.result += `; överlämningen ${basename(file)} kunde inte raderas (${error.code ?? error.message})`; failures.push(file); }
    }
  };
  for (const worktree of plan.worktrees.filter(w => w.action === 'remove')) {
    removeWorktree(worktree);
    note(`worktree ${worktree.display}: ${worktree.result}${worktree.rescued ? `; .cache/ flyttad till ${worktree.rescued}` : ''} (${worktree.reason})`);
  }
  for (const rest of (plan.rests ?? []).filter(r => r.action === 'remove')) {
    try { fs.removeEmptyTree(rest.path); rest.result = 'borttagen'; }
    catch (error) { rest.result = `misslyckades: ${error.code ?? error.message}`; failures.push(rest.display); }
    note(`restmapp ${rest.display}: ${rest.result}`);
  }
  // Per path, never the repository-wide `git worktree prune`.
  for (const worktree of plan.worktrees.filter(w => w.action === 'prune')) {
    const result = removeRegistration(worktree.path);
    worktree.result = ok(result) ? 'avregistrerad (mappen saknades)' : `misslyckades: ${firstLine(result)}`;
    if (!ok(result)) failures.push(worktree.display);
    note(`registrering ${worktree.display}: ${worktree.result}`);
  }
  for (const branch of plan.branches.filter(b => b.action === 'delete')) {
    const owner = branch.worktree && plan.worktrees.find(w => w.display === branch.worktree);
    if (owner && !removed.has(owner.path)) { branch.result = 'hoppad över: worktreen finns kvar'; failures.push(branch.name); continue; }
    const result = at(['branch', '-d', branch.name]);
    if (ok(result)) branch.result = 'borttagen';
    else {
      const message = firstLine(result);
      branch.result = /not fully merged/i.test(message)
        ? 'misslyckades: inte mergad i huvudcheckoutens HEAD; kör git pull --ff-only där och kör om'
        : `misslyckades: ${message}`;
      failures.push(branch.name);
    }
    note(`branch ${branch.name}: ${branch.result}`);
  }
  expireRescues((plan.rescues ?? []).filter(rescue => rescue.action === 'remove'), { fs, recoveryDir, note, failures });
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

// A removal deletes the worktree's ignored files without asking; say how many, and which are not regenerable.
export function ignoredWarning(worktree) {
  const count = worktree.ignoredFiles;
  if (!count?.files) return null;
  const files = `${count.files}${count.truncated ? '+' : ''}`;
  const sized = paths => paths.map(path => {
    const entry = count.entries.find(item => item.path === path);
    return entry ? `${path} (${entry.files}${entry.truncated ? '+' : ''})` : path;
  });
  const material = (worktree.material ?? []).filter(path => count.entries.some(item => item.path === path && item.files > 0));
  if (material.length) return `VARNING: ${worktree.display}: git worktree remove raderar ${files} ignorerade filer utan att fråga, bland dem `
    + `${listSome(sized(material), 5)}; flytta det som behövs till återställningsmappen före --apply.`;
  return `${worktree.display}: ${files} ignorerade filer som kan återskapas raderas med worktreen: ${listSome(sized(count.entries.map(item => item.path)), 5)}.`;
}

const ACTIONS = { remove: 'TAS BORT', prune: 'AVREGISTRERAS', keep: 'behålls', list: 'listas', delete: 'TAS BORT' };
const label = item => item.result ?? ACTIONS[item.action];
const cacheCell = cache => (!cache ? '-' : `${cache.files}${cache.truncated ? '+' : ''}`);

export function formatReport(plan) {
  const out = [];
  if (plan.apply) out.push(`Städning (--apply${plan.auto ? ' --auto' : ''}): git fetch --prune origin kördes före besluten.`);
  else {
    out.push('Rapportläge: inget skrivs (ingen fetch, git status med --no-optional-locks). Kör med --apply för att hämta och städa.');
    out.push(plan.fetchAgeMs === null ? 'Fjärrinfo: ingen fetch registrerad; remote- och mergestatus kan vara gammal.'
      : `Fjärrinfo från senaste fetch för ${formatAge(plan.fetchAgeMs)} sedan; remote- och mergestatus kan vara gammal.`);
  }
  if (plan.recoveryDir) out.push(`Återställningsmapp för .cache/: ${plan.recoveryDir}`);
  if (!plan.originMain) out.push('origin/main saknas lokalt: ingen branch räknas som mergad.');
  if (plan.mainCheckout) out.push(`VARNING: huvudcheckouten står på ${plan.mainCheckout.branch ?? `detached ${String(plan.mainCheckout.head).slice(0, 10)}`}, inte main. `
    + `Andra agenter läser kod där. Kör: git -C "${plan.mainRoot}" switch main (granska PR:er i en egen worktree).`);
  out.push('', 'Worktrees (Ålder = senaste aktivitet; .cache = filer i arbetskopians .cache/)');
  out.push(table(['Åtgärd', 'Worktree', 'Branch', 'Ålder', 'Ändr.', '.cache', 'Remote', 'PR', 'Orsak'], plan.worktrees.map(w => [
    label(w), w.display, w.branch ?? '(detached)', formatAge(w.ageMs), w.dirty ?? '-', cacheCell(w.cache),
    w.remote === null ? '-' : w.remote ? 'ja' : w.gone ? 'gone' : 'nej', w.pr ? (w.pr.number ? `#${w.pr.number} ${w.pr.state}` : 'ingen') : '-',
    w.reason + (w.rescued ? `; .cache/ flyttad till ${w.rescued}` : '') + (w.note ? `; ${w.note}` : '')
      + (w.handoffs?.length ? `; överlämning raderad: ${w.handoffs.join(', ')}` : '')])));
  for (const w of plan.worktrees.filter(item => item.action === 'remove')) {
    const line = ignoredWarning(w);
    if (line) out.push(line);
  }
  if (plan.rests?.length) {
    out.push('', 'Mappar under .worktrees/ utan registrering');
    out.push(table(['Åtgärd', 'Mapp', 'Orsak'], plan.rests.map(r => [label(r), r.display, r.reason])));
  }
  if (plan.rescues?.length) {
    out.push('', `Sparade .cache/ i återställningsmappen (raderas efter ${RESCUE_MAX_AGE_DAYS} dagar)`);
    out.push(table(['Åtgärd', 'Mapp', 'Orsak'], plan.rescues.map(r => [label(r), r.display, r.reason])));
  }
  if (plan.staleRecovery?.length) {
    out.push('', 'Äldre material i återställningsmappen (raderas inte av verktyget; gallra enligt mappens README): '
      + plan.staleRecovery.map(item => `${item.day} (${item.days} d: ${listSome(item.entries)})`).join('; '));
  }
  out.push('', 'Lokala brancher');
  out.push(table(['Åtgärd', 'Branch', 'Upstream', 'Orsak'], plan.branches.map(b => [
    label(b), b.name, b.upstream ? `${b.upstream}${b.gone ? ' [gone]' : ''}` : '-', b.reason])));
  const count = (list, action) => list.filter(item => item.action === action).length;
  const moving = plan.worktrees.filter(w => w.action === 'remove' && needsRescue(w)).length;
  out.push('', `Sammanfattning: ${count(plan.worktrees, 'remove')} worktrees att ta bort (${moving} med .cache/ att flytta), `
    + `${count(plan.worktrees, 'prune')} registreringar utan mapp, ${count(plan.branches, 'delete')} brancher att radera, `
    + `${count(plan.rescues ?? [], 'remove')} sparade .cache/ att gallra, `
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
  cwd = process.cwd(), temp = tmpdir(), policy, sleep = sleepSync, log = line => console.log(line), error = line => console.error(line) } = {}) {
  let command;
  try { command = parseCommand(argv); } catch { error(USAGE); return 2; }
  if (command.help) { log(USAGE); return 0; }
  policy ??= JSON.parse(readFileSync(new URL('./repository-policy.json', import.meta.url), 'utf8'));
  let plan;
  try {
    plan = inspect({ git, gh, fs, now, cwd, temp, policy, apply: command.apply, auto: command.auto, finished: command.finished, afterMerge: command.afterMerge,
      protect: command.protect, sleep });
  } catch (failure) { error(`clean-worktrees: ${failure.message}`); return command.apply && !failure.usage ? 1 : 2; }
  if (command.afterMerge) plan = limitToMergedWork(plan);
  countIgnoredForRemoval(plan, fs);
  // Default: the sibling folder START-HERE names (<parent-of-repo>/scoutgaming-recovery, per machine), never inside the repo.
  plan.recoveryDir = resolve(cwd, command.recoveryDir ?? join(plan.mainRoot, '..', 'scoutgaming-recovery'));
  if (isSameOrInside(plan.recoveryDir, plan.mainRoot)) { error(`clean-worktrees: --recovery-dir måste ligga utanför repot: ${plan.recoveryDir}`); return 2; }
  // After a merge only the PR's own work is touched, so the recovery folder waits for a full run.
  const aged = command.afterMerge ? { rescues: [], stale: [] } : agedRecovery(plan.recoveryDir, { fs, now });
  plan.rescues = aged.rescues;
  plan.staleRecovery = aged.stale;
  if (command.apply) {
    // A failed fast-forward is reported by `git branch -d` below; the worktree still goes.
    if (command.afterMerge && !plan.mainCheckout && plan.branches.some(branch => branch.action === 'delete')) {
      git(['merge', '--ff-only', `refs/remotes/origin/${policy?.branch ?? 'main'}`], { cwd: plan.mainRoot });
    }
    plan.failures = applyPlan(plan, { git, fs, recoveryDir: plan.recoveryDir, now, logFile: command.log && resolve(cwd, command.log) }).failures;
  }
  log(command.json ? toJson(plan) : formatReport(plan));
  return command.apply && plan.failures.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
