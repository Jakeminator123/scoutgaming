import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  BASELINE_FOREIGN_BRANCHES, PR_FIELDS, REVIEW_MISSING, changedPaths, evaluateMerge, foreignBranchPatterns, freshnessVerdict, main,
  matchesGlob, packageRoot, parseArgs, readCiBase, readDocumentationMerge, readFreshness, readHeadProtection, readIsolation, readPrFiles, reviewVerdict, securityVerdict, SECURITY_RETRY_MS,
} from '../../tools/merge-pr.mjs';
import { environmentBranches, featurePatterns } from '../../tools/check-push-target.mjs';
import { foreignBranchGuard } from '../../tools/foreign-branch-guard.mjs';

// tools/merge-pr.mjs is the orchestrator's only merge path. Every refusal rule has a case
// here, and gh/git/security-status are injected so the test never touches the network.
const HEAD = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const SECOND = 'c'.repeat(40);
const MAIN = 'd'.repeat(40);
const MERGE = 'e'.repeat(40);
const OLD_MAIN = 'f'.repeat(40);
const CI_URL = 'https://github.com/Jakeminator123/scoutgaming/actions/runs/7/job/9';
const BODY = 'Sammanfattning\n\nBuggranskning: Claude Code /code-review medium, 2 fynd: 1 åtgärdat, 1 avvisat';
const WORKFLOW = 'Croupier GitHub checks';
const people = { jakob: { github: 'Jakeminator123', branch: 'main' }, kevin: { github: 'invoicesolv', branch: 'kevin' },
  john: { github: 'Johncleochile', branch: 'john' }, emil: { github: 'EmaCodeHero', branch: 'emil' } };
const policy = JSON.parse(readFileSync(new URL('../../tools/repository-policy.json', import.meta.url), 'utf8'));
const REPOSITORY = policy.repository;
// security-status --ref HEAD: the report names the head, and the GitGuardian app's run on it is green.
const ggRun = (overrides = {}) => ({ app: 'gitguardian', name: 'GitGuardian Security Checks', status: 'completed', conclusion: 'success',
  incidentURL: null, file: null, line: null, ...overrides });
const securityReport = (overrides = {}) => ({ status: 0, stdout: JSON.stringify({ purpose: 'gitguardian-combined-security-status-v1',
  repository: REPOSITORY, commitSha: HEAD, checks: [ggRun()], attention: ['gitguardian_open_incidents'], incidentCounts: { open: 2 }, ...overrides }) });
const cleanSecurity = securityReport();
const ciRun = (overrides = {}) => ({ __typename: 'CheckRun', name: 'CI', status: 'COMPLETED', conclusion: 'SUCCESS', workflowName: WORKFLOW, detailsUrl: CI_URL, ...overrides });
const currentMain = { base: MAIN, main: MAIN, behind: 0, files: [] };
const isolated = { ok: true, reason: 'head delar ingen historik med origin/preview utöver sin egen' };
const protectedHead = { ok: true, reason: 'headbranchen skyddas mot radering' };
const goodFiles = [{ filename: 'tools/merge-pr.mjs', status: 'added', previous_filename: null },
  { filename: 'docs/README.md', status: 'modified', previous_filename: null }];
const goodPr = (overrides = {}) => ({
  number: 42, author: { login: 'Jakeminator123' }, isCrossRepository: false, headRefName: 'jakob/claude-merge-guard',
  headRefOid: HEAD, isDraft: false, baseRefName: 'main', state: 'OPEN', mergeable: 'MERGEABLE', changedFiles: 2, body: BODY,
  statusCheckRollup: [{ __typename: 'CheckRun', name: 'changes', status: 'COMPLETED', conclusion: 'SUCCESS', workflowName: WORKFLOW }, ciRun()],
  ...overrides,
});
const decide = (pr, extra = {}) => evaluateMerge({ pr, files: goodFiles, head: HEAD, jakobLogin: 'Jakeminator123',
  featureBranches: featurePatterns(policy), environments: environmentBranches(policy), foreignPatterns: foreignBranchPatterns({ policy, people }),
  security: cleanSecurity, freshness: currentMain, isolation: isolated, headProtection: protectedHead, ...extra });
const failed = verdict => verdict.checks.filter(entry => !entry.ok).map(entry => entry.name);
const withFiles = (files, extra = {}) => decide(goodPr({ changedFiles: files.length }), { files, ...extra });

test('a verified Jakob PR with green CI on the exact head passes every check', () => {
  const verdict = decide(goodPr());
  assert.equal(verdict.ok, true, JSON.stringify(verdict.checks));
  assert.deepEqual(verdict.checks.map(entry => entry.name),
    ['pr', 'state', 'draft', 'base', 'source', 'head', 'branch', 'author', 'ci', 'mergeable', 'files', 'workflow', 'fresh', 'isolation', 'review', 'security']);
  assert.equal(decide(goodPr({ mergeable: 'UNKNOWN' })).ok, true, 'GitHub decides UNKNOWN at merge time');
});

test('each refusal rule refuses on its own', () => {
  const cases = {
    state: [goodPr({ state: 'MERGED' }), goodPr({ state: 'CLOSED' })],
    draft: [goodPr({ isDraft: true }), goodPr({ isDraft: undefined })],
    base: [goodPr({ baseRefName: 'kevin' })],
    source: [goodPr({ isCrossRepository: true })],
    head: [goodPr({ headRefOid: OTHER }), goodPr({ headRefOid: HEAD.slice(0, 12) })],
    author: [goodPr({ author: { login: 'invoicesolv' } }), goodPr({ author: { login: 'Johncleochile' } }), goodPr({ author: { login: 'EmaCodeHero' } }),
      goodPr({ author: { login: 'jakeminator123' } }), goodPr({ author: null })],
    ci: [goodPr({ statusCheckRollup: [] }),
      goodPr({ statusCheckRollup: [ciRun({ status: 'IN_PROGRESS', conclusion: '' })] }),
      goodPr({ statusCheckRollup: [ciRun({ conclusion: 'FAILURE' })] }),
      goodPr({ statusCheckRollup: [ciRun({ conclusion: 'SKIPPED' })] }),
      // A job named CI in another workflow, or a commit status named CI, is not the repository CI.
      goodPr({ statusCheckRollup: [ciRun({ workflowName: 'My own checks' })] }),
      goodPr({ statusCheckRollup: [ciRun({ workflowName: undefined })] }),
      goodPr({ statusCheckRollup: [ciRun(), ciRun({ workflowName: 'Shadow CI' })] }),
      goodPr({ statusCheckRollup: [ciRun(), { __typename: 'StatusContext', context: 'CI', state: 'SUCCESS' }] })],
    mergeable: [goodPr({ mergeable: 'CONFLICTING' })],
    review: [goodPr({ body: '' }), goodPr({ body: undefined }), goodPr({ body: 'Buggranskning:' })],
  };
  // An incomplete file list also leaves the CI-file rule unproven.
  for (const pr of [goodPr({ changedFiles: 3 }), goodPr({ changedFiles: undefined })]) assert.deepEqual(failed(decide(pr)), ['files', 'workflow']);
  for (const [rule, prs] of Object.entries(cases)) {
    for (const pr of prs) {
      const verdict = decide(pr);
      assert.equal(verdict.ok, false, rule);
      assert.deepEqual(failed(verdict), [rule], `${rule}: ${JSON.stringify(verdict.checks.filter(entry => !entry.ok))}`);
    }
  }
  // A head that is no full SHA cannot be bound to the security report either.
  assert.deepEqual(failed(decide(goodPr(), { head: 'not-a-sha' })), ['head', 'security']);
  assert.deepEqual(failed(decide(goodPr(), { jakobLogin: undefined })), ['author'], 'no trusted owner, no merge');
  assert.deepEqual(failed(decide(goodPr(), { files: null })), ['files', 'workflow'], 'an unreadable file list proves nothing');
  assert.deepEqual(failed(decide(goodPr(), { freshness: null })), ['fresh'], 'an unknown CI base refuses');
  // Into main, the head must be proven free of preview's own history; an unread isolation refuses.
  assert.deepEqual(failed(decide(goodPr(), { isolation: null })), ['isolation']);
  assert.deepEqual(failed(decide(goodPr(), { isolation: { ok: false, reason: 'head innehåller 2 commits från origin/preview' } })), ['isolation']);
  assert.match(decide(goodPr(), { isolation: null }).checks.find(entry => entry.name === 'isolation').reason, /kunde inte prövas/);
  assert.ok(failed(decide(null)).length >= 11, 'an unreadable PR refuses everything');
});

test('only Jakob\'s delivery branches pass, and other people\'s branches never do', () => {
  const patterns = foreignBranchPatterns({ policy, people });
  for (const pattern of BASELINE_FOREIGN_BRANCHES) assert.ok(patterns.includes(pattern), pattern);
  for (const branch of ['kevin', 'kevin-ks', 'kevin/port', 'Kevin/Port', 'codex/kevin-fix', 'john', 'john/design', 'codex/john-x',
    'emil', 'emil-ui', 'codex/emil-y', 'roulette-on-kevin-staging', 'kevin-staging', 'kevin-merge-admin', 'emil/x',
    // Not a featureBranches pattern even though Jakob opened it.
    'codex/fix-foo', 'feature/x', 'codex/jakob-x', 'main', 'jakob', 'jakob/', 'jakob-export']) {
    assert.deepEqual(failed(decide(goodPr({ headRefName: branch }))), ['branch'], branch);
  }
  for (const branch of ['jakob/claude-x', 'jakob/kevin-port', 'jakob/par-admin']) {
    assert.equal(decide(goodPr({ headRefName: branch })).ok, true, branch);
  }
  assert.deepEqual(failed(decide(goodPr(), { featureBranches: [] })), ['branch'], 'no policy patterns, no merge');
  // A new person in people.json is protected without code changes.
  assert.ok(foreignBranchPatterns({ policy, people: { ...people, ada: { branch: 'ada' } } }).includes('codex/ada-*'));
  assert.equal(matchesGlob('kevin.x', 'kevin*'), true);
  assert.equal(matchesGlob('xkevin', 'kevin*'), false);
  assert.equal(matchesGlob('codex/kevinx', 'codex/kevin-*'), false);
});

test('--base preview merges into the environment branch with the same gate, and preview is never a head', () => {
  assert.deepEqual(environmentBranches(policy), ['preview', 'dev']);
  const intoPreview = (overrides = {}) => goodPr({ baseRefName: 'preview', ...overrides });
  // The base must be named explicitly: a PR into preview is refused by the default main gate and vice versa.
  assert.deepEqual(failed(decide(intoPreview())), ['base']);
  assert.match(decide(intoPreview()).checks.find(entry => entry.name === 'base').reason, /^bas preview är inte main$/);
  assert.deepEqual(failed(decide(goodPr(), { base: 'preview' })), ['base']);
  const verdict = decide(intoPreview(), { base: 'preview', isolation: null });
  assert.equal(verdict.ok, true, JSON.stringify(verdict.checks));
  assert.ok(verdict.checks.some(entry => entry.name === 'base' && entry.reason === 'bas preview'));
  assert.equal(verdict.checks.some(entry => entry.name === 'isolation'), false, 'preview takes its own history; isolation is a main-only rule');
  assert.ok(verdict.checks.some(entry => entry.name === 'fresh' && entry.reason === `CI mot aktuell preview ${MAIN.slice(0, 12)}`));
  // Only policy environment branches are bases; unknown names fail closed even when the PR agrees.
  assert.deepEqual(failed(decide(goodPr({ baseRefName: 'kevin' }), { base: 'kevin' })), ['base']);
  assert.match(decide(goodPr({ baseRefName: 'kevin' }), { base: 'kevin' }).checks.find(entry => entry.name === 'base').reason, /varken main eller en miljöbranch \(preview, dev\)/);
  assert.deepEqual(failed(decide(intoPreview(), { base: 'preview', environments: [] })), ['base']);
  // main may be merged into preview (sync), never into main; preview is never a head anywhere.
  assert.equal(decide(intoPreview({ headRefName: 'main' }), { base: 'preview' }).ok, true);
  // A long-lived head (main here) is merged only while a deletion rule protects it from GitHub's auto-delete.
  const sync = decide(intoPreview({ headRefName: 'main' }), { base: 'preview' });
  assert.ok(sync.checks.some(entry => entry.name === 'protected' && entry.ok));
  assert.deepEqual(failed(decide(intoPreview({ headRefName: 'main' }), { base: 'preview', headProtection: null })), ['protected']);
  assert.deepEqual(failed(decide(intoPreview({ headRefName: 'main' }), { base: 'preview', headProtection: { ok: false, reason: 'main saknar en deletion-regel' } })), ['protected']);
  assert.equal(decide(goodPr()).checks.some(entry => entry.name === 'protected'), false, 'a feature head is deleted after merge by design');
  assert.deepEqual(failed(decide(goodPr({ headRefName: 'main' }))), ['branch']);
  assert.deepEqual(failed(decide(intoPreview({ headRefName: 'preview' }), { base: 'preview' })), ['branch']);
  assert.deepEqual(failed(decide(goodPr({ headRefName: 'preview' }))), ['branch']);
  for (const branch of ['kevin', 'kevin/port', 'kevin-staging', 'kevin-merge-admin', 'codex/kevin-fix', 'john', 'john/x', 'codex/john-x',
    'emil', 'emil/x', 'codex/emil-y', 'roulette-on-kevin-staging']) {
    assert.deepEqual(failed(decide(intoPreview({ headRefName: branch }), { base: 'preview' })), ['branch'], branch);
  }
  // Another GitHub account is refused into preview exactly as into main.
  for (const login of ['invoicesolv', 'Johncleochile', 'EmaCodeHero']) {
    assert.deepEqual(failed(decide(intoPreview({ author: { login } }), { base: 'preview' })), ['author'], login);
  }
  // The freshness diff names the base branch.
  const stale = freshnessVerdict({ base: OLD_MAIN, main: MAIN, behind: 2, files: ['docs/x.md'] }, ['docs/x.md'], true, 'preview');
  assert.equal(stale.ok, false);
  assert.match(stale.reason, /^CI mot preview ffffffffffff, 2 commits bakåt; preview har sedan dess ändrat 1 av PR:ens filer, t\.ex\. docs\/x\.md; merga origin\/preview in i branchen/);
});

