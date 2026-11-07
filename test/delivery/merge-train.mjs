import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  ROBOT_LINE, TRAIN_PREFIX, buildTrain, ciProgress, conflictReport, coreMatch, deployPlan, dockerCopySources, evaluateCar, main,
  parseTrainArgs, renderServices, reviewLine, studioJobsVerdict, trainBody, trainName, trainTitle,
} from '../../tools/merge-train.mjs';
import { reviewVerdict } from '../../tools/merge-pr.mjs';

// tools/merge-train.mjs: the pure parts directly, Git against throwaway repositories, and gh,
// security-status, studio_jobs and merge-pr injected so no test reaches GitHub or a database.
const REPO = 'Jakeminator123/scoutgaming';
const WORKFLOW = 'Croupier GitHub checks';
const HEAD = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const people = { jakob: { github: 'Jakeminator123', branch: 'main' }, kevin: { github: 'invoicesolv', branch: 'kevin' } };
const policy = { mode: 'github-only', repository: REPO, branch: 'main', featureBranches: ['jakob/*'], environmentBranches: [], protectedBranches: ['kevin*', 'codex/kevin-*'] };
const ciRun = (overrides = {}) => ({ __typename: 'CheckRun', name: 'CI', status: 'COMPLETED', conclusion: 'SUCCESS', workflowName: WORKFLOW,
  detailsUrl: 'https://github.com/Jakeminator123/scoutgaming/actions/runs/7/job/9', ...overrides });
const ggRun = (overrides = {}) => ({ __typename: 'CheckRun', name: 'GitGuardian Security Checks', status: 'COMPLETED', conclusion: 'SUCCESS', ...overrides });
const securityFor = head => ({ status: 0, stdout: JSON.stringify({ purpose: 'gitguardian-combined-security-status-v1', repository: REPO, commitSha: head,
  checks: [{ app: 'gitguardian', name: 'GitGuardian Security Checks', status: 'completed', conclusion: 'success' }], attention: [], incidentCounts: { open: 0 } }) });
const prFor = (overrides = {}) => ({ number: 11, title: 'Första', author: { login: 'Jakeminator123' }, isCrossRepository: false, headRefName: 'jakob/claude-a',
  headRefOid: HEAD, isDraft: false, baseRefName: 'main', state: 'OPEN', mergeable: 'MERGEABLE', statusCheckRollup: [ciRun()], changedFiles: 1,
  body: 'Text\n\nBuggranskning: Claude Opus 5.5, kort, 0 fynd', ...overrides });
const carShared = { base: 'main', environments: [], chain: { enabled: false, order: [] }, jakobLogin: 'Jakeminator123', featureBranches: ['jakob/*'],
  foreignPatterns: ['kevin*'], repository: REPO };

test('the command line keeps the train order, binds heads and refuses a lone PR', () => {
  const options = parseTrainArgs(['12', `11@${HEAD}`, '--skip-conflicts', '--wait-minutes', '30']);
  assert.deepEqual(options.cars, [{ number: 12, head: null }, { number: 11, head: HEAD }]);
  assert.equal(options.apply, false, 'dry run is the default');
  assert.equal(options.skipConflicts, true);
  assert.equal(options.waitMinutes, 30);
  assert.equal(parseTrainArgs(['1', '2', '--apply']).apply, true);
  assert.throws(() => parseTrainArgs(['5']), /minst två PR:er.*merge-pr/s);
  assert.throws(() => parseTrainArgs(['5', '5']), /Usage/);
  assert.throws(() => parseTrainArgs(['5', '6', '--squash']), /Usage/);
  assert.throws(() => parseTrainArgs(['5', '6@abc']), /Usage/);
});

