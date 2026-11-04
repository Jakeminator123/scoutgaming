#!/usr/bin/env node
// Reports agent worktrees and local branches left behind after delivery, and with --apply
// removes the ones that are finished: worktrees under .worktrees/ (or the system temp folder)
// whose PR is merged or closed, or whose branch is gone from origin and merged into origin/main,
// plus old detached review copies; then local branches merged into origin/main.
// Never touches the main checkout, anything with uncommitted changes, commits that are not on
// origin, protected or environment branches, or worktrees outside the two allowed roots.
// Network: `git fetch --prune origin` (only with --apply) and read-only `gh pr list`.
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, statSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isEnvironmentBranch, isProtectedBranch } from './check-push-target.mjs';

export const DETACHED_MAX_AGE_MS = 6 * 3600_000;
export const HANDOFF_EXTENSIONS = Object.freeze(['.json', '.md']);
const LINK_SCAN_DEPTH = 5;
const LOCKED = /permission denied|access is denied|resource busy|used by another process/i;
const USAGE = 'usage: node tools/clean-worktrees.mjs [--apply] [--json]';

export function parseCommand(argv) {
  const { values } = parseArgs({ args: argv, strict: true, allowPositionals: false, options: {
    apply: { type: 'boolean', default: false }, json: { type: 'boolean', default: false }, help: { type: 'boolean', default: false },
  } });
  return { apply: values.apply, json: values.json, help: values.help };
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

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// One decision per worktree. `remove` and `prune` are the only writing actions.
export function decideWorktree(info, { policy, maxAgeMs = DETACHED_MAX_AGE_MS } = {}) {
  const keep = reason => ({ action: 'keep', reason });
  if (info.main) return keep('huvudcheckout');
  if (!info.root) return { action: 'list', reason: 'utanför .worktrees/ och temp: listas bara' };
  if (info.locked) return keep('låst worktree');
  if (info.prunable) return { action: 'prune', reason: 'mappen saknas: git worktree prune' };
  if (info.current) return keep('verktyget körs härifrån');
  if (info.dirty === null) return keep('git status oläsbar');
  if (info.dirty > 0) return keep(`ocommittade ändringar: ${plural(info.dirty, 'fil', 'filer')}`);
  if (info.detached || !info.branch) {
    if (info.ageMs === null) return keep('detached, ålder oläsbar');
    if (info.ageMs < maxAgeMs) return keep('detached, yngre än 6 timmar');
    if (info.unpushed !== 0) return keep(info.unpushed === null ? 'detached, kan inte avgöra om HEAD finns på origin' : `detached, ${plural(info.unpushed, 'commit', 'commits')} finns inte på origin`);
    return { action: 'remove', reason: 'detached, äldre än 6 timmar' };
  }
  if (protectedBranch(info.branch, policy)) return keep('skyddad branch eller miljöbranch');
  if (info.pr?.state === 'OPEN') return keep(`öppen PR #${info.pr.number}`);
  if (info.unpushed !== 0) return keep(info.unpushed === null ? 'kan inte avgöra om commits finns på GitHub' : `${plural(info.unpushed, 'commit', 'commits')} finns inte på GitHub`);
  // Commits pushed after a merged PR (and in no PR yet) keep the worktree.
  if (info.pr?.state === 'MERGED') return info.merged === true || info.pr.mergedHeads?.includes(info.head)
    ? { action: 'remove', reason: `PR #${info.pr.number} mergad` } : keep(`nya commits efter mergad PR #${info.pr.number}`);
  if (info.pr?.state === 'CLOSED') return { action: 'remove', reason: `PR #${info.pr.number} stängd` };
  // A branch just created from origin/main has no remote and is trivially merged: only a gone
  // upstream or an old worktree counts as finished work.
  if (info.remote === false && info.merged === true) {
    if (info.gone || (info.ageMs !== null && info.ageMs >= maxAgeMs)) return { action: 'remove', reason: 'fjärrbranch borta och mergad i origin/main' };
    return keep('ny branch utan PR, yngre än 6 timmar');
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
  if (merged.has(branch.name)) return { action: 'delete', reason: 'mergad i origin/main' };
  if (branch.gone) return { action: 'keep', reason: 'upstream borta men inte mergad: gör bundle-backup innan radering' };
  return { action: 'keep', reason: 'inte mergad i origin/main' };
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

export const realFs = {
  mtimeMs: path => { try { return statSync(path).mtimeMs; } catch { return null; } },
  exists: path => existsSync(path),
  isFile: path => { try { const stat = lstatSync(path); return stat.isFile() && !stat.isSymbolicLink(); } catch { return false; } },
  findLinks,
  unlink: path => unlinkSync(path),
};

// ---- Inspection -----------------------------------------------------------------------------

const ok = result => !result.error && result.status === 0;
const firstLine = result => (result.error?.message || result.stderr || result.stdout || '').trim().split(/\r?\n/)[0] || `status ${result.status}`;

export function inspect({ git, gh, fs, now, cwd, temp, policy, apply }) {
  const listed = git(['worktree', 'list', '--porcelain'], { cwd });
  if (!ok(listed)) throw new Error(`git worktree list misslyckades: ${firstLine(listed)}`);
  const entries = parseWorktrees(listed.stdout);
  if (!entries.length) throw new Error('git worktree list gav ingen huvudcheckout');
  const mainRoot = resolve(entries[0].path);
  const at = (args) => git(args, { cwd: mainRoot });

  let fetched = false;
  if (apply) {
    const fetch = at(['fetch', '--prune', 'origin']);
    if (!ok(fetch)) throw new Error(`git fetch --prune origin misslyckades: ${firstLine(fetch)}`);
    fetched = true;
  }
  const fetchMtime = fs.mtimeMs(join(mainRoot, '.git', 'FETCH_HEAD'));
  const mainRef = at(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${policy?.branch ?? 'main'}`]);
  const originMain = ok(mainRef);
  const mainTip = originMain ? mainRef.stdout.trim() || null : null;

  const refs = at(['for-each-ref', 'refs/heads', '--format=%(refname:short)%09%(objectname)%09%(upstream:short)%09%(upstream:track)']);
  if (!ok(refs)) throw new Error(`git for-each-ref misslyckades: ${firstLine(refs)}`);
  const localBranches = refs.stdout.split(/\r?\n/).filter(Boolean).map(line => {
    const [name, sha = '', upstream = '', track = ''] = line.split('\t');
    return { name, sha: sha || null, upstream: upstream || null, gone: track.includes('gone') };
  });
  const goneBranches = new Set(localBranches.filter(branch => branch.gone).map(branch => branch.name));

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
    const result = at(['merge-base', '--is-ancestor', sha, `refs/remotes/origin/${policy?.branch ?? 'main'}`]);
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
      current: !entry.main && isSameOrInside(cwd, path), gone: false, dirty: null, ageMs: null, remote: null, merged: null, pr: null, unpushed: null };
    if (!entry.main && info.root && !entry.prunable) {
      const status = git(['status', '--porcelain'], { cwd: path });
      info.dirty = ok(status) ? status.stdout.split(/\r?\n/).filter(Boolean).length : null;
      const mtime = fs.mtimeMs(join(path, '.git'));
      info.ageMs = mtime === null ? null : Math.max(0, now() - mtime);
      if (info.branch) {
        info.gone = goneBranches.has(info.branch);
        info.remote = ok(at(['show-ref', '--verify', '--quiet', `refs/remotes/origin/${info.branch}`]));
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
  const mergedList = originMain ? at(['for-each-ref', `--merged=refs/remotes/origin/${policy?.branch ?? 'main'}`, 'refs/heads', '--format=%(refname:short)']) : null;
  const merged = new Set(mergedList && ok(mergedList) ? mergedList.stdout.split(/\r?\n/).filter(Boolean) : []);
  const branches = localBranches.map(local => {
    const branch = { ...local, worktree: removedWith.get(local.name) ?? null };
    return { ...branch, ...decideBranch(branch, { policy, checkedOut, merged, mainTip }) };
  });

  return { mainRoot, apply, fetched, fetchAgeMs: fetchMtime === null ? null : Math.max(0, now() - fetchMtime),
    originMain, worktrees, branches };
}

// ---- Apply ----------------------------------------------------------------------------------

export function applyPlan(plan, { git, fs }) {
  const at = args => git(args, { cwd: plan.mainRoot });
  const failures = [];
  const removed = new Set();
  let pruneNeeded = plan.worktrees.some(w => w.action === 'prune');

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
    const result = at(['worktree', 'remove', worktree.path]);
    if (!ok(result)) {
      const message = firstLine(result);
      if (LOCKED.test(message)) {
        pruneNeeded = true;
        worktree.result = `misslyckades: mappen är låst; ta bort ${worktree.path} när processen släppt den`;
      } else worktree.result = `misslyckades: ${message}`;
      failures.push(worktree.display);
      continue;
    }
    if (fs.exists(worktree.path)) {
      worktree.result = `avregistrerad, men mappen finns kvar; ta bort ${worktree.path} när processen släppt den`;
      failures.push(worktree.display);
    } else worktree.result = 'borttagen';
    removed.add(worktree.path);
    if (worktree.root === 'worktrees') {
      const name = basename(worktree.path);
      worktree.handoffs = [];
      for (const extension of HANDOFF_EXTENSIONS) {
        const file = join(plan.mainRoot, '.worktrees', '.handoffs', `${name}${extension}`);
        if (!fs.isFile(file)) continue;
        try { fs.unlink(file); worktree.handoffs.push(basename(file)); }
        catch (error) { worktree.result += `; överlämningen ${basename(file)} kunde inte raderas (${error.code ?? error.message})`; failures.push(file); }
      }
    }
  }
  if (pruneNeeded) {
    const prune = at(['worktree', 'prune']);
    for (const worktree of plan.worktrees.filter(w => w.action === 'prune')) {
      worktree.result = ok(prune) ? 'prunad' : `misslyckades: ${firstLine(prune)}`;
      if (!ok(prune)) failures.push(worktree.display);
    }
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

const ACTIONS = { remove: 'TAS BORT', prune: 'PRUNE', keep: 'behålls', list: 'listas', delete: 'TAS BORT' };
const label = item => item.result ?? ACTIONS[item.action];

export function formatReport(plan) {
  const out = [];
  if (plan.apply) out.push('Städning (--apply): git fetch --prune origin kördes före besluten.');
  else {
    out.push('Rapportläge: inget ändras. Kör med --apply för att hämta (git fetch --prune origin) och städa.');
    out.push(plan.fetchAgeMs === null ? 'Fjärrinfo: ingen fetch registrerad; remote- och mergestatus kan vara gammal.'
      : `Fjärrinfo från senaste fetch för ${formatAge(plan.fetchAgeMs)} sedan; remote- och mergestatus kan vara gammal.`);
  }
  if (!plan.originMain) out.push('origin/main saknas lokalt: ingen branch räknas som mergad.');
  out.push('', 'Worktrees');
  out.push(table(['Åtgärd', 'Worktree', 'Branch', 'Ålder', 'Ändr.', 'Remote', 'PR', 'Orsak'], plan.worktrees.map(w => [
    label(w), w.display, w.branch ?? '(detached)', formatAge(w.ageMs), w.dirty ?? '-',
    w.remote === null ? '-' : w.remote ? 'ja' : 'nej', w.pr ? (w.pr.number ? `#${w.pr.number} ${w.pr.state}` : 'ingen') : '-',
    w.reason + (w.handoffs?.length ? `; överlämning raderad: ${w.handoffs.join(', ')}` : '')])));
  out.push('', 'Lokala brancher');
  out.push(table(['Åtgärd', 'Branch', 'Upstream', 'Orsak'], plan.branches.map(b => [
    label(b), b.name, b.upstream ? `${b.upstream}${b.gone ? ' [gone]' : ''}` : '-', b.reason])));
  const count = (list, action) => list.filter(item => item.action === action).length;
  out.push('', `Sammanfattning: ${count(plan.worktrees, 'remove')} worktrees att ta bort, ${count(plan.worktrees, 'prune')} att pruna, `
    + `${count(plan.branches, 'delete')} brancher att radera, ${plan.worktrees.filter(w => w.action === 'keep' && !w.main).length} worktrees behålls, `
    + `${count(plan.worktrees, 'list')} listas bara.`);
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
  if (command.apply) plan.failures = applyPlan(plan, { git, fs }).failures;
  log(command.json ? toJson(plan) : formatReport(plan));
  return command.apply && plan.failures.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
