#!/usr/bin/env node
// Self-cleaning on every machine and in every tool: .githooks/pre-commit runs this before its checks. At most
// once per 6 hours per machine it starts tools/clean-worktrees.mjs --apply --auto as a detached background
// process and returns at once; the commit never waits for the cleanup and never fails because of it.
//
//   node tools/auto-clean.mjs                (the hook: decide and start; one line on stderr when it starts)
//   node tools/auto-clean.mjs --background   (the started process: runs the cleanup, logs, releases the lock)
//
// Off with SCOUTGAMING_AUTO_CLEAN=0. State lives in <git-common-dir>/scoutgaming/, shared by every worktree of
// the clone and never tracked: auto-clean.json ({ startedAt, ... }) is the 6-hour gate, auto-clean.lock
// (exclusive create; the background process removes it, and a lock older than an hour belongs to a run that
// died) keeps two hooks from starting two runs, and auto-clean.log keeps one line per run, the newest 200.
// The cleanup is the main checkout's tools/clean-worktrees.mjs (the code on main, not the branch being
// committed), run from the hook's worktree, so that worktree is always kept; it waits while the main checkout
// is not on main. What --apply --auto removes and keeps: clean-worktrees' header and START-HERE (Lokala mappar).
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isolatedGitEnvironment } from './precommit-checks.mjs';

export const INTERVAL_MS = 6 * 3600_000;
export const LOCK_STALE_MS = 3600_000;
export const RUN_TIMEOUT_MS = 20 * 60_000;
export const LOG_LINES = 200;
const SELF = fileURLToPath(import.meta.url);
const MAIN_BRANCH = (() => { try { return JSON.parse(readFileSync(new URL('./repository-policy.json', import.meta.url), 'utf8')).branch || 'main'; } catch { return 'main'; } })();

export const disabled = (env = process.env) => /^(?:0|false|off|no)$/i.test(env.SCOUTGAMING_AUTO_CLEAN ?? '');

export const stateFiles = commonDir => {
  const dir = join(commonDir, 'scoutgaming');
  return { dir, state: join(dir, 'auto-clean.json'), lock: join(dir, 'auto-clean.lock'), log: join(dir, 'auto-clean.log') };
};

const iso = ms => new Date(ms).toISOString();
const firstLine = text => String(text ?? '').trim().split(/\r?\n/)[0] || '(ingen utdata)';

function git(cwd, args, env) {
  const result = spawnSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true, timeout: 30_000 });
  return result.error || result.status !== 0 ? null : result.stdout.trim();
}

// The worktree the hook runs in, the clone's shared git directory and the main checkout; null outside a repository.
export function where(cwd, env) {
  const [root, commonDir] = git(cwd, ['rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'], env)?.split(/\r?\n/) ?? [];
  return root && commonDir ? { root: resolve(root), commonDir: resolve(commonDir), mainRoot: dirname(resolve(commonDir)) } : null;
}

export function readState(file) {
  try { const value = JSON.parse(readFileSync(file, 'utf8')); return value && typeof value === 'object' ? value : null; } catch { return null; }
}

// Due when no run started during the interval; a start in the future (the clock moved back) counts as none.
export function due(state, now, interval = INTERVAL_MS) {
  const at = Date.parse(state?.startedAt ?? '');
  return !Number.isFinite(at) || at > now || now - at >= interval;
}

// Exclusive create: of two hooks at the same moment only one gets the lock. A lock older than LOCK_STALE_MS
// belongs to a run that died (a run stops after RUN_TIMEOUT_MS) and is broken once.
export function takeLock(file, now = Date.now()) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(file, 'wx');
      try { writeSync(fd, `${JSON.stringify({ pid: process.pid, at: iso(now) })}\n`); } finally { closeSync(fd); }
      return true;
    } catch (error) {
      if (error.code !== 'EEXIST' || attempt > 0) return false;
      let age;
      try { age = now - statSync(file).mtimeMs; } catch { continue; }
      if (age < LOCK_STALE_MS) return false;
      try { unlinkSync(file); } catch { return false; }
    }
  }
  return false;
}

const release = file => { try { unlinkSync(file); } catch {} };

export function appendLog(file, line, max = LOG_LINES) {
  let lines = [];
  try { lines = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean); } catch {}
  lines.push(String(line).replace(/\r?\n/g, ' '));
  writeFileSync(file, `${lines.slice(-max).join('\n')}\n`);
}