// The promotion chain dev → preview → main, declared in the policy and off until the cloud side exists.
const chainOn = { enabled: true, order: ['dev', 'preview', 'main'] };
const chainOff = { enabled: false, order: ['dev', 'preview', 'main'] };

test('with the promotion chain on, preview promotes to main, dev to preview, higher branches sync downwards, and no step is skipped', () => {
  const reason = (verdict, name) => verdict.checks.find(entry => entry.name === name)?.reason;
  const into = (base, head, extra = {}) => decide(goodPr({ baseRefName: base, headRefName: head }), { base, chain: chainOn, isolation: null, ...extra });
  // Off (the policy as it stands) behaves exactly as before: preview is never a head into main.
  assert.deepEqual(policy.promotionChain, chainOff);
  assert.deepEqual(failed(decide(goodPr({ headRefName: 'preview' }), { chain: chainOff })), ['branch']);
  assert.deepEqual(failed(decide(goodPr({ headRefName: 'dev' }), { chain: chainOff })), ['branch']);
  assert.equal(decide(goodPr({ baseRefName: 'dev', headRefName: 'main' }), { base: 'dev', chain: chainOff, isolation: null }).ok, true, 'main syncs into dev, chain off');
  assert.deepEqual(failed(decide(goodPr({ baseRefName: 'preview', headRefName: 'dev' }), { base: 'preview', chain: chainOff, isolation: null })), ['branch'], 'dev into preview needs the chain');
  // On: promotion heads pass without an isolation check (the head is the environment).
  const promotion = into('main', 'preview');
  assert.equal(promotion.ok, true, JSON.stringify(promotion.checks));
  assert.equal(reason(promotion, 'branch'), 'branch preview promoveras till main');
  assert.equal(promotion.checks.some(entry => entry.name === 'isolation'), false, 'preview carries dev commits by design');
  const step = into('preview', 'dev');
  assert.equal(step.ok, true, JSON.stringify(step.checks));
  assert.equal(reason(step, 'branch'), 'branch dev promoveras till preview');
  // Sync downwards: main into preview or dev, preview into dev.
  for (const [base, head] of [['preview', 'main'], ['dev', 'main'], ['dev', 'preview']]) {
    const sync = into(base, head);
    assert.equal(sync.ok, true, `${head} → ${base}: ${JSON.stringify(sync.checks)}`);
    assert.equal(reason(sync, 'branch'), `branch ${head} in i miljöbranchen ${base}`);
  }
  // Skipping a step is refused with the chain named; an environment branch is never a head into itself,
  // and a head that is not a chain head is isolated like a feature (fail closed, never skipped).
  const skipped = into('main', 'dev');
  assert.deepEqual(failed(skipped), ['branch', 'isolation']);
  assert.equal(reason(skipped, 'branch'), 'dev är inte ett giltigt steg i kedjan dev → preview → main mot main (tillåtna: preview)');
  assert.deepEqual(failed(into('preview', 'preview')), ['branch', 'isolation']);
  assert.deepEqual(failed(into('main', 'main')), ['branch', 'isolation']);
  // A promotion or sync head must be protected against GitHub's automatic deletion of merged heads.
  assert.deepEqual(failed(into('main', 'preview', { headProtection: null })), ['protected']);
  assert.match(reason(into('main', 'preview', { headProtection: null }), 'protected'), /skyddet för preview kunde inte läsas/);
  assert.deepEqual(failed(into('preview', 'dev', { headProtection: { ok: false, reason: 'dev saknar en deletion-regel' } })), ['protected']);
  // Feature heads keep every other gate, and isolation now runs for preview (from dev) as well as main.
  const feature = into('main', 'jakob/claude-x', { isolation: isolated });
  assert.equal(feature.ok, true, JSON.stringify(feature.checks));
  assert.deepEqual(failed(into('main', 'jakob/claude-x')), ['isolation'], 'a feature head into main is still isolated');
  assert.deepEqual(failed(into('preview', 'jakob/claude-x')), ['isolation'], 'a feature head into preview is isolated from dev');
  assert.equal(into('dev', 'jakob/claude-x').ok, true, 'nothing lies below dev');
  assert.equal(into('dev', 'jakob/claude-x').checks.some(entry => entry.name === 'isolation'), false);
  // Other people's branches and other authors are refused exactly as before.
  assert.deepEqual(failed(into('preview', 'kevin/port')), ['branch', 'isolation']);
  assert.deepEqual(failed(decide(goodPr({ baseRefName: 'main', headRefName: 'preview', author: { login: 'invoicesolv' } }), { chain: chainOn })), ['author']);
  // The real tool: isolation is skipped for a promotion head and the lower branches are read for a feature head into preview.
  const promoted = harness({ pr: goodPr({ baseRefName: 'main', headRefName: 'preview' }), trusted: { 'inbox/people.json': people, 'tools/repository-policy.json': { ...policy, promotionChain: chainOn } } });
  assert.equal(promoted.run(['42', '--head', HEAD, '--dry-run']), 0, promoted.lines.join('\n'));
  assert.ok(promoted.lines.includes('ok  branch: branch preview promoveras till main'));
  assert.ok(promoted.lines.includes('ok  protected: preview skyddas mot radering'), promoted.lines.join('\n'));
  assert.equal(promoted.calls.git.some(argv => argv[0] === 'ls-remote'), false, 'no isolation read for the promotion head');
  assert.ok(promoted.calls.gh.some(argv => argv[0] === 'api' && argv[1] === `repos/${REPOSITORY}/rules/branches/preview`));
  // The rules are read from the trusted policy's repository, like every other gh call.
  const movedChain = harness({ pr: goodPr({ baseRefName: 'main', headRefName: 'preview' }), securityResults: [securityReport({ repository: 'Moved-owner/moved-repo' })],
    trusted: { 'inbox/people.json': people, 'tools/repository-policy.json': { ...policy, repository: 'Moved-owner/moved-repo', promotionChain: chainOn } } });
  assert.equal(movedChain.run(['42', '--head', HEAD, '--dry-run']), 0, movedChain.lines.join('\n'));
  assert.ok(movedChain.calls.gh.some(argv => argv[0] === 'api' && argv[1] === 'repos/Moved-owner/moved-repo/rules/branches/preview'));
  assert.ok(movedChain.calls.gh.filter(argv => argv[0] === 'api').every(argv => argv.some(arg => arg.startsWith('repos/Moved-owner/moved-repo/'))));
  // Without a deletion rule on the head, GitHub would delete preview when the promotion merges: refused.
  const unprotected = harness({ pr: goodPr({ baseRefName: 'main', headRefName: 'preview' }), headRules: [{ type: 'pull_request' }], trusted: { 'inbox/people.json': people, 'tools/repository-policy.json': { ...policy, promotionChain: chainOn } } });
  assert.equal(unprotected.run(['42', '--head', HEAD]), 1);
  assert.ok(unprotected.lines.some(line => line.startsWith('nej protected: preview saknar en deletion-regel')), unprotected.lines.join('\n'));
  assert.equal(unprotected.calls.gh.filter(argv => argv[1] === 'merge').length, 0);
  const lower = harness({ pr: goodPr({ baseRefName: 'preview' }), sharedWithDev: [OTHER], trusted: { 'inbox/people.json': people, 'tools/repository-policy.json': { ...policy, promotionChain: chainOn } } });
  assert.equal(lower.run(['42', '--head', HEAD, '--base', 'preview']), 1);
  assert.ok(lower.lines.some(line => line.startsWith('nej isolation: head innehåller 1 commits från origin/dev')), lower.lines.join('\n'));
  assert.ok(lower.calls.git.some(argv => argv[0] === 'ls-remote' && argv.includes('refs/heads/dev') && !argv.includes('refs/heads/preview')));
  const stillOff = harness({ pr: goodPr({ baseRefName: 'main', headRefName: 'preview' }) });
  assert.equal(stillOff.run(['42', '--head', HEAD]), 1);
  assert.ok(stillOff.lines.includes('nej branch: preview matchar inte jakob/*'), stillOff.lines.join('\n'));
});

test('a PR that changes the CI that judges it needs --allow-workflow-change', () => {
  for (const files of [[{ filename: '.github/workflows/croupier.yml', status: 'modified' }],
    [{ filename: '.github/workflows/new.yml', status: 'added' }],
    [{ filename: 'docs/old.yml', status: 'renamed', previous_filename: '.github/workflows/croupier.yml' }],
    [{ filename: '.github/actions/setup/action.yml', status: 'modified' }]]) {
    assert.deepEqual(failed(withFiles(files)), ['workflow'], files[0].filename);
    assert.equal(withFiles(files, { allowWorkflowChange: true }).ok, true, files[0].filename);
  }
  assert.equal(withFiles([{ filename: '.github/CODEOWNERS', status: 'modified' }]).ok, true);
});

test('a rename or copy counts its old path too', () => {
  assert.deepEqual(changedPaths([{ filename: 'b', status: 'renamed', previous_filename: 'a' }]), ['b', 'a']);
  assert.equal(withFiles([{ filename: 'docs/b.md', status: 'renamed', previous_filename: 'docs/a.md' }]).ok, true);
  assert.deepEqual(failed(withFiles([{ filename: 'docs/x.ts', status: 'renamed' }])), ['files', 'workflow'], 'a rename without its old path proves nothing');
});

