import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { INTERVAL_MS, LOCK_STALE_MS, LOG_LINES, due, main, runBackground, start, stateFiles, summarize, takeLock } from '../../tools/auto-clean.mjs';

const HOUR = 3600_000;
// The developer's own switch must not leak into the fixtures, nor a hook's repository variables.
const baseEnv = () => {
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Prov', GIT_AUTHOR_EMAIL: 'prov@example.invalid', GIT_COMMITTER_NAME: 'Prov', GIT_COMMITTER_EMAIL: 'prov@example.invalid' };
  for (const name of Object.keys(env)) if (/^(?:SCOUTGAMING_AUTO_CLEAN|GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|PREFIX|CONFIG_COUNT|CONFIG_KEY_\d+|CONFIG_VALUE_\d+|CONFIG_PARAMETERS)|CI|GITHUB_ACTIONS|NODE_TEST_CONTEXT)$/.test(name)) delete env[name];
  return env;
};
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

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
  const go = (options = {}) => start({ cwd: repo, env, launch: request => launches.push(request), ...options });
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

test('the hook starts one background run per 6 hours, from the worktree root, without the hook\'s Git variables', t => {
  const { repo, env, files, launches, go } = repository(t);
  const poisoned = { ...env, GIT_DIR: join(tmpdir(), 'elsewhere', '.git'), GIT_INDEX_FILE: join(tmpdir(), 'elsewhere', 'index'), GIT_CONFIG_PARAMETERS: "'core.bare=true'" };
  writeState(files, Date.now() - 6 * HOUR + 60_000);
  assert.equal(go({ env: poisoned }).action, 'wait');
  assert.deepEqual(launches, []);
  assert.ok(!existsSync(files.lock));
  writeState(files, Date.now() - 6 * HOUR - 1);
  assert.equal(go({ env: poisoned, cwd: join(repo, 'apps', 'x') }).action, 'started');
  assert.equal(launches.length, 1);
  assert.equal(resolve(launches[0].cwd), resolve(repo), 'from the worktree root, so clean-worktrees keeps that worktree');
  for (const name of ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_CONFIG_PARAMETERS']) assert.equal(launches[0].env[name], undefined, name);
  assert.equal(launches[0].env.GIT_TERMINAL_PROMPT, '0');
  assert.ok(Date.now() - Date.parse(JSON.parse(readFileSync(files.state, 'utf8')).startedAt) < 60_000);
  assert.ok(existsSync(files.lock), 'the background run owns the lock');
  // The run has not released the lock yet; the next hook neither waits for it nor starts a second run.
  assert.equal(go().action, 'wait');
  assert.equal(launches.length, 1);
});

test('the lock: a held lock keeps a second hook out even when the gate is open; a lock older than an hour is broken', t => {
  const { files, launches, go } = repository(t);
  mkdirSync(files.dir, { recursive: true });
  assert.equal(takeLock(files.lock), true);
  assert.equal(takeLock(files.lock), false, 'exclusive create');
  assert.equal(go().action, 'busy');
  assert.deepEqual(launches, []);
  const old = new Date(Date.now() - LOCK_STALE_MS - 60_000);
  utimesSync(files.lock, old, old);
  assert.equal(go().action, 'started');
  assert.equal(launches.length, 1);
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
  assert.deepEqual(printed, []);
});

test('the background run: main checkout\'s clean-worktrees --apply --auto, one summary line, the newest 200 lines, the lock released', t => {
  const { repo, env, files } = repository(t);
  mkdirSync(files.dir, { recursive: true });
  writeFileSync(files.log, Array.from({ length: LOG_LINES + 50 }, (_, i) => `rad ${i}`).join('\n') + '\n');
  writeState(files, Date.now());
  takeLock(files.lock);
  const calls = [];
  const plan = { worktrees: [{ main: true, action: 'keep' }, { display: '.worktrees/klar-1109', action: 'remove', result: 'borttagen' },
    { display: '.worktrees/pagar-1110', action: 'keep' }], rests: [{ display: '.worktrees/tom', action: 'remove', result: 'borttagen' }],
    branches: [{ name: 'jakob/claude-klar-1109', action: 'delete', result: 'borttagen' }], failures: [] };
  runBackground({ cwd: repo, env, run: (command, args, options) => { calls.push({ command, args, cwd: options.cwd }); return { status: 0, stdout: JSON.stringify(plan), stderr: '' }; } });
  assert.deepEqual(calls.map(call => [call.command, call.args, resolve(call.cwd)]),
    [[process.execPath, [join(repo, 'tools', 'clean-worktrees.mjs'), '--apply', '--auto', '--json'], resolve(repo)]]);
  const lines = readFileSync(files.log, 'utf8').trimEnd().split('\n');
  assert.equal(lines.length, LOG_LINES);
  assert.match(lines.at(-1), /klar: borttaget: worktrees \.worktrees\/klar-1109; restmappar \.worktrees\/tom; brancher jakob\/claude-klar-1109; 1 worktrees behålls$/);
  assert.ok(!existsSync(files.lock));
  assert.equal(JSON.parse(readFileSync(files.state, 'utf8')).status, 0);
  // A cleanup that fails (no JSON, exit 1) is a log line, not an error anywhere else.
  takeLock(files.lock);
  runBackground({ cwd: repo, env, run: () => ({ status: 1, stdout: '', stderr: 'clean-worktrees: git fetch --prune origin misslyckades: offline\n' }) });
  assert.match(readFileSync(files.log, 'utf8'), /misslyckades \(status 1\): clean-worktrees: git fetch --prune origin misslyckades: offline\n$/);
  assert.ok(!existsSync(files.lock));
  assert.equal(summarize({ worktrees: [], failures: ['.worktrees/x'] }), 'inget att ta bort; 0 worktrees behålls; misslyckades: .worktrees/x');
});

test('the background run waits while the main checkout is not on main', t => {
  const { repo, env, git, files } = repository(t);
  git(repo, 'symbolic-ref', 'HEAD', 'refs/heads/jakob/granskning');
  mkdirSync(files.dir, { recursive: true });
  takeLock(files.lock);
  runBackground({ cwd: repo, env, run: () => assert.fail('no cleanup outside main') });
  assert.match(readFileSync(files.log, 'utf8'), /väntar: huvudcheckouten står på jakob\/granskning, inte main\n$/);
  assert.ok(!existsSync(files.lock));
});

// ---- End to end: Git runs the real pre-commit hook; the cleanup it starts fails in the background --------

test('end to end: a commit through the real hook starts the cleanup once, returns at once and passes although the cleanup fails', t => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'auto-clean-hook-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { ...baseEnv(), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig') };
  writeFileSync(join(root, 'gitconfig'), '[core]\n\tautocrlf = false\n');
  const exec = (cwd, args) => spawnSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true, timeout: 120_000 });
  const git = (cwd, ...args) => { const result = exec(cwd, args); assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stdout}${result.stderr}`); return result.stdout.trim(); };
  const main = join(root, 'main'), wt = join(root, 'main', '.worktrees', 'a');
  const read = path => readFileSync(new URL(`../../${path}`, import.meta.url));
  mkdirSync(join(main, 'tools'), { recursive: true });
  mkdirSync(join(main, '.githooks'));
  git(main, 'init', '-q', '-b', 'main');
  for (const tool of ['precommit-checks.mjs', 'documentation-paths.mjs', 'check-push-target.mjs', 'check-repo-limits.mjs', 'main-checkout.mjs', 'worktree-deps.mjs', 'auto-clean.mjs']) {
    writeFileSync(join(main, 'tools', tool), read(`tools/${tool}`));
  }
  // The cleanup in the main checkout records what it got, takes its time and fails.
  const seen = join(root, 'seen.json');
  writeFileSync(join(main, 'tools', 'clean-worktrees.mjs'), `import { writeFileSync } from 'node:fs';\n`
    + `writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }));\n`
    + `setTimeout(() => { console.error('fixtur: städningen misslyckades'); process.exit(1); }, 10000);\n`);
  for (const hook of ['pre-commit', 'pre-push', 'post-checkout']) writeFileSync(join(main, '.githooks', hook), read(`.githooks/${hook}`), { mode: 0o755 });
  writeFileSync(join(main, 'tools', 'repository-policy.json'), JSON.stringify({ mode: 'github-only', repository: 'fixture/repo', branch: 'main',
    featureBranches: ['jakob/*'], environmentBranches: ['preview'], protectedBranches: ['kevin*'] }));
  writeFileSync(join(main, '.gitignore'), '.worktrees/\n');
  git(main, 'add', '-A');
  git(main, 'commit', '-q', '-m', 'bas');
  git(main, 'config', 'core.hooksPath', '.githooks');
  git(main, 'worktree', 'add', '-q', '-b', 'jakob/claude-a', wt);
  const files = stateFiles(join(main, '.git'));
  const commit = name => {
    writeFileSync(join(wt, `${name}.txt`), `${name}\n`);
    git(wt, 'add', `${name}.txt`);
    return exec(wt, ['commit', '-m', name]);
  };
  const first = commit('ett');
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.match(first.stderr, /Städning: clean-worktrees --apply --auto startad i bakgrunden/);
  assert.ok(existsSync(files.lock) && !existsSync(files.log), 'the commit returned while the cleanup still runs');
  for (let waited = 0; existsSync(files.lock) && waited < 60_000; waited += 200) sleep(200);
  assert.ok(!existsSync(files.lock), 'the background run released the lock');
  const got = JSON.parse(readFileSync(seen, 'utf8'));
  assert.deepEqual(got.argv, ['--apply', '--auto', '--json']);
  assert.equal(resolve(got.cwd), resolve(wt), 'run from the committing worktree, which it therefore keeps');
  const log = readFileSync(files.log, 'utf8').trimEnd().split('\n');
  assert.equal(log.length, 1);
  assert.match(log[0], /misslyckades \(status 1\): fixtur: städningen misslyckades$/);
  const second = commit('tva');
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.doesNotMatch(second.stderr, /Städning:/, 'not again within 6 hours');
  assert.equal(readFileSync(files.log, 'utf8').trimEnd().split('\n').length, 1);
});
