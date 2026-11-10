#!/usr/bin/env node
// Self-cleaning on every machine and in every tool: .githooks/pre-commit runs this before its checks. At most
// once per 6 hours per machine it starts tools/clean-worktrees.mjs --apply --auto as a detached background
// process and returns at once; the commit never waits for the cleanup and never fails because of it.
//
//   node tools/auto-clean.mjs                (the hook: decide and start; one line on stderr when it starts)
//   node tools/auto-clean.mjs --background --protect <worktree> --lock <id>
//                                            (the started process: runs the cleanup, logs, releases its lock)
//
// Off with SCOUTGAMING_AUTO_CLEAN=0. State lives in <git-common-dir>/scoutgaming/, shared by every worktree of
// the clone and never tracked:
//   - auto-clean.json ({ startedAt, ... }) is the 6-hour gate; the hook writes startedAt before it launches, so a
//     run that fails (also one whose clean-worktrees exits 2) is tried again only 6 hours later.
//   - auto-clean.lock keeps two hooks from starting two runs: exclusive create of { pid, id, at }. The hook writes
//     the background process's pid into it right after the start (the hook itself exits at once), and only the
//     holder of the id releases it. A lock whose pid is gone belongs to a run that died and is broken; a lock whose
//     pid lives is held for up to 6 hours (a run stops after 20 minutes, so an older one is a reused pid); a lock
//     without a readable pid is broken after an hour.
//   - auto-clean.log: one line per removal, written by clean-worktrees --log as it happens (an interrupted run
//     leaves them), and one summary line per run; the newest 200 lines are kept.
// The cleanup is the main checkout's tools/clean-worktrees.mjs (the code on main, not the branch being committed).
// The background process and the cleanup both run with the main checkout as working folder, so no process holds
// the committing worktree's folder (Windows cannot remove or rename a folder that is a working folder); that
// worktree is passed as --protect and always kept. It waits while the main checkout is not on main. What
// --apply --auto removes and keeps: clean-worktrees' header and START-HERE (Lokala mappar).
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isolatedGitEnvironment } from './precommit-checks.mjs';

export const INTERVAL_MS = 6 * 3600_000;
export const LOCK_STALE_MS = 3600_000;
export const LOCK_MAX_MS = 6 * 3600_000;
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

// ---- The lock ---------------------------------------------------------------------------------

// Signal 0 only asks whether the process exists; EPERM means it does, under another user.
export function pidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
}

// { pid, id, at, mtimeMs }; pid and id are null while the content is unreadable (just created, or an older format).
export function readLock(file) {
  let mtimeMs;
  try { mtimeMs = statSync(file).mtimeMs; } catch { return null; }
  let record = null;
  try { record = JSON.parse(readFileSync(file, 'utf8')); } catch {}
  return { pid: Number.isSafeInteger(record?.pid) ? record.pid : null, id: typeof record?.id === 'string' ? record.id : null,
    at: typeof record?.at === 'string' ? record.at : null, mtimeMs };
}

export function lockIsDead(lock, now, alive = pidAlive) {
  const age = now - lock.mtimeMs;
  if (lock.pid === null) return age >= LOCK_STALE_MS;
  return !alive(lock.pid) || age >= LOCK_MAX_MS;
}

// Exclusive create: of two hooks at the same moment only one gets the lock. Returns the lock's id, or null.
export function takeLock(file, now = Date.now(), { pid = process.pid, alive = pidAlive } = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const id = randomUUID();
    try {
      const fd = openSync(file, 'wx');
      try { writeSync(fd, `${JSON.stringify({ pid, id, at: iso(now) })}\n`); } finally { closeSync(fd); }
      return id;
    } catch (error) {
      if (error.code !== 'EEXIST' || attempt > 0) return null;
      const held = readLock(file);
      if (!held) continue;
      if (!lockIsDead(held, now, alive)) return null;
      // Break exactly the lock judged dead, not one that another hook took in the meantime.
      const again = readLock(file);
      if (!again || again.id !== held.id || again.mtimeMs !== held.mtimeMs) return null;
      try { unlinkSync(file); } catch { return null; }
    }
  }
  return null;
}

// Moves the lock to another pid (the background process) while it is still this id's lock.
export function stampLock(file, id, pid, now = Date.now()) {
  if (!id || readLock(file)?.id !== id) return false;
  try { writeFileSync(file, `${JSON.stringify({ pid, id, at: iso(now) })}\n`); return true; } catch { return false; }
}

// Only the holder releases: a lock another run took after this one's was broken stays.
export function releaseLock(file, id) {
  if (!id || readLock(file)?.id !== id) return false;
  try { unlinkSync(file); return true; } catch { return false; }
}

// ---- The log ----------------------------------------------------------------------------------

export function appendLog(file, line, max = LOG_LINES) {
  let lines = [];
  try { lines = readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean); } catch {}
  lines.push(String(line).replace(/\r?\n/g, ' '));
  writeFileSync(file, `${lines.slice(-max).join('\n')}\n`);
}

// One log line from clean-worktrees' JSON plan: what went, how many worktrees stayed, what failed.
export function summarize(plan) {
  const gone = items => (items ?? []).filter(item => /^(?:borttagen|avregistrerad)/.test(item.result ?? '')).map(item => item.display ?? item.name);
  const parts = [['worktrees', gone(plan.worktrees)], ['restmappar', gone(plan.rests)], ['brancher', gone(plan.branches)], ['sparade .cache', gone(plan.rescues)]]
    .filter(([, names]) => names.length).map(([label, names]) => `${label} ${names.join(', ')}`);
  const kept = (plan.worktrees ?? []).filter(w => w.action === 'keep' && !w.main).length;
  return `${parts.length ? `borttaget: ${parts.join('; ')}` : 'inget att ta bort'}; ${kept} worktrees behålls`
    + (plan.failures?.length ? `; misslyckades: ${plan.failures.join(', ')}` : '');
}

