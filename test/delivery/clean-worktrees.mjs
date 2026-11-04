import test from 'node:test';
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { decideWorktree, formatAge, main, parseWorktrees, summarizePrs } from '../../tools/clean-worktrees.mjs';

const MAIN = resolve('/repo'), TEMP = resolve('/system-temp'), OUTSIDE = resolve('/elsewhere/worktrees/x');
const HOUR = 3600_000, NOW = Date.parse('2026-11-04T12:00:00Z');
const POLICY = { repository: 'owner/repo', branch: 'main', environmentBranches: ['preview', 'dev'], protectedBranches: ['kevin*'], featureBranches: ['jakob/*'] };
const WRITES = new Set(['fetch', 'worktree remove', 'worktree prune', 'branch']);
const sha = n => String(n).padStart(40, '0');
const agent = (name, extra = {}) => ({ path: join(MAIN, '.worktrees', name), branch: `jakob/claude-${name}`, head: sha(name),
  dirty: 0, ageHours: 30, remote: true, merged: false, unpushed: 0, pr: { state: 'OPEN', number: 900 }, ...extra });

// One fake repository: git and gh answer from the scenario and record every call.
function world({ worktrees = [], branches = [], removeFails = {}, leftovers = [], links = {}, handoffs = [], ghFails = false } = {}) {
  const calls = [], unlinked = [], logs = [];
  const all = [{ path: MAIN, branch: 'main', head: sha(1) }, ...worktrees];
  const byPath = new Map(all.map(w => [resolve(w.path), w]));
  const byHead = new Map(all.map(w => [w.head, w]));
  const result = (stdout = '', status = 0, stderr = '') => ({ status, stdout, stderr, error: null });
  const git = (args, { cwd } = {}) => {
    calls.push({ tool: 'git', args, cwd });
    const [cmd, sub] = args;
    if (cmd === 'worktree' && sub === 'list') return result(all.map(w => [`worktree ${w.path.split('\\').join('/')}`, `HEAD ${w.head}`,
      w.branch ? `branch refs/heads/${w.branch}` : 'detached', ...(w.locked ? ['locked'] : []), ...(w.prunable ? ['prunable gitdir file points to non-existent location'] : [])].join('\n')).join('\n\n') + '\n');
    if (cmd === 'fetch') return result();
    if (cmd === 'rev-parse') return result(`${sha(1)}\n`);
    if (cmd === 'status') { const w = byPath.get(resolve(cwd)); return result(Array.from({ length: w.dirty }, (_, i) => ` M file${i}`).join('\n')); }
    if (cmd === 'show-ref') { const name = args.at(-1).replace('refs/remotes/origin/', ''); return result('', all.find(w => w.branch === name)?.remote ? 0 : 1); }
    if (cmd === 'merge-base') return result('', byHead.get(args[2])?.merged ? 0 : 1);
    if (cmd === 'rev-list') return result(`${byHead.get(args[2])?.unpushed ?? 0}\n`);
    if (cmd === 'for-each-ref' && sub === 'refs/heads') return result(branches.map(b => `${b.name}\t${b.sha ?? sha(`b-${b.name}`)}\t${b.upstream ?? ''}\t${b.gone ? '[gone]' : ''}`).join('\n'));
    if (cmd === 'for-each-ref') return result(branches.filter(b => b.merged).map(b => b.name).join('\n'));
    if (cmd === 'worktree' && sub === 'remove') return removeFails[resolve(args[2])] ? result('', 128, removeFails[resolve(args[2])]) : result();
    if (cmd === 'worktree' && sub === 'prune') return result();
    if (cmd === 'branch') return result();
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
  const handoffFiles = new Set(handoffs.map(name => resolve(MAIN, '.worktrees', '.handoffs', name)));
  const fs = {
    mtimeMs: path => {
      if (path.endsWith('FETCH_HEAD')) return NOW - HOUR;
      const w = byPath.get(resolve(path, '..'));
      return w && w.ageHours !== null ? NOW - w.ageHours * HOUR : null;
    },
    exists: path => leftovers.includes(resolve(path)),
    isFile: path => handoffFiles.has(resolve(path)),
    findLinks: path => links[resolve(path)] ?? [],
    unlink: path => { unlinked.push(resolve(path)); },
  };
  const run = (argv = [], extra = {}) => main({ argv, git, gh, fs, now: () => NOW, cwd: MAIN, temp: TEMP, policy: POLICY,
    log: line => logs.push(line), error: line => logs.push(line), ...extra });
  const writes = () => calls.filter(c => c.tool === 'git' && (WRITES.has(c.args[0]) || WRITES.has(`${c.args[0]} ${c.args[1]}`))
    && !(c.args[0] === 'worktree' && c.args[1] === 'list'));
  const report = () => JSON.parse(logs.at(-1));
  return { calls, unlinked, logs, run, writes, report };
}
const row = (fixture, path) => fixture.report().worktrees.find(w => w.path === resolve(path));
const removed = fixture => fixture.writes().filter(c => c.args[0] === 'worktree' && c.args[1] === 'remove').map(c => resolve(c.args[2]));
const deletedBranches = fixture => fixture.writes().filter(c => c.args[0] === 'branch').map(c => c.args.at(-1));

test('an open PR keeps its worktree and its branch', () => {
  const open = agent('open-pr');
  const fixture = world({ worktrees: [open], branches: [{ name: open.branch, upstream: `origin/${open.branch}`, merged: false }] });
  assert.equal(fixture.run(['--apply', '--json']), 0);
  assert.deepEqual(removed(fixture), []);
  assert.deepEqual(deletedBranches(fixture), []);
  assert.deepEqual([row(fixture, open.path).action, row(fixture, open.path).reason], ['keep', 'öppen PR #900']);
});

test('a merged PR without changes removes the worktree, its handoff and the merged branch', () => {
  const done = agent('done-1103', { remote: false, merged: true, pr: { state: 'MERGED', number: 901 } });
  const fixture = world({ worktrees: [done], handoffs: ['done-1103.json', 'other-1103.json'],
    branches: [{ name: done.branch, upstream: `origin/${done.branch}`, gone: true, merged: true }] });
  assert.equal(fixture.run(['--apply', '--json']), 0);
  assert.deepEqual(fixture.writes()[0].args, ['fetch', '--prune', 'origin']);
  assert.deepEqual(removed(fixture), [resolve(done.path)]);
  assert.deepEqual(fixture.unlinked, [resolve(MAIN, '.worktrees/.handoffs/done-1103.json')]);
  assert.deepEqual(deletedBranches(fixture), [done.branch]);
  assert.deepEqual(fixture.writes().find(c => c.args[0] === 'branch').args, ['branch', '-d', done.branch]);
  assert.equal(row(fixture, done.path).result, 'borttagen');
});

test('a merged PR with uncommitted changes is kept with the count as reason', () => {
  const dirty = agent('dirty', { dirty: 17, merged: true, pr: { state: 'MERGED', number: 902 } });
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

test('a branch without PR is removed only when gone from origin and merged into origin/main', () => {
  const gone = agent('gone', { pr: null, remote: false, merged: true });
  const goneYoung = agent('gone-young', { pr: null, remote: false, merged: true, ageHours: 1 });
  const fresh = agent('fresh', { pr: null, remote: false, merged: true, ageHours: 1 });
  const unmerged = agent('unmerged', { pr: null, remote: false, merged: false });
  const fixture = world({ worktrees: [gone, goneYoung, fresh, unmerged],
    branches: [{ name: goneYoung.branch, upstream: `origin/${goneYoung.branch}`, gone: true }] });
  fixture.run(['--apply', '--json']);
  assert.deepEqual(removed(fixture), [resolve(gone.path), resolve(goneYoung.path)]);
  assert.equal(row(fixture, fresh.path).reason, 'ny branch utan PR, yngre än 6 timmar');
  assert.equal(row(fixture, unmerged.path).reason, 'branch utan PR och inte mergad');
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

test('old detached review copies in temp are removed, young ones are kept', () => {
  const old = { path: join(TEMP, 'review', 'wt1'), branch: null, head: sha(7), dirty: 0, ageHours: 7, unpushed: 0 };
  const young = { path: join(TEMP, 'review', 'wt2'), branch: null, head: sha(8), dirty: 0, ageHours: 2, unpushed: 0 };
  const fixture = world({ worktrees: [old, young] });
  assert.equal(fixture.run(['--apply', '--json']), 0);
  assert.deepEqual(removed(fixture), [resolve(old.path)]);
  assert.equal(row(fixture, young.path).reason, 'detached, yngre än 6 timmar');
  assert.equal(fixture.calls.filter(c => c.tool === 'gh').length, 0);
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

test('merged branches checked out in a kept worktree, environment branches and protected branches are not deleted', () => {
  const open = agent('still-open', { merged: true });
  const fixture = world({ worktrees: [open], branches: [
    { name: open.branch, merged: true }, { name: 'preview', upstream: 'origin/preview', merged: true }, { name: 'dev', merged: true },
    { name: 'kevin-roulette', merged: true }, { name: 'jakob/claude-old-1101', upstream: 'origin/jakob/claude-old-1101', gone: true, merged: true },
    { name: 'jakob/claude-lost-1101', upstream: 'origin/jakob/claude-lost-1101', gone: true, merged: false },
    { name: 'jakob/claude-new-1104', upstream: 'origin/main', sha: sha(1), merged: true }] });
  assert.equal(fixture.run(['--apply', '--json']), 0);
  assert.deepEqual(deletedBranches(fixture), ['jakob/claude-old-1101']);
  const reasons = Object.fromEntries(fixture.report().branches.map(b => [b.name, b.reason]));
  assert.equal(reasons[open.branch], 'utcheckad i .worktrees/still-open');
  assert.equal(reasons.preview, 'skyddad branch eller miljöbranch');
  assert.equal(reasons.dev, 'skyddad branch eller miljöbranch');
  assert.equal(reasons['kevin-roulette'], 'skyddad branch eller miljöbranch');
  assert.match(reasons['jakob/claude-lost-1101'], /bundle-backup/);
  assert.match(reasons['jakob/claude-new-1104'], /^pekar på origin\/main utan egna commits/);
});

test('without --apply nothing is written: no fetch, removal, prune, unlink or branch deletion', () => {
  const done = agent('done', { merged: true, pr: { state: 'MERGED', number: 905 } });
  const old = { path: join(TEMP, 'wt9'), branch: null, head: sha(9), dirty: 0, ageHours: 9, unpushed: 0 };
  const fixture = world({ worktrees: [done, old, { path: join(MAIN, '.worktrees', 'gone'), branch: 'jakob/x', head: sha(11), prunable: true }],
    branches: [{ name: 'jakob/claude-merged', merged: true }], handoffs: ['done.json'],
    links: { [resolve(done.path)]: [{ path: join(done.path, 'node_modules'), target: resolve('/shared/node_modules') }] } });
  assert.equal(fixture.run([]), 0);
  assert.deepEqual(fixture.writes(), []);
  assert.deepEqual(fixture.unlinked, []);
  const text = fixture.logs.join('\n');
  assert.match(text, /Rapportläge: inget ändras/);
  assert.match(text, /remote- och mergestatus kan vara gammal/);
  assert.match(text, /TAS BORT\s+\.worktrees\/done/);
  fixture.run(['--json']);
  assert.deepEqual(fixture.report().branches.map(b => [b.name, b.action]), [['jakob/claude-merged', 'delete']]);
});

test('external links are unlinked before removal, links inside the worktree are left to git', () => {
  const done = agent('linked', { merged: true, pr: { state: 'MERGED', number: 906 } });
  const fixture = world({ worktrees: [done], links: { [resolve(done.path)]: [
    { path: join(done.path, 'apps/studio/node_modules'), target: resolve('/repo/apps/studio/node_modules') },
    { path: join(done.path, 'packages/link'), target: join(done.path, 'packages/real') }] } });
  assert.equal(fixture.run(['--apply', '--json']), 0);
  assert.deepEqual(fixture.unlinked, [resolve(done.path, 'apps/studio/node_modules')]);
  assert.deepEqual(removed(fixture), [resolve(done.path)]);
});

test('a locked folder prunes, reports the leftover and exits 1; --force is never used', () => {
  const locked = agent('locked', { merged: true, pr: { state: 'MERGED', number: 907 } });
  const left = agent('left', { pr: { state: 'CLOSED', number: 908 } });
  const fixture = world({ worktrees: [locked, left], leftovers: [resolve(left.path)], handoffs: ['locked.json'],
    removeFails: { [resolve(locked.path)]: "error: failed to delete 'x': Permission denied" },
    branches: [{ name: locked.branch, merged: true }] });
  assert.equal(fixture.run(['--apply', '--json']), 1);
  assert.ok(fixture.writes().some(c => c.args.join(' ') === 'worktree prune'));
  assert.ok(!fixture.calls.some(c => c.args.includes('--force') || c.args.includes('-f') || c.args.includes('-D')));
  assert.match(row(fixture, locked.path).result, /låst; ta bort .* när processen släppt den/);
  assert.match(row(fixture, left.path).result, /mappen finns kvar/);
  assert.deepEqual(fixture.unlinked, [], 'handoff stays while the worktree folder remains');
  assert.deepEqual(deletedBranches(fixture), []);
  assert.deepEqual(fixture.report().failures.sort(), ['.worktrees/left', '.worktrees/locked', locked.branch].sort());
});

test('unreadable PR status keeps a branch worktree unless it is gone and merged', () => {
  const unknown = agent('unknown', { remote: true });
  const merged = agent('merged-gone', { remote: false, merged: true });
  const fixture = world({ worktrees: [unknown, merged], ghFails: true });
  fixture.run(['--apply', '--json']);
  assert.equal(row(fixture, unknown.path).reason, 'PR-status oläsbar');
  assert.deepEqual(removed(fixture), [resolve(merged.path)]);
});

test('parsing, PR summary and age formatting', () => {
  const parsed = parseWorktrees(`worktree C:/repo\nHEAD ${sha(1)}\nbranch refs/heads/main\n\nworktree C:/repo/.worktrees/a\nHEAD ${sha(2)}\ndetached\nlocked reason\n\nworktree C:/x\nHEAD ${sha(3)}\nbranch refs/heads/jakob/b\nprunable gitdir file points to non-existent location\n`);
  assert.deepEqual(parsed.map(w => [w.main, w.branch, w.detached, w.locked, w.prunable]),
    [[true, 'main', false, false, false], [false, null, true, true, false], [false, 'jakob/b', false, false, true]]);
  assert.deepEqual(summarizePrs([{ number: 1, state: 'MERGED' }, { number: 2, state: 'OPEN' }, { number: 3, state: 'OPEN', isCrossRepository: true }]).number, 2);
  assert.equal(summarizePrs([]).state, 'NONE');
  assert.equal(summarizePrs(null), null);
  assert.equal(decideWorktree({ root: 'worktrees', dirty: 0, branch: 'kevin-x', unpushed: 0 }, { policy: POLICY }).reason, 'skyddad branch eller miljöbranch');
  assert.equal(decideWorktree({ root: 'worktrees', locked: true, prunable: true }, { policy: POLICY }).action, 'keep', 'a lock wins over prune');
  assert.deepEqual([formatAge(30 * 60_000), formatAge(5 * HOUR), formatAge(72 * HOUR), formatAge(null)], ['30 min', '5 h', '3 d', '-']);
});

test('unknown arguments print usage and exit 2 without touching git', () => {
  const fixture = world();
  assert.equal(fixture.run(['--force']), 2);
  assert.deepEqual(fixture.calls, []);
});