test('fresh passes CI against current main, or an older main without shared files or package roots', () => {
  const behind = files => ({ base: OLD_MAIN, main: MAIN, behind: 3, files });
  const pr = ['apps/admin/app/admin/page.tsx', 'services/game/rules.mjs', 'docs/x.md'];
  assert.deepEqual(freshnessVerdict(currentMain, pr, true), { ok: true, reason: `CI mot aktuell main ${MAIN.slice(0, 12)}` });
  const quiet = freshnessVerdict(behind(['apps/admin/app/lobby/page.tsx', 'packages/director/a.mjs', 'tools/x.mjs']), pr, true);
  assert.equal(quiet.ok, true);
  assert.match(quiet.reason, /^CI mot main ffffffffffff, 3 commits bakåt, ingen överlappning/);
  const same = freshnessVerdict(behind(['docs/x.md']), pr, true);
  assert.equal(same.ok, false);
  assert.match(same.reason, /ändrat 1 av PR:ens filer, t\.ex\. docs\/x\.md; merga origin\/main in i branchen och låt CI köra om/);
  for (const [mainFile, root] of [['services/game/table.mjs', 'services/game/'], ['apps/web/app/page.tsx', 'apps/web/'],
    ['apps/admin/lib/a.mjs', 'apps/admin/lib/'], ['packages/director/b.mjs', 'packages/director/']]) {
    const prFile = root === 'services/game/' ? 'services/game/rules.mjs' : `${root}other.mjs`;
    const verdict = freshnessVerdict(behind([mainFile]), [prFile], true);
    assert.equal(verdict.ok, false, root);
    assert.match(verdict.reason, new RegExp(`båda i ${root.replace(/\//g, '\\/')}`), root);
  }
  assert.equal(freshnessVerdict(behind(['packages/director/b.mjs']), ['packages/presentation/c.mjs'], true).ok, true, 'different packages');
  assert.equal(freshnessVerdict(behind(['apps/admin/lib/a.mjs']), ['apps/admin/app/b.tsx'], true).ok, true, 'studio outside lib');
  // Fail closed: unknown base, incomplete PR list, unreadable main diff.
  assert.match(freshnessVerdict({ reason: 'x' }, pr, true).reason, /^CI-basen kunde inte avgöras: x/);
  assert.equal(freshnessVerdict(null, pr, true).ok, false);
  assert.equal(freshnessVerdict(behind([]), pr, false).ok, false);
  assert.equal(freshnessVerdict({ base: OLD_MAIN, main: MAIN, behind: null, files: [] }, pr, true).ok, false);
  assert.equal(packageRoot('packages/director'), null);
  assert.equal(packageRoot('apps/admin/package.json'), null);
});

