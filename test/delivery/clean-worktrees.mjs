import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { agedRecovery, decideWorktree, formatAge, localDate, main, parseHandoff, parseWorktrees, realFs, regenerable, RESCUE_MAX_AGE_DAYS, summarizePrs } from '../../tools/clean-worktrees.mjs';

const MAIN = resolve('/repo'), TEMP = resolve('/system-temp'), OUTSIDE = resolve('/elsewhere/worktrees/x'), RECOVERY = resolve('/recovery');
const HOUR = 3600_000, NOW = Date.parse('2026-11-04T12:00:00Z'), MB = 1024 * 1024;
const POLICY = { repository: 'owner/repo', branch: 'main', environmentBranches: ['preview', 'dev'], protectedBranches: ['kevin*'], featureBranches: ['jakob/*'] };
// Every git command the report mode may run; anything else counts as a write.
const READ_ONLY = new Set(['worktree list', 'rev-parse', 'for-each-ref', 'merge-base', 'rev-list', '--no-optional-locks status', 'ls-files']);
// `git -c key=value <command>`: the command without its configuration prefix.
const plain = args => (args[0] === '-c' ? args.slice(2) : args);
const sha = n => String(n).padStart(40, '0');
const agent = (name, extra = {}) => ({ path: join(MAIN, '.worktrees', name), branch: `jakob/claude-${name}`, head: sha(name),
  dirty: 0, ageHours: 30, remote: true, merged: false, unpushed: 0, pr: { state: 'OPEN', number: 900 }, ...extra });
const handoffFile = name => resolve(MAIN, '.worktrees', '.handoffs', name);
const gitdirFor = w => resolve(MAIN, '.git', 'worktrees', basename(w.path));

// One fake repository: git, gh and the file system answer from the scenario and record every call.
function world({ worktrees = [], branches = [], removeFails = {}, removeThrows = {}, leftovers = [], links = {}, handoffs = {}, ghFails = false, moveFails = false, rests = [],
  fetches = [], real = null } = {}) {
  const calls = [], unlinked = [], moved = [], appended = [], logs = [], removedRests = [], sleeps = [];
  const all = [{ path: MAIN, branch: 'main', head: sha(1) }, ...worktrees];
  const byPath = new Map(all.map(w => [resolve(w.path), w]));
  const byGitdir = new Map(worktrees.map(w => [gitdirFor(w), w]));
  const byHead = new Map(all.map(w => [w.head, w]));
  const result = (stdout = '', status = 0, stderr = '') => ({ status, stdout, stderr, error: null });
  const git = (args, { cwd } = {}) => {
    calls.push({ tool: 'git', args, cwd });
    const [cmd, sub, target] = plain(args);
    if (cmd === 'worktree' && sub === 'list') return result(all.map(w => [`worktree ${w.path.split('\\').join('/')}`, `HEAD ${w.head}`,
      w.branch ? `branch refs/heads/${w.branch}` : 'detached', ...(w.locked ? ['locked'] : []), ...(w.prunable ? ['prunable gitdir file points to non-existent location'] : [])].join('\n')).join('\n\n') + '\n');
    if (cmd === 'fetch') return fetches.length ? fetches.shift() : result();
    if (cmd === 'rev-parse') return result(`${sha(1)}\n`);
    if (cmd === '--no-optional-locks' && sub === 'status') {
      const w = byPath.get(resolve(cwd));
      if (w.statusFails) return result('', 128, 'fatal: index file corrupt');
      return result((w.status ?? Array.from({ length: w.dirty }, (_, i) => ` M file${i}\0`).join('')) + (w.ignored ?? []).map(entry => `!! ${entry}\0`).join(''));
    }
    if (cmd === 'merge-base') return result('', byHead.get(args[2])?.merged ? 0 : 1);
    if (cmd === 'rev-list') return result(`${byHead.get(args[2])?.unpushed ?? 0}\n`);
    if (cmd === 'for-each-ref' && sub === 'refs/remotes/origin') return result(['refs/remotes/origin/main',
      ...all.filter(w => w.remote && w.branch).map(w => `refs/remotes/origin/${w.branch}`),
      ...branches.filter(b => b.remote).map(b => `refs/remotes/origin/${b.name}`)].join('\n'));
    if (cmd === 'for-each-ref' && sub === 'refs/heads') return result(branches.map(b => `${b.name}\t${b.sha ?? sha(`b-${b.name}`)}\t${b.upstream ?? ''}\t${b.gone ? '[gone]' : ''}`).join('\n'));
    if (cmd === 'for-each-ref') return result(branches.filter(b => b.merged).map(b => b.name).join('\n'));
    if (cmd === 'worktree' && sub === 'remove') {
      if (removeThrows[resolve(target)]) throw new Error('killed');
      return removeFails[resolve(target)] ? result('', 128, removeFails[resolve(target)]) : result();
    }
    if (cmd === 'branch') return result();
    if (cmd === 'merge' && sub === '--ff-only') return result();
    if (cmd === 'ls-files') { const w = byPath.get(resolve(cwd)); return w.lsFails ? result('', 128, 'fatal') : result('apps/x/deep.txt\0'); }
    assert.fail(`unexpected git ${args.join(' ')}`);
  };
  const gh = args => {
    calls.push({ tool: 'gh', args });
    assert.deepEqual(args.slice(0, 2), ['pr', 'list']);
    if (ghFails) return result('', 1, 'gh: not logged in');
    const name = args[args.indexOf('--head') + 1];
    const pr = all.find(w => w.branch === name)?.pr;
    return result(JSON.stringify(pr ? [{ number: pr.number, state: pr.state, headRefOid: pr.head ?? null, isCrossRepository: false }, ...(all.find(w => w.branch === name)?.extraPrs ?? [])] : []));
  };
  const handoffFiles = new Map(Object.entries(handoffs).map(([name, text]) => [handoffFile(name), text]));
  const existing = new Set(leftovers.map(path => resolve(path)));
  for (const w of worktrees) if (w.inProgress) existing.add(join(gitdirFor(w), w.inProgress));
  // Paths under `real` (a recovery folder on disk) are answered by the real file system.
  const onDisk = path => Boolean(real) && (resolve(path) === resolve(real) || resolve(path).startsWith(resolve(real) + sep));
  const fs = {
    removeTree: path => { assert.ok(onDisk(path), `removeTree outside the recovery folder: ${path}`); realFs.removeTree(path); },
    writeText: (path, content) => { assert.ok(onDisk(path), `writeText outside the recovery folder: ${path}`); realFs.writeText(path, content); },
    mtimeMs: path => {
      const full = resolve(path);
      if (full.endsWith('FETCH_HEAD')) return NOW - HOUR;
      const own = byPath.get(resolve(full, '..'));
      if (own && basename(full) === '.git') return own.ageHours === null ? null : NOW - (own.createdHours ?? own.ageHours) * HOUR;
      const git = byGitdir.get(resolve(full, '..'));
      if (git && basename(full) === 'index' && git.ageHours !== null) return NOW - git.ageHours * HOUR;
      return null;
    },
    exists: path => (onDisk(path) ? realFs.exists(path) : existing.has(resolve(path))),
    isFile: path => handoffFiles.has(resolve(path)),
    isFolder: path => onDisk(path) && realFs.isFolder(path),
    readText: path => {
      if (onDisk(path)) return realFs.readText(path);
      const full = resolve(path);
      if (handoffFiles.has(full)) return handoffFiles.get(full);
      const w = basename(full) === '.git' && byPath.get(resolve(full, '..'));
      return w && w.gitdir !== false ? `gitdir: ${gitdirFor(w)}\n` : null;
    },
    scanTree: path => {
      const w = byPath.get(resolve(path, '..'));
      return w?.cacheFiles ? { files: w.cacheFiles, entries: w.cacheEntries ?? w.cacheFiles, bytes: w.cacheBytes ?? w.cacheFiles * 10,
        newestMs: NOW - (w.cacheHours ?? w.ageHours ?? 30) * HOUR, truncated: w.cacheTruncated ?? false } : null;
    },
    countIgnored: (root, entries) => {
      const counts = byPath.get(resolve(root))?.ignoredCounts ?? {};
      const listed = entries.map(path => ({ path, files: counts[path] ?? 1, truncated: false }));
      return { files: listed.reduce((sum, entry) => sum + entry.files, 0), truncated: false, entries: listed };
    },
    topLevelNewestMs: () => null,
    // Called for the tracked files and, in --auto, for the ignored entries.
    trackedNewestMs: (root, paths) => {
      const w = byPath.get(resolve(root));
      const ignored = (w?.ignored ?? []).map(entry => entry.replace(/\/+$/, ''));
      const hours = paths.length && paths.every(path => ignored.includes(path)) ? w.ignoredHours : w?.deepHours;
      return typeof hours === 'number' ? NOW - hours * HOUR : null;
    },
    fileSize: path => { for (const w of worktrees) for (const [name, size] of Object.entries(w.sizes ?? {})) if (resolve(w.path, name) === resolve(path)) return size; return null; },
    listDir: path => (onDisk(path) ? realFs.listDir(path) : basename(path) === '.cache' && byPath.get(resolve(path, '..'))?.cacheNames ? byPath.get(resolve(path, '..')).cacheNames
      : resolve(path) === resolve(MAIN, '.worktrees', '.handoffs') ? Object.keys(handoffs) : resolve(path) === resolve(MAIN, '.worktrees') ? [...worktrees.filter(w => resolve(w.path, '..') === resolve(MAIN, '.worktrees')).map(w => basename(w.path)), ...rests.map(r => basename(r.path))] : []),
    scanRest: path => rests.find(r => resolve(r.path) === resolve(path))?.scan ?? null,
    removeEmptyTree: path => { if (onDisk(path)) realFs.removeEmptyTree(path); else removedRests.push(resolve(path)); },
    findLinks: path => links[resolve(path)] ?? [],
    unlink: path => { if (onDisk(path)) realFs.unlink(path); else unlinked.push(resolve(path)); },
    move: (source, target) => {
      if (moveFails) throw Object.assign(new Error('denied'), { code: 'EACCES' });
      moved.push([resolve(source), resolve(target)]);
    },
    appendText: (path, content) => { appended.push([resolve(path), content]); },
  };
  const run = (argv = [], extra = {}) => main({ argv, git, gh, fs, now: () => NOW, cwd: MAIN, temp: TEMP, policy: POLICY, sleep: ms => sleeps.push(ms),
    log: line => logs.push(line), error: line => logs.push(line), ...extra });
  const gitCalls = () => calls.filter(c => c.tool === 'git');
  const writes = () => gitCalls().filter(c => !READ_ONLY.has(c.args[0]) && !READ_ONLY.has(`${c.args[0]} ${c.args[1]}`));
  const report = () => JSON.parse(logs.at(-1));
  return { calls, unlinked, moved, appended, logs, removedRests, sleeps, run, gitCalls, writes, report };
}
const row = (fixture, path) => fixture.report().worktrees.find(w => w.path === resolve(path));
const removals = fixture => fixture.writes().filter(c => plain(c.args)[0] === 'worktree' && plain(c.args)[1] === 'remove');
const removed = fixture => removals(fixture).map(c => resolve(plain(c.args)[2]));
const deletedBranches = fixture => fixture.writes().filter(c => c.args[0] === 'branch').map(c => c.args.at(-1));
const merged = (name, extra = {}) => agent(name, { remote: false, merged: true, pr: { state: 'MERGED', number: 901 }, ...extra });
const json = record => JSON.stringify({ version: 1, task: 'x', owner: 'agent-b', ...record });