test('a car passes merge-pr\'s checks on its own head without the freshness rule', () => {
  const files = [{ filename: 'tools/x.mjs', status: 'modified' }];
  const verdict = evaluateCar({ pr: prFor(), files, ...carShared, security: securityFor(HEAD) });
  assert.equal(verdict.ok, true, JSON.stringify(verdict.checks.filter(entry => !entry.ok)));
  assert.match(verdict.checks.find(entry => entry.name === 'fresh').reason, /sammanslagna toppen/);
  assert.ok(verdict.checks.some(entry => entry.name === 'bound'), 'an unbound head is reported');
  const moved = evaluateCar({ pr: prFor(), files, bound: OTHER, ...carShared, security: securityFor(OTHER) });
  assert.equal(moved.checks.find(entry => entry.name === 'head').ok, false, 'a bound head that moved refuses');
  const red = evaluateCar({ pr: prFor({ statusCheckRollup: [ciRun({ conclusion: 'FAILURE' })] }), files, ...carShared, security: securityFor(HEAD) });
  assert.equal(red.checks.find(entry => entry.name === 'ci').ok, false, 'CI on the car\'s own head must be green');
  const workflow = evaluateCar({ pr: prFor(), files: [{ filename: '.github/workflows/croupier.yml', status: 'modified' }], ...carShared, security: securityFor(HEAD) });
  assert.equal(workflow.checks.find(entry => entry.name === 'workflow').ok, false);
  assert.equal(evaluateCar({ pr: prFor(), files: [{ filename: '.github/workflows/croupier.yml', status: 'modified' }], ...carShared, allowWorkflowChange: true, security: securityFor(HEAD) }).ok, true);
  const unreviewed = evaluateCar({ pr: prFor({ body: 'ingen rad' }), files, ...carShared, security: securityFor(HEAD) });
  assert.equal(unreviewed.checks.find(entry => entry.name === 'review').ok, false);
  const draft = evaluateCar({ pr: prFor({ isDraft: true }), files, ...carShared, security: securityFor(HEAD) });
  assert.equal(draft.ok, false);
  assert.equal(reviewLine(prFor().body), 'Claude Opus 5.5, kort, 0 fynd');
});

