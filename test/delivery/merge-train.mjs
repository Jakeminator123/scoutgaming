import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  ROBOT_LINE, TRAIN_PREFIX, buildTrain, ciProgress, conflictReport, coreMatch, deployPlan, dockerCopySources, evaluateCar, main,
  filterHit, parseTrainArgs, renderServices, reviewLine, studioJobsVerdict, trainBody, trainName, trainTitle, workerRestarts,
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
  assert.equal(parseTrainArgs([`1@${HEAD}`, `2@${OTHER}`, '--apply']).apply, true);
  assert.equal(parseTrainArgs(['1', '2']).workerFilter, false, 'the worker counts as restarted by every commit unless asked');
  assert.equal(parseTrainArgs(['1', '2', '--worker-filter']).workerFilter, true);
  assert.throws(() => parseTrainArgs([`1@${HEAD}`, '2', '--apply']), /--apply kräver <nr>@<full sha>.*#2/s, 'apply binds every head, like merge-pr --head');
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
  const long = `Claude Opus 5.5, medium, 10 fynd: ${'x'.repeat(150)} slut`;
  assert.equal(reviewLine(`Buggranskning: ${long}`), long, 'the whole line, not merge-pr\'s 100-character summary');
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
  assert.equal(trainName('2026-11-08', ['Tåget 2026-11-08-6: #1, #2', `${TRAIN_PREFIX}2026-11-08-2`]), `${TRAIN_PREFIX}2026-11-08-7`, 'a merged train whose branch is gone still counts');
  assert.equal(trainName('2026-11-09', []), `${TRAIN_PREFIX}2026-11-09-1`);
});

test('CI progress waits for CI and GitGuardian and then uses merge-pr\'s CI rule', () => {
  assert.equal(ciProgress([]).done, false);
  assert.equal(ciProgress([ciRun({ status: 'IN_PROGRESS', conclusion: null })]).done, false);
  assert.equal(ciProgress([ciRun(), ggRun({ status: 'QUEUED', conclusion: null })]).done, false);
  const missing = ciProgress([ciRun()]);
  assert.equal(missing.done, false, 'a GitGuardian run that has not appeared yet is waited for');
  assert.equal(missing.guardianMissing, true);
  assert.deepEqual(ciProgress([ciRun(), ggRun()]), { done: true, ok: true, reason: `CI SUCCESS (${WORKFLOW})` });
  const failed = ciProgress([ciRun({ conclusion: 'FAILURE' })]);
  assert.equal(failed.done, true);
  assert.equal(failed.ok, false);
  const impostor = ciProgress([{ __typename: 'StatusContext', context: 'CI', state: 'SUCCESS' }]);
  assert.equal(impostor.ok, false, 'a CI status from another source never passes');
});

test('studio_jobs: paid worker jobs stop the merge only when the train restarts the worker', () => {
  const kinds = { snabb: { paid: true }, tal: { paid: true, gpu: true }, echo: { paid: false } };
  const verdict = (result, restarts = true) => studioJobsVerdict(result, { kinds, restarts });
  assert.equal(verdict({ ok: true, rows: [] }).ok, true);
  const paid = verdict({ ok: true, rows: [{ kind: 'snabb', status: 'running', n: 1 }, { kind: 'echo', status: 'queued', n: 2 }] });
  assert.equal(paid.ok, false);
  assert.match(paid.reason, /1 betalda Studio-jobb.*snabb running 1.*övriga: echo queued 2/);
  assert.equal(verdict({ ok: true, rows: [{ kind: 'snabb', status: 'queued', n: 1 }] }).ok, false, 'a queued paid job can be claimed any moment');
  assert.equal(verdict({ ok: true, rows: [{ kind: 'tal', status: 'running', n: 1 }] }).ok, true, 'the speech runner is not the Render worker');
  assert.equal(verdict({ ok: true, rows: [{ kind: 'nytt', status: 'running', n: 1 }] }).ok, false, 'an unknown kind counts as paid');
  assert.equal(verdict({ ok: false, reason: 'ingen adress' }).ok, false);
  assert.equal(verdict(null).ok, false);
  const listed = verdict({ ok: true, rows: [{ kind: 'snabb', status: 'running', n: 1 }] }, false);
  assert.equal(listed.ok, true, 'no worker restart, nothing to kill');
  assert.match(listed.reason, /startar inte om.*snabb running 1/);
  assert.equal(verdict({ ok: false, reason: 'ingen adress' }, false).ok, true);
});