test('an open PR keeps its worktree and its branch', () => {
  const open = agent('open-pr');
  const fixture = world({ worktrees: [open], branches: [{ name: open.branch, upstream: `origin/${open.branch}`, merged: false }] });
  assert.equal(fixture.run(['--apply', '--json']), 0);
  assert.deepEqual(removed(fixture), []);
  assert.deepEqual(deletedBranches(fixture), []);
  assert.deepEqual([row(fixture, open.path).action, row(fixture, open.path).reason], ['keep', 'öppen PR #900']);
});

test('a merged PR with a done handoff and empty .cache removes the worktree, the handoff and the branch', () => {
  const done = merged('done-1103');
  const fixture = world({ worktrees: [done], handoffs: { 'done-1103.json': json({ status: 'done', next: 'inget' }), 'other-1103.json': json({ status: 'active' }) },
    branches: [{ name: done.branch, upstream: `origin/${done.branch}`, gone: true, merged: true }] });
  assert.equal(fixture.run(['--apply', '--json']), 0);
  assert.deepEqual(fixture.writes()[0].args, ['fetch', '--prune', 'origin']);
  assert.deepEqual(removed(fixture), [resolve(done.path)]);
  assert.deepEqual(fixture.moved, [], 'nothing to rescue');
  assert.deepEqual(fixture.unlinked, [handoffFile('done-1103.json')]);
  assert.deepEqual(deletedBranches(fixture), [done.branch]);
  assert.deepEqual(fixture.writes().find(c => c.args[0] === 'branch').args, ['branch', '-d', done.branch]);
  assert.equal(row(fixture, done.path).result, 'borttagen');
});

test('active, paused and unreadable handoffs keep a merged worktree; a handoff found by its worktree field counts too', () => {
  const active = merged('active');
  const paused = merged('paused');
  const markdown = merged('markdown');
  const vague = merged('vague');
  const renamed = merged('renamed');
  const fixture = world({ worktrees: [active, paused, markdown, vague, renamed], handoffs: {
    'active.json': json({ status: 'active', next: 'skriv provet' }),
    'paused.json': json({ status: 'paused', next: 'väntar på Jakob' }),
    'markdown.md': '# Uppdrag\n\n- **Status:** paused\n- Next: kör CI\n',
    'vague.md': '# Anteckningar utan status\n',
    'other-task.json': json({ status: 'active', next: 'fortsätt', worktree: renamed.path }) },
    branches: [active, paused, markdown, vague, renamed].map(w => ({ name: w.branch, merged: true, gone: true })) });
  assert.equal(fixture.run(['--apply', '--json']), 0);
  assert.deepEqual(removed(fixture), []);
  assert.deepEqual(fixture.unlinked, []);
  assert.deepEqual(deletedBranches(fixture), [], 'branches of kept worktrees stay');
  assert.equal(row(fixture, active.path).reason, 'överlämning active: skriv provet');
  assert.equal(row(fixture, paused.path).reason, 'överlämning paused: väntar på Jakob');
  assert.equal(row(fixture, markdown.path).reason, 'överlämning paused: kör CI');
  assert.equal(row(fixture, vague.path).reason, 'överlämning utan läsbar status: vague.md');
  assert.equal(row(fixture, renamed.path).reason, 'överlämning active: fortsätt');
});

test('a non-empty .cache is moved to the recovery folder with a README line before removal', () => {
  const done = merged('cached', { cacheFiles: 3 });
  const fixture = world({ worktrees: [done] });
  assert.equal(fixture.run(['--apply', '--json', '--recovery-dir', RECOVERY]), 0);
  const day = join(RECOVERY, localDate(NOW));
  const target = join(day, 'worktree-cache', 'cached');
  assert.deepEqual(fixture.moved, [[resolve(done.path, '.cache'), target]]);
  assert.equal(fixture.appended.length, 1);
  assert.equal(fixture.appended[0][0], join(day, 'README.md'));
  assert.match(fixture.appended[0][1], /^# Återställning .*\n\nÄgare: Jakob/m);
  assert.match(fixture.appended[0][1], /`worktree-cache\/cached\/`: \.cache\/ \(3 filer\) från .*cached \(branch jakob\/claude-cached, HEAD 0+cached\), flyttad 2026-11-04T12:00:00\.000Z/);
  assert.deepEqual(removed(fixture), [resolve(done.path)]);
  assert.equal(row(fixture, done.path).rescued, target);
  assert.equal(row(fixture, done.path).cache.files, 3);
});

test('a .cache with only tool output goes with the worktree; one with anything else is still moved', () => {
  const atlas = merged('atlas', { cacheFiles: 2, cacheNames: ['system-map', 'check-all'] });
  const logs = merged('logs', { cacheFiles: 3, cacheNames: ['system-map', 'prov.log'] });
  const fixture = world({ worktrees: [atlas, logs] });
  assert.equal(fixture.run(['--apply', '--json', '--recovery-dir', RECOVERY]), 0);
  assert.deepEqual(fixture.moved, [[resolve(logs.path, '.cache'), join(RECOVERY, localDate(NOW), 'worktree-cache', 'logs')]]);
  assert.equal(fixture.appended.length, 1, 'one README line, for the moved one');
  assert.deepEqual(removed(fixture).sort(), [resolve(atlas.path), resolve(logs.path)].sort());
  assert.equal(row(fixture, atlas.path).rescued, undefined);
  assert.equal(row(fixture, atlas.path).cache.regenerable, true);
});

test('moved caches leave the recovery folder after seven days; other material there is only listed', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'clean-worktrees-recovery-')));
  const put = (path, content = 'x') => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), content); };
  const header = day => `# Återställning ${day}\n\nÄgare: Jakob. Syfte: ignorerat innehåll (.cache/) från worktrees som tools/clean-worktrees.mjs tog bort. Gallring: när Jakob har bedömt innehållet.\n\n`;
  const line = name => `- \`worktree-cache/${name}/\`: .cache/ (1 fil) från /repo/.worktrees/${name}, flyttad före borttagning: PR #1 mergad.\n`;
  try {
    assert.equal(RESCUE_MAX_AGE_DAYS, 7);
    // NOW is 2026-11-04: 20 October is old, 28 October is exactly seven days, 29 October is six.
    put('2026-10-20/worktree-cache/a/system-map/report.json'); put('2026-10-20/worktree-cache/a-2/log.txt');
    put('2026-10-20/README.md', header('2026-10-20') + line('a') + line('a-2'));
    put('2026-10-28/worktree-cache/b/log.txt'); put('2026-10-28/HANDOFF.md', 'läge');
    put('2026-10-28/README.md', header('2026-10-28') + line('b') + '- `original/`: betalda original, gallras när Jakob valt.\n');
    put('2026-10-29/worktree-cache/c/log.txt'); put('2026-10-29/README.md', header('2026-10-29') + line('c'));
    put('anteckningar/worktree-cache/d/log.txt');
    // A worktree-cache/ that is a link is never read or emptied.
    put('elsewhere/kept/log.txt'); mkdirSync(join(root, '2026-10-21'));
    symlinkSync(join(root, 'elsewhere'), join(root, '2026-10-21', 'worktree-cache'), process.platform === 'win32' ? 'junction' : 'dir');
    const names = result => result.rescues.map(rescue => rescue.display);
    assert.deepEqual(names(agedRecovery(root, { fs: realFs, now: () => NOW })), ['2026-10-20/worktree-cache/a', '2026-10-20/worktree-cache/a-2', '2026-10-28/worktree-cache/b']);

    // Report mode and the run after a merge remove nothing.
    const report = world({ real: root });
    assert.equal(report.run(['--recovery-dir', root]), 0);
    assert.match(report.logs.at(-1), /TAS BORT\s+2026-10-20\/worktree-cache\/a\s+flyttad \.cache\/ äldre än 7 dagar \(15 d\)/);
    assert.match(report.logs.at(-1), /Äldre material i återställningsmappen .*2026-10-28 \(7 d: HANDOFF\.md\)/);
    assert.match(report.logs.at(-1), /3 sparade \.cache\/ att gallra/);
    const afterMerge = world({ real: root });
    assert.equal(afterMerge.run(['--apply', '--json', '--recovery-dir', root, '--merged-pr', '5', '--merged-branch', 'jakob/claude-x']), 0);
    assert.deepEqual(afterMerge.report().rescues, []);
    assert.ok(existsSync(join(root, '2026-10-20', 'worktree-cache', 'a')));

    const fixture = world({ real: root });
    assert.equal(fixture.run(['--apply', '--json', '--recovery-dir', root, '--log', resolve('/logs/run.log')]), 0);
    assert.deepEqual(fixture.report().rescues.map(rescue => rescue.result), ['borttagen', 'borttagen', 'borttagen']);
    assert.deepEqual(fixture.report().staleRecovery, [{ day: '2026-10-28', days: 7, entries: ['HANDOFF.md'] }]);
    assert.ok(!existsSync(join(root, '2026-10-20')), 'only the tool wrote there: the whole date folder goes');
    assert.ok(!existsSync(join(root, '2026-10-28', 'worktree-cache')));
    assert.equal(readFileSync(join(root, '2026-10-28', 'HANDOFF.md'), 'utf8'), 'läge');
    const readme = readFileSync(join(root, '2026-10-28', 'README.md'), 'utf8');
    assert.ok(!readme.includes('worktree-cache/b/') && readme.includes('- `original/`: betalda original'), 'someone else\'s line stays, the cache line goes');
    assert.ok(existsSync(join(root, '2026-10-29', 'worktree-cache', 'c', 'log.txt')), 'six days old stays');
    assert.ok(existsSync(join(root, '2026-10-29', 'README.md')));
    assert.ok(existsSync(join(root, 'anteckningar', 'worktree-cache', 'd', 'log.txt')), 'not a date folder');
    assert.ok(existsSync(join(root, 'elsewhere', 'kept', 'log.txt')) && existsSync(join(root, '2026-10-21', 'worktree-cache')), 'a linked worktree-cache/ is left alone');
    assert.match(fixture.appended.map(([, content]) => content).join(''), /börjar ta bort 3 sparade \.cache[^]*sparad \.cache 2026-10-20\/worktree-cache\/a: borttagen/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a failed .cache move keeps the worktree and exits 1', () => {
  const done = merged('stuck-cache', { cacheFiles: 2 });
  const fixture = world({ worktrees: [done], moveFails: true, branches: [{ name: done.branch, merged: true, gone: true }] });
  assert.equal(fixture.run(['--apply', '--json', '--recovery-dir', RECOVERY]), 1);
  assert.deepEqual(removed(fixture), []);
  assert.deepEqual(deletedBranches(fixture), []);
  assert.match(row(fixture, done.path).result, /^behålls: \.cache\/ kunde inte flyttas .*EACCES/);
});

