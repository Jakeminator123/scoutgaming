import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { INTERVAL_MS, LOCK_MAX_MS, LOCK_STALE_MS, LOG_LINES, due, lockIsDead, main, pidAlive, readLock, releaseLock, runBackground, start, stateFiles, summarize,
  takeLock } from '../../tools/auto-clean.mjs';

const HOUR = 3600_000;
// The developer's own switch must not leak into the fixtures, nor a hook's repository variables.
const baseEnv = () => {
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Prov', GIT_AUTHOR_EMAIL: 'prov@example.invalid', GIT_COMMITTER_NAME: 'Prov', GIT_COMMITTER_EMAIL: 'prov@example.invalid' };
  for (const name of Object.keys(env)) if (/^(?:SCOUTGAMING_AUTO_CLEAN|GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|PREFIX|CONFIG_COUNT|CONFIG_KEY_\d+|CONFIG_VALUE_\d+|CONFIG_PARAMETERS)|CI|GITHUB_ACTIONS|NODE_TEST_CONTEXT)$/.test(name)) delete env[name];
  return env;
};
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
// Polls until condition() holds (it runs once per try, so it may have effects) or ms have passed.
const waitFor = (condition, ms = 60_000) => {
  for (let waited = 0; ; waited += 50) {
    if (condition()) return true;
    if (waited >= ms) return false;
    sleep(50);
  }
};
// A pid that existed a moment ago and is gone now.
const deadPid = () => spawnSync(process.execPath, ['-e', ''], { windowsHide: true }).pid;
const setAge = (file, ms) => { const at = new Date(Date.now() - ms); utimesSync(file, at, at); };

function repository(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'auto-clean-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = baseEnv();
  const git = (cwd, ...args) => { const result = spawnSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true }); assert.equal(result.status, 0, result.stderr); return result.stdout.trim(); };
  const repo = join(root, 'repo');
  mkdirSync(join(repo, 'apps', 'x'), { recursive: true });
  git(repo, 'init', '-q', '-b', 'main');
  const files = stateFiles(join(repo, '.git'));
  const launches = [];
  const go = (options = {}) => start({ cwd: repo, env, launch: request => { launches.push(request); }, ...options });
  return { root, repo, env, git, files, launches, go };
}
const writeState = (files, startedAt) => { mkdirSync(files.dir, { recursive: true }); writeFileSync(files.state, JSON.stringify({ startedAt: new Date(startedAt).toISOString() })); };

test('the 6-hour gate: no state, an old start or a start in the future is due; a start within 6 hours is not', () => {
  const now = Date.parse('2026-11-10T12:00:00Z');
  assert.equal(INTERVAL_MS, 6 * HOUR);
  assert.equal(due(null, now), true);
  assert.equal(due({ startedAt: 'trasig' }, now), true);
  assert.equal(due({ startedAt: new Date(now - 6 * HOUR + 60_000).toISOString() }, now), false);
  assert.equal(due({ startedAt: new Date(now - 6 * HOUR).toISOString() }, now), true);
  assert.equal(due({ startedAt: new Date(now + HOUR).toISOString() }, now), true, 'the clock moved back');
});

