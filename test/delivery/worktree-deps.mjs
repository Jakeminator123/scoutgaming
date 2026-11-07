// tools/worktree-deps.mjs with real Git worktrees and real links (junctions on Windows).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MANIFEST, ensureLinks, describeLinks, locate, main as runTool, unlinkRecorded } from '../../tools/worktree-deps.mjs';

function fixture(run) {
  const root = mkdtempSync(join(tmpdir(), 'worktree-deps-'));
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Prov', GIT_AUTHOR_EMAIL: 'prov@example.invalid', GIT_COMMITTER_NAME: 'Prov',
    GIT_COMMITTER_EMAIL: 'prov@example.invalid', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'gitconfig') };
  writeFileSync(join(root, 'gitconfig'), '[core]\n\tautocrlf = false\n');
  const saved = { GIT_CONFIG_NOSYSTEM: process.env.GIT_CONFIG_NOSYSTEM, GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL };
  Object.assign(process.env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: env.GIT_CONFIG_GLOBAL });
  const git = (cwd, ...args) => {
    const result = spawnSync('git', args, { cwd, env, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  };
  const write = (path, text) => { mkdirSync(join(path, '..'), { recursive: true }); writeFileSync(path, text); };
  const main = join(root, 'main');
  git(root, 'init', '-q', '-b', 'main', main);
  // As the repo's own .gitignore: node_modules without a slash also ignores the symlink (Linux CI), not only a junction.
  write(join(main, '.gitignore'), 'node_modules\n.worktrees/\n');
  for (const app of ['x', 'y']) {
    write(join(main, 'apps', app, 'package-lock.json'), `{"name":"${app}"}\n`);
    write(join(main, 'apps', app, 'node_modules', 'dep', 'index.js'), `module.exports = '${app} från huvudcheckouten';\n`);
  }
  git(main, 'add', '-A');
  git(main, 'commit', '-q', '-m', 'bas');
  const wt = join(main, '.worktrees', 'uppdrag');
  git(main, 'worktree', 'add', '-q', '-b', 'jakob/claude-uppdrag', wt);
  try { return run({ root, main, wt, git, write }); }
  finally {
    for (const [name, value] of Object.entries(saved)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
    rmSync(root, { recursive: true, force: true });
  }
}

test('a worktree gets recorded links to the main checkout dependencies; a changed lockfile gets none', () => fixture(({ main, wt, git, write }) => {
  write(join(wt, 'apps', 'y', 'package-lock.json'), '{"name":"y","ny":"version"}\n');
  git(wt, 'commit', '-q', '-am', 'ny låsfil i y');
  const first = ensureLinks({ root: wt });
  assert.deepEqual(first.linked, ['apps/x']);
  assert.deepEqual(first.skipped, [{ dir: 'apps/y', reason: 'package-lock.json skiljer sig från huvudcheckoutens: kör npm ci i apps/y här' }]);
  assert.match(describeLinks(first)[0], /^Beroenden: länkade apps\/x till huvudcheckoutens node_modules/);
  assert.ok(lstatSync(join(wt, 'apps', 'x', 'node_modules')).isSymbolicLink());
  assert.ok(!existsSync(join(wt, 'apps', 'y', 'node_modules')));
  // Node resolves the package through the link, as the hook's tests and tools do.
  const resolved = spawnSync(process.execPath, ['-p', "require('dep')"], { cwd: join(wt, 'apps', 'x'), encoding: 'utf8' });
  assert.equal(resolved.stdout.trim(), 'x från huvudcheckouten', resolved.stderr);
  const manifest = JSON.parse(readFileSync(join(locate(wt).gitDir, MANIFEST), 'utf8'));
  assert.deepEqual(manifest.links.map(link => link.path), ['apps/x/node_modules']);
  assert.equal(git(wt, 'status', '--porcelain'), '', 'links are ignored like node_modules');
  assert.deepEqual(ensureLinks({ root: wt }).linked, [], 'a second run links nothing new');
  // unlink removes only the link; the main checkout's packages stay.
  assert.deepEqual(unlinkRecorded({ root: wt }).removed, ['apps/x/node_modules']);
  assert.ok(!existsSync(join(wt, 'apps', 'x', 'node_modules')));
  assert.equal(readFileSync(join(main, 'apps', 'x', 'node_modules', 'dep', 'index.js'), 'utf8'), "module.exports = 'x från huvudcheckouten';\n");
  assert.ok(!existsSync(join(locate(wt).gitDir, MANIFEST)), 'nothing left to record');
}));

test('a dangling link is unlinked, a hand-made link is adopted, and the main checkout is never touched', () => fixture(({ main, wt }) => {
  symlinkSync(join(main, 'apps', 'x', 'node_modules'), join(wt, 'apps', 'x', 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  const adopted = ensureLinks({ root: wt });
  assert.deepEqual([adopted.recorded, adopted.linked], [['apps/x'], ['apps/y']]);
  renameSync(join(main, 'apps', 'y', 'node_modules'), join(main, 'apps', 'y', 'moved'));
  assert.deepEqual(unlinkRecorded({ root: wt }).removed.sort(), ['apps/x/node_modules', 'apps/y/node_modules']);
  assert.ok(existsSync(join(main, 'apps', 'y', 'moved', 'dep', 'index.js')));
  const inMain = ensureLinks({ root: main });
  assert.equal(inMain.main, true);
  assert.deepEqual(describeLinks(inMain), []);
}));

test('a broken manifest stops link and unlink, stays on disk, and leaves the links in place', () => fixture(({ main, wt }) => {
  assert.deepEqual(ensureLinks({ root: wt }).linked, ['apps/x', 'apps/y']);
  const file = join(locate(wt).gitDir, MANIFEST);
  for (const broken of ['{"version":1,"links":[{"path":"apps/x/node_modules"', '{"version":1}', '{"links":[{"path":1}]}']) {
    writeFileSync(file, broken);
    assert.throws(() => unlinkRecorded({ root: wt }), /är trasig; filen lämnas/);
    assert.throws(() => runTool(['unlink'], { root: wt, log: () => {} }), /är trasig/);
    assert.throws(() => ensureLinks({ root: wt }), /är trasig/);
    assert.equal(readFileSync(file, 'utf8'), broken, 'the manifest is kept as it was');
    for (const app of ['x', 'y']) assert.ok(lstatSync(join(wt, 'apps', app, 'node_modules')).isSymbolicLink(), `apps/${app} still linked`);
  }
  assert.ok(existsSync(join(main, 'apps', 'x', 'node_modules', 'dep', 'index.js')));
  // A missing manifest is still "no links": nothing recorded, nothing removed.
  rmSync(file);
  assert.deepEqual(unlinkRecorded({ root: wt }), { removed: [], left: [] });
  // The next link run adopts the links again, so unlink can remove them.
  assert.deepEqual(ensureLinks({ root: wt }).recorded, ['apps/x', 'apps/y']);
  assert.deepEqual(unlinkRecorded({ root: wt }).removed.sort(), ['apps/x/node_modules', 'apps/y/node_modules']);
}));