test('the recovery folder must be outside the repository', () => {
  const fixture = world();
  assert.equal(fixture.run(['--apply', '--recovery-dir', join(MAIN, 'recovery')]), 2);
  assert.match(fixture.logs.join('\n'), /--recovery-dir måste ligga utanför repot/);
  assert.deepEqual(fixture.writes().filter(c => c.args[0] !== 'fetch'), []);
});

test('a merged PR with uncommitted changes is kept with the count as reason', () => {
  const dirty = merged('dirty', { dirty: 17 });
  const fixture = world({ worktrees: [dirty], branches: [{ name: dirty.branch, merged: true }] });
  assert.equal(fixture.run(['--apply', '--json']), 0);
  assert.deepEqual(removed(fixture), []);
  assert.deepEqual(deletedBranches(fixture), []);
  assert.equal(row(fixture, dirty.path).reason, 'ocommittade ändringar: 17 filer');
});

test('merged or closed work whose commits are not on GitHub is kept', () => {
  const ahead = agent('ahead', { pr: { state: 'CLOSED', number: 903 }, remote: false, unpushed: 2 });
  const fixture = world({ worktrees: [ahead] });
  fixture.run(['--apply', '--json']);
  assert.deepEqual(removed(fixture), []);
  assert.equal(row(fixture, ahead.path).reason, '2 commits finns inte på GitHub');
});

test('without a PR only a [gone] upstream reached from origin/main removes; a never pushed branch is kept at any age', () => {
  const gone = agent('gone', { pr: null, remote: false, merged: true, ageHours: 1 });
  const goneUnmerged = agent('gone-unmerged', { pr: null, remote: false, merged: false });
  const neverOld = agent('never-old', { pr: null, remote: false, merged: true, ageHours: 500 });
  const neverNew = agent('never-new', { pr: null, remote: false, merged: true, ageHours: 1 });
  const goneActive = agent('gone-active', { pr: null, remote: false, merged: true });
  const fixture = world({ worktrees: [gone, goneUnmerged, neverOld, neverNew, goneActive],
    handoffs: { 'gone-active.json': json({ status: 'active', next: 'ny commit' }) },
    branches: [gone, goneUnmerged, goneActive].map(w => ({ name: w.branch, upstream: `origin/${w.branch}`, gone: true, merged: w.merged }))
      .concat([{ name: neverOld.branch, upstream: 'origin/main', merged: true }]) });
  fixture.run(['--apply', '--json']);
  assert.deepEqual(removed(fixture), [resolve(gone.path)]);
  assert.equal(row(fixture, gone.path).reason, 'fjärrbranch borta ([gone]) och HEAD nådd från origin/main');
  assert.equal(row(fixture, goneUnmerged.path).reason, 'fjärrbranch borta men HEAD finns inte i origin/main');
  assert.equal(row(fixture, neverOld.path).reason, 'aldrig pushad');
  assert.equal(row(fixture, neverNew.path).reason, 'aldrig pushad');
  assert.equal(row(fixture, goneActive.path).reason, 'överlämning active: ny commit');
  assert.deepEqual(deletedBranches(fixture), [gone.branch]);
});

// Case from 6 Nov 2026: a fresh worktree whose branch tracked another agent's branch. That branch was merged
// and deleted ([gone]) and HEAD was reached from origin/main, so the old rule removed it while a subagent was
// about to start writing there.
test('a fresh worktree on a borrowed, gone upstream is kept; activity and own-name rules hold until --finished', () => {
  const borrowedFresh = agent('sub-fresh', { pr: null, remote: false, merged: true, ageHours: 10 / 60 });
  const borrowedOld = agent('sub-old', { pr: null, remote: false, merged: true, ageHours: 5 });
  const ownFresh = agent('own-fresh', { pr: null, remote: false, merged: true, ageHours: 10 / 60 });
  const mergedFresh = merged('merged-fresh', { ageHours: 20 / 60 });
  const worktrees = [borrowedFresh, borrowedOld, ownFresh, mergedFresh];
  const branches = [
    { name: borrowedFresh.branch, upstream: 'origin/jakob/claude-leader-1106', gone: true, merged: true },
    { name: borrowedOld.branch, upstream: 'origin/jakob/claude-leader-1106', gone: true, merged: true },
    { name: ownFresh.branch, upstream: `origin/${ownFresh.branch}`, gone: true, merged: true },
    { name: mergedFresh.branch, upstream: `origin/${mergedFresh.branch}`, gone: true, merged: true }];
  const fixture = world({ worktrees, branches });
  assert.equal(fixture.run(['--apply', '--json']), 0);
  assert.deepEqual(removed(fixture), [], 'nothing fresh or borrowed is removed');
  assert.deepEqual(deletedBranches(fixture), []);
  assert.match(row(fixture, borrowedFresh.path).reason, /^aldrig pushad under eget namn \(upstream origin\/jakob\/claude-leader-1106 är borta\)/);
  assert.match(row(fixture, borrowedOld.path).reason, /^aldrig pushad under eget namn/);
  assert.match(row(fixture, ownFresh.path).reason, /^aktivitet för 10 min sedan \(under 60 min\): kan vara pågående arbete; --finished own-fresh om den är din och klar$/);
  assert.match(row(fixture, mergedFresh.path).reason, /^aktivitet för 20 min sedan/);
  // The owner names it explicitly: the activity and own-name rules give way, nothing else does.
  const explicit = world({ worktrees, branches });
  assert.equal(explicit.run(['--apply', '--json', '--finished', 'sub-fresh', '--finished', 'own-fresh', '--finished', 'merged-fresh']), 0);
  assert.deepEqual(removed(explicit).sort(), [borrowedFresh.path, ownFresh.path, mergedFresh.path].map(path => resolve(path)).sort());
  assert.match(row(explicit, borrowedFresh.path).reason, /uttryckligen klar \(--finished\)/);
  assert.equal(row(explicit, borrowedOld.path).action, 'keep');
  // --finished never overrides uncommitted work, unpushed commits, an open PR or an active handoff.
  const guarded = world({ worktrees: [agent('dirty', { pr: null, remote: false, merged: true, dirty: 2 }), agent('ahead', { pr: null, remote: false, merged: true, unpushed: 1 }),
    agent('open', { merged: true }), merged('handed')], handoffs: { 'handed.json': json({ status: 'active', next: 'fortsätter' }) } });
  assert.equal(guarded.run(['--apply', '--json', '--finished', 'dirty', '--finished', 'ahead', '--finished', 'open', '--finished', 'handed']), 0);
  assert.deepEqual(removed(guarded), []);
  // A name that is no worktree here is a typo, not a silent no-op.
  assert.equal(world({ worktrees: [borrowedOld] }).run(['--apply', '--finished', 'missing']), 2);
});