// Review case 8: the run must not stand in the committing worktree, which Windows then cannot remove or rename.
test('the hook starts one background run per 6 hours from the main checkout, protecting the committing worktree, without the hook\'s Git variables', t => {
  const { repo, env, git, files, launches, go } = repository(t);
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'bas');
  const wt = join(repo, '.worktrees', 'a');
  git(repo, 'worktree', 'add', '-q', '-b', 'jakob/claude-a', wt);
  mkdirSync(join(wt, 'apps', 'x'), { recursive: true });
  const poisoned = { ...env, GIT_DIR: join(tmpdir(), 'elsewhere', '.git'), GIT_INDEX_FILE: join(tmpdir(), 'elsewhere', 'index'), GIT_CONFIG_PARAMETERS: "'core.bare=true'" };
  writeState(files, Date.now() - 6 * HOUR + 60_000);
  assert.equal(go({ env: poisoned, cwd: wt }).action, 'wait');
  assert.deepEqual(launches, []);
  assert.ok(!existsSync(files.lock));
  writeState(files, Date.now() - 6 * HOUR - 1);
  const started = go({ env: poisoned, cwd: join(wt, 'apps', 'x') });
  assert.equal(started.action, 'started');
  assert.equal(launches.length, 1);
  assert.equal(resolve(launches[0].cwd), resolve(repo), 'from the main checkout, so no process holds the worktree folder');
  assert.equal(resolve(launches[0].protect), resolve(wt), 'the committing worktree is protected instead');
  assert.equal(launches[0].lock, started.lock);
  for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_CONFIG_PARAMETERS']) assert.equal(launches[0].env[name], undefined, name);
  assert.equal(launches[0].env.GIT_TERMINAL_PROMPT, '0');
  assert.ok(Date.now() - Date.parse(JSON.parse(readFileSync(files.state, 'utf8')).startedAt) < 60_000);
  assert.equal(readLock(files.lock).id, started.lock, 'the background run owns the lock');
  // The run has not released the lock yet; the next hook neither waits for it nor starts a second run.
  assert.equal(go().action, 'wait');
  assert.equal(launches.length, 1);
  // A real launch hands the lock to the background process's pid, since the hook exits at once.
  rmSync(files.lock);
  writeState(files, Date.now() - 7 * HOUR);
  const handed = go({ launch: () => 4242 });
  assert.equal(readLock(files.lock).pid, 4242);
  assert.equal(readLock(files.lock).id, handed.lock);
});

// Review case 5: the lock was released by whoever finished and counted as dead after an hour even while its run lived.
test('the lock: pid and id; a live pid holds it up to 6 hours, a gone pid at once, an unreadable one after an hour; only the holder releases it', t => {
  const { files, launches, go } = repository(t);
  mkdirSync(files.dir, { recursive: true });
  const id = takeLock(files.lock);
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.deepEqual([readLock(files.lock).pid, readLock(files.lock).id], [process.pid, id]);
  assert.equal(takeLock(files.lock), null, 'exclusive create');
  assert.equal(go().action, 'busy');
  // Older than an hour, but its process lives: still held.
  setAge(files.lock, LOCK_STALE_MS + 60_000);
  assert.equal(go().action, 'busy');
  assert.deepEqual(launches, []);
  // Another run's id does not release it.
  assert.equal(releaseLock(files.lock, 'någon-annans'), false);
  assert.ok(existsSync(files.lock));
  // A live pid older than 6 hours is a reused pid.
  setAge(files.lock, LOCK_MAX_MS + 60_000);
  assert.equal(go().action, 'started');
  assert.equal(launches.length, 1);
  // A gone pid is dead at once, however young.
  rmSync(files.lock);
  writeFileSync(files.lock, JSON.stringify({ pid: deadPid(), id: 'död', at: new Date().toISOString() }));
  writeState(files, Date.now() - 7 * HOUR);
  assert.equal(go().action, 'started');
  assert.equal(launches.length, 2);
  // No readable pid (being written, or an older format): the hour rule.
  rmSync(files.lock);
  writeFileSync(files.lock, '');
  writeState(files, Date.now() - 7 * HOUR);
  assert.equal(go().action, 'busy');
  setAge(files.lock, LOCK_STALE_MS + 60_000);
  assert.equal(go().action, 'started');
  // The rule itself, without real processes.
  const now = Date.now(), lock = age => ({ pid: 7, id: 'x', mtimeMs: now - age });
  assert.equal(lockIsDead(lock(5 * HOUR), now, () => true), false);
  assert.equal(lockIsDead(lock(6 * HOUR), now, () => true), true);
  assert.equal(lockIsDead(lock(0), now, () => false), true);
  assert.equal(lockIsDead({ pid: null, id: null, mtimeMs: now - 30 * 60_000 }, now, () => assert.fail('no pid to ask about')), false);
  assert.equal(pidAlive(process.pid), true);
  assert.equal(pidAlive(deadPid()), false);
});

test('SCOUTGAMING_AUTO_CLEAN=0 turns it off without writing anything', t => {
  const { env, files, launches, go } = repository(t);
  assert.equal(go({ env: { ...env, SCOUTGAMING_AUTO_CLEAN: '0' } }).action, 'off');
  assert.deepEqual(launches, []);
  assert.ok(!existsSync(files.dir));
});