// One log line from clean-worktrees' JSON plan: what went, how many worktrees stayed, what failed.
export function summarize(plan) {
  const gone = items => (items ?? []).filter(item => /^(?:borttagen|avregistrerad)/.test(item.result ?? '')).map(item => item.display ?? item.name);
  const parts = [['worktrees', gone(plan.worktrees)], ['restmappar', gone(plan.rests)], ['brancher', gone(plan.branches)]]
    .filter(([, names]) => names.length).map(([label, names]) => `${label} ${names.join(', ')}`);
  const kept = (plan.worktrees ?? []).filter(w => w.action === 'keep' && !w.main).length;
  return `${parts.length ? `borttaget: ${parts.join('; ')}` : 'inget att ta bort'}; ${kept} worktrees behålls`
    + (plan.failures?.length ? `; misslyckades: ${plan.failures.join(', ')}` : '');
}

function launchBackground({ cwd, env }) {
  const child = spawn(process.execPath, [SELF, '--background'], { cwd, env, detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {});
  child.unref();
}

// The hook's side: gate, lock, record the start and hand the run to a detached process.
export function start({ cwd = process.cwd(), env = process.env, now = Date.now, launch = launchBackground } = {}) {
  if (disabled(env)) return { action: 'off' };
  const clean = { ...isolatedGitEnvironment(env), GIT_TERMINAL_PROMPT: '0' };
  const place = where(cwd, clean);
  if (!place) return { action: 'none' };
  const files = stateFiles(place.commonDir);
  if (!due(readState(files.state), now())) return { action: 'wait', files };
  mkdirSync(files.dir, { recursive: true });
  if (!takeLock(files.lock, now())) return { action: 'busy', files };
  try {
    // Another hook may have started a run between the first look and the lock.
    if (!due(readState(files.state), now())) { release(files.lock); return { action: 'wait', files }; }
    writeFileSync(files.state, `${JSON.stringify({ startedAt: iso(now()), root: place.root }, null, 2)}\n`);
    launch({ cwd: place.root, env: clean });
    return { action: 'started', files };
  } catch (error) {
    release(files.lock);
    try { appendLog(files.log, `${iso(now())} ${place.root} kunde inte starta: ${error.message}`); } catch {}
    return { action: 'error', files };
  }
}

// The background side: the main checkout's clean-worktrees, one log line, the state, and the lock released.
export function runBackground({ cwd = process.cwd(), env = process.env, now = Date.now, run = spawnSync } = {}) {
  const place = where(cwd, env);
  if (!place) return;
  const files = stateFiles(place.commonDir);
  let line, status = null;
  try {
    const branch = git(place.mainRoot, ['symbolic-ref', '-q', '--short', 'HEAD'], env);
    if (branch !== MAIN_BRANCH) line = `väntar: huvudcheckouten står på ${branch ?? 'detached HEAD'}, inte ${MAIN_BRANCH}`;
    else {
      const result = run(process.execPath, [join(place.mainRoot, 'tools', 'clean-worktrees.mjs'), '--apply', '--auto', '--json'],
        { cwd: place.root, env, encoding: 'utf8', windowsHide: true, timeout: RUN_TIMEOUT_MS, maxBuffer: 64 << 20 });
      status = result.status;
      let plan = null;
      try { plan = JSON.parse(result.stdout); } catch {}
      line = plan ? `${status === 0 ? 'klar' : `status ${status}`}: ${summarize(plan)}`
        : `misslyckades (${result.error?.code ?? `status ${status}`}): ${firstLine(result.stderr || result.stdout)}`;
    }
  } catch (error) { line = `misslyckades: ${error.message}`; }
  finally {
    try { appendLog(files.log, `${iso(now())} ${place.root} ${line}`); } catch {}
    try { writeFileSync(files.state, `${JSON.stringify({ ...readState(files.state), finishedAt: iso(now()), status, result: line }, null, 2)}\n`); } catch {}
    release(files.lock);
  }
}

// Always exit 0: the hook must never fail because of the cleanup.
export function main(argv = process.argv.slice(2), { log = line => console.error(line), ...options } = {}) {
  try {
    if (argv[0] === '--background') { runBackground(options); return 0; }
    const result = start(options);
    if (result.action === 'started') log(`Städning: clean-worktrees --apply --auto startad i bakgrunden (högst var 6:e timme); logg ${result.files.log}; av med SCOUTGAMING_AUTO_CLEAN=0.`);
  } catch {}
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === SELF) process.exitCode = main();