test('the deploy list follows the engine image, the core manifest and the Render build filters', () => {
  const docker = readFileSync(new URL('../../ops/cloud/Dockerfile.game', import.meta.url), 'utf8');
  const engine = dockerCopySources(docker);
  assert.ok(engine.includes('services/game/') && engine.includes('packages/') && engine.includes('tools/core-boundary.mjs'), engine.join(', '));
  assert.ok(!engine.includes('tools/'), 'a COPY destination is not a source');
  const services = [...renderServices(readFileSync(new URL('../../services/openclaw/lab/render.yaml', import.meta.url), 'utf8')),
    ...renderServices(readFileSync(new URL('../../services/studio-worker/render.yaml', import.meta.url), 'utf8'))];
  assert.deepEqual(services.map(service => service.name), ['croupier-lab-director', 'croupier-lab-openclaw', 'scoutgaming-studio-worker']);
  assert.ok(services[0].paths.includes('packages/director/**'));
  const worker = services[2];
  assert.equal(worker.auto, 'commit');
  assert.ok(worker.paths.includes('apps/admin/lib/**') && worker.ignored.includes('services/studio-worker/README.md'), JSON.stringify(worker));
  assert.equal(filterHit(['services/studio-worker/README.md', 'services/studio-worker/test/a.test.mjs'], worker), null, 'ignoredPaths win');
  assert.equal(filterHit(['docs/x.md', 'services/studio-worker/main.mjs'], worker), 'services/studio-worker/main.mjs');
  const filtered = { workerFilter: true };
  assert.equal(workerRestarts(['tools/merge-train.mjs', 'docs/x.md'], services).restarts, true, 'by default every commit restarts the worker (Render panel, 7 Nov 2026)');
  assert.match(workerRestarts(['docs/x.md'], services).reason, /varje commit till main.*--worker-filter/);
  assert.equal(workerRestarts(['tools/merge-train.mjs', 'docs/x.md'], services, filtered).restarts, false);
  assert.equal(workerRestarts(['packages/presentation/a.mjs'], services, filtered).restarts, true);
  assert.equal(workerRestarts(['docs/x.md'], services.slice(0, 2), filtered).restarts, true, 'an unreadable worker filter counts as a restart');
  const core = { core: ['services/game/games/**/*.mjs'], outside: ['services/game/games/**/presentation/**'], shared: ['packages/game-rng/index.mjs'], exceptions: [] };
  const plan = (paths, extra = {}) => deployPlan(paths, { engine, core, services, commit: 'f'.repeat(40), ...extra });
  const docs = plan(['docs/x.md']);
  assert.ok(docs.some(line => /^Vercel/.test(line)), 'Vercel always');
  assert.ok(docs.some(line => /^scoutgaming-studio-worker: deployar om av sig själv \(Render-panelens Auto-Deploy/.test(line)), 'default: every commit');
  assert.ok(plan(['docs/x.md'], filtered).some(line => /^scoutgaming-studio-worker: startar inte om \(ingen fil träffar workerns buildFilter\)/.test(line)));
  assert.ok(plan(['apps/admin/lib/y.mjs'], filtered).some(line => /^scoutgaming-studio-worker: deployar om av sig själv \(apps\/admin\/lib\/y\.mjs träffar workerns buildFilter\)/.test(line)));
  assert.ok(docs.some(line => /^croupier-v3: behövs inte/.test(line)));
  const engineLines = plan(['services/game/server.mjs']);
  assert.ok(engineLines.some(line => line.startsWith('croupier-v3: behövs (t.ex. services/game/server.mjs') && line.includes(`--commit ${'f'.repeat(40)} --production --wait`)));
  assert.ok(plan(['services/game/games/blackjack/round.mjs']).some(line => /coreSha ändras/.test(line)));
  assert.ok(!plan(['services/game/games/blackjack/presentation/x.mjs']).some(line => /coreSha/.test(line)));
  assert.ok(plan(['packages/director/a.mjs']).some(line => line.startsWith('croupier-lab-director: behövs (packages/director/a.mjs)')));
  assert.ok(plan(['services/openclaw/lab/deploy/x']).some(line => line.startsWith('croupier-lab-openclaw: behövs')));
  assert.ok(plan(['x'], { engine: [] }).some(line => /croupier-v3: okänt/.test(line)), 'an unreadable Dockerfile is never "not needed"');
  assert.ok(plan(['x'], { services: [], workerFilter: true }).some(line => /scoutgaming-studio-worker: deployar om av sig själv \(.*render\.yaml kunde inte läsas\)/.test(line)));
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
  // The fixture's worker restarts on engine files and ignores docs.
  await write('services/studio-worker/render.yaml', 'services:\n  - type: web\n    name: scoutgaming-studio-worker\n    autoDeployTrigger: commit\n'
    + '    buildFilter:\n      paths:\n        - services/game/**\n      ignoredPaths:\n        - docs/**\n');
  await write('services/game/a.mjs', 'export const a = 1;\n');
  await write('docs/b.md', '# B\n');
  await write('docs/c.md', '# C\n');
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
    docs2: await branch('jakob/claude-docs2', 'docs/c.md', '# C2\n'),
  };
  const byNumber = { 1: heads.engine, 2: heads.docs, 3: heads.clash, 4: heads.docs2 };
  return { root, work, origin, base, heads, bound: (...numbers) => numbers.map(number => `${number}@${byNumber[number]}`),
    git: (args, options = {}) => run(work, args, options) };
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
// dryRun(): merge-pr --dry-run's verdict lines; moveCar: a car whose head moves once the train PR exists.
function fakeGithub({ heads, work }, { trainRollup = [ciRun(), ggRun()], mergedState = 'MERGED', trainPrs = [], dryRun = () => ['ok  fresh: CI mot aktuell main'], moveCar = null } = {}) {
  const prs = new Map([
    [1, prFor({ number: 1, title: 'Motor', headRefName: 'jakob/claude-motor', headRefOid: heads.engine })],
    [2, prFor({ number: 2, title: 'Docs', headRefName: 'jakob/claude-docs', headRefOid: heads.docs })],
    [3, prFor({ number: 3, title: 'Krock', headRefName: 'jakob/claude-krock', headRefOid: heads.clash })],
    [4, prFor({ number: 4, title: 'Docs 2', headRefName: 'jakob/claude-docs2', headRefOid: heads.docs2 })],
  ]);
  const files = { 1: 'services/game/a.mjs', 2: 'docs/b.md', 3: 'services/game/a.mjs', 4: 'docs/c.md' };
  const calls = [];
  const state = { train: null, merged: false };
  const gh = (args, options = {}) => {
    calls.push({ args, input: options.input });
    const [command, sub, number] = args;
    if (command === 'pr' && sub === 'view') {
      if (state.train && Number(number) === state.train.number) return { status: 0, stdout: JSON.stringify({ headRefOid: state.train.head, statusCheckRollup: trainRollup, state: 'OPEN' }) };
      const pr = prs.get(Number(number));
      const moved = state.train && moveCar === Number(number) ? { headRefOid: 'e'.repeat(40) } : {};
      return pr ? { status: 0, stdout: JSON.stringify({ ...pr, ...moved, state: state.merged ? mergedState : 'OPEN' }) } : { status: 1, stdout: '' };
    }
    if (command === 'pr' && sub === 'list') return { status: 0, stdout: JSON.stringify(trainPrs) };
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
    if (args.includes('--dry-run')) { const lines = dryRun(); for (const line of lines) log(line); return lines.some(line => line.startsWith('nej ')) ? 1 : 0; }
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
const studioBusy = async () => ({ ok: true, database: 'scoutgaming_main', rows: [{ kind: 'snabb', status: 'running', n: 1 }] });
const pushedTrains = fx => fx.git(['ls-remote', '--heads', 'origin', `${TRAIN_PREFIX}*`]).stdout.trim();
const noClean = () => ({ status: 0, stdout: '{"worktrees":[]}' });

test('a dry run checks every car, builds the train in memory and pushes nothing', async t => {
  const fx = await fixture(t);
  const github = fakeGithub(fx, { trainPrs: [{ title: 'Tåget 2026-11-08-4: #8, #9', headRefName: `${TRAIN_PREFIX}2026-11-08-4` }] });
  const { lines, log } = quiet();
  const code = await main({ args: ['1', '2'], gh: github.gh, git: fx.git, security: securityFor, studioJobs: studioClear, mergeGuard: github.mergeGuard,
    clean: noClean, sleep: async () => {}, today: () => '2026-11-08', log });
  assert.equal(code, 0, lines.join('\n'));
  assert.ok(lines.some(line => line.startsWith(`tåget: ${TRAIN_PREFIX}2026-11-08-5 → `)), `the number follows earlier train PRs:\n${lines.join('\n')}`);
  assert.ok(lines.some(line => /croupier-v3: behövs \(t\.ex\. services\/game\/a\.mjs/.test(line)));
  assert.ok(lines.some(line => /scoutgaming-studio-worker: deployar om av sig själv \(Render-panelens Auto-Deploy/.test(line)));
  assert.ok(!github.calls.some(call => call.args[1] === 'create'), 'no PR in a dry run');
  assert.equal(github.guardCalls.length, 0);
  assert.equal(pushedTrains(fx), '', 'nothing pushed');
  const unbound = quiet();
  assert.equal(await main({ args: ['1', '2', '--apply'], gh: github.gh, git: fx.git, log: unbound.log }), 2, '--apply without bound heads is a usage error');
});

test('a conflicting car stops the whole train unless --skip-conflicts', async t => {
  const fx = await fixture(t);
  const github = fakeGithub(fx);
  const stopped = quiet();
  assert.equal(await main({ args: [...fx.bound(1, 3, 2), '--apply'], gh: github.gh, git: fx.git, security: securityFor, studioJobs: studioClear, mergeGuard: github.mergeGuard,
    sleep: async () => {}, today: () => '2026-11-08', log: stopped.log }), 1);
  assert.ok(stopped.lines.some(line => line.startsWith('tåget stoppat: PR #3')), stopped.lines.join('\n'));
  assert.ok(!github.calls.some(call => call.args[1] === 'create'), 'no train PR after a conflict');
  assert.equal(pushedTrains(fx), '');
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
  const code = await main({ args: [...fx.bound(1, 2), '--apply'], gh: github.gh, git: fx.git, security: securityFor, mergeGuard: github.mergeGuard,
    studioJobs: async () => { studioReads++; return studioClear(); }, clean: args => { cleaned.push(args); return noClean(); },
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

test('paid Studio jobs stop every merge by default, and with --worker-filter only one that hits the worker filter', async t => {
  const fx = await fixture(t);
  const github = fakeGithub(fx);
  const { lines, log } = quiet();
  assert.equal(await main({ args: [...fx.bound(1, 2), '--apply'], gh: github.gh, git: fx.git, security: securityFor, mergeGuard: github.mergeGuard, studioJobs: studioBusy,
    sleep: async () => {}, today: () => '2026-11-08', log }), 1);
  assert.ok(lines.some(line => /^stoppat: studio_jobs: 1 betalda.*startar om workern/.test(line)), lines.join('\n'));
  assert.deepEqual(github.guardCalls.map(args => args.includes('--dry-run')), [true], 'merge-pr never merged');
  const always = fakeGithub(fx);
  const blocked = quiet();
  assert.equal(await main({ args: [...fx.bound(2, 4), '--apply'], gh: always.gh, git: fx.git, security: securityFor, mergeGuard: always.mergeGuard, studioJobs: studioBusy,
    sleep: async () => {}, today: () => '2026-11-08', log: blocked.log }), 1, 'a docs-only train still restarts the worker by default');
  assert.ok(blocked.lines.some(line => /^stoppat: studio_jobs: 1 betalda/.test(line)), blocked.lines.join('\n'));
  const docsOnly = fakeGithub(fx);
  const listed = quiet();
  assert.equal(await main({ args: [...fx.bound(2, 4), '--apply', '--worker-filter'], gh: docsOnly.gh, git: fx.git, security: securityFor, mergeGuard: docsOnly.mergeGuard, studioJobs: studioBusy,
    clean: noClean, sleep: async () => {}, today: () => '2026-11-08', log: listed.log }), 0, listed.lines.join('\n'));
  assert.ok(listed.lines.some(line => /^ok studio_jobs: workern startar inte om.*snabb running 1/.test(line)), listed.lines.join('\n'));
});

test('--apply stops when CI fails, a car moved, or merge-pr refuses freshness without a newer main', async t => {
  const fx = await fixture(t);
  const red = fakeGithub(fx, { trainRollup: [ciRun({ conclusion: 'FAILURE' })] });
  const failed = quiet();
  assert.equal(await main({ args: [...fx.bound(1, 2), '--apply'], gh: red.gh, git: fx.git, security: securityFor, mergeGuard: red.mergeGuard, studioJobs: studioClear,
    sleep: async () => {}, today: () => '2026-11-08', log: failed.log }), 1);
  assert.ok(failed.lines.some(line => /^stoppat: CI på tåget: CI FAILURE/.test(line)), failed.lines.join('\n'));
  assert.ok(failed.lines.some(line => /gh pr close 99/.test(line)), 'the open train PR is named with how to close it');
  assert.equal(red.guardCalls.length, 0);

  const moved = fakeGithub(fx, { moveCar: 2 });
  const moving = quiet();
  assert.equal(await main({ args: [...fx.bound(1, 2), '--apply'], gh: moved.gh, git: fx.git, security: securityFor, mergeGuard: moved.mergeGuard, studioJobs: studioClear,
    sleep: async () => {}, today: () => '2026-11-08', log: moving.log }), 1);
  assert.ok(moving.lines.some(line => /^stoppat: PR #2 har ändrats under tåget.*inte den bundna/.test(line)), moving.lines.join('\n'));
  assert.deepEqual(moved.guardCalls.map(args => args.includes('--dry-run')), [true]);

  const stale = fakeGithub(fx, { dryRun: () => ['nej fresh: CI-basen kunde inte avgöras: okänd orsak', 'nekad: PR #99 mergas inte'] });
  const refused = quiet();
  assert.equal(await main({ args: [...fx.bound(1, 2), '--apply'], gh: stale.gh, git: fx.git, security: securityFor, mergeGuard: stale.mergeGuard, studioJobs: studioClear,
    sleep: async () => {}, today: () => '2026-11-08', log: refused.log }), 1);
  assert.ok(refused.lines.some(line => /^stoppat: merge-pr nekar färskheten men origin\/main \S+ ingår redan i tåget: CI-basen kunde inte avgöras/.test(line)), refused.lines.join('\n'));
  assert.equal(stale.guardCalls.length, 1, 'the same tip is never pushed and judged again');
});

test('a GitGuardian run that never appears is waited for at most five minutes', async t => {
  const fx = await fixture(t);
  const github = fakeGithub(fx, { trainRollup: [ciRun()] });
  const { lines, log } = quiet();
  let clock = 0, sleeps = 0;
  const code = await main({ args: [...fx.bound(2, 4), '--apply'], gh: github.gh, git: fx.git, security: securityFor, mergeGuard: github.mergeGuard, studioJobs: studioClear,
    clean: noClean, now: () => clock, sleep: async ms => { sleeps++; clock += ms; }, today: () => '2026-11-08', log });
  assert.equal(code, 0, lines.join('\n'));
  assert.ok(lines.includes('väntar: GitGuardian Security Checks har inte startat'), lines.join('\n'));
  assert.ok(lines.some(line => /^ok ci: CI SUCCESS; GitGuardian Security Checks syntes inte på 5 min/.test(line)));
  assert.equal(sleeps, 10, 'ten 30-second polls, then merge-pr judges');
});