test('a failing start never fails the hook: exit 0, lock released, one log line', t => {
  const { repo, env, files } = repository(t);
  const printed = [];
  assert.equal(main([], { cwd: repo, env, log: line => printed.push(line), launch: () => { throw new Error('spawn EPERM'); } }), 0);
  assert.deepEqual(printed, []);
  assert.ok(!existsSync(files.lock));
  assert.match(readFileSync(files.log, 'utf8'), /kunde inte starta: spawn EPERM\n$/);
  assert.equal(main([], { cwd: join(repo, 'no-such-folder'), env, log: line => printed.push(line) }), 0, 'outside a repository');
  assert.equal(main(['--okänd'], { cwd: repo, env, log: line => printed.push(line) }), 0, 'an unknown argument');
  assert.deepEqual(printed, []);
});

test('the background run: main checkout\'s clean-worktrees --apply --auto --log --protect from the main checkout, one summary line, the newest 200 lines, its own lock released', t => {
  const { repo, env, files } = repository(t);
  const wt = join(repo, '.worktrees', 'a');
  mkdirSync(files.dir, { recursive: true });
  writeFileSync(files.log, Array.from({ length: LOG_LINES + 50 }, (_, i) => `rad ${i}`).join('\n') + '\n');
  writeState(files, Date.now());
  const lock = takeLock(files.lock);
  const calls = [];
  const plan = { worktrees: [{ main: true, action: 'keep' }, { display: '.worktrees/klar-1109', action: 'remove', result: 'borttagen' },
    { display: '.worktrees/pagar-1110', action: 'keep' }], rests: [{ display: '.worktrees/tom', action: 'remove', result: 'borttagen' }],
    branches: [{ name: 'jakob/claude-klar-1109', action: 'delete', result: 'borttagen' }], failures: [] };
  runBackground({ cwd: repo, env, protect: wt, lock, run: (command, args, options) => { calls.push({ command, args, cwd: options.cwd }); return { status: 0, stdout: JSON.stringify(plan), stderr: '' }; } });
  assert.deepEqual(calls.map(call => [call.command, call.args, resolve(call.cwd)]),
    [[process.execPath, [join(repo, 'tools', 'clean-worktrees.mjs'), '--apply', '--auto', '--json', '--log', files.log, '--protect', resolve(wt)], resolve(repo)]]);
  const lines = readFileSync(files.log, 'utf8').trimEnd().split('\n');
  assert.equal(lines.length, LOG_LINES);
  assert.match(lines.at(-1), /klar: borttaget: worktrees \.worktrees\/klar-1109; restmappar \.worktrees\/tom; brancher jakob\/claude-klar-1109; 1 worktrees behålls$/);
  assert.ok(lines.at(-1).includes(` ${resolve(wt)} klar:`), 'the line names the worktree the run was started for');
  assert.ok(!existsSync(files.lock));
  assert.equal(JSON.parse(readFileSync(files.state, 'utf8')).status, 0);
  // A cleanup that fails (no JSON, exit 1) is a log line, not an error anywhere else.
  const second = takeLock(files.lock);
  runBackground({ cwd: repo, env, lock: second, run: () => ({ status: 1, stdout: '', stderr: 'clean-worktrees: git fetch --prune origin misslyckades (inget togs bort): offline\n' }) });
  assert.match(readFileSync(files.log, 'utf8'), /misslyckades \(status 1\): clean-worktrees: git fetch --prune origin misslyckades \(inget togs bort\): offline\n$/);
  assert.ok(!existsSync(files.lock));
  assert.equal(summarize({ worktrees: [], failures: ['.worktrees/x'] }), 'inget att ta bort; 0 worktrees behålls; misslyckades: .worktrees/x');
  // A lock that is no longer this run's: nothing runs and the other run's lock stays.
  const other = takeLock(files.lock);
  runBackground({ cwd: repo, env, lock: 'en-gammal-körning', run: () => assert.fail('no cleanup without the lock') });
  assert.equal(readLock(files.lock).id, other);
  assert.match(readFileSync(files.log, 'utf8'), /avstår: låset tillhör en annan körning\n$/);
});