const mergeLog = (number = 42, merge = MERGE) => `2026 [command]/usr/bin/git fetch --depth=2 origin +${merge}:refs/remotes/pull/${number}/merge\n2026 HEAD is now at eeeeeee Merge ${HEAD} into ${OLD_MAIN}\n`;
// Run 7 (jobs 9 and 10) is the PR's own CI run; `runs` adds or overrides runs by id, each with its own jobs and log.
function ciGh({ jobs = [{ id: 9, name: 'changes', head_sha: HEAD, workflow_name: WORKFLOW }, { id: 10, name: 'CI', head_sha: HEAD, workflow_name: WORKFLOW }],
  log = mergeLog(), parents = [OLD_MAIN, HEAD], fail = '', runs = {} } = {}) {
  const calls = [];
  const byRun = { 7: { jobs, log }, ...runs };
  return { calls, gh: argv => {
    calls.push(argv);
    const url = argv.find(arg => arg.startsWith('repos/')) ?? '';
    const kind = url.includes('/pulls/') ? 'files' : url.includes('/actions/runs/') ? 'jobs' : url.includes('/actions/jobs/') ? 'log' : url.includes('/commits/') ? 'commit' : 'other';
    if (kind === fail) return { status: 1, stdout: '' };
    if (kind === 'files') return { status: 0, stdout: goodFiles.map(file => JSON.stringify(file)).join('\n') };
    if (kind === 'jobs') {
      const run = byRun[/\/actions\/runs\/(\d+)\//.exec(url)[1]];
      return run ? { status: 0, stdout: run.jobs.map(job => JSON.stringify(job)).join('\n') } : { status: 1, stdout: '' };
    }
    if (kind === 'log') {
      const jobId = Number(/\/actions\/jobs\/(\d+)\//.exec(url)[1]);
      const run = Object.values(byRun).find(entry => entry.jobs.some(job => job.id === jobId));
      return run ? { status: 0, stdout: run.log } : { status: 1, stdout: '' };
    }
    if (kind === 'commit') return { status: 0, stdout: JSON.stringify(parents) };
    return { status: 1, stdout: '' };
  } };
}
const rollup = [ciRun()];
const runUrl = id => CI_URL.replace('/7/', `/${id}/`);

test('the CI base is the first parent of the merge commit named in the changes job log, and fails closed', () => {
  const ok = ciGh();
  assert.deepEqual(readCiBase(ok.gh, { repo: REPOSITORY, number: 42, head: HEAD, rollup }), { base: OLD_MAIN, merge: MERGE, runId: '7' });
  assert.deepEqual(ok.calls.map(argv => argv.find(arg => arg.startsWith('repos/'))), ['repos/Jakeminator123/scoutgaming/actions/runs/7/jobs?per_page=100',
    'repos/Jakeminator123/scoutgaming/actions/jobs/9/logs', `repos/Jakeminator123/scoutgaming/commits/${MERGE}`]);
  const refuses = (gh, extra = {}) => readCiBase(gh, { repo: REPOSITORY, number: 42, head: HEAD, rollup, ...extra });
  for (const [why, result, pattern] of [
    ['no CI run url', refuses(ciGh().gh, { rollup: [ciRun({ detailsUrl: undefined })] }), /kunde inte identifieras/],
    ['two CI runs, neither for this PR', refuses(ciGh({ log: mergeLog(43), runs: { 8: { jobs: [{ id: 19, name: 'changes', head_sha: HEAD, workflow_name: WORKFLOW }], log: mergeLog(44) } } }).gh,
      { rollup: [ciRun(), ciRun({ detailsUrl: runUrl(8) })] }), /^CI saknas för bas main: ingen av 2 CI-körningar på head aaaaaaaaaaaa testade PR #42 \(körning 7: .*; körning 8: /],
    ['no CI check', refuses(ciGh().gh, { rollup: [] }), /0 körningar/],
    ['jobs unreadable', refuses(ciGh({ fail: 'jobs' }).gh), /jobben kunde inte läsas/],
    ['no changes job', refuses(ciGh({ jobs: [{ id: 10, name: 'CI', head_sha: HEAD, workflow_name: WORKFLOW }] }).gh), /finns inte entydigt/],
    ['changes job on another head', refuses(ciGh({ jobs: [{ id: 9, name: 'changes', head_sha: OTHER, workflow_name: WORKFLOW }] }).gh), /finns inte entydigt/],
    ['log unreadable', refuses(ciGh({ fail: 'log' }).gh), /loggen för changes kunde inte läsas/],
    ['log without merge ref', refuses(ciGh({ log: 'HEAD is now at 1234567 something' }).gh), /ingen merge-commit för PR #42/],
    ['merge ref of another PR', refuses(ciGh({ log: `+${MERGE}:refs/remotes/pull/43/merge` }).gh), /CI saknas för bas main/],
    ['two merge refs', refuses(ciGh({ log: `+${MERGE}:refs/remotes/pull/42/merge\n+${SECOND}:refs/remotes/pull/42/merge` }).gh), /2 merge-commits för PR #42/],
    ['commit unreadable', refuses(ciGh({ fail: 'commit' }).gh), /föräldrarna \[main, aaaaaaaaaaaa\]/],
    ['second parent is not the head', refuses(ciGh({ parents: [OLD_MAIN, OTHER] }).gh), /föräldrarna/],
    ['not a merge commit', refuses(ciGh({ parents: [OLD_MAIN] }).gh), /föräldrarna/],
    ['base named in the refusal', refuses(ciGh({ log: mergeLog(43) }).gh, { base: 'preview' }), /^CI saknas för bas preview: ingen av 1 CI-körningar/]]) {
    assert.equal(result.base, undefined, why);
    assert.match(String(result.reason), pattern, why);
  }
});

test('with several CI runs on one head, the run whose changes log names this PR\'s merge ref is used', () => {
  // The same head has a PR against main (#42, run 7) and one against preview (#43, run 8): each gate picks its own run.
  const previewMerge = 'c'.repeat(39) + '1';
  const both = () => ciGh({ runs: { 8: { jobs: [{ id: 19, name: 'changes', head_sha: HEAD, workflow_name: WORKFLOW }, { id: 20, name: 'CI', head_sha: HEAD, workflow_name: WORKFLOW }], log: mergeLog(43, previewMerge) } } });
  const twoRuns = [ciRun(), ciRun({ detailsUrl: runUrl(8) })];
  const forMain = both();
  assert.deepEqual(readCiBase(forMain.gh, { repo: REPOSITORY, number: 42, head: HEAD, rollup: twoRuns }), { base: OLD_MAIN, merge: MERGE, runId: '7' });
  const forPreview = both();
  assert.deepEqual(readCiBase(forPreview.gh, { repo: REPOSITORY, number: 43, head: HEAD, rollup: twoRuns, base: 'preview' }), { base: OLD_MAIN, merge: previewMerge, runId: '8' });
  assert.ok(forPreview.calls.some(argv => argv.includes('repos/Jakeminator123/scoutgaming/actions/jobs/9/logs')), 'run 7 was tried first and skipped');
  assert.ok(forPreview.calls.some(argv => argv.includes(`repos/Jakeminator123/scoutgaming/commits/${previewMerge}`)));
  // The order of the rollup does not matter, and a push run (no PR merge ref at all) is skipped too.
  assert.equal(readCiBase(both().gh, { repo: REPOSITORY, number: 43, head: HEAD, rollup: [...twoRuns].reverse(), base: 'preview' }).runId, '8');
  const pushRun = ciGh({ runs: { 8: { jobs: [{ id: 19, name: 'changes', head_sha: HEAD, workflow_name: WORKFLOW }], log: 'git checkout --progress --force refs/remotes/origin/main\n' } } });
  assert.equal(readCiBase(pushRun.gh, { repo: REPOSITORY, number: 42, head: HEAD, rollup: [ciRun({ detailsUrl: runUrl(8) }), ciRun()] }).runId, '7');
  // Only the main PR ran CI (the preview trigger is missing): the preview gate refuses with the base named.
  assert.match(readCiBase(ciGh().gh, { repo: REPOSITORY, number: 43, head: HEAD, rollup, base: 'preview' }).reason, /^CI saknas för bas preview: ingen av 1 CI-körningar på head aaaaaaaaaaaa testade PR #43 \(körning 7: loggen nämner ingen merge-commit för PR #43\)$/);
});

test('readFreshness diffs origin/main against the CI base', () => {
  // -z output: NUL-separated raw paths, so a path with å/ä/ö is never quoted.
  const git = ({ main = MAIN, ancestor = true, diff = 'docs/a.md\0packages/director/läs mig.mjs\0', count = '4\n', diffStatus = 0 } = {}) => argv => {
    if (argv[0] === 'rev-parse') return { status: 0, stdout: `${main}\n` };
    if (argv[0] === 'merge-base') return { status: ancestor ? 0 : 1, stdout: '' };
    if (argv[0] === 'diff') { assert.deepEqual(argv, ['diff', '--name-only', '--no-renames', '--no-ext-diff', '-z', OLD_MAIN, MAIN]); return { status: diffStatus, stdout: diff }; }
    if (argv[0] === 'rev-list') return { status: 0, stdout: count };
    return { status: 1, stdout: '' };
  };
  const args = { repo: REPOSITORY, number: 42, head: HEAD, rollup };
  assert.deepEqual(readFreshness(ciGh().gh, git(), args), { base: OLD_MAIN, main: MAIN, behind: 4, files: ['docs/a.md', 'packages/director/läs mig.mjs'] });
  assert.deepEqual(readFreshness(ciGh().gh, git({ main: OLD_MAIN }), args), { base: OLD_MAIN, main: OLD_MAIN, behind: 0, files: [] });
  assert.match(readFreshness(ciGh().gh, git({ ancestor: false }), args).reason, /ingår inte i origin\/main/);
  assert.match(readFreshness(ciGh({ fail: 'log' }).gh, git(), args).reason, /loggen/);
  assert.match(readFreshness(ciGh().gh, git({ diffStatus: 128 }), args).reason, /git diff mot CI-basen/);
  assert.match(readFreshness(ciGh().gh, git({ diff: 'services/game/README.md' }), args).reason, /ofullständiga/);
  assert.match(readFreshness(ciGh().gh, git({ count: '' }), args).reason, /oläsbara/);
  // With --base preview every ref is origin/preview; main is not consulted for the diff.
  const previewGit = argv => {
    assert.ok(!argv.includes('origin/main') && !argv.some(arg => String(arg).endsWith('..origin/main')), argv.join(' '));
    if (argv[0] === 'rev-parse') { assert.deepEqual(argv, ['rev-parse', 'origin/preview']); return { status: 0, stdout: `${MAIN}\n` }; }
    if (argv[0] === 'merge-base') { assert.deepEqual(argv, ['merge-base', '--is-ancestor', OLD_MAIN, MAIN]); return { status: 0, stdout: '' }; }
    if (argv[0] === 'diff') { assert.deepEqual(argv, ['diff', '--name-only', '--no-renames', '--no-ext-diff', '-z', OLD_MAIN, MAIN]); return { status: 0, stdout: 'docs/a.md\0' }; }
    if (argv[0] === 'rev-list') { assert.deepEqual(argv, ['rev-list', '--count', `${OLD_MAIN}..${MAIN}`]); return { status: 0, stdout: '1\n' }; }
    return { status: 1, stdout: '' };
  };
  assert.deepEqual(readFreshness(ciGh().gh, previewGit, { ...args, base: 'preview' }), { base: OLD_MAIN, main: MAIN, behind: 1, files: ['docs/a.md'] });
  assert.match(readFreshness(ciGh().gh, () => ({ status: 128, stdout: '' }), { ...args, base: 'preview' }).reason, /origin\/preview kunde inte läsas/);
});

test('reviewed docs and code require a safe combined tree; real Git histories keep all other gates', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'croupier-merge-docs-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' };
  for (const name of Object.keys(env)) if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG_COUNT|CONFIG_KEY_\d+|CONFIG_VALUE_\d+)$/.test(name)) delete env[name];
  const rawGit = (args, options = {}) => spawnSync('git', args, { cwd: temp, env, encoding: 'utf8', timeout: 10000, windowsHide: true, ...options });
  const git = (...args) => {
    const result = rawGit(args);
    assert.ifError(result.error);
    assert.equal(result.status, 0, `git ${args.join(' ')}: ${result.stderr}`);
    return result.stdout.trim();
  };
  const write = async (path, content) => {
    await mkdir(dirname(join(temp, path)), { recursive: true });
    if (content === null) await rm(join(temp, path));
    else await writeFile(join(temp, path), content);
  };
  const commit = async changes => {
    for (const [path, content] of Object.entries(changes)) await write(path, content);
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '--initial-branch=main');
  git('config', 'user.name', 'Fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  git('config', 'core.autocrlf', 'false');
  git('config', 'core.hooksPath', join(temp, 'no-hooks'));
  const base = await commit({
    'services/game/README.md': '# Game\n', 'services/game/table.mjs': 'export const table = 1;\n',
    'services/game/rules.mjs': 'export const rules = 1;\n', 'services/game/contract.md': '# Existing\n',
    'apps/web/README.md': '# Web\n', 'apps/web/view.mjs': 'export const view = 1;\n',
    'packages/presentation/README.md': '# Presentation\n', 'packages/presentation/view.mjs': 'export const view = 1;\n',
    'tools/check-documentation.mjs': "throw Error('PR code must never run');\n",
    '.env': 'private fixture data\n', 'docs/arkiv/private.md': '# Private fixture\n',
  });
  let sequence = 0;
  const history = async (mainChanges, prChanges) => {
    git('switch', '-q', '-c', `main-${++sequence}`, base);
    const main = await commit(mainChanges);
    git('switch', '-q', '-c', `pr-${sequence}`, base);
    const head = await commit(prChanges);
    const paths = git('diff', '--name-only', '--no-renames', base, head).split('\n').filter(Boolean);
    const freshness = { base, main, behind: 1, files: git('diff', '--name-only', '--no-renames', base, main).split('\n').filter(Boolean) };
    const calls = [];
    const runner = args => { calls.push(args); return rawGit(args); };
    const snapshot = () => [git('rev-parse', 'HEAD'), git('write-tree'), git('status', '--porcelain')];
    const before = snapshot();
    const proof = readDocumentationMerge(runner, { main, head });
    assert.deepEqual(snapshot(), before, 'no index, worktree or HEAD changes');
    assert.ok(calls.some(args => args.join(' ') === `merge-tree --write-tree --no-messages -Xno-renormalize ${main} ${head}`));
    for (const path of ['.env', 'docs/arkiv/private.md', 'tools/check-documentation.mjs']) {
      const oid = git('rev-parse', `${head}:${path}`);
      assert.ok(!calls.some(args => args[0] === 'cat-file' && args[1] === 'blob' && args[2] === oid), `must not read ${path}`);
    }
    freshness.documentation = proof;
    return { freshness, paths, proof, verdict: freshnessVerdict(freshness, paths, true, 'main', head), head };
  };
  for (const [root, code] of [['services/game/', 'table.mjs'], ['apps/web/', 'view.mjs'], ['packages/presentation/', 'view.mjs']]) {
    const doc = { [`${root}README.md`]: `# Updated\n[Code](${code})\n` };
    const implementation = { [`${root}${code}`]: 'export const changed = true;\n' };
    for (const [a, b] of [[doc, implementation], [implementation, doc]]) {
      const h = await history(a, b);
      assert.equal(h.verdict.ok, true, h.verdict.reason);
      assert.match(h.verdict.reason, /oberoende dokument\/kod/);
      assert.ok(h.verdict.reason.includes(`${root}README.md`) && h.verdict.reason.includes(`${root}${code}`));
      assert.equal(freshnessVerdict({ ...h.freshness, documentation: undefined }, h.paths, true, 'main', h.head).ok, false);
      assert.equal(freshnessVerdict(h.freshness, h.paths, false, 'main', h.head).ok, false, 'incomplete list');
      assert.equal(freshnessVerdict(h.freshness, h.paths, true, 'main', OTHER).ok, false, 'proof bound to head');
      assert.equal(freshnessVerdict({ ...h.freshness, main: MAIN }, h.paths, true, 'main', h.head).ok, false, 'proof bound to main');
      const pr = goodPr({ headRefOid: h.head, changedFiles: h.paths.length });
      const extra = { head: h.head, files: h.paths.map(filename => ({ filename, status: 'modified' })), freshness: h.freshness, security: securityReport({ commitSha: h.head }) };
      assert.equal(decide(pr, extra).ok, true);
      assert.deepEqual(failed(decide({ ...pr, author: { login: 'invoicesolv' } }, extra)), ['author']);
      assert.deepEqual(failed(decide({ ...pr, headRefOid: OTHER }, extra)), ['head']);
      assert.deepEqual(failed(decide({ ...pr, statusCheckRollup: [ciRun({ conclusion: 'FAILURE' })] }, extra)), ['ci']);
    }
  }
  const brokenLink = await history({ 'services/game/README.md': '# Game\n[Table](table.mjs)\n' }, { 'services/game/table.mjs': null });
  assert.equal(brokenLink.verdict.ok, false);
  assert.match(brokenLink.verdict.reason, /services\/game\/README.md:2: Target is not a tracked file/);
  const brokenAnchor = await history({ 'services/game/README.md': '# Game\n[Contract](contract.md#existing)\n' }, { 'services/game/contract.md': '# Removed\n' });
  assert.equal(brokenAnchor.verdict.ok, false);
  assert.match(brokenAnchor.verdict.reason, /Markdown heading or explicit id does not exist/);
  const unsafe = await history({ 'services/game/README.md': '# Game\n[Private](../../.env)\n' }, { 'services/game/table.mjs': 'changed\n' });
  assert.equal(unsafe.verdict.ok, false);
  assert.match(unsafe.verdict.reason, /Unsafe target/);
  const same = await history({ 'services/game/README.md': '# Main\n' }, { 'services/game/README.md': '# PR\n' });
  assert.equal(same.verdict.ok, false);
  assert.match(same.verdict.reason, /ändrat 1 av PR:ens filer/);
  assert.match(same.proof.reason, /konflikt/);
  for (const path of ['services/game/rules.mjs', 'services/game/prompt.md', 'services/game/nested/README.md', 'services/game/contract.md']) {
    const h = await history({ 'services/game/table.mjs': 'main\n' }, { [path]: '# New\n' });
    assert.equal(h.verdict.ok, false, path);
    assert.ok(h.verdict.reason.includes('services/game/table.mjs') && h.verdict.reason.includes(path), h.verdict.reason);
  }
  const functionalGuide = await history({ 'services/game/table.mjs': 'main\n' }, {
    'services/game/nested/README.md': '# Feature\n[Table](../table.mjs)\n',
  });
  assert.equal(functionalGuide.proof.ok, true, functionalGuide.proof.reason);
  assert.equal(functionalGuide.verdict.ok, false, 'a valid new README does not grant a package exception');
  const brokenGuide = await history({ 'services/game/table.mjs': null }, {
    'services/game/nested/README.md': '# Feature\n[Table](../table.mjs)\n',
  });
  assert.equal(brokenGuide.proof.ok, false, 'functional links are checked in the actual combined Git tree');
  assert.match(brokenGuide.proof.reason, /services\/game\/nested\/README.md:2: Target is not a tracked file/);
  const rename = await history({ 'services/game/table.mjs': 'main\n' }, { 'services/game/table.mjs': null, 'services/game/new.mjs': 'export const table = 1;\n' });
  const renamedPaths = changedPaths([{ filename: 'services/game/new.mjs', previous_filename: 'services/game/table.mjs', status: 'renamed' }]);
  assert.equal(freshnessVerdict(rename.freshness, renamedPaths, true, 'main', rename.head).ok, false);
  assert.match(freshnessVerdict(rename.freshness, renamedPaths, true, 'main', rename.head).reason, /ändrat 1 av PR:ens filer/);
  assert.equal(freshnessVerdict({ reason: 'unknown' }, renamedPaths, true, 'main', rename.head).ok, false);
  // Synthetic symlink without requiring Windows symlink privileges. Never dereference its contents.
  git('switch', '-q', '-c', 'symlink', base);
  const symlink = rawGit(['hash-object', '-w', '--stdin'], { input: '../../.env' }).stdout.trim();
  git('update-index', '--cacheinfo', `120000,${symlink},services/game/README.md`);
  git('commit', '-q', '-m', 'symlink');
  assert.match(readDocumentationMerge(rawGit, { main: base, head: git('rev-parse', 'HEAD') }).reason, /ingen vanlig blob/);
  await write('attributes', '* filter=fixture\n');
  git('config', 'core.attributesFile', join(temp, 'attributes'));
  git('config', 'filter.fixture.clean', 'echo unexpected > filter-ran');
  git('config', 'merge.renormalize', 'true');
  assert.match(readDocumentationMerge(rawGit, { main: same.freshness.main, head: same.head }).reason, /konflikt/);
  assert.equal(existsSync(join(temp, 'filter-ran')), false, 'renormalization must never execute clean filters');
  // Any configured external driver prevents merge-tree from running at all.
  git('config', 'merge.fixture.driver', 'exit 0');
  const calls = [];
  assert.match(readDocumentationMerge(args => { calls.push(args); return rawGit(args); }, { main: base, head: base }).reason, /merge-drivrutiner/);
  assert.deepEqual(calls.map(args => args[0]), ['config']);
});

test('unreadable merge trees and blobs fail closed without exposing their contents', () => {
  for (const failure of ['merge-tree', 'ls-tree', 'cat-file', 'truncated-list']) {
    const git = args => {
      if (args[0] === 'config') return { status: 1, stdout: '' };
      if (args[0] === 'cat-file' && args[1] === '-e') return { status: 0, stdout: '' };
      if (args[0] === failure) return { status: 128, stdout: 'private output' };
      if (args[0] === 'merge-tree') return { status: 0, stdout: MERGE + '\n' };
      if (args[0] === 'ls-tree') return { status: 0, stdout: `100644 blob ${SECOND}\tservices/game/README.md${failure === 'truncated-list' ? '' : '\0'}` };
      throw Error(args.join(' '));
    };
    const result = readDocumentationMerge(git, { main: MAIN, head: HEAD });
    assert.equal(result.ok, false, failure);
    assert.doesNotMatch(result.reason, /private output/);
  }
});

test('review requires a non-empty Buggranskning line in the PR body', () => {
  for (const body of [BODY, '- Buggranskning: Codex /review, medium, 0 fynd', '**Buggranskning:** Cursor Bugbot, 1 fynd: 1 åtgärdat',
    '**Buggranskning**: Sonnet, låg, 0 fynd', 'Intro\r\n* buggranskning: x\r\n', '> BUGGRANSKNING: Claude Code /code-review medium']) {
    assert.equal(reviewVerdict(body).ok, true, body);
  }
  assert.match(reviewVerdict('- Buggranskning: Codex /review').reason, /^Buggranskning: Codex \/review$/);
  for (const body of [undefined, null, '', 'Ingen granskning', 'Buggranskning:', 'Buggranskning:   ', '**Buggranskning:**', '- Buggranskning: **',
    'Ingen buggranskning: gjordes', 'Buggranskning saknas', 'Buggranskning: -', 'Buggranskning: ​',
    // The unedited template, an HTML comment and fenced code are not a review.
    'Buggranskning: <verktyg/modell>, <nivå>, <fynd>', '<!--\nBuggranskning: x\n-->', 'Text\n```\nBuggranskning: x\n```']) {
    assert.deepEqual(reviewVerdict(body), { ok: false, reason: REVIEW_MISSING }, String(body));
  }
});

test('security-status refuses failures and reports only safe counts', () => {
  assert.equal(securityVerdict(cleanSecurity, HEAD).ok, true);
  assert.match(securityVerdict(cleanSecurity, HEAD).reason, /^GitGuardian Security Checks success på head; .*öppna incidenter 2/);
  for (const result of [null, { status: 2, stdout: '{}' }, { status: 0, stdout: 'not json' },
    { status: 0, stdout: JSON.stringify({ purpose: 'gitguardian-safe-status-unavailable', attention: [] }) },
    securityReport({ attention: ['gitguardian_check_requires_attention'], incidentCounts: { open: 0 } }),
    securityReport({ attention: ['github_security_status_unavailable'] })]) {
    assert.equal(securityVerdict(result, HEAD).ok, false, JSON.stringify(result));
  }
  const leaky = securityReport({ attention: ['gitguardian_check_requires_attention'], openIncidents: [{ incidentURL: 'secret-ish' }] });
  assert.doesNotMatch(securityVerdict(leaky, HEAD).reason, /secret-ish/);
  assert.deepEqual(failed(decide(goodPr(), { security: { status: 1, stdout: '' } })), ['security']);
});

test('the GitGuardian app run on the exact PR head must exist and be green', () => {
  const refused = (result, head = HEAD, repository = null) => { const verdict = securityVerdict(result, head, repository); assert.equal(verdict.ok, false); return verdict.reason; };
  // GitGuardian never runs on main: a report for another commit (the main tip) proves nothing about the head.
  assert.match(refused(securityReport({ commitSha: OTHER })), /^rapporten gäller inte head aaaaaaaaaaaa/);
  assert.match(refused(cleanSecurity, 'not-a-sha'), /rapporten gäller inte head/);
  // A report about another repository (a stale working-tree policy) is not this PR's evidence.
  assert.match(refused(cleanSecurity, HEAD, 'Moved-owner/moved-repo'), /^rapporten gäller inte repot Moved-owner\/moved-repo/);
  assert.equal(securityVerdict(cleanSecurity, HEAD, REPOSITORY).ok, true);
  assert.match(refused(securityReport({ checks: [] })), /^GitGuardian Security Checks saknas på head/);
  // A workflow job (or any other app) with the same name is not GitGuardian's run.
  assert.match(refused(securityReport({ checks: [ggRun({ app: 'github-actions' }), ggRun({ app: null })] })), /saknas på head/);
  assert.match(refused(securityReport({ checks: [ggRun({ status: 'queued', conclusion: null })] })), /^GitGuardian Security Checks queued/);
  assert.match(refused(securityReport({ checks: [ggRun({ conclusion: 'failure' })] })), /^GitGuardian Security Checks failure/);
  assert.match(refused(securityReport({ checks: [ggRun(), ggRun({ conclusion: 'neutral', file: 'a.mjs', line: 3 })] })), /GitGuardian Security Checks success\/neutral/);
  assert.equal(securityVerdict(securityReport({ checks: [ggRun(), ggRun({ incidentURL: null, file: 'a.mjs', line: 3 })] }), HEAD).ok, true, 'annotation rows of a green run');
  assert.deepEqual(failed(decide(goodPr(), { security: securityReport({ checks: [] }) })), ['security']);
});

test('arguments require a PR number and a full head SHA', () => {
  assert.deepEqual(parseArgs(['42', '--head', HEAD]), { number: 42, head: HEAD, base: 'main', allowWorkflowChange: false, dryRun: false });
  assert.deepEqual(parseArgs(['--dry-run', '--head', HEAD, '7', '--allow-workflow-change']),
    { number: 7, head: HEAD, base: 'main', allowWorkflowChange: true, dryRun: true });
  assert.deepEqual(parseArgs(['42', '--base', 'preview', '--head', HEAD]), { number: 42, head: HEAD, base: 'preview', allowWorkflowChange: false, dryRun: false });
  assert.equal(parseArgs(['42', '--base', 'main', '--head', HEAD]).base, 'main');
  for (const args of [[], ['42'], ['42', '--head', HEAD.slice(0, 12)], ['42', '--head', HEAD.toUpperCase()], ['--head', HEAD],
    ['42', '--head', HEAD, '--admin'], ['42', '--head', HEAD, '--freeze', SECOND], ['42', '43', '--head', HEAD], ['-1', '--head', HEAD],
    // --base needs a plain branch name, once; --freeze (O02) is gone.
    ['42', '--head', HEAD, '--base'], ['42', '--head', HEAD, '--base', '--dry-run'], ['42', '--head', HEAD, '--base', 'a', '--base', 'b'],
    ['42', '--head', HEAD, '--base', '../x']]) {
    assert.throws(() => parseArgs(args), /Usage/, args.join(' '));
  }
});

test('a chain head is merged only while GitHub forbids deleting it', () => {
  const gh = rules => argv => {
    assert.deepEqual(argv, ['api', `repos/${REPOSITORY}/rules/branches/preview`]);
    return rules;
  };
  assert.deepEqual(readHeadProtection(gh({ status: 0, stdout: JSON.stringify([{ type: 'deletion' }, { type: 'non_fast_forward' }]) }), 'preview', REPOSITORY), { ok: true, reason: 'preview skyddas mot radering' });
  assert.match(readHeadProtection(gh({ status: 0, stdout: JSON.stringify([{ type: 'non_fast_forward' }]) }), 'preview', REPOSITORY).reason, /saknar en deletion-regel/);
  assert.match(readHeadProtection(gh({ status: 0, stdout: '[]' }), 'preview', REPOSITORY).reason, /saknar en deletion-regel/);
  assert.match(readHeadProtection(gh({ status: 1, stdout: '' }), 'preview', REPOSITORY).reason, /kunde inte läsas/);
  assert.match(readHeadProtection(gh({ status: 0, stdout: 'not json' }), 'preview', REPOSITORY).reason, /oläsbart svar/);
  assert.match(readHeadProtection(gh({ status: 0, stdout: '{}' }), 'preview', REPOSITORY).reason, /oläsbart svar/);
  assert.match(readHeadProtection(() => { throw Error('never called'); }, '../x', REPOSITORY).reason, /ogiltigt/);
  // The repository comes from the trusted policy; without a valid one no gh call is made.
  for (const repo of [undefined, '', 'owner', 'a/b/c', '../x'])
    assert.match(readHeadProtection(() => assert.fail('no gh call without a repository'), 'preview', repo).reason, /repot saknas/, String(repo));
});

test('the REST file list is read as JSON lines and fails closed', () => {
  const lines = goodFiles.map(file => JSON.stringify(file)).join('\n') + '\n';
  let argv;
  assert.deepEqual(readPrFiles(args => { argv = args; return { status: 0, stdout: lines }; }, 42, REPOSITORY), goodFiles);
  assert.deepEqual(argv.slice(0, 3), ['api', `repos/${REPOSITORY}/pulls/42/files?per_page=100`, '--paginate']);
  assert.equal(readPrFiles(() => ({ status: 1, stdout: '' }), 42, REPOSITORY), null);
  assert.equal(readPrFiles(() => ({ status: 0, stdout: '{broken\n' }), 42, REPOSITORY), null);
  // The repository comes from the trusted policy; without a valid one no gh call is made.
  for (const repo of [undefined, '', 'owner', 'a/b/c', '../x'])
    assert.equal(readPrFiles(() => assert.fail('no gh call without a repository'), 42, repo), null, String(repo));
});

// remoteEnvironments: the environment branches that exist on origin (ls-remote); the policy names dev
// before the branch exists, and a missing branch has no history to keep out.
function harness({ pr = goodPr(), view = null, files = goodFiles, merge = { status: 0, stdout: '' }, fetch = { status: 0, stdout: '' },
  onMain = true, trusted = { 'inbox/people.json': people, 'tools/repository-policy.json': policy },
  securityResults = [cleanSecurity], testedMain = OLD_MAIN, mainChanged = ['tools/merge-pr.mjs'], sharedWithPreview = [], sharedWithDev = [],
  remoteEnvironments = ['preview', 'dev'], headRules = [{ type: 'deletion' }, { type: 'non_fast_forward' }],
  clean = () => ({ status: 0, stdout: JSON.stringify({ worktrees: [], branches: [] }) }) } = {}) {
  const calls = { gh: [], git: [], security: 0, securityHeads: [], sleeps: [], clean: [] }, lines = [];
  const ci = ciGh().gh;
  return {
    calls, lines,
    run: args => main({
      args, log: line => lines.push(line),
      gh: argv => {
        calls.gh.push(argv);
        if (argv[1] === 'view') return view ?? { status: 0, stdout: JSON.stringify(pr) };
        if (argv[0] === 'api' && argv[1].includes('/pulls/')) return { status: 0, stdout: files.map(file => JSON.stringify(file)).join('\n') };
        if (argv[0] === 'api' && argv[1].includes('/rules/branches/')) return { status: 0, stdout: JSON.stringify(headRules) };
        if (argv[0] === 'api') return ci(argv);
        return merge;
      },
      git: argv => {
        calls.git.push(argv);
        if (argv[0] === 'fetch') return fetch;
        if (argv[0] === 'ls-remote') return { status: 0, stdout: remoteEnvironments.filter(name => argv.includes(`refs/heads/${name}`)).map(name => `${MAIN}\trefs/heads/${name}\n`).join('') };
        if (argv[0] === 'merge-base') return { status: onMain ? 0 : 1, stdout: '' };
        if (argv[0] === 'rev-parse') return { status: 0, stdout: `${testedMain}\n` };
        if (argv[0] === 'cat-file') return { status: 0, stdout: '' };
        if (argv[0] === 'diff') return { status: 0, stdout: mainChanged.map(path => `${path}\0`).join('') };
        if (argv[0] === 'rev-list' && argv[1] === '--count') return { status: 0, stdout: '2\n' };
        // Isolation: the head's own commits are HEAD (on its first-parent line) and OTHER (off it, a merged-in
        // commit); sharedWithPreview/sharedWithDev list the environment-only commits.
        if (argv[0] === 'rev-list') return { status: 0, stdout: argv.includes('origin/preview') ? sharedWithPreview.join('\n') : argv.includes('origin/dev') ? sharedWithDev.join('\n') : argv[1] === '--first-parent' ? `${HEAD}\n` : `${HEAD}\n${OTHER}\n` };
        const path = argv[1].replace(/^origin\/main:/, '');
        return trusted[path] ? { status: 0, stdout: JSON.stringify(trusted[path]) } : { status: 128, stdout: '' };
      },
      security: head => { calls.securityHeads.push(head); return securityResults[Math.min(calls.security++, securityResults.length - 1)]; },
      sleep: ms => { calls.sleeps.push(ms); },
      clean: argv => { calls.clean.push(argv); return clean(argv); },
    }),
  };
}

test('main fetches main, then merges with gh, the exact head and no admin or auto flags', () => {
  const h = harness();
  assert.equal(h.run(['42', '--head', HEAD]), 0);
  assert.deepEqual(h.calls.git, [['fetch', '-q', 'origin', 'main'], ['show', 'origin/main:inbox/people.json'],
    ['show', 'origin/main:tools/repository-policy.json'], ['rev-parse', 'origin/main'],
    // Isolation from the environment branches: those that exist on origin are fetched explicitly, the head is local, histories compared.
    ['ls-remote', '--heads', 'origin', 'refs/heads/preview', 'refs/heads/dev'],
    ['fetch', '-q', 'origin', '+refs/heads/preview:refs/remotes/origin/preview', '+refs/heads/dev:refs/remotes/origin/dev'], ['cat-file', '-e', `${HEAD}^{commit}`],
    ['rev-list', HEAD, '^origin/main'], ['rev-list', '--first-parent', HEAD, '^origin/main'], ['rev-list', 'origin/preview', '^origin/main'], ['rev-list', 'origin/dev', '^origin/main']],
    'owner, policy and main come from freshly fetched main');
  assert.ok(h.lines.includes('ok  isolation: head delar ingen historik med origin/preview, origin/dev utöver sin egen'), h.lines.join('\n'));
  // dev is named in the policy before it exists on GitHub: only preview is fetched and compared.
  const beforeDev = harness({ remoteEnvironments: ['preview'] });
  assert.equal(beforeDev.run(['42', '--head', HEAD, '--dry-run']), 0, beforeDev.lines.join('\n'));
  assert.ok(beforeDev.lines.includes('ok  isolation: head delar ingen historik med origin/preview utöver sin egen; origin/dev finns inte ännu'), beforeDev.lines.join('\n'));
  assert.ok(beforeDev.calls.git.some(argv => argv[0] === 'fetch' && argv.includes('+refs/heads/preview:refs/remotes/origin/preview') && !argv.some(arg => arg.includes('dev'))));
  const noEnvironments = harness({ remoteEnvironments: [] });
  assert.equal(noEnvironments.run(['42', '--head', HEAD, '--dry-run']), 0, noEnvironments.lines.join('\n'));
  assert.ok(noEnvironments.lines.includes('ok  isolation: miljöbrancherna preview, dev finns inte på origin'));
  // A dev-only commit merged into the head is refused like a preview-only one.
  const devTainted = harness({ sharedWithDev: [OTHER] });
  assert.equal(devTainted.run(['42', '--head', HEAD]), 1);
  assert.ok(devTainted.lines.some(line => line.startsWith(`nej isolation: head innehåller 1 commits från origin/dev som inte ligger på branchens egen linje, t.ex. ${OTHER.slice(0, 12)};`)), devTainted.lines.join('\n'));
  assert.deepEqual(h.calls.gh[0].slice(-2), ['--json', PR_FIELDS]);
  assert.equal(h.calls.gh[1][0], 'api');
  assert.equal(h.calls.gh.length, 6, 'view, files, CI jobs, CI log, merge commit, merge');
  assert.deepEqual(h.calls.gh.at(-1), ['pr', 'merge', '42', '-R', 'Jakeminator123/scoutgaming', '--merge', '--match-head-commit', HEAD]);
  assert.ok(h.lines.includes(`ok  fresh: CI mot aktuell main ${OLD_MAIN.slice(0, 12)}`));
  assert.ok(h.lines.some(line => /^ok  review: Buggranskning: /.test(line)));
  assert.ok(h.calls.gh.flat().every(arg => !['--admin', '--auto'].includes(arg)));
  assert.equal(h.calls.security, 1);
  assert.deepEqual(h.calls.securityHeads, [HEAD], 'security-status reads the exact PR head, never the main tip');
  assert.ok(h.lines.some(line => /^ok  security: GitGuardian Security Checks success på head/.test(line)), h.lines.join('\n'));
  assert.ok(h.lines.some(line => /^ok  ci: CI SUCCESS/.test(line)));
  assert.ok(h.lines.includes(`mergad: PR #42 på ${HEAD}`), h.lines.join('\n'));
  // The repository is the trusted policy's: a moved repository changes every gh call, with no constant left behind.
  const moved = harness({ trusted: { 'inbox/people.json': people, 'tools/repository-policy.json': { ...policy, repository: 'Moved-owner/moved-repo' } },
    securityResults: [securityReport({ repository: 'Moved-owner/moved-repo' })] });
  assert.equal(moved.run(['42', '--head', HEAD]), 0, moved.lines.join('\n'));
  assert.deepEqual(moved.calls.gh[0].slice(0, 5), ['pr', 'view', '42', '-R', 'Moved-owner/moved-repo']);
  assert.deepEqual(moved.calls.gh.at(-1), ['pr', 'merge', '42', '-R', 'Moved-owner/moved-repo', '--merge', '--match-head-commit', HEAD]);
  assert.ok(moved.calls.gh.filter(argv => argv[0] === 'api').every(argv => argv.some(arg => arg.startsWith('repos/Moved-owner/moved-repo/'))));
  for (const broken of [{ ...policy, repository: undefined }, { ...policy, repository: '../x' }, { ...policy, branch: 'trunk' }]) {
    assert.throws(() => harness({ trusted: { 'inbox/people.json': people, 'tools/repository-policy.json': broken } }).run(['42', '--head', HEAD]), /saknar repository/);
  }
  // CI tested an older main that changed one of the PR's files: refused, nothing merged.
  const stale = harness({ testedMain: MAIN });
  assert.equal(stale.run(['42', '--head', HEAD]), 1);
  assert.ok(stale.lines.some(line => /^nej fresh: CI mot main ffffffffffff, 2 commits bakåt; main har sedan dess ändrat 1 av PR:ens filer/.test(line)), stale.lines.join('\n'));
  assert.equal(stale.calls.gh.filter(argv => argv[1] === 'merge').length, 0);
  const behind = harness({ testedMain: MAIN, mainChanged: ['apps/web/app/page.tsx'] });
  assert.equal(behind.run(['42', '--head', HEAD, '--dry-run']), 0);
  assert.ok(behind.lines.includes('ok  fresh: CI mot main ffffffffffff, 2 commits bakåt, ingen överlappning (1 filer ändrade på main sedan dess)'), behind.lines.join('\n'));
  const unreviewed = harness({ pr: goodPr({ body: 'Inget här' }) });
  assert.equal(unreviewed.run(['42', '--head', HEAD]), 1);
  assert.ok(unreviewed.lines.includes(`nej review: ${REVIEW_MISSING}`));
  // The head carries a commit that is on origin/preview, not on main, and off its own line: preview was merged in.
  const tainted = harness({ sharedWithPreview: [MERGE, OTHER, HEAD] });
  assert.equal(tainted.run(['42', '--head', HEAD]), 1);
  assert.ok(tainted.lines.some(line => line.startsWith(`nej isolation: head innehåller 2 commits från origin/preview som inte ligger på branchens egen linje, t.ex. ${OTHER.slice(0, 12)};`)), tainted.lines.join('\n'));
  assert.equal(tainted.calls.gh.filter(argv => argv[1] === 'merge').length, 0);
  // Preview fast-forwarded to this branch earlier: the shared commit is the branch's own line, so the PR passes.
  const forwarded = harness({ sharedWithPreview: [HEAD] });
  assert.equal(forwarded.run(['42', '--head', HEAD, '--dry-run']), 0, forwarded.lines.join('\n'));
});

test('main with --base preview fetches preview too, diffs against origin/preview and merges the same way', () => {
  const merges = h => h.calls.gh.filter(argv => argv[1] === 'merge').length;
  const h = harness({ pr: goodPr({ baseRefName: 'preview' }) });
  assert.equal(h.run(['42', '--head', HEAD, '--base', 'preview']), 0);
  assert.deepEqual(h.calls.git, [['fetch', '-q', 'origin', 'main', '+refs/heads/preview:refs/remotes/origin/preview'], ['show', 'origin/main:inbox/people.json'],
    ['show', 'origin/main:tools/repository-policy.json'], ['rev-parse', 'origin/preview']],
    'owner and policy still come from main; origin/preview is updated explicitly, even with a main-only fetch mapping');
  assert.ok(h.lines.includes('ok  base: bas preview'), h.lines.join('\n'));
  assert.ok(h.lines.includes(`ok  fresh: CI mot aktuell preview ${OLD_MAIN.slice(0, 12)}`), h.lines.join('\n'));
  assert.deepEqual(h.calls.gh.at(-1), ['pr', 'merge', '42', '-R', 'Jakeminator123/scoutgaming', '--merge', '--match-head-commit', HEAD]);
  // The policy on origin/main decides which environment branches exist: without the field, preview is refused.
  const unknown = harness({ pr: goodPr({ baseRefName: 'preview' }), trusted: { 'inbox/people.json': people, 'tools/repository-policy.json': { ...policy, environmentBranches: undefined, promotionChain: undefined } } });
  assert.equal(unknown.run(['42', '--head', HEAD, '--base', 'preview']), 1);
  assert.ok(unknown.lines.some(line => /^nej base: preview är varken main eller en miljöbranch \(inga\)/.test(line)), unknown.lines.join('\n'));
  assert.equal(merges(unknown), 0);
  // A PR into preview is not merged by the default main gate, and a main PR not by --base preview.
  const wrongGate = harness({ pr: goodPr({ baseRefName: 'preview' }) });
  assert.equal(wrongGate.run(['42', '--head', HEAD]), 1);
  assert.ok(wrongGate.lines.includes('nej base: bas preview är inte main'));
  assert.equal(merges(wrongGate), 0);
  const mainPr = harness();
  assert.equal(mainPr.run(['42', '--head', HEAD, '--base', 'preview']), 1);
  assert.ok(mainPr.lines.includes('nej base: bas main är inte preview'));
  assert.equal(merges(mainPr), 0);
  // Syncing main into preview is allowed; a stale preview (changed one of the PR's files) is refused like main.
  const sync = harness({ pr: goodPr({ baseRefName: 'preview', headRefName: 'main' }) });
  assert.equal(sync.run(['42', '--head', HEAD, '--base', 'preview', '--dry-run']), 0);
  assert.ok(sync.lines.includes('ok  branch: branch main in i miljöbranchen preview'));
  assert.equal(merges(sync), 0);
  const stale = harness({ pr: goodPr({ baseRefName: 'preview' }), testedMain: MAIN });
  assert.equal(stale.run(['42', '--head', HEAD, '--base', 'preview']), 1);
  assert.ok(stale.lines.some(line => /^nej fresh: CI mot preview ffffffffffff, 2 commits bakåt; preview har sedan dess ändrat 1 av PR:ens filer/.test(line)), stale.lines.join('\n'));
  assert.equal(merges(stale), 0);
  assert.throws(() => harness({ fetch: { status: 128, stdout: '' } }).run(['42', '--head', HEAD, '--base', 'preview']), /fetch origin main preview/);
});

test('main refuses without merging, and dry-run never merges', () => {
  const merges = h => h.calls.gh.filter(argv => argv[1] === 'merge').length;
  const refused = harness({ pr: goodPr({ headRefName: 'kevin/port' }) });
  assert.equal(refused.run(['42', '--head', HEAD]), 1);
  assert.equal(merges(refused), 0);
  assert.ok(refused.lines.some(line => /^nej branch: kevin\/port matchar kevin\*/.test(line)));
  const dry = harness();
  assert.equal(dry.run(['42', '--head', HEAD, '--dry-run']), 0);
  assert.equal(merges(dry), 0);
  assert.match(dry.lines.at(-1), /^dry-run/);
  const stale = harness({ pr: goodPr({ headRefOid: OTHER }) });
  assert.equal(stale.run(['42', '--head', HEAD]), 1);
  assert.equal(merges(stale), 0);
  const workflow = harness({ files: [{ filename: '.github/workflows/croupier.yml', status: 'modified' }], pr: goodPr({ changedFiles: 1 }) });
  assert.equal(workflow.run(['42', '--head', HEAD]), 1);
  assert.equal(merges(workflow), 0);
  const unreadable = harness({ view: { status: 1, stdout: '' } });
  assert.equal(unreadable.run(['42', '--head', HEAD]), 1);
  assert.equal(unreadable.calls.security, 0);
  const failedMerge = harness({ merge: { status: 1, stdout: '' } });
  assert.equal(failedMerge.run(['42', '--head', HEAD]), 1);
  assert.match(failedMerge.lines.at(-1), /misslyckades/);
  assert.throws(() => harness({ fetch: { status: 128, stdout: '' } }).run(['42', '--head', HEAD]), /fetch/);
  assert.throws(() => harness({ trusted: {} }).run(['42', '--head', HEAD]), /origin\/main/);
  assert.equal(harness().run(['42']), 2);
});

test('a merge into main cleans the PR\'s own work and logs each outcome', () => {
  const plan = { worktrees: [
    { display: '.worktrees/merge-guard', explicit: true, action: 'remove', reason: 'PR #42 mergad', result: 'borttagen' },
    { display: '.worktrees/merge-42-1106', explicit: true, action: 'keep', reason: 'pågående merge' },
    { display: '.worktrees/other', explicit: false, action: 'keep', reason: 'öppen PR #7' }],
  branches: [{ name: 'jakob/claude-merge-guard', action: 'delete', result: 'borttagen' }, { name: 'jakob/other', action: 'keep', reason: 'utcheckad' }] };
  const h = harness({ clean: () => ({ status: 0, stdout: JSON.stringify(plan) }) });
  assert.equal(h.run(['42', '--head', HEAD]), 0, h.lines.join('\n'));
  assert.deepEqual(h.calls.clean, [['--apply', '--json', '--merged-pr', '42', '--merged-branch', 'jakob/claude-merge-guard']]);
  assert.deepEqual(h.lines.slice(h.lines.indexOf(`mergad: PR #42 på ${HEAD}`) + 1), ['städning: .worktrees/merge-guard: borttagen',
    'städning: .worktrees/merge-42-1106: behålls, pågående merge', 'städning: branch jakob/claude-merge-guard: borttagen']);
  const none = harness();
  assert.equal(none.run(['42', '--head', HEAD]), 0);
  assert.equal(none.lines.at(-1), 'städning: PR #42 har ingen worktree här');
});

test('a failed cleanup never fails the merge', () => {
  const reports = [() => ({ status: 1, stdout: '' }), () => ({ status: 2, stdout: 'usage' }), () => ({ status: null, stdout: null, error: Error('spawn') }),
    () => { throw Error('kraschade'); }];
  for (const clean of reports) {
    const h = harness({ clean });
    assert.equal(h.run(['42', '--head', HEAD]), 0, h.lines.join('\n'));
    assert.ok(h.lines.includes(`mergad: PR #42 på ${HEAD}`));
    assert.equal(h.lines.at(-1), 'städning: kunde inte köras; kör node tools/clean-worktrees.mjs');
  }
  // Removal that failed is exit 1 from the tool and still only a logged line here.
  const locked = harness({ clean: () => ({ status: 1, stdout: JSON.stringify({ worktrees: [{ display: '.worktrees/x', explicit: true, action: 'remove', result: 'misslyckades: mappen är låst' }], branches: [] }) }) });
  assert.equal(locked.run(['42', '--head', HEAD]), 0);
  assert.equal(locked.lines.at(-1), 'städning: .worktrees/x: misslyckades: mappen är låst');
});

test('nothing is cleaned without a merge into main', () => {
  const dry = harness();
  assert.equal(dry.run(['42', '--head', HEAD, '--dry-run']), 0);
  assert.deepEqual(dry.calls.clean, []);
  const refused = harness({ pr: goodPr({ headRefName: 'kevin/port' }) });
  assert.equal(refused.run(['42', '--head', HEAD]), 1);
  assert.deepEqual(refused.calls.clean, []);
  const failed = harness({ merge: { status: 1, stdout: '' } });
  assert.equal(failed.run(['42', '--head', HEAD]), 1);
  assert.deepEqual(failed.calls.clean, []);
  // A PR into preview is not in main: its worktree is still in use.
  const preview = harness({ pr: goodPr({ baseRefName: 'preview' }) });
  assert.equal(preview.run(['42', '--head', HEAD, '--base', 'preview']), 0, preview.lines.join('\n'));
  assert.ok(preview.lines.includes(`mergad: PR #42 på ${HEAD}`));
  assert.deepEqual(preview.calls.clean, []);
});

test('an unreadable security-status is retried once after ~10 s; attention codes are never retried', () => {
  const merges = h => h.calls.gh.filter(argv => argv[1] === 'merge').length;
  const broken = { status: 1, stdout: '' };
  const recovered = harness({ securityResults: [broken, cleanSecurity] });
  assert.equal(recovered.run(['42', '--head', HEAD]), 0);
  assert.equal(recovered.calls.security, 2);
  assert.deepEqual(recovered.calls.sleeps, [SECURITY_RETRY_MS]);
  assert.ok(SECURITY_RETRY_MS >= 10000);
  assert.ok(recovered.lines.some(line => /^omförsök security: security-status kunde inte läsas/.test(line)));
  assert.ok(recovered.lines.some(line => /^ok  security: .*efter ett omförsök/.test(line)));
  assert.equal(merges(recovered), 1);
  const garbled = harness({ securityResults: [{ status: 0, stdout: 'not json' }, cleanSecurity] });
  assert.equal(garbled.run(['42', '--head', HEAD]), 0);
  assert.equal(garbled.calls.security, 2);
  const twice = harness({ securityResults: [broken, broken] });
  assert.equal(twice.run(['42', '--head', HEAD]), 1);
  assert.equal(twice.calls.security, 2);
  assert.equal(merges(twice), 0);
  assert.ok(twice.lines.some(line => /^nej security: .*efter ett omförsök/.test(line)));
  const attention = harness({ securityResults: [{ status: 0, stdout: JSON.stringify({ attention: ['gitguardian_check_requires_attention'] }) }, cleanSecurity] });
  assert.equal(attention.run(['42', '--head', HEAD]), 1);
  assert.equal(attention.calls.security, 1);
  assert.deepEqual(attention.calls.sleeps, []);
  assert.equal(merges(attention), 0);
  const clean = harness();
  assert.equal(clean.run(['42', '--head', HEAD]), 0);
  assert.deepEqual(clean.calls.sleeps, []);
  assert.ok(clean.lines.every(line => !/omförsök/.test(line)));
  // GitGuardian's run on a fresh head may still be missing or running: one retry, then the verdict stands.
  for (const early of [securityReport({ checks: [] }), securityReport({ checks: [ggRun({ status: 'in_progress', conclusion: null })] })]) {
    const settled = harness({ securityResults: [early, cleanSecurity] });
    assert.equal(settled.run(['42', '--head', HEAD]), 0, settled.lines.join('\n'));
    assert.deepEqual(settled.calls.sleeps, [SECURITY_RETRY_MS]);
    assert.deepEqual(settled.calls.securityHeads, [HEAD, HEAD]);
    const still = harness({ securityResults: [early, early] });
    assert.equal(still.run(['42', '--head', HEAD]), 1);
    assert.equal(merges(still), 0);
  }
  // A finished non-green run or a report for another head is final: no retry.
  for (const final of [securityReport({ checks: [ggRun({ conclusion: 'failure' })] }), securityReport({ commitSha: OTHER })]) {
    const refused = harness({ securityResults: [final, cleanSecurity] });
    assert.equal(refused.run(['42', '--head', HEAD]), 1);
    assert.deepEqual(refused.calls.sleeps, []);
  }
});

test('readIsolation on a real repository: preview history never reaches main through a PR head', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'croupier-isolation-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const remote = join(temp, 'origin.git'), work = join(temp, 'work');
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' };
  for (const name of Object.keys(env)) if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES)$/.test(name)) delete env[name];
  const run = (cwd, args) => {
    const result = spawnSync('git', args, { cwd, env, encoding: 'utf8', timeout: 10000, windowsHide: true });
    assert.ifError(result.error);
    if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr.trim()}`);
    return result.stdout.trim();
  };
  run(temp, ['init', '-q', '--bare', '--initial-branch=main', remote]);
  run(temp, ['init', '-q', '--initial-branch=main', work]);
  const git = (...args) => run(work, ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args]);
  const commit = message => { git('commit', '-q', '--allow-empty', '-m', message); return git('rev-parse', 'HEAD'); };
  git('remote', 'add', 'origin', remote);
  git('config', 'remote.origin.fetch', '+refs/heads/main:refs/remotes/origin/main');
  commit('base');
  git('push', '-q', 'origin', 'main', 'main:preview');
  git('fetch', '-q', 'origin');
  // Two fresh clones' worth of checks run against the one working copy; git() is the injected runner.
  const injected = argv => spawnSync('git', argv, { cwd: work, env, encoding: 'utf8', windowsHide: true });
  const isolation = head => readIsolation(injected, { head, environments: ['preview'] });
  // A clean feature branch: nothing shared with preview.
  git('switch', '-q', '-c', 'jakob/x');
  const x1 = commit('x1');
  assert.equal(isolation(x1).ok, true);
  // Fast-forwarded to preview and continued: the shared commits are the branch's own line.
  git('push', '-q', 'origin', 'jakob/x:preview');
  const x2 = commit('x2');
  assert.equal(isolation(x1).ok, true, 'head equals preview');
  assert.deepEqual(isolation(x2), { ok: true, reason: 'head delar ingen historik med origin/preview utöver sin egen' });
  // A merge of origin/main into the branch is main's history, not preview's.
  git('switch', '-q', 'main');
  const m1 = commit('m1');
  git('push', '-q', 'origin', 'main');
  git('switch', '-q', 'jakob/x');
  git('merge', '-q', '--no-ff', '-m', 'merge main', m1);
  assert.equal(isolation(git('rev-parse', 'HEAD')).ok, true, 'merged origin/main');
  // Another branch that merges origin/preview (which is jakob/x at x1) carries x1 off its own line.
  git('switch', '-q', '-c', 'jakob/y', m1);
  commit('y1');
  git('merge', '-q', '--no-ff', '-m', 'merge preview', 'origin/preview');
  const tainted = isolation(git('rev-parse', 'HEAD'));
  assert.equal(tainted.ok, false);
  assert.match(tainted.reason, new RegExp(`^head innehåller 1 commits från origin/preview som inte ligger på branchens egen linje, t\\.ex\\. ${x1.slice(0, 12)}; origin/preview mergas aldrig in i en branch mot main, öppna i stället en PR mot preview och låt preview promoveras$`));
  // A PR merged into preview (what GitHub does), then a branch cut from preview: the merged PR's commit is off its line.
  git('switch', '-q', '-c', 'preview', 'origin/preview');
  git('switch', '-q', '-c', 'jakob/z', m1);
  const z1 = commit('z1');
  git('switch', '-q', 'preview');
  git('merge', '-q', '--no-ff', '-m', 'Merge pull request #1 from jakob/z', z1);
  git('push', '-q', 'origin', 'preview');
  assert.equal(isolation(z1).ok, true, 'the PR branch itself stays clean after its merge into preview');
  git('switch', '-q', '-c', 'jakob/w', 'preview');
  const w1 = commit('w1');
  const cut = isolation(w1);
  assert.equal(cut.ok, false);
  assert.match(cut.reason, new RegExp(`t\\.ex\\. ${z1.slice(0, 12)};`));
  // Syncing main into preview (a merge commit on preview) does not taint a branch cut from main afterwards.
  git('switch', '-q', 'preview');
  git('merge', '-q', '--no-ff', '-m', 'Merge pull request #2 from main', 'main');
  git('push', '-q', 'origin', 'preview');
  git('switch', '-q', '-c', 'jakob/v', 'main');
  assert.equal(isolation(commit('v1')).ok, true);
  // A head that is not local is fetched from origin by SHA; one that does not exist fails closed.
  const other = join(temp, 'other');
  run(temp, ['clone', '-q', remote, other]);
  run(other, ['switch', '-q', '-c', 'jakob/u']);
  run(other, ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'u1']);
  const u1 = run(other, ['rev-parse', 'HEAD']);
  run(other, ['push', '-q', 'origin', 'jakob/u']);
  assert.equal(isolation(u1).ok, true, 'fetched by SHA');
  assert.match(isolation('0'.repeat(39) + '1').reason, /finns inte lokalt och kunde inte hämtas/);
  // The fetch of the environment branch always runs with an explicit refspec, so origin/preview is current.
  assert.equal(run(work, ['rev-parse', 'origin/preview']), run(temp, ['-C', remote, 'rev-parse', 'preview']));
  assert.match(readIsolation(() => ({ status: 128, stdout: '' }), { head: HEAD, environments: ['preview'] }).reason, /origin\/preview kunde inte listas/);
  assert.match(readIsolation(argv => argv[0] === 'ls-remote' ? { status: 0, stdout: `${HEAD}\trefs/heads/preview\n` } : { status: 128, stdout: '' }, { head: HEAD, environments: ['preview'] }).reason, /origin\/preview kunde inte hämtas/);
  // An environment branch named in the policy but absent on origin is reported, not fetched.
  assert.deepEqual(readIsolation(injected, { head: git('rev-parse', 'HEAD'), environments: ['nowhere'] }), { ok: true, reason: 'miljöbrancherna nowhere finns inte på origin' });
  assert.match(readIsolation(injected, { head: git('rev-parse', 'HEAD'), environments: ['preview', 'nowhere'] }).reason, /utöver sin egen; origin\/nowhere finns inte ännu$/);
  assert.deepEqual(readIsolation(() => ({ status: 128, stdout: '' }), { head: HEAD, environments: [] }), { ok: true, reason: 'inga miljöbrancher i policyn' });
});

test('the Foreign branch guard check refuses other people\'s branches and other authors into main and preview', () => {
  const guard = (overrides = {}) => foreignBranchGuard({ head: 'jakob/claude-x', author: 'Jakeminator123', base: 'main', policy, people, ...overrides });
  for (const base of ['main', 'preview']) {
    assert.equal(guard({ base }).ok, true, base);
    assert.equal(guard({ base, head: 'main' }).ok, true, 'main into preview is not foreign');
    for (const head of ['kevin', 'kevin/x', 'kevin-staging', 'kevin-merge-admin', 'Kevin-x', 'codex/kevin-fix', 'john', 'john/x', 'codex/john-x',
      'emil', 'emil/x', 'codex/emil-y', 'roulette-on-kevin-staging', '']) {
      const verdict = guard({ base, head });
      assert.equal(verdict.ok, false, `${base} ${head}`);
      assert.match(verdict.reasons.join('\n'), head ? /någon annans branch/ : /okänd/, head);
    }
    for (const author of ['invoicesolv', 'Johncleochile', 'EmaCodeHero', 'dependabot[bot]', '', undefined]) {
      const verdict = guard({ base, author });
      assert.equal(verdict.ok, false, `${base} ${author}`);
      assert.match(verdict.reasons.join('\n'), /inte Jakeminator123/, String(author));
    }
  }
  assert.equal(guard({ people: { ...people, jakob: {} } }).ok, false, 'no trusted owner, no pass');
  assert.equal(guard({ base: 'kevin', head: 'kevin', author: 'invoicesolv' }).ok, true, 'other bases are not guarded');
  // dev is guarded like preview; off, environment heads are judged by merge-pr.mjs, not here.
  assert.equal(guard({ base: 'dev' }).ok, true);
  assert.equal(guard({ base: 'dev', head: 'kevin/x' }).ok, false);
  assert.equal(guard({ base: 'main', head: 'preview' }).ok, true, 'chain off: the guard adds no order rule');
  // On: the chain order is enforced on GitHub's side too, so the merge button cannot skip a step.
  const on = { ...policy, promotionChain: { enabled: true, order: ['dev', 'preview', 'main'] } };
  for (const [base, head] of [['main', 'preview'], ['preview', 'dev'], ['preview', 'main'], ['dev', 'main'], ['dev', 'preview'], ['main', 'jakob/claude-x'], ['dev', 'jakob/claude-x']]) {
    assert.equal(guard({ base, head, policy: on }).ok, true, `${head} → ${base}`);
  }
  for (const [base, head] of [['main', 'dev'], ['main', 'main'], ['preview', 'preview'], ['dev', 'dev']]) {
    const verdict = guard({ base, head, policy: on });
    assert.equal(verdict.ok, false, `${head} → ${base}`);
    assert.match(verdict.reasons.join('\n'), /inte ett giltigt steg i kedjan dev → preview → main/, `${head} → ${base}`);
  }
  assert.match(guard({ base: 'main', head: 'dev', policy: on }).reasons.join('\n'), /tillåtna miljöheads: preview$/);
  assert.equal(guard({ base: 'main', head: 'kevin', policy: on }).ok, false, 'foreign branches stay refused');
});

test('multi-parent preview promotions require remote provenance, including repeated promotions', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'croupier-promotion-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const remote = join(temp, 'origin.git'), work = join(temp, 'work');
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' };
  for (const name of Object.keys(env)) if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES)$/.test(name)) delete env[name];
  const run = (cwd, args) => {
    const result = spawnSync('git', args, { cwd, env, encoding: 'utf8', timeout: 10000, windowsHide: true });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  run(temp, ['init', '-q', '--bare', '--initial-branch=main', remote]);
  run(temp, ['init', '-q', '--initial-branch=main', work]);
  const git = (...args) => run(work, ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args]);
  const commit = message => { git('commit', '-q', '--allow-empty', '-m', message); return git('rev-parse', 'HEAD'); };
  const injected = argv => spawnSync('git', argv, { cwd: work, env, encoding: 'utf8', windowsHide: true });
  const anchor = commit('main anchor'), branch = 'jakob/integration', actor = 'Jakeminator123';
  git('remote', 'add', 'origin', remote);
  git('push', '-q', 'origin', 'main', 'main:preview');
  git('fetch', '-q', 'origin');
  git('switch', '-q', '-c', branch);
  commit('integration first parent');
  git('switch', '-q', '-c', 'jakob/component');
  commit('component side parent');
  git('switch', '-q', branch);
  git('merge', '-q', '--no-ff', '-m', 'integrate component', 'jakob/component');
  const first = git('rev-parse', 'HEAD');
  git('push', '-q', 'origin', branch, `${branch}:preview`);
  const start = Date.now() - 120000;
  const event = (id, ref, before, after, seconds, activity_type = 'push') => ({ id, ref: `refs/heads/${ref}`, before, after,
    timestamp: new Date(start + seconds * 1000).toISOString(), activity_type, actor: { login: actor } });
  let source = [event(1, branch, '0'.repeat(40), first, 10, 'branch_creation')];
  let promoted = [event(2, 'preview', anchor, first, 20)];
  const check = (head, { feature = branch, sourceRows = source, previewRows = promoted, runner = injected, unavailable = false } = {}) => readIsolation(runner, {
    head, environments: ['preview'], promotion: { repo: REPOSITORY, branch: feature, actor, gh: argv => {
      assert.equal(argv[0], 'api');
      assert.ok(argv[1].startsWith('repos/Jakeminator123/scoutgaming/activity?'));
      const query = new URLSearchParams(argv[1].split('?')[1]);
      assert.equal(query.get('direction'), 'desc');
      assert.equal(query.get('per_page'), '100');
      assert.equal(query.get('time_period'), 'week');
      assert.equal(query.has('activity_type'), false, 'force pushes must remain visible');
      const ref = query.get('ref');
      assert.ok(ref === 'refs/heads/preview' || ref === `refs/heads/${feature}`);
      return unavailable ? { status: 1, stdout: '' } : { status: 0, stdout: JSON.stringify(ref === 'refs/heads/preview' ? previewRows : sourceRows) };
    } },
  });
  assert.equal(readIsolation(injected, { head: first, environments: ['preview'] }).ok, false, 'equal multi-parent tips alone prove nothing');
  assert.equal(check(first).ok, true, 'the feature existed remotely before its first promotion');
  const changed = (rows, patch) => [{ ...rows[0], ...patch }, ...rows.slice(1)];
  for (const [name, options] of [
    ['unavailable API', { unavailable: true }],
    ['empty source history', { sourceRows: [] }],
    ['empty preview history', { previewRows: [] }],
    ['wrong feature ref with the same SHA', { sourceRows: changed(source, { ref: 'refs/heads/jakob/other' }) }],
    ['wrong preview ref', { previewRows: changed(promoted, { ref: 'refs/heads/main' }) }],
    ['wrong actor', { previewRows: changed(promoted, { actor: { login: 'someone-else' } }) }],
    ['wrong source actor', { sourceRows: changed(source, { actor: { login: 'someone-else' } }) }],
    ['source created after promotion', { sourceRows: changed(source, { timestamp: new Date(start + 21000).toISOString() }) }],
    ['source ordering unknown within the same second', { sourceRows: changed(source, { timestamp: promoted[0].timestamp }) }],
    ['stale activity', { previewRows: changed(promoted, { timestamp: new Date(start - 8 * 86400000).toISOString() }) }],
    ['force push hidden by equal SHAs', { previewRows: changed(promoted, { activity_type: 'force_push' }) }],
    ['wrong current preview tip', { previewRows: changed(promoted, { after: anchor }) }],
    ['non-fast-forward before', { previewRows: changed(promoted, { before: 'f'.repeat(40) }) }],
    ['oversized response', { previewRows: Array(101).fill(promoted[0]) }],
  ]) await t.test(name, () => assert.equal(check(first, options).ok, false));
  for (const ref of ['preview', branch, 'main']) await t.test(`${ref} moves between graph and remote evidence`, () => {
    const runner = argv => {
      const result = injected(argv);
      return argv[0] === 'ls-remote' ? { ...result, stdout: result.stdout.replace(new RegExp(`[a-f0-9]{40}\\trefs/heads/${ref}`), `${'f'.repeat(40)}\trefs/heads/${ref}`) } : result;
    };
    assert.equal(check(first, { runner }).ok, false);
  });
  git('switch', '-q', '-c', 'jakob/second-component');
  commit('second side parent');
  git('switch', '-q', branch);
  git('merge', '-q', '--no-ff', '-m', 'integrate second component', 'jakob/second-component');
  const second = git('rev-parse', 'HEAD');
  git('push', '-q', 'origin', branch, `${branch}:preview`);
  source.unshift(event(3, branch, first, second, 30));
  promoted.unshift(event(4, 'preview', first, second, 40));
  assert.match(check(second).reason, /2 feature→preview-promotioner styrkta/);
  assert.equal(check(second, { previewRows: promoted.slice(0, 1) }).ok, false, 'truncated page without main anchor refuses');
  assert.equal(check(second, { sourceRows: source.slice(0, 1) }).ok, false, 'truncated source history refuses');
  assert.equal(check(second, { sourceRows: changed(source, { before: anchor }) }).ok, false, 'broken source chain refuses');
  assert.equal(check(second, { previewRows: [promoted[0], { ...promoted[1], activity_type: 'force_push' }] }).ok, false, 'an earlier force push is not skipped');
  // A branch created from preview after promotion has the same first-parent line but no prior
  // source-ref witness. Replaying the original feature's evidence under the new name also fails.
  git('switch', '-q', '-c', 'jakob/cut', second);
  const cut = commit('branch cut from preview');
  git('push', '-q', 'origin', 'jakob/cut');
  assert.equal(check(cut, { feature: 'jakob/cut', sourceRows: [event(5, 'jakob/cut', '0'.repeat(40), cut, 50, 'branch_creation')] }).ok, false);
  assert.equal(check(cut, { feature: 'jakob/cut' }).ok, false, 'another feature ref cannot lend its provenance');
  // A real preview import with its own legitimate side merge still refuses, even if someone has
  // subsequently fast-forwarded preview to that tainted head. Equality must not launder the import.
  git('switch', '-q', '-c', 'jakob/importer', anchor);
  commit('importer first parent');
  git('switch', '-q', '-c', 'jakob/importer-component');
  commit('importer component');
  git('switch', '-q', 'jakob/importer');
  git('merge', '-q', '--no-ff', '-m', 'own legitimate component', 'jakob/importer-component');
  git('merge', '-q', '--no-ff', '-m', 'import preview', second);
  const imported = git('rev-parse', 'HEAD');
  git('push', '-q', 'origin', 'jakob/importer', 'jakob/importer:preview');
  const tainted = check(imported, { feature: 'jakob/importer',
    sourceRows: [event(6, 'jakob/importer', '0'.repeat(40), imported, 60, 'branch_creation')],
    previewRows: [event(7, 'preview', second, imported, 70), ...promoted] });
  assert.equal(tainted.ok, false);
});

test('the Foreign branch guard workflow runs from main on pull_request_target and is named for the ruleset', () => {
  const yaml = readFileSync(new URL('../../.github/workflows/foreign-branch-guard.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  assert.match(yaml, /^name: Foreign branch guard$/m);
  assert.match(yaml, /^ {4}name: Foreign branch guard$/m, 'the job name is the required check');
  assert.match(yaml, /^ {2}pull_request_target:\n {4}branches: \[main, preview\]$/m);
  assert.doesNotMatch(yaml, /types: \[.*edited/, 'title/body edits must not re-run the required check');
  assert.match(yaml, /^ {10}ref: main$/m, 'the policy is read from main, never from the pull request');
  assert.doesNotMatch(yaml, /head\.sha|\$\{\{ *secrets\.|^ +pull_request:/m, 'no pull request code, no secrets');
  assert.match(yaml, /HEAD_REF: \$\{\{ github\.event\.pull_request\.head\.ref \}\}/);
  assert.match(yaml, /run: node tools\/foreign-branch-guard\.mjs$/m);
});