test('an empty stray file from a broken shell line does not block removal; real untracked files do', () => {
  const stray = merged('stray', { status: '?? console.log(p.number\0', sizes: { 'console.log(p.number': 0 } });
  const real = merged('real', { status: '?? notes.txt\0', sizes: { 'notes.txt': 12 } });
  const emptyPlain = merged('empty-plain', { status: '?? todo.md\0', sizes: { 'todo.md': 0 } });
  const fixture = world({ worktrees: [stray, real, emptyPlain] });
  assert.equal(fixture.run(['--apply', '--json']), 0);
  assert.deepEqual(removed(fixture), [resolve(stray.path)]);
  assert.deepEqual(fixture.unlinked, [resolve(stray.path, 'console.log(p.number')], 'the stray file is unlinked first');
  assert.match(row(fixture, stray.path).reason, /tom skalrest raderas: console\.log\(p\.number/);
  assert.equal(row(fixture, real.path).reason, 'ocommittade ändringar: 1 fil');
  assert.equal(row(fixture, emptyPlain.path).reason, 'ocommittade ändringar: 1 fil', 'an ordinary empty file may be a placeholder');
});

test('commits pushed after a merged PR keep the worktree', () => {
  const reused = agent('reused', { merged: false, pr: { state: 'MERGED', number: 910, head: sha('older') } });
  const closedLater = agent('closed-later', { merged: false, pr: { state: 'MERGED', number: 912, head: sha('older2') }, extraPrs: [{ number: 913, state: 'CLOSED' }] });
  const exact = agent('exact', { merged: false });
  exact.pr = { state: 'MERGED', number: 911, head: exact.head };
  closedLater.extraPrs[0].headRefOid = closedLater.head;
  const fixture = world({ worktrees: [reused, exact, closedLater] });
  fixture.run(['--apply', '--json']);
  assert.equal(row(fixture, reused.path).reason, 'nya commits efter mergad PR #910');
  assert.equal(row(fixture, closedLater.path).reason, 'nya commits efter mergad PR #912', 'a closed PR head is not a merged head');
  assert.deepEqual(removed(fixture), [resolve(exact.path)]);
});

test('temp copies are removed only after 6 hours without activity; creation time does not count', () => {
  const old = { path: join(TEMP, 'review', 'wt1'), branch: null, head: sha(7), dirty: 0, ageHours: 7, unpushed: 0 };
  const young = { path: join(TEMP, 'review', 'wt2'), branch: null, head: sha(8), dirty: 0, ageHours: 2, unpushed: 0 };
  const oldButActive = { path: join(TEMP, 'review', 'wt3'), branch: null, head: sha(9), dirty: 0, createdHours: 40, ageHours: 1, unpushed: 0 };
  const cacheActive = { path: join(TEMP, 'review', 'wt4'), branch: null, head: sha(10), dirty: 0, createdHours: 40, ageHours: 40, cacheFiles: 1, cacheHours: 0.5, unpushed: 0 };
  const fixture = world({ worktrees: [old, young, oldButActive, cacheActive] });
  assert.equal(fixture.run(['--apply', '--json']), 0);
  assert.deepEqual(removed(fixture), [resolve(old.path)]);
  assert.equal(row(fixture, young.path).reason, 'detached, aktiv senaste 6 timmarna');
  assert.equal(row(fixture, oldButActive.path).reason, 'detached, aktiv senaste 6 timmarna');
  assert.equal(row(fixture, oldButActive.path).ageMs, HOUR);
  assert.equal(row(fixture, cacheActive.path).reason, 'detached, aktiv senaste 6 timmarna');
  assert.equal(fixture.calls.filter(c => c.tool === 'gh').length, 0);
});

test('detached worktrees under .worktrees/ and bisect or rebase in progress are always kept', () => {
  const detached = { path: join(MAIN, '.worktrees', 'switch-detach'), branch: null, head: sha(20), dirty: 0, ageHours: 500, unpushed: 0 };
  const bisect = merged('bisecting', { inProgress: 'BISECT_LOG' });
  const rebase = { path: join(TEMP, 'rebasing'), branch: null, head: sha(21), dirty: 0, ageHours: 500, unpushed: 0, inProgress: 'rebase-merge' };
  const unreadable = merged('no-gitdir', { gitdir: false });
  const fixture = world({ worktrees: [detached, bisect, rebase, unreadable] });
  assert.equal(fixture.run(['--apply', '--json']), 0);
  assert.deepEqual(removed(fixture), []);
  assert.match(row(fixture, detached.path).reason, /^detached under \.worktrees\/ .*behålls alltid$/);
  assert.equal(row(fixture, bisect.path).reason, 'pågående bisect');
  assert.equal(row(fixture, rebase.path).reason, 'pågående rebase');
  assert.equal(row(fixture, unreadable.path).reason, 'gitdir oläsbar');
});

test('a detached copy named with --finished goes only when its HEAD is in origin/main', () => {
  const copy = (name, extra) => ({ path: join(MAIN, '.worktrees', name), branch: null, head: sha(name), dirty: 0, ageHours: 5 / 60, unpushed: 0, ...extra });
  const inMain = copy('merge-in-main', { merged: true }), ahead = copy('merge-ahead', { merged: false }), midMerge = copy('merge-mid', { merged: true, inProgress: 'MERGE_HEAD' });
  const fixture = world({ worktrees: [inMain, ahead, midMerge] });
  assert.equal(fixture.run(['--apply', '--json', '--finished', 'merge-in-main', '--finished', 'merge-ahead', '--finished', 'merge-mid']), 0);
  assert.deepEqual(removed(fixture), [resolve(inMain.path)]);
  assert.match(row(fixture, ahead.path).reason, /^detached under/);
  assert.equal(row(fixture, midMerge.path).reason, 'pågående merge');
});

test('after a merge only that PR\'s worktree, branch and merge copy are touched', () => {
  const copy = (name, extra) => ({ path: join(MAIN, '.worktrees', name), branch: null, head: sha(name), dirty: 0, ageHours: 5 / 60, unpushed: 0, merged: true, ...extra });
  const pr = merged('pr', { ageHours: 5 / 60 }), other = merged('other');
  const own = copy('merge-7-1106'), reused = copy('merge-7-b', { merged: false }), longer = copy('merge-70-1106');
  const worktrees = [pr, other, own, reused, longer];
  const branches = [pr, other].map(w => ({ name: w.branch, upstream: `origin/${w.branch}`, gone: true, merged: true }));
  const rests = [{ path: join(MAIN, '.worktrees', 'rest'), scan: { files: 0, links: [], truncated: false } }];
  const args = ['--json', '--merged-pr', '7', '--merged-branch', pr.branch];
  const fixture = world({ worktrees, branches, rests });
  assert.equal(fixture.run(['--apply', ...args]), 0);
  assert.deepEqual(removed(fixture).sort(), [pr.path, own.path].map(path => resolve(path)).sort(), 'fresh, because a merge just happened');
  assert.deepEqual(deletedBranches(fixture), [pr.branch]);
  assert.deepEqual(fixture.removedRests, []);
  assert.equal(row(fixture, other.path).reason, 'rörs inte efter merge: PR #901 mergad', 'a full run would take it');
  assert.match(row(fixture, reused.path).reason, /^detached under/, 'the copy has moved on to work that is not in main');
  assert.match(row(fixture, longer.path).reason, /^detached under/, 'merge-70 is not merge-7');
  const forward = fixture.writes().filter(call => call.args[0] === 'merge');
  assert.deepEqual(forward.map(call => [call.args, resolve(call.cwd)]), [[['merge', '--ff-only', 'refs/remotes/origin/main'], MAIN]]);
  assert.ok(fixture.gitCalls().findIndex(call => call.args[0] === 'merge') < fixture.gitCalls().findIndex(call => call.args[0] === 'branch'), 'main moves before git branch -d compares with it');
  // Without --apply it writes nothing.
  const report = world({ worktrees, branches, rests });
  assert.equal(report.run(args), 0);
  assert.deepEqual(report.writes(), []);
  // The other rules stand: changes, unpushed commits, an open PR and an unfinished handoff keep the worktree and its branch.
  for (const [extra, handoffs] of [[{ dirty: 1 }, {}], [{ unpushed: 2, merged: false }, {}], [{ pr: { state: 'OPEN', number: 7 } }, {}], [{}, { 'pr.json': json({ status: 'active', next: 'fortsätter' }) }]]) {
    const held = merged('pr', { ageHours: 5 / 60, ...extra });
    const guarded = world({ worktrees: [held], branches: [{ name: held.branch, upstream: `origin/${held.branch}`, gone: true, merged: true }], handoffs });
    assert.equal(guarded.run(['--apply', ...args]), 0);
    assert.deepEqual(removed(guarded), [], JSON.stringify(extra));
    assert.deepEqual(deletedBranches(guarded), []);
    assert.deepEqual(guarded.writes().filter(call => call.args[0] === 'merge'), []);
  }
  // Nothing to do for a PR without a worktree here.
  const nothing = world({ worktrees: [other], branches });
  assert.equal(nothing.run(['--apply', '--json', '--merged-pr', '8', '--merged-branch', 'jakob/claude-elsewhere']), 0);
  assert.deepEqual(removed(nothing), []);
  for (const bad of [['--merged-pr', '7'], ['--merged-branch', 'x'], ['--merged-pr', 'abc', '--merged-branch', 'x'], ['--merged-pr', '0', '--merged-branch', 'x']]) {
    assert.equal(world().run(bad), 2, bad.join(' '));
  }
});

test('the main checkout is never removed and worktrees outside the allowed roots are only listed', () => {
  const outside = agent('outside', { path: OUTSIDE, merged: true, remote: false, pr: { state: 'MERGED', number: 904 } });
  const fixture = world({ worktrees: [outside], branches: [{ name: 'main', upstream: 'origin/main', merged: true }, { name: outside.branch, merged: true }] });
  assert.equal(fixture.run(['--apply', '--json']), 0);
  assert.deepEqual(removed(fixture), []);
  assert.deepEqual(deletedBranches(fixture), []);
  assert.deepEqual([row(fixture, MAIN).action, row(fixture, MAIN).reason], ['keep', 'huvudcheckout']);
  assert.equal(row(fixture, OUTSIDE).action, 'list');
  assert.ok(!fixture.calls.some(c => c.cwd && resolve(c.cwd) === resolve(OUTSIDE)), 'outside worktree is not even inspected');
  const branches = fixture.report().branches;
  assert.match(branches.find(b => b.name === outside.branch).reason, /^utcheckad i /);
  assert.equal(branches.find(b => b.name === 'main').reason, 'skyddad branch eller miljöbranch');
});

test('missing folders are unregistered per path; git worktree prune never runs', () => {
  const missing = { path: join(MAIN, '.worktrees', 'gone-folder'), branch: 'jakob/claude-gone-folder', head: sha(30), prunable: true };
  const missingOutside = { path: resolve('/elsewhere/worktrees/scoutgaming/y'), branch: 'jakob/claude-y', head: sha(31), prunable: true };
  const locked = merged('locked-folder', { locked: true, prunable: true });
  const fixture = world({ worktrees: [missing, missingOutside, locked] });
  assert.equal(fixture.run(['--apply', '--json']), 0);
  assert.ok(!fixture.gitCalls().some(c => c.args.includes('prune')), 'no repository-wide prune');
  assert.deepEqual(removed(fixture), [resolve(missing.path)]);
  assert.equal(row(fixture, missing.path).result, 'avregistrerad (mappen saknades)');
  assert.equal(row(fixture, missingOutside.path).action, 'list');
  assert.equal(row(fixture, locked.path).reason, 'låst worktree');
});

test('merged branches checked out in a kept worktree, never pushed, environment and protected branches are not deleted', () => {
  const open = agent('still-open', { merged: true });
  const fixture = world({ worktrees: [open], branches: [
    { name: open.branch, merged: true }, { name: 'preview', upstream: 'origin/preview', merged: true }, { name: 'dev', merged: true },
    { name: 'kevin-roulette', merged: true }, { name: 'jakob/claude-old-1101', upstream: 'origin/jakob/claude-old-1101', gone: true, merged: true },
    { name: 'jakob/claude-pushed-1101', upstream: 'origin/jakob/claude-pushed-1101', remote: true, merged: true },
    { name: 'jakob/claude-local-1102', upstream: 'origin/main', merged: true },
    { name: 'jakob/claude-lost-1101', upstream: 'origin/jakob/claude-lost-1101', gone: true, merged: false },
    { name: 'jakob/claude-new-1104', upstream: 'origin/main', sha: sha(1), merged: true }] });
  assert.equal(fixture.run(['--apply', '--json']), 0);
  assert.deepEqual(deletedBranches(fixture), ['jakob/claude-old-1101', 'jakob/claude-pushed-1101']);
  const reasons = Object.fromEntries(fixture.report().branches.map(b => [b.name, b.reason]));
  assert.equal(reasons[open.branch], 'utcheckad i .worktrees/still-open');
  assert.equal(reasons.preview, 'skyddad branch eller miljöbranch');
  assert.equal(reasons.dev, 'skyddad branch eller miljöbranch');
  assert.equal(reasons['kevin-roulette'], 'skyddad branch eller miljöbranch');
  assert.equal(reasons['jakob/claude-local-1102'], 'aldrig pushad');
  assert.match(reasons['jakob/claude-lost-1101'], /bundle-backup/);
  assert.match(reasons['jakob/claude-new-1104'], /^pekar på origin\/main utan egna commits/);
});

test('report mode runs only read-only git commands: no fetch, lock-taking status, removal, move or deletion', () => {
  const done = merged('done', { cacheFiles: 4 });
  const old = { path: join(TEMP, 'wt9'), branch: null, head: sha(9), dirty: 0, ageHours: 9, unpushed: 0 };
  const fixture = world({ worktrees: [done, old, { path: join(MAIN, '.worktrees', 'gone'), branch: 'jakob/x', head: sha(11), prunable: true }],
    branches: [{ name: 'jakob/claude-merged', upstream: 'origin/jakob/claude-merged', merged: true, gone: true }], handoffs: { 'done.json': json({ status: 'done' }) },
    links: { [resolve(done.path)]: [{ path: join(done.path, 'node_modules'), target: resolve('/shared/node_modules') }] } });
  assert.equal(fixture.run([]), 0);
  assert.deepEqual(fixture.writes(), []);
  assert.ok(fixture.gitCalls().length > 0);
  for (const call of fixture.gitCalls().filter(c => c.args.includes('status'))) {
    assert.deepEqual(call.args, ['--no-optional-locks', 'status', '--porcelain', '-z', '--untracked-files=all', '--ignored=matching']);
  }
  assert.deepEqual([fixture.unlinked, fixture.moved, fixture.appended], [[], [], []]);
  const text = fixture.logs.join('\n');
  assert.match(text, /Rapportläge: inget skrivs/);
  assert.match(text, /remote- och mergestatus kan vara gammal/);
  assert.match(text, /TAS BORT\s+\.worktrees\/done\s+\S+\s+\S+ h\s+0\s+4\s/);
  assert.match(text, /1 med \.cache\/ att flytta/);
  fixture.run(['--json']);
  assert.deepEqual(fixture.report().branches.map(b => [b.name, b.action]), [['jakob/claude-merged', 'delete']]);
});

test('external links are unlinked before removal, links inside the worktree are left to git', () => {
  const done = merged('linked');
  const fixture = world({ worktrees: [done], links: { [resolve(done.path)]: [
    { path: join(done.path, 'apps/admin/node_modules'), target: resolve('/repo/apps/admin/node_modules') },
    { path: join(done.path, 'packages/link'), target: join(done.path, 'packages/real') }] } });
  assert.equal(fixture.run(['--apply', '--json']), 0);
  assert.deepEqual(fixture.unlinked, [resolve(done.path, 'apps/admin/node_modules')]);
  assert.deepEqual(removed(fixture), [resolve(done.path)]);
});

test('a locked folder is reported for a rerun and exits 1; --force and prune are never used', () => {
  const locked = merged('locked');
  const left = agent('left', { pr: { state: 'CLOSED', number: 908 } });
  const fixture = world({ worktrees: [locked, left], leftovers: [resolve(left.path)], handoffs: { 'locked.json': json({ status: 'done' }) },
    removeFails: { [resolve(locked.path)]: "error: failed to delete 'x': Permission denied" },
    branches: [{ name: locked.branch, merged: true, gone: true }] });
  assert.equal(fixture.run(['--apply', '--json']), 1);
  assert.ok(!fixture.calls.some(c => c.args.includes('prune') || c.args.includes('--force') || c.args.includes('-f') || c.args.includes('-D')));
  assert.match(row(fixture, locked.path).result, /låst; kör om verktyget när processen släppt/);
  assert.match(row(fixture, left.path).result, /mappen finns kvar/);
  assert.deepEqual(fixture.unlinked, [], 'the handoff of a worktree that could not be removed stays');
  assert.deepEqual(deletedBranches(fixture), []);
  assert.deepEqual(fixture.report().failures.sort(), ['.worktrees/left', '.worktrees/locked', locked.branch].sort());
});

test('unreadable PR status keeps a branch worktree unless its upstream is gone and HEAD is in origin/main', () => {
  const unknown = agent('unknown', { remote: true });
  const goneMerged = agent('merged-gone', { remote: false, merged: true });
  const fixture = world({ worktrees: [unknown, goneMerged], ghFails: true, branches: [{ name: goneMerged.branch, upstream: `origin/${goneMerged.branch}`, gone: true, merged: true }] });
  fixture.run(['--apply', '--json']);
  assert.equal(row(fixture, unknown.path).reason, 'PR-status oläsbar');
  assert.deepEqual(removed(fixture), [resolve(goneMerged.path)]);
});

test('parsing, PR summary, handoff status and age formatting', () => {
  const parsed = parseWorktrees(`worktree C:/repo\nHEAD ${sha(1)}\nbranch refs/heads/main\n\nworktree C:/repo/.worktrees/a\nHEAD ${sha(2)}\ndetached\nlocked reason\n\nworktree C:/x\nHEAD ${sha(3)}\nbranch refs/heads/jakob/b\nprunable gitdir file points to non-existent location\n`);
  assert.deepEqual(parsed.map(w => [w.main, w.branch, w.detached, w.locked, w.prunable]),
    [[true, 'main', false, false, false], [false, null, true, true, false], [false, 'jakob/b', false, false, true]]);
  assert.deepEqual(summarizePrs([{ number: 1, state: 'MERGED' }, { number: 2, state: 'OPEN' }, { number: 3, state: 'OPEN', isCrossRepository: true }]).number, 2);
  assert.equal(summarizePrs([]).state, 'NONE');
  assert.equal(summarizePrs(null), null);
  assert.deepEqual(['{"status":"done"}', '{"status":"weird"}', '{', null].map(text => parseHandoff('a.json', text).status), ['done', 'unknown', 'unknown', 'unknown']);
  assert.deepEqual(['Status: active', '**Status**: done', 'status: klar'].map(text => parseHandoff('a.md', text).status), ['active', 'done', 'unknown']);
  assert.equal(decideWorktree({ root: 'worktrees', dirty: 0, branch: 'kevin-x', unpushed: 0 }, { policy: POLICY }).reason, 'skyddad branch eller miljöbranch');
  assert.equal(decideWorktree({ root: 'worktrees', locked: true, prunable: true }, { policy: POLICY }).action, 'keep', 'a lock wins over prune');
  assert.deepEqual([formatAge(30 * 60_000), formatAge(5 * HOUR), formatAge(72 * HOUR), formatAge(null)], ['30 min', '5 h', '3 d', '-']);
});

test('unknown arguments print usage and exit 2 without touching git', () => {
  const fixture = world();
  assert.equal(fixture.run(['--force']), 2);
  assert.deepEqual(fixture.calls, []);
});

test('--auto has nobody\'s word: --finished and --merged-pr are refused with usage', () => {
  for (const argv of [['--apply', '--auto', '--finished', 'x'], ['--apply', '--auto', '--merged-pr', '7', '--merged-branch', 'jakob/x']]) {
    const fixture = world({ worktrees: [merged('x')] });
    assert.equal(fixture.run(argv), 2);
    assert.deepEqual(fixture.calls, []);
  }
});

test('--auto counts tracked files deep in the tree: 45 minutes ago keeps, a manual --apply does not look there', () => {
  const deep = merged('deep-1110', { ageHours: 30, deepHours: 0.75 });
  const quiet = merged('quiet-1110', { ageHours: 30, deepHours: 3 });
  const unreadable = merged('unread-1110', { ageHours: 30, lsFails: true });
  const auto = world({ worktrees: [deep, quiet, unreadable] });
  assert.equal(auto.run(['--apply', '--auto', '--json']), 0);
  assert.deepEqual(removed(auto), [resolve(quiet.path)]);
  assert.match(row(auto, deep.path).reason, /^aktivitet för 45 min sedan \(under 60 min\)/);
  assert.equal(row(auto, unreadable.path).reason, 'senaste aktivitet oläsbar');
  assert.equal(auto.report().auto, true);
  const manual = world({ worktrees: [deep, quiet, unreadable] });
  assert.equal(manual.run(['--apply', '--json']), 0);
  assert.deepEqual(removed(manual).sort(), [deep, quiet, unreadable].map(w => resolve(w.path)).sort());
  assert.ok(!manual.gitCalls().some(c => c.args[0] === 'ls-files'), 'a manual run behaves as before');
});

test('the regenerable list is short: dependencies, build output and caches; test results, data, secrets and logs are not', () => {
  for (const entry of ['node_modules/', 'node_modules', 'apps/admin/node_modules/', 'apps/web/.next/', 'coverage/', 'apps/x/coverage/', 'tsconfig.tsbuildinfo',
    'tools/__pycache__/', 'tools/x.pyc', '.venv/', 'apps/web/tools/dist/', 'apps/web/next-env.d.ts']) assert.equal(regenerable(entry), true, entry);
  for (const entry of ['apps/x/test-results/', 'playwright-report/', 'apps/admin/data/', '.env.local', 'services/x/.env', 'run.log', '.claude/', '.vercel/',
    'apps/x/.cache/', 'dist/', 'apps/x/dist/', 'apps/web/public/index.html', 'tools/ext.pyd', 'apps/admin/preview-build/']) assert.equal(regenerable(entry), false, entry);
});

// Review 10 Nov 2026, case 1: `git worktree remove` deleted a screenshot deep in test-results/, Studio data and .env.local.
test('--auto keeps a worktree with ignored material; only regenerable output goes with it; a manual --apply removes and warns with the count', () => {
  const material = merged('material', { ignored: ['.env.local', 'apps/admin/data/', 'apps/x/test-results/', 'node_modules/'],
    ignoredCounts: { 'apps/admin/data/': 2, 'apps/x/test-results/': 3 } });
  const rebuilt = merged('rebuilt', { cacheFiles: 1, ignored: ['.cache/', 'apps/admin/node_modules/', 'apps/web/.next/', 'coverage/', 'tsconfig.tsbuildinfo',
    'tools/__pycache__/', '.venv/', 'apps/web/tools/dist/', 'apps/web/next-env.d.ts'] });
  const dev = merged('dev-server', { ignored: ['apps/web/.next/'], ignoredHours: 10 / 60 });
  const worktrees = [material, rebuilt, dev];
  const auto = world({ worktrees });
  assert.equal(auto.run(['--apply', '--auto', '--json', '--recovery-dir', RECOVERY]), 0);
  assert.deepEqual(removed(auto), [resolve(rebuilt.path)]);
  assert.equal(row(auto, material.path).reason, 'ignorerat material som git worktree remove raderar utan att fråga: .env.local, apps/admin/data/, apps/x/test-results/; '
    + 'flytta det som behövs till återställningsmappen, eller kör --apply för hand');
  assert.equal(row(auto, material.path).dirty, 0, 'ignored entries are not uncommitted changes');
  assert.match(row(auto, dev.path).reason, /^aktivitet för 10 min sedan/, 'a fresh ignored entry counts as activity in --auto');
  assert.equal(decideWorktree({ ...row(auto, rebuilt.path), ignored: null, material: null, action: undefined }, { policy: POLICY, auto: true }).reason,
    'ignorerade filer kunde inte listas', 'an unreadable list keeps');
  assert.deepEqual(auto.moved.map(([source]) => source), [resolve(rebuilt.path, '.cache')], '.cache/ follows its own move rule');
  assert.equal(row(auto, rebuilt.path).result, 'borttagen; 8 ignorerade filer raderade med den', 'the moved .cache/ is not counted');
  // The manual run removes as before, but says what it deletes.
  const manual = world({ worktrees });
  assert.equal(manual.run(['--apply', '--recovery-dir', RECOVERY]), 0);
  assert.deepEqual(removed(manual).sort(), worktrees.map(w => resolve(w.path)).sort());
  const text = manual.logs.join('\n');
  assert.match(text, /^VARNING: \.worktrees\/material: git worktree remove raderar 7 ignorerade filer utan att fråga, bland dem \.env\.local \(1\), apps\/admin\/data\/ \(2\), apps\/x\/test-results\/ \(3\); flytta det som behövs till återställningsmappen före --apply\.$/m);
  assert.match(text, /^\.worktrees\/rebuilt: 8 ignorerade filer som kan återskapas raderas med worktreen: apps\/admin\/node_modules\/ \(1\), /m);
  const json = world({ worktrees: [material] });
  assert.equal(json.run(['--apply', '--json']), 0);
  assert.equal(row(json, material.path).result, 'borttagen; 7 ignorerade filer raderade med den');
});

// Review case 3: a PR closed without merge is no proof in an unattended run.
test('--auto keeps a worktree whose PR was closed without merge unless HEAD is in origin/main and the own branch is gone; a manual --apply removes it', () => {
  const closed = agent('closed', { pr: { state: 'CLOSED', number: 920 } });
  const closedGone = agent('closed-gone', { pr: { state: 'CLOSED', number: 921 }, remote: false, merged: true });
  const branches = [{ name: closedGone.branch, upstream: `origin/${closedGone.branch}`, gone: true, merged: true }];
  const auto = world({ worktrees: [closed, closedGone], branches });
  assert.equal(auto.run(['--apply', '--auto', '--json']), 0);
  assert.deepEqual(removed(auto), [resolve(closedGone.path)]);
  assert.equal(row(auto, closed.path).reason, 'PR #920 stängd utan merge: --auto tar bara bort mergat arbete; kör --apply för hand om det är klart');
  assert.equal(row(auto, closedGone.path).reason, 'PR #921 stängd, fjärrbranch borta ([gone]) och HEAD nådd från origin/main');
  const manual = world({ worktrees: [closed, closedGone], branches });
  assert.equal(manual.run(['--apply', '--json']), 0);
  assert.deepEqual(removed(manual).sort(), [closed.path, closedGone.path].map(path => resolve(path)).sort());
  assert.equal(row(manual, closed.path).reason, 'PR #920 stängd');
});

// Review case 4: every unattended removal moved its .cache/, so the recovery folder grew without bound.
test('--auto keeps a worktree whose .cache/ exceeds 200 MB or 5 000 entries; a manual --apply still moves it', () => {
  const big = merged('big-cache', { cacheFiles: 10, cacheBytes: 300 * MB });
  const many = merged('many-cache', { cacheFiles: 5500, cacheEntries: 6001 });
  const huge = merged('huge-cache', { cacheFiles: 20_000, cacheEntries: 20_000, cacheTruncated: true });
  const fine = merged('fine-cache', { cacheFiles: 100, cacheEntries: 120, cacheBytes: 10 * MB });
  const worktrees = [big, many, huge, fine];
  const auto = world({ worktrees });
  assert.equal(auto.run(['--apply', '--auto', '--json', '--recovery-dir', RECOVERY]), 0);
  assert.deepEqual(removed(auto), [resolve(fine.path)]);
  assert.deepEqual(auto.moved.map(([source]) => source), [resolve(fine.path, '.cache')]);
  assert.match(row(auto, big.path).reason, /^\.cache\/ för stor för återställningsmappen \(10 poster, 300 MB; gräns 5000 poster och 200 MB\): flytta eller radera den för hand$/);
  assert.match(row(auto, many.path).reason, /^\.cache\/ för stor .*\(6001 poster/);
  assert.match(row(auto, huge.path).reason, /^\.cache\/ för stor .*\(20000\+ poster/);
  const manual = world({ worktrees });
  assert.equal(manual.run(['--apply', '--json', '--recovery-dir', RECOVERY]), 0);
  assert.equal(manual.moved.length, 4);
  assert.equal(removed(manual).length, 4);
});

// Review case 6: an interrupted run (timeout, reboot) left no trace of what it had already removed.
test('--log writes a line per removal as it happens; a run that dies midway leaves the lines of what it did', () => {
  const first = merged('first'), second = merged('second');
  const branches = [first, second].map(w => ({ name: w.branch, upstream: `origin/${w.branch}`, gone: true, merged: true }));
  const LOG = resolve('/state/auto-clean.log');
  const lines = fixture => fixture.appended.filter(([path]) => path === LOG).map(([, text]) => text.replace(/^\S+ /, ''));
  const fixture = world({ worktrees: [first, second], branches });
  assert.equal(fixture.run(['--apply', '--auto', '--json', '--log', LOG]), 0);
  assert.deepEqual(lines(fixture), ['clean-worktrees: börjar ta bort 2 worktrees, 2 brancher\n',
    'clean-worktrees: worktree .worktrees/first: borttagen (PR #901 mergad)\n', 'clean-worktrees: worktree .worktrees/second: borttagen (PR #901 mergad)\n',
    `clean-worktrees: branch ${first.branch}: borttagen\n`, `clean-worktrees: branch ${second.branch}: borttagen\n`]);
  assert.match(fixture.appended.find(([path]) => path === LOG)[1], /^2026-11-04T12:00:00\.000Z clean-worktrees: /);
  const dying = world({ worktrees: [first, second], branches, removeThrows: { [resolve(second.path)]: true } });
  assert.throws(() => dying.run(['--apply', '--auto', '--json', '--log', LOG]), /killed/);
  assert.deepEqual(lines(dying), ['clean-worktrees: börjar ta bort 2 worktrees, 2 brancher\n', 'clean-worktrees: worktree .worktrees/first: borttagen (PR #901 mergad)\n']);
  // Without --log nothing is appended but the README of a moved .cache/.
  const quiet = world({ worktrees: [first] });
  assert.equal(quiet.run(['--apply', '--auto', '--json']), 0);
  assert.deepEqual(quiet.appended, []);
});

// Review case 7: the background fetch can collide with the merge train's fetches.
test('--auto tries a fetch that hit a held ref lock once more after a pause; a second failure removes nothing', () => {
  const done = merged('done-fetch');
  const branches = [{ name: done.branch, upstream: `origin/${done.branch}`, gone: true, merged: true }];
  const held = () => ({ status: 1, stdout: '', error: null, stderr: "From github.com:owner/repo\nerror: cannot lock ref 'refs/remotes/origin/main': is at 1 but expected 2\n" });
  const fetches = fixture => fixture.gitCalls().filter(c => c.args[0] === 'fetch').length;
  const retried = world({ worktrees: [done], branches, fetches: [held()] });
  assert.equal(retried.run(['--apply', '--auto', '--json']), 0);
  assert.equal(fetches(retried), 2);
  assert.deepEqual(retried.sleeps, [5000]);
  assert.deepEqual(removed(retried), [resolve(done.path)]);
  const failing = world({ worktrees: [done], branches, fetches: [held(), held()] });
  assert.equal(failing.run(['--apply', '--auto', '--json']), 1);
  assert.equal(fetches(failing), 2);
  assert.deepEqual([removed(failing), deletedBranches(failing)], [[], []]);
  assert.equal(failing.logs.at(-1), "clean-worktrees: git fetch --prune origin misslyckades (inget togs bort): error: cannot lock ref 'refs/remotes/origin/main': is at 1 but expected 2");
  const offline = world({ worktrees: [done], branches, fetches: [{ status: 128, stdout: '', stderr: 'fatal: unable to access the remote\n', error: null }] });
  assert.equal(offline.run(['--apply', '--auto', '--json']), 1);
  assert.deepEqual([fetches(offline), offline.sleeps, removed(offline)], [1, [], []], 'only a lock is worth waiting for');
  const manual = world({ worktrees: [done], branches, fetches: [held()] });
  assert.equal(manual.run(['--apply', '--json']), 1);
  assert.deepEqual([fetches(manual), manual.sleeps], [1, []], 'a manual run reports at once');
});

// Review case 8: the background run stood in the committing worktree, which Windows then cannot remove or rename.
test('--protect keeps the worktree the cleanup was started for while the tool runs from the main checkout', () => {
  const own = merged('own'), other = merged('other'), nested = merged('nested');
  const fixture = world({ worktrees: [own, other, nested] });
  assert.equal(fixture.run(['--apply', '--auto', '--json', '--protect', own.path, '--protect', join(nested.path, 'apps', 'x')]), 0);
  assert.deepEqual(removed(fixture), [resolve(other.path)]);
  assert.equal(row(fixture, own.path).reason, 'skyddad (--protect): worktreen där städningen startades');
  assert.equal(row(fixture, nested.path).reason, 'skyddad (--protect): worktreen där städningen startades');
  assert.deepEqual(removals(fixture).map(c => resolve(c.cwd)), [MAIN]);
  assert.deepEqual(removals(fixture)[0].args.slice(0, 2), ['-c', 'status.showUntrackedFiles=all'], 'git worktree remove sees untracked files too');
  assert.equal(world().run(['--apply', '--protect']), 2, '--protect takes a path');
});

// ---- End to end: real git, real file system, a bare origin; only gh is faked ------------------

function realGit(root) {
  const hooks = join(root, 'no-hooks');
  mkdirSync(hooks);
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Prov', GIT_AUTHOR_EMAIL: 'prov@example.invalid', GIT_COMMITTER_NAME: 'Prov',
    GIT_COMMITTER_EMAIL: 'prov@example.invalid', GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: hooks,
    GIT_CONFIG_KEY_1: 'core.autocrlf', GIT_CONFIG_VALUE_1: 'false' };
  const git = (args, options = {}) => {
    const result = spawnSync('git', args, { encoding: 'utf8', windowsHide: true, env, ...options });
    return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '', error: result.error ?? null };
  };
  const must = (args, cwd) => { const result = git(args, { cwd }); assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`); return result.stdout.trim(); };
  return { git, must };
}

test('end to end after a merge: the PR\'s worktree, branch and merge copy go at once, and nothing else does', t => {
  const root = mkdtempSync(join(tmpdir(), 'clean-worktrees-merged-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { git, must } = realGit(root);
  const origin = join(root, 'origin.git'), repo = join(root, 'repo'), github = join(root, 'github');
  const wt = name => join(repo, '.worktrees', name);
  must(['init', '-q', '--bare', '-b', 'main', origin], root);
  must(['clone', '-q', origin, repo], root);
  writeFileSync(join(repo, '.gitignore'), '.worktrees/\nnode_modules\n');
  must(['add', '.gitignore'], repo);
  must(['commit', '-q', '-m', 'start'], repo);
  must(['push', '-q', 'origin', 'HEAD:main'], repo);
  for (const name of ['pr', 'other']) {
    must(['worktree', 'add', '-q', '-b', `jakob/claude-${name}`, wt(name), 'origin/main'], repo);
    writeFileSync(join(wt(name), `${name}.txt`), name);
    must(['add', '.'], wt(name));
    must(['commit', '-q', '-m', name], wt(name));
    must(['push', '-q', '-u', 'origin', `jakob/claude-${name}`], wt(name));
  }
  must(['worktree', 'add', '-q', '--detach', wt('merge-7-1106'), 'jakob/claude-pr'], repo);
  // Shared dependencies stay when the worktree goes.
  const shared = join(root, 'shared-deps');
  mkdirSync(shared);
  writeFileSync(join(shared, 'sentinel.txt'), 'delad');
  symlinkSync(shared, join(wt('pr'), 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  mkdirSync(join(repo, '.worktrees', 'rest-empty'));
  // GitHub's side of the merge: main moves and the branches are deleted, while the local main stays behind.
  must(['clone', '-q', origin, github], root);
  for (const name of ['pr', 'other']) must(['merge', '-q', '--no-ff', '--no-edit', `origin/jakob/claude-${name}`], github);
  must(['push', '-q', 'origin', 'main'], github);
  must(['push', '-q', 'origin', '--delete', 'jakob/claude-pr', 'jakob/claude-other'], github);
  const gh = args => ({ status: 0, stderr: '', error: null, stdout: JSON.stringify([{ number: 7, state: 'MERGED', headRefOid: null, isCrossRepository: false }]) });
  const logs = [];
  // Two hours on, a full run would take `other` and the empty folder; this one must not.
  const later = Date.now() + 2 * 3600_000;
  const code = main({ argv: ['--apply', '--json', '--merged-pr', '7', '--merged-branch', 'jakob/claude-pr', '--recovery-dir', join(root, 'recovery')],
    git, gh, fs: realFs, cwd: repo, temp: join(root, 'no-temp'), now: () => later, policy: POLICY, log: line => logs.push(line), error: line => logs.push(line) });
  assert.equal(code, 0, logs.join('\n'));
  const plan = JSON.parse(logs.at(-1));
  assert.ok(!existsSync(wt('pr')), JSON.stringify(plan.worktrees.map(w => [w.display, w.action, w.reason, w.result])));
  assert.ok(!existsSync(wt('merge-7-1106')));
  assert.ok(existsSync(join(shared, 'sentinel.txt')), 'the junction was unlinked, not followed');
  assert.notEqual(git(['rev-parse', '--verify', '--quiet', 'refs/heads/jakob/claude-pr'], { cwd: repo }).status, 0, 'the local branch is gone');
  assert.equal(must(['rev-parse', 'HEAD'], repo), must(['rev-parse', 'origin/main'], repo), 'the main checkout followed the merge');
  assert.ok(existsSync(wt('other')));
  assert.equal(must(['rev-parse', '--abbrev-ref', 'HEAD'], wt('other')), 'jakob/claude-other');
  assert.ok(existsSync(join(repo, '.worktrees', 'rest-empty')));
});

test('end to end: active and paused worktrees survive --apply, .cache is moved, only finished work goes', t => {
  const root = mkdtempSync(join(tmpdir(), 'clean-worktrees-e2e-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { git, must } = realGit(root);
  const origin = join(root, 'origin.git'), repo = join(root, 'repo'), recovery = join(root, 'recovery'), outside = join(root, 'outside-wt');
  must(['init', '-q', '--bare', '-b', 'main', origin], root);
  must(['clone', '-q', origin, repo], root);
  // As the repo's own .gitignore: node_modules without a slash also ignores a symlink (Linux CI), not only a junction.
  writeFileSync(join(repo, '.gitignore'), '.worktrees/\n.cache/\nnode_modules\n');
  must(['add', '.gitignore'], repo);
  must(['commit', '-q', '-m', 'start'], repo);
  must(['push', '-q', 'origin', 'HEAD:main'], repo);
  const wt = name => join(repo, '.worktrees', name);
  // Merged work: pushed, merged into main on origin; gh answers MERGED for these branches.
  const finished = ['done-cache', 'active', 'paused', 'gone'];
  for (const name of finished) {
    must(['worktree', 'add', '-q', '-b', `jakob/claude-${name}`, wt(name), 'origin/main'], repo);
    writeFileSync(join(wt(name), `${name}.txt`), name);
    must(['add', '.'], wt(name));
    must(['commit', '-q', '-m', name], wt(name));
    must(['push', '-q', '-u', 'origin', `jakob/claude-${name}`], wt(name));
    must(['fetch', '-q', 'origin'], repo);
    must(['checkout', '-q', 'main'], repo);
    must(['merge', '-q', '--no-ff', '--no-edit', `origin/jakob/claude-${name}`], repo);
    must(['push', '-q', 'origin', 'main'], repo);
  }
  // Case 2 in real Git: a worktree whose new branch tracks another agent's branch, which is then merged and deleted.
  must(['worktree', 'add', '-q', '--track', '-b', 'jakob/claude-borrowed', wt('borrowed'), 'origin/jakob/claude-gone'], repo);
  must(['push', '-q', 'origin', '--delete', 'jakob/claude-gone'], repo);
  // Shared dependencies behind a junction, a dangling junction and a stray empty file from a broken shell line.
  const shared = join(root, 'shared-deps'), linkType = process.platform === 'win32' ? 'junction' : 'dir';
  mkdirSync(shared);
  writeFileSync(join(shared, 'sentinel.txt'), 'delad');
  symlinkSync(shared, join(wt('done-cache'), 'node_modules'), linkType);
  mkdirSync(join(wt('done-cache'), 'apps', 'x'), { recursive: true });
  symlinkSync(join(root, 'no-such-target'), join(wt('done-cache'), 'apps', 'x', 'node_modules'), linkType);
  writeFileSync(join(wt('gone'), 'console.log(p.number'), '');
  // Folders under .worktrees/ without a registration: one holds only a folder and a junction, one a file.
  mkdirSync(join(repo, '.worktrees', 'rest-empty', 'apps'), { recursive: true });
  symlinkSync(shared, join(repo, '.worktrees', 'rest-empty', 'apps', 'node_modules'), linkType);
  mkdirSync(join(repo, '.worktrees', 'rest-full'), { recursive: true });
  writeFileSync(join(repo, '.worktrees', 'rest-full', 'notes.txt'), 'kvar');
  must(['worktree', 'add', '-q', '-b', 'jakob/claude-never', wt('never'), 'origin/main'], repo);
  must(['worktree', 'add', '-q', '-b', 'jakob/claude-missing', wt('missing'), 'origin/main'], repo);
  must(['worktree', 'add', '-q', '-b', 'jakob/claude-outside', outside, 'origin/main'], repo);
  rmSync(wt('missing'), { recursive: true, force: true });
  rmSync(outside, { recursive: true, force: true });
  mkdirSync(join(wt('done-cache'), '.cache', 'kvitton'), { recursive: true });
  writeFileSync(join(wt('done-cache'), '.cache', 'kvitton', 'receipt.txt'), 'kvitto');
  const handoffs = join(repo, '.worktrees', '.handoffs');
  mkdirSync(handoffs, { recursive: true });
  writeFileSync(join(handoffs, 'done-cache.json'), JSON.stringify({ version: 1, status: 'done', worktree: wt('done-cache'), next: 'inget' }));
  writeFileSync(join(handoffs, 'active.json'), JSON.stringify({ version: 1, status: 'active', worktree: wt('active'), owner: 'agent-b', next: 'skriv provet' }));
  writeFileSync(join(handoffs, 'paused.md'), '# Uppdrag\n\nStatus: paused\nNext: väntar på Jakob\n');
  const gh = args => {
    const branch = args[args.indexOf('--head') + 1];
    const name = branch.replace('jakob/claude-', '');
    const rows = ['done-cache', 'active', 'paused'].includes(name) ? [{ number: 1, state: 'MERGED', headRefOid: null, isCrossRepository: false }] : [];
    return { status: 0, stdout: JSON.stringify(rows), stderr: '', error: null };
  };
  const logs = [];
  // Everything here was created seconds ago; two hours later the 60-minute activity rule no longer applies.
  const later = Date.now() + 2 * 3600_000;
  const code = main({ argv: ['--apply', '--json', '--recovery-dir', recovery], git, gh, fs: realFs, cwd: repo, temp: join(root, 'no-temp'), now: () => later,
    policy: POLICY, log: line => logs.push(line), error: line => logs.push(line) });
  assert.equal(code, 0, logs.join('\n'));
  const plan = JSON.parse(logs.at(-1));
  const reason = name => plan.worktrees.find(w => w.path === resolve(wt(name)))?.reason;
  assert.ok(existsSync(wt('active')), reason('active'));
  assert.equal(reason('active'), 'överlämning active: skriv provet');
  assert.ok(existsSync(wt('paused')));
  assert.equal(reason('paused'), 'överlämning paused: väntar på Jakob');
  assert.ok(existsSync(wt('never')));
  assert.equal(reason('never'), 'aldrig pushad');
  assert.ok(!existsSync(wt('done-cache')), JSON.stringify(plan.worktrees.map(w => [w.display, w.action, w.reason, w.result])));
  assert.ok(!existsSync(wt('gone')));
  assert.ok(!existsSync(join(handoffs, 'done-cache.json')));
  assert.ok(existsSync(join(handoffs, 'active.json')) && existsSync(join(handoffs, 'paused.md')));
  assert.ok(existsSync(wt('borrowed')), 'a borrowed upstream that is gone proves nothing about this worktree');
  assert.match(reason('borrowed'), /^aldrig pushad under eget namn \(upstream origin\/jakob\/claude-gone är borta\)/);
  assert.equal(readFileSync(join(shared, 'sentinel.txt'), 'utf8'), 'delad', 'junction targets are never followed');
  assert.match(reason('gone'), /tom skalrest raderas: console\.log\(p\.number/);
  assert.ok(!existsSync(join(repo, '.worktrees', 'rest-empty')), 'an empty rest goes, its junction unlinked');
  assert.ok(existsSync(join(repo, '.worktrees', 'rest-full', 'notes.txt')), 'a rest with files stays');
  assert.deepEqual(plan.rests.map(r => [r.display, r.action]).sort(), [['.worktrees/rest-empty', 'remove'], ['.worktrees/rest-full', 'keep']]);
  assert.ok(lstatSync(shared).isDirectory());
  const rescued = join(recovery, localDate(later), 'worktree-cache', 'done-cache');
  assert.equal(readFileSync(join(rescued, 'kvitton', 'receipt.txt'), 'utf8'), 'kvitto');
  assert.match(readFileSync(join(recovery, localDate(later), 'README.md'), 'utf8'), /worktree-cache\/done-cache\/.*1 fil.*PR #1 mergad/);
  const registered = must(['worktree', 'list', '--porcelain'], repo).split(/\r?\n/).filter(line => line.startsWith('worktree ')).map(line => resolve(line.slice(9)));
  assert.ok(!registered.includes(resolve(wt('missing'))), 'missing folder under .worktrees/ unregistered');
  assert.ok(registered.includes(resolve(outside)), 'missing folder outside the allowed roots stays registered');
  const heads = must(['for-each-ref', 'refs/heads', '--format=%(refname:short)'], repo).split(/\r?\n/);
  assert.ok(!heads.includes('jakob/claude-done-cache') && !heads.includes('jakob/claude-gone'), JSON.stringify(plan.branches.map(b => [b.name, b.action, b.reason, b.result])));
  assert.ok(heads.includes('jakob/claude-active') && heads.includes('jakob/claude-paused') && heads.includes('jakob/claude-never'));
});

test('end to end --auto: the worktree it runs from and one with deep activity stay, finished work goes through the same unlinking', t => {
  const root = mkdtempSync(join(tmpdir(), 'clean-worktrees-auto-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { git, must } = realGit(root);
  const origin = join(root, 'origin.git'), repo = join(root, 'repo');
  const wt = name => join(repo, '.worktrees', name);
  must(['init', '-q', '--bare', '-b', 'main', origin], root);
  must(['clone', '-q', origin, repo], root);
  writeFileSync(join(repo, '.gitignore'), '.worktrees/\nnode_modules\n');
  must(['add', '.gitignore'], repo);
  must(['commit', '-q', '-m', 'start'], repo);
  must(['push', '-q', 'origin', 'HEAD:main'], repo);
  for (const name of ['self', 'done', 'deep']) {
    must(['worktree', 'add', '-q', '-b', `jakob/claude-${name}`, wt(name), 'origin/main'], repo);
    mkdirSync(join(wt(name), 'apps', 'x'), { recursive: true });
    writeFileSync(join(wt(name), 'apps', 'x', `${name}.txt`), name);
    must(['add', '.'], wt(name));
    must(['commit', '-q', '-m', name], wt(name));
    must(['push', '-q', '-u', 'origin', `jakob/claude-${name}`], wt(name));
    must(['fetch', '-q', 'origin'], repo);
    must(['merge', '-q', '--no-ff', '--no-edit', `origin/jakob/claude-${name}`], repo);
    must(['push', '-q', 'origin', 'main'], repo);
  }
  const shared = join(root, 'shared-deps');
  mkdirSync(shared);
  writeFileSync(join(shared, 'sentinel.txt'), 'delad');
  symlinkSync(shared, join(wt('done'), 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  // Two hours on: the top level and the git metadata are quiet, but a tracked file deep in `deep` was saved 45 minutes ago.
  const later = Date.now() + 2 * 3600_000;
  utimesSync(join(wt('deep'), 'apps', 'x', 'deep.txt'), new Date(later - 45 * 60_000), new Date(later - 45 * 60_000));
  const gh = () => ({ status: 0, stderr: '', error: null, stdout: JSON.stringify([{ number: 3, state: 'MERGED', headRefOid: null, isCrossRepository: false }]) });
  const run = (argv, cwd) => {
    const logs = [];
    const code = main({ argv, git, gh, fs: realFs, cwd, temp: join(root, 'no-temp'), now: () => later, policy: POLICY, log: line => logs.push(line), error: line => logs.push(line) });
    assert.equal(code, 0, logs.join('\n'));
    return JSON.parse(logs.at(-1));
  };
  const plan = run(['--apply', '--auto', '--json', '--recovery-dir', join(root, 'recovery')], wt('self'));
  const reason = name => plan.worktrees.find(w => w.path === resolve(wt(name)))?.reason;
  assert.ok(!existsSync(wt('done')), JSON.stringify(plan.worktrees.map(w => [w.display, w.action, w.reason, w.result])));
  assert.equal(readFileSync(join(shared, 'sentinel.txt'), 'utf8'), 'delad', 'the junction was unlinked, not followed');
  assert.ok(existsSync(wt('self')));
  assert.equal(reason('self'), 'verktyget körs härifrån');
  assert.ok(existsSync(wt('deep')));
  assert.match(reason('deep'), /^aktivitet för 45 min sedan/);
  // The manual --apply is unchanged: it does not look below the top level.
  run(['--apply', '--json', '--recovery-dir', join(root, 'recovery')], repo);
  assert.ok(!existsSync(wt('deep')));
});

// One clone with a bare origin and merged (or closed) agent worktrees, for the review's cases in real Git.
function reviewRepository(t, names, { closed = [] } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'clean-worktrees-review-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { git, must } = realGit(root);
  const origin = join(root, 'origin.git'), repo = join(root, 'repo');
  const wt = name => join(repo, '.worktrees', name);
  must(['init', '-q', '--bare', '-b', 'main', origin], root);
  must(['clone', '-q', origin, repo], root);
  // As the repository's own .gitignore, for the entries these cases use.
  writeFileSync(join(repo, '.gitignore'), '.worktrees/\n.cache/\nnode_modules\n.env*\ntest-results/\n/apps/admin/data/\n.next/\ncoverage/\n*.tsbuildinfo\n__pycache__/\n');
  must(['add', '.gitignore'], repo);
  must(['commit', '-q', '-m', 'start'], repo);
  must(['push', '-q', 'origin', 'HEAD:main'], repo);
  const heads = {};
  for (const name of names) {
    must(['worktree', 'add', '-q', '-b', `jakob/claude-${name}`, wt(name), 'origin/main'], repo);
    mkdirSync(join(wt(name), 'apps', 'x'), { recursive: true });
    writeFileSync(join(wt(name), 'apps', 'x', `${name}.txt`), name);
    must(['add', '.'], wt(name));
    must(['commit', '-q', '-m', name], wt(name));
    must(['push', '-q', '-u', 'origin', `jakob/claude-${name}`], wt(name));
    heads[name] = must(['rev-parse', 'HEAD'], wt(name));
    if (closed.includes(name)) continue;
    must(['fetch', '-q', 'origin'], repo);
    must(['merge', '-q', '--no-ff', '--no-edit', `origin/jakob/claude-${name}`], repo);
    must(['push', '-q', 'origin', 'main'], repo);
  }
  // A PR closed without merge; GitHub deleted its branch.
  for (const name of closed) must(['push', '-q', 'origin', '--delete', `jakob/claude-${name}`], repo);
  const gh = args => {
    const name = args[args.indexOf('--head') + 1].replace('jakob/claude-', '');
    return { status: 0, stderr: '', error: null, stdout: JSON.stringify([{ number: 40, state: closed.includes(name) ? 'CLOSED' : 'MERGED', headRefOid: heads[name], isCrossRepository: false }]) };
  };
  // Everything was written seconds ago; two hours later the 60-minute rule no longer applies.
  const later = Date.now() + 2 * HOUR;
  const run = (argv, { cwd = repo, wrap = command => command } = {}) => {
    const logs = [];
    const code = main({ argv, git: wrap(git), gh, fs: realFs, cwd, temp: join(root, 'no-temp'), now: () => later, policy: POLICY, log: line => logs.push(line), error: line => logs.push(line) });
    return { code, logs, plan: argv.includes('--json') ? JSON.parse(logs.at(-1)) : null };
  };
  return { root, repo, wt, must, git, later, run };
}

test('end to end --auto, the review cases: ignored work, a hidden untracked file and a closed PR keep their worktrees; a manual --apply warns', t => {
  const { root, repo, wt, must, later, run } = reviewRepository(t, ['self', 'material', 'rebuilt', 'untracked', 'closed'], { closed: ['closed'] });
  const recovery = join(root, 'recovery'), log = join(root, 'state', 'auto-clean.log');
  // Case 1: a screenshot written five minutes ago deep in test-results/ (its folders two hours old), Studio data, a local env file.
  const shot = join(wt('material'), 'apps', 'x', 'test-results', 'run-1', 'skärmbild.png');
  mkdirSync(dirname(shot), { recursive: true });
  writeFileSync(shot, 'png');
  mkdirSync(join(wt('material'), 'apps', 'admin', 'data'), { recursive: true });
  writeFileSync(join(wt('material'), 'apps', 'admin', 'data', 'receipt.json'), '{}');
  writeFileSync(join(wt('material'), '.env.local'), 'KEY=1');
  const fresh = new Date(later - 5 * 60_000), old = new Date(later - 2 * HOUR);
  utimesSync(shot, fresh, fresh);
  for (const path of [join('apps', 'x', 'test-results', 'run-1'), join('apps', 'x', 'test-results'), join('apps', 'admin', 'data'), join('apps', 'admin'), join('apps', 'x'), 'apps', '.env.local']) {
    utimesSync(join(wt('material'), path), old, old);
  }
  // Only what tracked files and commands recreate, plus a .cache/ that is moved.
  for (const path of [join('node_modules', 'pkg', 'index.js'), join('apps', 'web', '.next', 'cache', 'x'), join('coverage', 'index.html'), 'tsconfig.tsbuildinfo',
    join('tools', '__pycache__', 'a.pyc'), join('.cache', 'kvitto.txt')]) {
    mkdirSync(dirname(join(wt('rebuilt'), path)), { recursive: true });
    writeFileSync(join(wt('rebuilt'), path), 'x');
  }
  // Case 2: an untracked note hidden by a setting.
  writeFileSync(join(wt('untracked'), 'notes.md'), 'osparad plan');
  must(['config', 'status.showUntrackedFiles', 'no'], repo);
  const auto = run(['--apply', '--auto', '--json', '--protect', wt('self'), '--recovery-dir', recovery, '--log', log]);
  assert.equal(auto.code, 0, auto.logs.join('\n'));
  const reason = (plan, name) => plan.worktrees.find(w => w.path === resolve(wt(name)))?.reason;
  const all = JSON.stringify(auto.plan.worktrees.map(w => [w.display, w.action, w.reason, w.result]));
  assert.equal(reason(auto.plan, 'self'), 'skyddad (--protect): worktreen där städningen startades');
  assert.match(reason(auto.plan, 'material'), /^ignorerat material som git worktree remove raderar utan att fråga: \.env\.local, apps\/admin\/data\/, apps\/x\/test-results\/; /, all);
  assert.ok(existsSync(shot) && existsSync(join(wt('material'), 'apps', 'admin', 'data', 'receipt.json')) && existsSync(join(wt('material'), '.env.local')));
  assert.ok(!existsSync(wt('rebuilt')), all);
  assert.match(auto.plan.worktrees.find(w => w.path === resolve(wt('rebuilt'))).result, /^borttagen; 5 ignorerade filer raderade med den$/);
  assert.equal(readFileSync(join(recovery, localDate(later), 'worktree-cache', 'rebuilt', 'kvitto.txt'), 'utf8'), 'x');
  assert.equal(reason(auto.plan, 'untracked'), 'ocommittade ändringar: 1 fil');
  assert.ok(existsSync(join(wt('untracked'), 'notes.md')));
  assert.equal(reason(auto.plan, 'closed'), 'PR #40 stängd utan merge: --auto tar bara bort mergat arbete; kör --apply för hand om det är klart');
  assert.ok(existsSync(wt('closed')));
  assert.equal(must(['branch', '--list', 'jakob/claude-closed'], repo).replace(/^[*+ ]+/, ''), 'jakob/claude-closed');
  const journal = readFileSync(log, 'utf8').trimEnd().split('\n').map(line => line.replace(/^\S+ /, ''));
  assert.deepEqual(journal.slice(0, 2), ['clean-worktrees: börjar ta bort 1 worktrees, 1 brancher',
    `clean-worktrees: worktree .worktrees/rebuilt: borttagen; 5 ignorerade filer raderade med den; .cache/ flyttad till ${join(recovery, localDate(later), 'worktree-cache', 'rebuilt')} (PR #40 mergad)`]);
  // The manual run removes as before, warns with the count, and still sees the hidden untracked file.
  const manual = run(['--apply', '--protect', wt('self'), '--recovery-dir', recovery]);
  assert.equal(manual.code, 0, manual.logs.join('\n'));
  const text = manual.logs.join('\n');
  assert.match(text, /^VARNING: \.worktrees\/material: git worktree remove raderar 3 ignorerade filer utan att fråga, bland dem \.env\.local \(1\), apps\/admin\/data\/ \(1\), apps\/x\/test-results\/ \(1\); /m, text);
  assert.ok(!existsSync(wt('material')));
  assert.ok(!existsSync(wt('closed')), 'a manual run takes a closed PR as before');
  assert.ok(existsSync(join(wt('untracked'), 'notes.md')));
  assert.ok(existsSync(wt('self')));
});

// Case 2, the second half: a file written between the check and the removal, under status.showUntrackedFiles=no.
test('end to end: git worktree remove refuses an untracked file that appeared after the check, whatever status.showUntrackedFiles says', t => {
  const { repo, wt, must, run } = reviewRepository(t, ['late']);
  must(['config', 'status.showUntrackedFiles', 'no'], repo);
  const late = join(wt('late'), 'apps', 'x', 'skrevs-nyss.md');
  const racing = git => (args, options) => {
    const [cmd, sub] = plain(args);
    if (cmd === 'worktree' && sub === 'remove' && !existsSync(late)) writeFileSync(late, 'nytt arbete');
    return git(args, options);
  };
  const result = run(['--apply', '--auto', '--json', '--recovery-dir', join(repo, '..', 'recovery')], { wrap: racing });
  assert.equal(result.code, 1, result.logs.join('\n'));
  assert.equal(readFileSync(late, 'utf8'), 'nytt arbete');
  assert.match(result.plan.worktrees.find(w => w.path === resolve(wt('late'))).result, /^misslyckades: .*(?:modified or untracked|untracked)/);
  assert.equal(must(['branch', '--list', 'jakob/claude-late'], repo).replace(/^[*+ ]+/, ''), 'jakob/claude-late', 'its branch stays with it');
});