test('the background run waits while the main checkout is not on main', t => {
  const { repo, env, git, files } = repository(t);
  git(repo, 'symbolic-ref', 'HEAD', 'refs/heads/jakob/granskning');
  mkdirSync(files.dir, { recursive: true });
  const lock = takeLock(files.lock);
  runBackground({ cwd: repo, env, lock, run: () => assert.fail('no cleanup outside main') });
  assert.match(readFileSync(files.log, 'utf8'), /väntar: huvudcheckouten står på jakob\/granskning, inte main\n$/);
  assert.ok(!existsSync(files.lock));
});

// Before this change main's clean-worktrees had the same strict parseArgs without --auto, --protect and --log.
test('a main checkout whose clean-worktrees lacks --auto: it exits 2 before touching anything, one log line, the next attempt 6 hours later', t => {
  const { repo, env, files } = repository(t);
  const victim = join(repo, '.worktrees', 'klar');
  mkdirSync(join(victim, 'apps'), { recursive: true });
  writeFileSync(join(victim, 'apps', 'kvar.txt'), 'kvar');
  mkdirSync(join(repo, 'tools'), { recursive: true });
  writeFileSync(join(repo, 'tools', 'clean-worktrees.mjs'), `import { parseArgs } from 'node:util';\nimport { rmSync } from 'node:fs';\n`
    + `const USAGE = 'usage: node tools/clean-worktrees.mjs [--apply] [--json] [--recovery-dir <path>] [--finished <name>]... [--merged-pr <nr> --merged-branch <branch>]';\n`
    + `try { parseArgs({ args: process.argv.slice(2), strict: true, allowPositionals: false, options: { apply: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean' },\n`
    + `  'recovery-dir': { type: 'string' }, finished: { type: 'string', multiple: true }, 'merged-pr': { type: 'string' }, 'merged-branch': { type: 'string' } } }); }\n`
    + `catch { console.error(USAGE); process.exit(2); }\n`
    + `rmSync(${JSON.stringify(victim)}, { recursive: true, force: true });\n`);
  const startedAt = Date.now();
  writeState(files, startedAt);
  const lock = takeLock(files.lock);
  runBackground({ cwd: repo, env, lock });
  assert.equal(readFileSync(join(victim, 'apps', 'kvar.txt'), 'utf8'), 'kvar', 'nothing touched');
  const lines = readFileSync(files.log, 'utf8').trimEnd().split('\n');
  assert.equal(lines.length, 1);
  assert.match(lines[0], /inget gjort \(status 2\): huvudcheckoutens clean-worktrees\.mjs känner inte --auto, --protect eller --log; kör git pull --ff-only i huvudcheckouten; nästa försök om 6 h \(usage: /);
  assert.ok(!existsSync(files.lock));
  assert.equal(JSON.parse(readFileSync(files.state, 'utf8')).status, 2);
  const launches = [];
  const go = now => start({ cwd: repo, env, now: () => now, launch: request => { launches.push(request); } }).action;
  assert.equal(go(startedAt + 6 * HOUR - 60_000), 'wait');
  assert.deepEqual(launches, []);
  assert.equal(go(startedAt + 6 * HOUR), 'started');
  assert.equal(launches.length, 1);
});

// ---- End to end: Git runs the real pre-commit hook; the cleanup it starts fails in the background --------

// Review finding 9: a ten-second fake cleanup as proof that the commit "returns at once" can flicker. The fake below
// waits for a file that only this test writes, after the commit returned, so the order is fixed.
test('end to end: a commit through the real hook starts the cleanup once, returns before it ends, holds no worktree folder and passes although the cleanup fails', t => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'auto-clean-hook-')));
  const seen = join(root, 'seen.json'), proceed = join(root, 'proceed'), finished = join(root, 'finished');
  const env = { ...baseEnv(), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig') };
  const main = join(root, 'main'), wt = join(root, 'main', '.worktrees', 'a');
  const files = stateFiles(join(main, '.git'));
  t.after(() => {
    // Let the fake cleanup end; stop anything still alive (the fake and the background process) before removing the folder.
    try { writeFileSync(proceed, ''); } catch {}
    const pids = [];
    try { pids.push(JSON.parse(readFileSync(seen, 'utf8')).pid); } catch {}
    try { pids.push(readLock(files.lock)?.pid); } catch {}
    waitFor(() => !existsSync(files.lock), 10_000);
    for (const pid of pids) if (pidAlive(pid)) try { process.kill(pid); } catch {}
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  writeFileSync(join(root, 'gitconfig'), '[core]\n\tautocrlf = false\n');
  const exec = (cwd, args) => spawnSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true, timeout: 120_000 });
  const git = (cwd, ...args) => { const result = exec(cwd, args); assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stdout}${result.stderr}`); return result.stdout.trim(); };
  const read = path => readFileSync(new URL(`../../${path}`, import.meta.url));
  mkdirSync(join(main, 'tools'), { recursive: true });
  mkdirSync(join(main, '.githooks'));
  git(main, 'init', '-q', '-b', 'main');
  for (const tool of ['precommit-checks.mjs', 'documentation-paths.mjs', 'check-push-target.mjs', 'check-repo-limits.mjs', 'main-checkout.mjs', 'worktree-deps.mjs', 'auto-clean.mjs']) {
    writeFileSync(join(main, 'tools', tool), read(`tools/${tool}`));
  }
  // The cleanup in the main checkout records what it got, waits for this test and fails.
  writeFileSync(join(main, 'tools', 'clean-worktrees.mjs'), `import { existsSync, writeFileSync } from 'node:fs';\n`
    + `writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), pid: process.pid }));\n`
    + `const deadline = Date.now() + 120000;\n`
    + `const tick = () => { if (!existsSync(${JSON.stringify(proceed)}) && Date.now() < deadline) return setTimeout(tick, 50);\n`
    + `  writeFileSync(${JSON.stringify(finished)}, 'klar'); console.error('fixtur: städningen misslyckades'); process.exit(1); };\n`
    + `tick();\n`);
  for (const hook of ['pre-commit', 'pre-push', 'post-checkout']) writeFileSync(join(main, '.githooks', hook), read(`.githooks/${hook}`), { mode: 0o755 });
  writeFileSync(join(main, 'tools', 'repository-policy.json'), JSON.stringify({ mode: 'github-only', repository: 'fixture/repo', branch: 'main',
    featureBranches: ['jakob/*'], environmentBranches: ['preview'], protectedBranches: ['kevin*'] }));
  writeFileSync(join(main, '.gitignore'), '.worktrees/\n');
  git(main, 'add', '-A');
  git(main, 'commit', '-q', '-m', 'bas');
  git(main, 'config', 'core.hooksPath', '.githooks');
  git(main, 'worktree', 'add', '-q', '-b', 'jakob/claude-a', wt);
  const commit = name => {
    writeFileSync(join(wt, `${name}.txt`), `${name}\n`);
    git(wt, 'add', `${name}.txt`);
    return exec(wt, ['commit', '-m', name]);
  };
  const first = commit('ett');
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.match(first.stderr, /Städning: clean-worktrees --apply --auto startad i bakgrunden/);
  // The fake cannot finish before this test lets it, so this order is fixed, not a race won.
  assert.ok(!existsSync(finished), 'the commit returned while the cleanup still runs');
  assert.ok(existsSync(files.lock), 'the lock is held while it runs');
  assert.ok(waitFor(() => existsSync(seen)), 'the background run started the cleanup');
  const got = JSON.parse(readFileSync(seen, 'utf8'));
  assert.deepEqual(got.argv, ['--apply', '--auto', '--json', '--log', files.log, '--protect', resolve(wt)]);
  assert.equal(resolve(got.cwd), resolve(main), 'run from the main checkout');
  assert.ok(pidAlive(readLock(files.lock).pid), 'the lock carries the live background process, not the hook that exited');
  // No process stands in the worktree: on Windows a folder that is some process's working folder cannot be renamed.
  const moved = `${wt}-flyttad`;
  assert.ok(waitFor(() => { try { renameSync(wt, moved); return true; } catch { return false; } }, 3000), 'the worktree folder can be renamed while the cleanup runs');
  renameSync(moved, wt);
  writeFileSync(proceed, '');
  assert.ok(waitFor(() => !existsSync(files.lock)), 'the background run released the lock');
  const log = readFileSync(files.log, 'utf8').trimEnd().split('\n');
  assert.equal(log.length, 1);
  assert.match(log[0], /misslyckades \(status 1\): fixtur: städningen misslyckades$/);
  const second = commit('tva');
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.doesNotMatch(second.stderr, /Städning:/, 'not again within 6 hours');
  assert.equal(readFileSync(files.log, 'utf8').trimEnd().split('\n').length, 1);
});