test('the train body lists every car and carries exactly the train\'s own review line', () => {
  const cars = [{ number: 11, title: 'Första | med rör', head: HEAD, review: 'mergaren' }, { number: 12, title: 'Andra', head: OTHER, review: 'Claude, kort, 1 fynd: 1 åtgärdat' }];
  const name = `${TRAIN_PREFIX}2026-11-08-2`;
  const body = trainBody({ name, cars, skipped: [{ number: 13, files: ['a.mjs'] }], base: 'c'.repeat(40) });
  assert.match(body, /\| #11 \| Första \\\| med rör \| `a{40}` \| mergaren \|/);
  assert.match(body, /\| #12 \| Andra \| `b{40}` \|/);
  assert.match(body, /Utanför tåget.*#13 \(a\.mjs\)/);
  assert.ok(body.split('\n').includes('#Jakobs agent'));
  assert.equal(body.split('\n').at(-1), ROBOT_LINE);
  const verdict = reviewVerdict(body);
  assert.equal(verdict.ok, true);
  assert.match(verdict.reason, /^Buggranskning: tåget – #11: mergaren; #12: Claude/);
  assert.equal(trainTitle(name, cars), 'Tåget 2026-11-08-2: #11, #12');
  assert.equal(trainName('2026-11-08', [`${TRAIN_PREFIX}2026-11-08-1`, `${TRAIN_PREFIX}2026-11-08-3`, `${TRAIN_PREFIX}2026-11-07-9`, 'jakob/annat']), `${TRAIN_PREFIX}2026-11-08-4`);
  assert.equal(trainName('2026-11-09', []), `${TRAIN_PREFIX}2026-11-09-1`);
});

test('CI progress waits for CI and GitGuardian and then uses merge-pr\'s CI rule', () => {
  assert.equal(ciProgress([]).done, false);
  assert.equal(ciProgress([ciRun({ status: 'IN_PROGRESS', conclusion: null })]).done, false);
  assert.equal(ciProgress([ciRun(), ggRun({ status: 'QUEUED', conclusion: null })]).done, false);
  assert.deepEqual(ciProgress([ciRun(), ggRun()]), { done: true, ok: true, reason: `CI SUCCESS (${WORKFLOW})` });
  const failed = ciProgress([ciRun({ conclusion: 'FAILURE' })]);
  assert.equal(failed.done, true);
  assert.equal(failed.ok, false);
  const impostor = ciProgress([{ __typename: 'StatusContext', context: 'CI', state: 'SUCCESS' }]);
  assert.equal(impostor.ok, false, 'a CI status from another source never passes');
});

test('studio_jobs: paid worker jobs stop the merge, GPU jobs and free jobs do not, unreadable refuses', () => {
  const kinds = { snabb: { paid: true }, tal: { paid: true, gpu: true }, echo: { paid: false } };
  assert.equal(studioJobsVerdict({ ok: true, rows: [] }, kinds).ok, true);
  const paid = studioJobsVerdict({ ok: true, rows: [{ kind: 'snabb', status: 'running', n: 1 }, { kind: 'echo', status: 'queued', n: 2 }] }, kinds);
  assert.equal(paid.ok, false);
  assert.match(paid.reason, /1 betalda Studio-jobb.*snabb running 1.*övriga: echo queued 2/);
  assert.equal(studioJobsVerdict({ ok: true, rows: [{ kind: 'snabb', status: 'queued', n: 1 }] }, kinds).ok, false, 'a queued paid job can be claimed any moment');
  assert.equal(studioJobsVerdict({ ok: true, rows: [{ kind: 'tal', status: 'running', n: 1 }] }, kinds).ok, true, 'the speech runner is not the Render worker');
  assert.equal(studioJobsVerdict({ ok: true, rows: [{ kind: 'nytt', status: 'running', n: 1 }] }, kinds).ok, false, 'an unknown kind counts as paid');
  assert.equal(studioJobsVerdict({ ok: false, reason: 'ingen adress' }, kinds).ok, false);
  assert.equal(studioJobsVerdict(null, kinds).ok, false);
});

test('the deploy list follows the engine image, the core manifest and the Director/Gateway build filters', () => {
  const docker = readFileSync(new URL('../../ops/cloud/Dockerfile.game', import.meta.url), 'utf8');
  const engine = dockerCopySources(docker);
  assert.ok(engine.includes('services/game/') && engine.includes('packages/') && engine.includes('tools/core-boundary.mjs'), engine.join(', '));
  assert.ok(!engine.includes('tools/'), 'a COPY destination is not a source');
  const services = renderServices(readFileSync(new URL('../../services/openclaw/lab/render.yaml', import.meta.url), 'utf8'));
  assert.deepEqual(services.map(service => service.name), ['croupier-lab-director', 'croupier-lab-openclaw']);
  assert.ok(services[0].paths.includes('packages/director/**'));
  const core = { core: ['services/game/games/**/*.mjs'], outside: ['services/game/games/**/presentation/**'], shared: ['packages/game-rng/index.mjs'], exceptions: [] };
  const plan = (paths, extra = {}) => deployPlan(paths, { engine, core, services, commit: 'f'.repeat(40), ...extra });
  const docs = plan(['docs/x.md', 'apps/admin/lib/y.mjs']);
  assert.ok(docs.some(line => /^Vercel/.test(line)) && docs.some(line => /^scoutgaming-studio-worker: deployar om/.test(line)), 'Vercel and the worker always');
  assert.ok(docs.some(line => /^croupier-v3: behövs inte/.test(line)));
  const engineLines = plan(['services/game/server.mjs']);
  assert.ok(engineLines.some(line => line.startsWith('croupier-v3: behövs (t.ex. services/game/server.mjs') && line.includes(`--commit ${'f'.repeat(40)} --production --wait`)));
  assert.ok(plan(['services/game/games/blackjack/round.mjs']).some(line => /coreSha ändras/.test(line)));
  assert.ok(!plan(['services/game/games/blackjack/presentation/x.mjs']).some(line => /coreSha/.test(line)));
  assert.ok(plan(['packages/director/a.mjs']).some(line => line.startsWith('croupier-lab-director: behövs (packages/director/a.mjs)')));
  assert.ok(plan(['services/openclaw/lab/deploy/x']).some(line => line.startsWith('croupier-lab-openclaw: behövs')));
  assert.ok(plan(['x'], { engine: [] }).some(line => /croupier-v3: okänt/.test(line)), 'an unreadable Dockerfile is never "not needed"');
  assert.equal(coreMatch('services/game/games/core-boundary.json', core), true);
});

// ---- Git: a throwaway origin and clone ------------------------------------------------------------

const run = (cwd, args, options = {}) => spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, ...options });
const must = (cwd, args) => { const result = run(cwd, args); assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`); return result.stdout.trim(); };

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'merge-train-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const origin = join(root, 'origin.git'), work = join(root, 'work');
  must(root, ['init', '-q', '--bare', '-b', 'main', origin]);
  must(root, ['clone', '-q', origin, work]);
  for (const [key, value] of [['user.name', 'Prov'], ['user.email', 'prov@example.invalid'], ['core.autocrlf', 'false'], ['commit.gpgsign', 'false'], ['core.hooksPath', join(root, 'no-hooks')]]) must(work, ['config', key, value]);
  const write = async (path, text) => { await mkdir(dirname(join(work, path)), { recursive: true }); await writeFile(join(work, path), text); };
  await write('inbox/people.json', JSON.stringify(people));
  await write('tools/repository-policy.json', JSON.stringify(policy));
  await write('ops/cloud/Dockerfile.game', 'FROM node\nCOPY services/game/ services/game/\nCOPY packages/ packages/\n');
  await write('services/game/a.mjs', 'export const a = 1;\n');
  await write('docs/b.md', '# B\n');
  must(work, ['add', '-A']); must(work, ['commit', '-q', '-m', 'bas']); must(work, ['push', '-q', 'origin', 'main']);
  const base = must(work, ['rev-parse', 'HEAD']);
  const branch = async (name, path, text) => {
    must(work, ['checkout', '-q', '-b', name, base]);
    await write(path, text);
    must(work, ['commit', '-q', '-am', name]); must(work, ['push', '-q', 'origin', name]);
    const sha = must(work, ['rev-parse', 'HEAD']);
    must(work, ['checkout', '-q', '--detach', base]);
    return sha;
  };
  const heads = {
    engine: await branch('jakob/claude-motor', 'services/game/a.mjs', 'export const a = 2;\n'),
    docs: await branch('jakob/claude-docs', 'docs/b.md', '# B2\n'),
    clash: await branch('jakob/claude-krock', 'services/game/a.mjs', 'export const a = 3;\n'),
  };
  return { root, work, origin, base, heads, git: (args, options = {}) => run(work, args, options) };
}

test('the train is a chain of automatic merge commits; a conflict stops it or, with --skip-conflicts, leaves the car out', async t => {
  const { base, heads, git, work } = await fixture(t);
  const cars = [{ number: 1, head: heads.engine, headRefName: 'jakob/claude-motor', title: 'Motor' }, { number: 2, head: heads.docs, headRefName: 'jakob/claude-docs', title: 'Docs' }];
  const built = buildTrain(git, { base, cars });
  assert.equal(built.conflict, null);
  assert.deepEqual(built.merged.map(car => car.number), [1, 2]);
  for (const car of cars) assert.equal(git(['merge-base', '--is-ancestor', car.head, built.tip]).status, 0, 'every head is an ancestor of the tip');
  const [tree, firstParent, secondParent] = must(work, ['log', '-1', '--format=%T %P', built.tip]).split(' ');
  assert.equal(secondParent, heads.docs, 'the car is the second parent, the train the first');
  assert.equal(firstParent, built.merged[0].commit);
  // pre-push's automatic-merge test (tools/precommit-checks.mjs isAutomaticMerge) recomputes the same tree.
  assert.equal(must(work, ['merge-tree', '--write-tree', '--no-messages', firstParent, secondParent]).split('\n')[0], tree);
  assert.equal(must(work, ['show', `${built.tip}:services/game/a.mjs`]), 'export const a = 2;');
  assert.equal(must(work, ['rev-parse', 'HEAD']), base, 'no checkout, no ref moved');

  const clash = { number: 3, head: heads.clash, headRefName: 'jakob/claude-krock', title: 'Krock' };
  const stopped = buildTrain(git, { base, cars: [cars[0], clash, cars[1]] });
  assert.equal(stopped.conflict.number, 3);
  assert.deepEqual(stopped.conflict.files, ['services/game/a.mjs']);
  assert.deepEqual(stopped.merged.map(car => car.number), [1], 'nothing after the conflict rides');
  const report = conflictReport(stopped.conflict);
  assert.match(report[0], /^tåget stoppat: PR #3 \(Krock\).*krockar med tåget före den i 1 filer/);
  assert.ok(report.includes('  konflikt: services/game/a.mjs'));
  assert.match(report.at(-1), /--skip-conflicts/);

  const skipped = buildTrain(git, { base, cars: [cars[0], clash, cars[1]], skipConflicts: true });
  assert.equal(skipped.conflict, null);
  assert.deepEqual(skipped.merged.map(car => car.number), [1, 2]);
  assert.deepEqual(skipped.skipped.map(car => car.number), [3]);
  assert.match(conflictReport(skipped.skipped[0], { skipConflicts: true })[0], /^utanför tåget: PR #3/);
});

// gh as GitHub would answer for the fixture's PRs; the train PR and merge-pr are simulated.
function fakeGithub({ heads, git, work }, { trainRollup = [ciRun(), ggRun()], mergedState = 'MERGED' } = {}) {
  const prs = new Map([
    [1, prFor({ number: 1, title: 'Motor', headRefName: 'jakob/claude-motor', headRefOid: heads.engine })],
    [2, prFor({ number: 2, title: 'Docs', headRefName: 'jakob/claude-docs', headRefOid: heads.docs })],
    [3, prFor({ number: 3, title: 'Krock', headRefName: 'jakob/claude-krock', headRefOid: heads.clash })],
  ]);
  const files = { 1: 'services/game/a.mjs', 2: 'docs/b.md', 3: 'services/game/a.mjs' };
  const calls = [];
  const state = { train: null, merged: false };
  const gh = (args, options = {}) => {
    calls.push({ args, input: options.input });
    const [command, sub, number] = args;
    if (command === 'pr' && sub === 'view') {
      if (state.train && Number(number) === state.train.number) return { status: 0, stdout: JSON.stringify({ headRefOid: state.train.head, statusCheckRollup: trainRollup, state: 'OPEN' }) };
      const pr = prs.get(Number(number));
      return pr ? { status: 0, stdout: JSON.stringify({ ...pr, state: state.merged ? mergedState : 'OPEN' }) } : { status: 1, stdout: '' };
    }
    if (command === 'api' && /pulls\/(\d+)\/files/.test(sub)) {
      const nr = Number(/pulls\/(\d+)\/files/.exec(sub)[1]);
      return { status: 0, stdout: `${JSON.stringify({ filename: files[nr], status: 'modified', previous_filename: null })}\n` };
    }
    if (command === 'pr' && sub === 'create') {
      const head = args[args.indexOf('--head') + 1];
      state.train = { number: 99, branch: head, head: must(work, ['ls-remote', 'origin', `refs/heads/${head}`]).split(/\s+/)[0], body: options.input };
      return { status: 0, stdout: 'https://github.com/Jakeminator123/scoutgaming/pull/99\n' };
    }
    if (command === 'pr' && sub === 'close') return { status: 0, stdout: '' };
    return { status: 1, stdout: '', stderr: `oväntat gh-anrop ${args.join(' ')}` };
  };
  const guardCalls = [];
  const mergeGuard = ({ args, log }) => {
    guardCalls.push(args);
    if (args.includes('--dry-run')) { log('ok  fresh: CI mot aktuell main'); return 0; }
    const tip = args[args.indexOf('--head') + 1];
    must(work, ['push', '-q', 'origin', `${tip}:refs/heads/main`]);
    must(work, ['push', '-q', 'origin', '--delete', state.train.branch]);
    state.merged = true;
    log(`mergad: PR #${args[0]} på ${tip}`);
    return 0;
  };
  return { gh, calls, state, mergeGuard, guardCalls };
}

const quiet = () => { const lines = []; return { lines, log: line => lines.push(line) }; };
const studioClear = async () => ({ ok: true, database: 'scoutgaming_main', rows: [] });

test('a dry run checks every car, builds the train in memory and pushes nothing', async t => {
  const fx = await fixture(t);
  const github = fakeGithub(fx);
  const { lines, log } = quiet();
  const code = await main({ args: ['1', '2'], gh: github.gh, git: fx.git, security: securityFor, studioJobs: studioClear, mergeGuard: github.mergeGuard,
    clean: () => ({ status: 0, stdout: '{"worktrees":[]}' }), sleep: async () => {}, today: () => '2026-11-08', log });
  assert.equal(code, 0, lines.join('\n'));
  assert.ok(lines.some(line => line.startsWith(`tåget: ${TRAIN_PREFIX}2026-11-08-1 → `)), lines.join('\n'));
  assert.ok(lines.some(line => /croupier-v3: behövs \(t\.ex\. services\/game\/a\.mjs/.test(line)));
  assert.ok(!github.calls.some(call => call.args[1] === 'create'), 'no PR in a dry run');
  assert.equal(github.guardCalls.length, 0);
  assert.equal(fx.git(['ls-remote', '--heads', 'origin', `${TRAIN_PREFIX}*`]).stdout.trim(), '', 'nothing pushed');
});

test('a conflicting car stops the whole train unless --skip-conflicts', async t => {
  const fx = await fixture(t);
  const github = fakeGithub(fx);
  const stopped = quiet();
  assert.equal(await main({ args: ['1', '3', '2', '--apply'], gh: github.gh, git: fx.git, security: securityFor, studioJobs: studioClear, mergeGuard: github.mergeGuard,
    sleep: async () => {}, today: () => '2026-11-08', log: stopped.log }), 1);
  assert.ok(stopped.lines.some(line => line.startsWith('tåget stoppat: PR #3')), stopped.lines.join('\n'));
  assert.ok(!github.calls.some(call => call.args[1] === 'create'), 'no train PR after a conflict');
  assert.equal(fx.git(['ls-remote', '--heads', 'origin', `${TRAIN_PREFIX}*`]).stdout.trim(), '');
  const skipped = quiet();
  assert.equal(await main({ args: ['1', '3', '2', '--skip-conflicts'], gh: github.gh, git: fx.git, security: securityFor, studioJobs: studioClear,
    mergeGuard: github.mergeGuard, sleep: async () => {}, today: () => '2026-11-08', log: skipped.log }), 0, skipped.lines.join('\n'));
  assert.ok(skipped.lines.some(line => line.startsWith('utanför tåget: PR #3')));
  assert.ok(skipped.lines.some(line => /Utanför tåget \(konflikt, --skip-conflicts\): #3/.test(line)));
});

test('--apply pushes the train, opens its PR, waits for CI, checks studio_jobs and merges through merge-pr', async t => {
  const fx = await fixture(t);
  const github = fakeGithub(fx);
  const { lines, log } = quiet();
  const cleaned = [];
  let studioReads = 0;
  const code = await main({ args: ['1', '2', '--apply'], gh: github.gh, git: fx.git, security: securityFor, mergeGuard: github.mergeGuard,
    studioJobs: async () => { studioReads++; return studioClear(); }, clean: args => { cleaned.push(args); return { status: 0, stdout: '{"worktrees":[]}' }; },
    sleep: async () => {}, today: () => '2026-11-08', log });
  assert.equal(code, 0, lines.join('\n'));
  const name = `${TRAIN_PREFIX}2026-11-08-1`;
  assert.equal(github.state.train.branch, name);
  assert.equal(reviewVerdict(github.state.train.body).ok, true, 'merge-pr accepts the generated body');
  assert.deepEqual(github.guardCalls.map(args => args.includes('--dry-run')), [true, false], 'merge-pr judges first, then merges');
  assert.deepEqual(github.guardCalls[1], ['99', '--head', github.state.train.head]);
  assert.equal(studioReads, 2, 'studio_jobs at the start and right before the merge');
  const mainTip = fx.git(['ls-remote', 'origin', 'refs/heads/main']).stdout.split(/\s+/)[0];
  for (const head of [fx.heads.engine, fx.heads.docs]) assert.equal(fx.git(['merge-base', '--is-ancestor', head, mainTip]).status, 0);
  assert.ok(lines.includes('ok PR #1: MERGED på GitHub') && lines.includes('ok PR #2: MERGED på GitHub'), lines.join('\n'));
  assert.equal(fx.git(['ls-remote', '--heads', 'origin', 'refs/heads/jakob/claude-motor']).stdout.trim(), '', 'a merged car branch GitHub kept is deleted');
  assert.ok(cleaned.some(args => args.includes('--merged-pr') && args.includes('1')) && cleaned.some(args => args.length === 1 && args[0] === '--apply'));
  assert.ok(lines.some(line => line.includes(`--commit ${mainTip} --production --wait`)), 'the deploy list names the merge commit');
});

test('--apply stops before the merge when a paid Studio job runs or a car moved', async t => {
  const fx = await fixture(t);
  const github = fakeGithub(fx);
  const { lines, log } = quiet();
  let reads = 0;
  const busy = async () => (++reads === 1 ? studioClear() : { ok: true, database: 'scoutgaming_main', rows: [{ kind: 'snabb', status: 'running', n: 1 }] });
  assert.equal(await main({ args: ['1', '2', '--apply'], gh: github.gh, git: fx.git, security: securityFor, mergeGuard: github.mergeGuard, studioJobs: busy,
    sleep: async () => {}, today: () => '2026-11-08', log }), 1);
  assert.ok(lines.some(line => /^stoppat: studio_jobs: 1 betalda/.test(line)), lines.join('\n'));
  assert.deepEqual(github.guardCalls.map(args => args.includes('--dry-run')), [true], 'merge-pr never merged');
  const red = fakeGithub(fx, { trainRollup: [ciRun({ conclusion: 'FAILURE' })] });
  const failed = quiet();
  assert.equal(await main({ args: ['1', '2', '--apply'], gh: red.gh, git: fx.git, security: securityFor, mergeGuard: red.mergeGuard, studioJobs: studioClear,
    sleep: async () => {}, today: () => '2026-11-08', log: failed.log }), 1);
  assert.ok(failed.lines.some(line => /^stoppat: CI på tåget: CI FAILURE/.test(line)), failed.lines.join('\n'));
  assert.ok(failed.lines.some(line => /gh pr close 99/.test(line)), 'the open train PR is named with how to close it');
  assert.equal(red.guardCalls.length, 0);
});