// ---- The hook and the background run ----------------------------------------------------------

function launchBackground({ cwd, env, protect, lock }) {
  const child = spawn(process.execPath, [SELF, '--background', '--protect', protect, '--lock', lock], { cwd, env, detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {});
  child.unref();
  return child.pid;
}

// The hook's side: gate, lock, record the start and hand the run to a detached process in the main checkout.
export function start({ cwd = process.cwd(), env = process.env, now = Date.now, launch = launchBackground } = {}) {
  if (disabled(env)) return { action: 'off' };
  const clean = { ...isolatedGitEnvironment(env), GIT_TERMINAL_PROMPT: '0' };
  const place = where(cwd, clean);
  if (!place) return { action: 'none' };
  const files = stateFiles(place.commonDir);
  if (!due(readState(files.state), now())) return { action: 'wait', files };
  mkdirSync(files.dir, { recursive: true });
  const lock = takeLock(files.lock, now());
  if (!lock) return { action: 'busy', files };
  try {
    // Another hook may have started a run between the first look and the lock.
    if (!due(readState(files.state), now())) { releaseLock(files.lock, lock); return { action: 'wait', files }; }
    writeFileSync(files.state, `${JSON.stringify({ startedAt: iso(now()), root: place.root }, null, 2)}\n`);
    const pid = launch({ cwd: place.mainRoot, env: clean, protect: place.root, lock });
    // This process exits at once; the lock lives with the background process's pid.
    if (Number.isSafeInteger(pid)) stampLock(files.lock, lock, pid, now());
    return { action: 'started', files, lock };
  } catch (error) {
    releaseLock(files.lock, lock);
    try { appendLog(files.log, `${iso(now())} ${place.root} kunde inte starta: ${error.message}`); } catch {}
    return { action: 'error', files };
  }
}

// The background side: the main checkout's clean-worktrees from the main checkout, one summary line, the state,
// and its own lock released. Started by hand without --lock it takes the lock itself.
export function runBackground({ cwd = process.cwd(), env = process.env, now = Date.now, run = spawnSync, protect = null, lock = null } = {}) {
  const place = where(cwd, env);
  if (!place) return;
  const files = stateFiles(place.commonDir);
  const guarded = protect ? resolve(cwd, protect) : null;
  const who = guarded ?? place.root;
  let id = null;
  if (lock) id = stampLock(files.lock, lock, process.pid, now()) ? lock : null;
  else { mkdirSync(files.dir, { recursive: true }); id = takeLock(files.lock, now()); }
  if (!id) {
    try { appendLog(files.log, `${iso(now())} ${who} avstår: låset tillhör en annan körning`); } catch {}
    return;
  }
  let line, status = null;
  try {
    const branch = git(place.mainRoot, ['symbolic-ref', '-q', '--short', 'HEAD'], env);
    if (branch !== MAIN_BRANCH) line = `väntar: huvudcheckouten står på ${branch ?? 'detached HEAD'}, inte ${MAIN_BRANCH}`;
    else {
      const args = [join(place.mainRoot, 'tools', 'clean-worktrees.mjs'), '--apply', '--auto', '--json', '--log', files.log, ...(guarded ? ['--protect', guarded] : [])];
      const result = run(process.execPath, args, { cwd: place.mainRoot, env, encoding: 'utf8', windowsHide: true, timeout: RUN_TIMEOUT_MS, maxBuffer: 64 << 20 });
      status = result.status;
      let plan = null;
      try { plan = JSON.parse(result.stdout); } catch {}
      const output = firstLine(result.stderr || result.stdout);
      // An older main checkout's clean-worktrees refuses the unknown flags with usage before it touches anything.
      line = plan ? `${status === 0 ? 'klar' : `status ${status}`}: ${summarize(plan)}`
        : status === 2 && /^usage:/.test(output) ? `inget gjort (status 2): huvudcheckoutens clean-worktrees.mjs känner inte --auto, --protect eller --log; `
          + `kör git pull --ff-only i huvudcheckouten; nästa försök om 6 h (${output})`
          : `misslyckades (${result.error?.code ?? `status ${status}`}): ${output}`;
    }
  } catch (error) { line = `misslyckades: ${error.message}`; }
  finally {
    try { appendLog(files.log, `${iso(now())} ${who} ${line}`); } catch {}
    try { writeFileSync(files.state, `${JSON.stringify({ ...readState(files.state), finishedAt: iso(now()), status, result: line }, null, 2)}\n`); } catch {}
    releaseLock(files.lock, id);
  }
}

// Always exit 0: the hook must never fail because of the cleanup.
export function main(argv = process.argv.slice(2), { log = line => console.error(line), ...options } = {}) {
  try {
    const { values } = parseArgs({ args: argv, strict: true, allowPositionals: false,
      options: { background: { type: 'boolean', default: false }, protect: { type: 'string' }, lock: { type: 'string' } } });
    if (values.background) { runBackground({ ...options, protect: values.protect ?? null, lock: values.lock ?? null }); return 0; }
    const result = start(options);
    if (result.action === 'started') log(`Städning: clean-worktrees --apply --auto startad i bakgrunden (högst var 6:e timme); logg ${result.files.log}; av med SCOUTGAMING_AUTO_CLEAN=0.`);
  } catch {}
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === SELF) process.exitCode = main();
