import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { ciScope, ciSelection, ciOutputs, documentationOnly, parseDiff, migrationReadinessRequired, movingWorkerRequired,
  gatewayContainerRequired, openClawDeployOnly, adminStylesOnly, scopeOf, regressionLegs, draftPullRequest,
  scheduleGate, substantialProductChanges, insubstantialNightlyPath, WEEKLY_CRON, SCHEDULE_WINDOW_SECONDS,
  REGRESSION_LEGS, SCOPE_LEGS,
  BROWSER_MODES, BROWSER_CLIENT_PREFIXES, BROWSER_CLIENT_FILES, browserAcceptanceRequired } from '../../tools/ci-changes.mjs';

const change = (path, extra = {}) => ({ path, before: '100644', after: '100644', status: 'M', ...extra });
// Nightly/manual selection: the complete product, never a draft; Chrome is required.
const complete = Object.freeze({ scope: 'full', migration: true, moving: true, gateway: true, draft: false, browser: 'required', heavy: true });
// Push preview: cheap integration; main already ran the regression.
const integration = Object.freeze({ scope: 'integration', migration: true, moving: false, gateway: true, draft: false, browser: 'none', heavy: false });
const cheapFull = Object.freeze({ scope: 'full', migration: false, moving: false, gateway: false, draft: false, browser: 'none', heavy: false });
const cheapUncertain = Object.freeze({ ...cheapFull, migration: true });
const DEPLOY_LEGS = ['studio-admin-contracts', 'access-presentation'];
const ADMIN_STYLE_PATHS = ['base.css', 'globals.css', 'admin.css'].map(name => `apps/admin/components/admin/tool-css/${name}`);

test('only edits to the three existing Admin stylesheets select UI/build legs and retain required browser coverage', () => {
  const expected = ['studio-admin-contracts', 'access-presentation'];
  for (const changes of [ADMIN_STYLE_PATHS.map(path => change(path)), ...ADMIN_STYLE_PATHS.map(path => [change(path)])]) {
    assert.equal(adminStylesOnly(changes), true);
    assert.equal(scopeOf(changes), 'admin-styles');
    const legs = regressionLegs(scopeOf(changes));
    assert.deepEqual(legs.map(({ leg }) => leg), expected);
    assert.deepEqual(legs.flatMap(({ suites }) => suites.split(' ')), ['studio', 'admin', 'contracts', 'access', 'presentation']);
    assert.equal(legs.filter(({ build }) => build).length, 1, 'the existing Studio build and artifact check remain');
    assert.equal(browserAcceptanceRequired(changes), true);
    assert.equal(migrationReadinessRequired(changes), false, 'unchanged: CSS does not read the live ledger');
    assert.equal(gatewayContainerRequired(changes), false);
    assert.equal(movingWorkerRequired(changes), false);
  }
  const css = change(ADMIN_STYLE_PATHS[0]);
  for (const path of ['unknown', 'docs/guide.md', 'test/presentation/theme/ui-tokens.mjs', 'tools/system-map.py', 'tools/ci-changes.mjs',
    'apps/admin/components/admin/tool-css/new.css', 'apps/admin/client/lobby/app/globals.css', 'apps/admin/client/runtime/preview.css',
    'packages/ui/tokens.css', 'apps/admin/components/admin/tool-css/page.tsx', 'apps/admin/client/build.mjs',
    'apps/admin/client/package.json', 'apps/admin/client/package-lock.json', 'apps/admin/client/.env.local',
    'apps/admin/components/admin/tool-css/schema.sql', 'apps/admin/components/admin/tool-css/config.json', '.github/workflows/croupier.yml',
    'apps/admin/lib/auth.mjs', 'services/game/games/blackjack/round.mjs', 'services/game/wallet.mjs']) {
    assert.equal(adminStylesOnly([change(path)]), false, path);
    assert.equal(scopeOf([css, change(path)]), 'full', `mixed changes: ${path}`);
    assert.deepEqual(regressionLegs(scopeOf([css, change(path)])), [...REGRESSION_LEGS]);
  }
  for (const extra of [{ status: 'A', before: '000000' }, { status: 'D', after: '000000' }, { status: 'R' },
    { status: 'T' }, { before: '120000' }, { after: '120000' }, { before: '100755' }, { after: '100755' },
    { before: '000000' }, { path: 'apps/admin/components/admin/tool-css/../tool-css/base.css' }, { path: ADMIN_STYLE_PATHS[0].replaceAll('/', '\\') }]) {
    assert.equal(scopeOf([change(ADMIN_STYLE_PATHS[0], extra)]), 'full', JSON.stringify(extra));
  }
  assert.equal(scopeOf([change(ADMIN_STYLE_PATHS[0], { status: 'D', after: '000000' }),
    change(ADMIN_STYLE_PATHS[1], { status: 'A', before: '000000' })]), 'full', '--no-renames deletion/addition cannot qualify');
  assert.equal(adminStylesOnly([]), false);
  assert.equal(scopeOf([]), 'full');
});

test('scope matrix: documentation, integration, openclaw-deploy and full select legs; shared paths and uncertain input stay full', () => {
  assert.deepEqual(SCOPE_LEGS.full, REGRESSION_LEGS.map(({ leg }) => leg));
  assert.deepEqual(SCOPE_LEGS.documentation, []);
  assert.deepEqual(SCOPE_LEGS.integration, [], 'push main/preview run no regression leg');
  assert.deepEqual(BROWSER_MODES, ['required', 'advisory', 'none']);
  // deploy/ is read by the access, presentation and contracts suites; their legs also carry studio.
  assert.deepEqual(SCOPE_LEGS['openclaw-deploy'], DEPLOY_LEGS);
  for (const leg of DEPLOY_LEGS) assert.ok(regressionLegs('openclaw-deploy').some(item => item.leg === leg), leg);
  assert.ok(regressionLegs('openclaw-deploy').find(({ leg }) => leg === DEPLOY_LEGS[0]).suites.split(' ').includes('contracts'));
  assert.ok(REGRESSION_LEGS.find(({ leg }) => leg === DEPLOY_LEGS[1]).suites.split(' ').includes('access'));
  // The engine-signals test (presentation suite) reads deploy/runtime-bundle, so the deploy scope must run it.
  assert.ok(REGRESSION_LEGS.find(({ leg }) => leg === DEPLOY_LEGS[1]).suites.split(' ').includes('presentation'));
  for (const path of ['services/openclaw/lab/deploy/Dockerfile.gateway', 'services/openclaw/lab/deploy/gateway-config.mjs',
    'services/openclaw/lab/deploy/runtime-bundle/roles/croupier-speech.md', 'services/openclaw/lab/deploy/container/gateway-container.test.mjs']) {
    for (const extra of [{}, {status:'A', before:'000000'}, {status:'D', after:'000000'}]) {
      assert.equal(openClawDeployOnly([change(path, extra)]), true, path);
      assert.equal(scopeOf([change(path, extra)]), 'openclaw-deploy', path);
      assert.equal(gatewayContainerRequired([change(path, extra)]), true, path);
    }
  }
  assert.deepEqual(regressionLegs('openclaw-deploy').map(({ leg }) => leg), DEPLOY_LEGS);
  assert.deepEqual(regressionLegs('full'), [...REGRESSION_LEGS]);
  assert.deepEqual(regressionLegs('documentation'), []);
  assert.deepEqual(regressionLegs('integration'), []);
  assert.deepEqual(regressionLegs('unknown'), [...REGRESSION_LEGS], 'an unknown scope runs everything');
  // lab/src is copied into Postgres fixtures and imported by Studio tests; shared roots and plumbing run everything.
  for (const path of ['services/openclaw/lab/src/server.mjs', 'services/openclaw/lab/package.json', 'services/openclaw/README.md',
    'packages/director/openclaw.mjs', 'test/fixtures/copy-openclaw-runtime.mjs', '.githooks/pre-commit-full', 'tools/ci-changes.mjs',
    'services/openclaw/lab/deploy/../src/server.mjs', 'services/openclaw/lab/deploy\\x.mjs']) {
    assert.equal(openClawDeployOnly([change('services/openclaw/lab/deploy/start-gateway.mjs'), change(path)]), false, path);
    assert.equal(scopeOf([change('services/openclaw/lab/deploy/start-gateway.mjs'), change(path)]), 'full', path);
  }
  for (const extra of [{after:'120000'}, {before:'120000'}, {after:'100755'}, {status:'T'}]) {
    assert.equal(openClawDeployOnly([change('services/openclaw/lab/deploy/start-gateway.mjs', extra)]), false);
  }
  assert.equal(openClawDeployOnly([]), false);
  assert.equal(scopeOf([change('docs/guide.md')]), 'documentation');
  assert.equal(scopeOf([change('docs/guide.md'), change('services/openclaw/lab/deploy/start-gateway.mjs')]), 'full', 'mixed prose and deploy stays full');
});

test('the Gateway container builds only when its image inputs, the hook registry or CI plumbing change', () => {
  for (const path of ['services/openclaw/lab/deploy/runtime-bundle/knowledge/croupier-model.md', 'services/openclaw/lab/Dockerfile.dockerignore',
    'services/openclaw/lab/package.json', '.github/workflows/croupier.yml', '.github/actions/setup-ffmpeg/action.yml', '.githooks/pre-commit-full',
    'tools/regression-group.mjs', '../unknown', 'docs\\guide.md']) {
    for (const extra of [{}, {status:'D', after:'000000'}]) assert.equal(gatewayContainerRequired([change('README.md'), change(path, extra)]), true, path);
  }
  for (const path of ['services/openclaw/lab/src/server.mjs', 'services/openclaw/lab/test/server.test.mjs', 'services/game/server.mjs',
    'packages/director/openclaw.mjs', 'apps/admin/app/page.tsx', 'docs/NEXT-AGENT.md', 'tools/ci-changes.mjs', 'test/delivery/backup-render-state.mjs']) {
    assert.equal(gatewayContainerRequired([change(path)]), false, path);
  }
  assert.equal(gatewayContainerRequired([]), true);
});

test('nightly skips docs, fixtures and config; product source stays substantial', () => {
  const skip = ['README.md', 'docs/guide.md', 'inbox/people.json', 'test/rooms/fixtures/layout.json',
    'apps/admin/test/fixtures/schema.sql', 'tools/kretslopp-policy.json', '.github/workflows/croupier.yml',
    'docs/environment-variables.json'];
  const keep = ['apps/admin/app/page.tsx', 'services/game/server.mjs', 'packages/presentation/runtime.mjs',
    'ops/neon-game/012-example.sql', 'apps/admin/package.json', 'test/delivery/ci-changes.mjs',
    'tools/ci-changes.mjs', '.githooks/pre-commit'];
  for (const path of skip) assert.equal(insubstantialNightlyPath(path), true, path);
  for (const path of keep) assert.equal(insubstantialNightlyPath(path), false, path);
  assert.equal(substantialProductChanges(skip.map(path => change(path))), false);
  assert.equal(substantialProductChanges([change('README.md'), change('services/game/server.mjs')]), true);
  assert.equal(substantialProductChanges(null), true, 'unreadable diffs fail closed');
  assert.equal(insubstantialNightlyPath('../escape.md'), false);
});

test('schedule gate: weekly run needs 7-day substantial commits; unreadability fails closed', () => {
  const root = mkdtempSync(join(tmpdir(), 'croupier-ci-schedule-'));
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null' };
  for (const key of Object.keys(env)) if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES)$/.test(key)) delete env[key];
  const git = (...args) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const put = (path, text) => { mkdirSync(join(root, ...path.split('/').slice(0, -1)), { recursive: true }); writeFileSync(join(root, path), text); };
  const commit = (message, date) => {
    git('add', '.');
    execFileSync('git', ['commit', '-qm', message], {
      cwd: root, env: { ...env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  };
  try {
    git('init', '-q', '-b', 'main'); git('config', 'user.name', 'CI fixture'); git('config', 'user.email', 'ci@example.invalid');
    git('config', 'core.hooksPath', join(root, 'no-hooks'));
    const now = Date.parse('2026-11-18T12:00:00Z');
    const hoursAgo = hours => new Date(now - hours * 3600 * 1000).toISOString();
    put('app.mjs', 'export const version=1;\n'); put('README.md', 'base\n');
    commit('base', hoursAgo(10 * 24));
    const eventPath = join(root, '.git', 'schedule.json');
    const scheduleEnv = cron => ({ GITHUB_EVENT_NAME: 'schedule', GITHUB_EVENT_PATH: eventPath, GITHUB_REF: 'refs/heads/main' });
    writeFileSync(eventPath, JSON.stringify({ schedule: WEEKLY_CRON }));
    assert.equal(scheduleGate({ cwd: root, env: scheduleEnv(), now }).run, false, 'stale HEAD skips the weekly run');
    put('README.md', 'docs only\n');
    commit('docs', hoursAgo(2));
    assert.equal(scheduleGate({ cwd: root, env: scheduleEnv(), now }).run, false, 'docs-only 7-day window skips');
    put('app.mjs', 'export const version=2;\n');
    commit('product mid-week', hoursAgo(5 * 24));
    assert.equal(scheduleGate({ cwd: root, env: scheduleEnv(), now }).run, true, 'product commits earlier in the week still run');
    assert.equal(scheduleGate({ cwd: root, env: { GITHUB_EVENT_NAME: 'schedule' }, now }).run, true, 'unreadable payload fails closed');
    assert.equal(SCHEDULE_WINDOW_SECONDS, 7 * 86400);
    assert.equal(WEEKLY_CRON, '0 2 * * 0');
    git('reset', '--hard', git('rev-list', '--max-parents=0', 'HEAD'));
    put('app.mjs', 'export const version=9;\n');
    commit('product last week', hoursAgo(8 * 24));
    assert.equal(scheduleGate({ cwd: root, env: scheduleEnv(), now }).run, false, 'product commits older than a week skip');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('draft detection reads only the pull_request payload and treats anything unreadable as ready', () => {
  const root = mkdtempSync(join(tmpdir(), 'croupier-ci-draft-'));
  try {
    const eventPath = join(root, 'event.json');
    const env = (payload, extra = {}) => { writeFileSync(eventPath, payload); return { GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: eventPath, ...extra }; };
    assert.equal(draftPullRequest({ env: env(JSON.stringify({ pull_request: { draft: true } })) }), true);
    assert.equal(draftPullRequest({ env: env(JSON.stringify({ pull_request: { draft: false } })) }), false);
    for (const payload of ['not JSON', '{}', JSON.stringify({ pull_request: { draft: 'true' } }), JSON.stringify({ pull_request: {} })]) {
      assert.equal(draftPullRequest({ env: env(payload) }), false, payload);
    }
    assert.equal(draftPullRequest({ env: env(JSON.stringify({ pull_request: { draft: true } }), { GITHUB_EVENT_NAME: 'push' }) }), false, 'push payloads are not drafts');
    assert.equal(draftPullRequest({ env: { GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: join(root, 'absent') } }), false);
    assert.equal(draftPullRequest({ env: { GITHUB_EVENT_NAME: 'pull_request' } }), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('workflow outputs carry the leg list and a fromJSON matrix for every scope', () => {
  const outputs = ciOutputs({ ...complete });
  assert.deepEqual(Object.keys(outputs), ['scope', 'migration', 'moving', 'gateway', 'draft', 'heavy', 'browser', 'legs', 'matrix']);
  assert.deepEqual(JSON.parse(outputs.legs), SCOPE_LEGS.full);
  assert.deepEqual(JSON.parse(outputs.matrix), { include: [...REGRESSION_LEGS] });
  assert.equal(outputs.browser, 'required');
  for (const value of Object.values(outputs)) assert.doesNotMatch(value, /\n/, 'GITHUB_OUTPUT lines are single-line');
  const deploy = ciOutputs({ scope: 'openclaw-deploy', migration: true, moving: false, gateway: true, draft: false, browser: 'none' });
  assert.deepEqual(JSON.parse(deploy.legs), DEPLOY_LEGS);
  assert.deepEqual(JSON.parse(deploy.matrix).include.map(({ leg }) => leg), DEPLOY_LEGS);
  assert.deepEqual(deploy, { ...deploy, migration: 'true', moving: 'false', gateway: 'true', draft: 'false', heavy: 'true', browser: 'none' });
  const docs = ciOutputs({ scope: 'documentation', migration: false, moving: false, gateway: false, draft: true, browser: 'none' });
  assert.equal(docs.legs, '[]');
  assert.equal(docs.draft, 'true');
  const main = ciOutputs({ ...integration, gateway: false });
  assert.deepEqual(main, { scope: 'integration', migration: 'true', moving: 'false', gateway: 'false', draft: 'false', heavy: 'false', browser: 'none', legs: '[]', matrix: '{"include":[]}' });
  const yaml = readFileSync(new URL('../../.github/workflows/croupier.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const changes = yaml.split('  changes:\n')[1]?.split('  documentation:\n')[0];
  for (const key of Object.keys(outputs).filter(key => key !== 'draft')) assert.ok(changes.includes(`      ${key}: $` + `{{ steps.scope.outputs.${key} }}`), `changes exports ${key}`);
  // A step that fails before classification (the size check) must not turn a draft's
  // gate into the required CI: the draft state is read first, with the same function.
  const draftOutput = 'steps.scope.outputs.draft || steps.draft.outputs.draft';
  assert.ok(changes.includes(`      draft: $` + `{{ ${draftOutput} }}`), 'changes exports draft with an early fallback');
  const steps = changes.split('\n      - ').slice(1);
  const early = steps.findIndex(step => /^\s*id: draft$/m.test(step));
  assert.ok(early >= 0 && /import \{draftPullRequest\} from '\.\/tools\/ci-changes\.mjs'/.test(steps[early]), 'the early step uses draftPullRequest');
  assert.ok(steps.slice(0, early).every(step => step.startsWith('uses: actions/checkout@')), 'only the checkout precedes the draft state');
  // Run the step's own script with a draft and a ready payload.
  const script = /^\s*run: node --input-type=module -e "(.+)"$/m.exec(steps[early])?.[1];
  assert.ok(script, 'the draft step is one inline node script');
  const scratch = mkdtempSync(join(tmpdir(), 'croupier-ci-draft-step-'));
  try {
    for (const draft of [true, false]) {
      const event = join(scratch, 'event.json'), output = join(scratch, `output-${draft}`);
      writeFileSync(event, JSON.stringify({ pull_request: { draft } })); writeFileSync(output, '');
      execFileSync(process.execPath, ['--input-type=module', '-e', script], { cwd: fileURLToPath(new URL('../../', import.meta.url)),
        env: { ...process.env, GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: event, GITHUB_OUTPUT: output }, stdio: 'pipe' });
      assert.equal(readFileSync(output, 'utf8'), `draft=${draft}\n`);
    }
  } finally { rmSync(scratch, { recursive: true, force: true }); }
  for (const [scope, draft, expected] of [['', 'true', 'true'], ['', 'false', 'false'], ['false', 'false', 'false'], ['true', 'true', 'true']]) {
    assert.equal(runInNewContext(draftOutput, { steps: { scope: { outputs: { draft: scope } }, draft: { outputs: { draft } } } }), expected);
  }
});
test('only ordinary prose qualifies; runtime, config, mixed changes and file types run full CI', () => {
  assert.equal(documentationOnly([change('docs/history/JOHN-HANDOFF-2026-10.md'), change('apps/admin/docs/README.md')]), true);
  for (const path of ['.github/workflows/croupier.yml', 'docs/environment-variables.json',
    'services/openclaw/lab/deploy/runtime-bundle/knowledge/croupier-model.md', 'services/game/public/docs/partner-api.md',
    'docs/../web/app.md', 'docs\\guide.md', '.githooks/pre-commit-full', 'apps/admin/app/page.tsx']) {
    assert.equal(documentationOnly([change('README.md'), change(path)]), false, path);
  }
  for (const extra of [{after:'120000'}, {before:'120000'}, {after:'100755'}, {status:'T'}]) {
    assert.equal(documentationOnly([change('docs/example.md', extra)]), false);
  }
  assert.equal(documentationOnly([]), false);
  assert.equal(documentationOnly([change('docs/removed.md', {status:'D',after:'000000'})]), true);
});

test('Chrome acceptance is required for browser client changes, including deletion and uncertain paths', () => {
  assert.deepEqual(BROWSER_CLIENT_PREFIXES, ['services/game/public/', 'apps/admin/client/', 'apps/admin/components/']);
  // Studio's manifest and lockfile hold the Admin/lobby client's dependencies.
  assert.deepEqual(BROWSER_CLIENT_FILES, ['apps/admin/package.json', 'apps/admin/package-lock.json']);
  for (const path of ['services/game/public/js/table.js', 'services/game/public/index.html', 'services/game/public/css/game.css',
    'apps/admin/client/admin/router.tsx', 'apps/admin/client/package.json', 'apps/admin/client/build.mjs',
    'apps/admin/components/appearance-choices.tsx', 'apps/admin/components/partner-appearance.module.css',
    'apps/admin/components/partner/views/rooms.jsx', 'apps/admin/package.json', 'apps/admin/package-lock.json',
    '../unknown', 'a//b', '']) {
    for (const extra of [{}, {status:'D',after:'000000'}]) {
      assert.equal(browserAcceptanceRequired([change(path, extra)]), true, path);
      assert.equal(browserAcceptanceRequired([change('services/game/server.mjs'), change(path, extra)]), true, 'mixed with ' + path);
    }
  }
  // Server, Next pages and other Studio code keep Chrome advisory; so do look-alike prefixes.
  for (const path of ['services/game/server.mjs', 'services/game/publication.mjs', 'services/game/public-api.mjs',
    'apps/admin/components-old/editor.tsx', 'apps/admin/clients/x.mjs', 'apps/admin/lib/store.mjs', 'apps/web/app/page.tsx',
    'apps/web/package.json', 'apps/admin/package.json.orig',
    'test/presentation/layout/card-view.mjs', '.github/workflows/croupier.yml', 'tools/ci-changes.mjs', 'docs/NEXT-AGENT.md']) {
    assert.equal(browserAcceptanceRequired([change(path)]), false, path);
  }
  assert.equal(browserAcceptanceRequired([]), true);
});

test('Moving image verification follows worker and its workflow changes, including deletion and uncertain paths', () => {
  for (const path of ['services/moving-gpu-worker/serverless.py', 'services/moving-gpu-worker/Dockerfile',
    'services/moving-gpu-worker/tests/test_bank_http.py', '.github/workflows/moving-gpu-build.yml', '../unknown']) {
    for (const extra of [{}, {status:'D',after:'000000'}]) {
      assert.equal(movingWorkerRequired([change(path, extra)]), true, path);
    }
  }
  // CI plumbing edits do not rebuild the GPU image; Actions validates the workflow_call.
  for (const path of ['.github/workflows/croupier.yml', 'tools/ci-changes.mjs', '.githooks/pre-commit-full',
    'docs/NEXT-AGENT.md', 'apps/admin/components/editor.tsx', 'test/rooms.mjs']) {
    assert.equal(movingWorkerRequired([change(path)]), false, path);
  }
  assert.equal(movingWorkerRequired([]), true);
});

test('local and CI prose selection share reviewed guides and prose folders while other Markdown and JSON stay strict', async () => {
  const { verificationMode, focusedTests } = await import('../../tools/precommit-checks.mjs');
  for (const path of ['apps/web/README.md', 'apps/admin/README.md', 'apps/admin/docs/new-guide.md',
    'ops/cloud/CONTAINER-CONTEXT.md',
    'START-HERE.md', 'inbox/README.md', 'ops/cloud/README.md', 'ops/cloud/RENDER-V3.md',
    'docs/2026-10-27-j08-staging-acceptance.md']) {
    assert.equal(documentationOnly([change(path)]), true, path);
    assert.equal(migrationReadinessRequired([change(path)]), false, path);
    assert.equal(verificationMode([change(path)], { env: {} }), 'documentation', path);
  }
  for (const path of ['packages/presentation/docs/runtime.md', 'services/game/public/docs/partner-api.md',
    'services/openclaw/lab/deploy/runtime-bundle/README.md', 'docs/config.json', 'docs/../runtime.md',
    'ops/cloud/config.mjs', 'ops/cloud/deploy/README.md', 'inbox/people.json',
    'docs/history/run.mjs', 'docs/history/receipt.sh', 'docs/2026-10-27-receipt.json', 'docs/2026-10-19-note.txt']) {
    assert.equal(documentationOnly([change(path)]), false, path);
    assert.equal(verificationMode([change(path)], { env: {} }), 'focused', path);
  }
  assert.ok(focusedTests([change('tools/documentation-paths.mjs')]).includes('test/delivery/ci-changes.mjs'));
  assert.ok(focusedTests([change('tools/documentation-paths.mjs')]).includes('test/delivery/precommit-checks.mjs'));
});


test('NUL parser preserves unusual names and fails on truncated/rename records', () => {
  const record = `:100644 100644 ${'a'.repeat(40)} ${'b'.repeat(40)} M\0docs/åäö\ntext.md\0`;
  assert.equal(parseDiff(record)[0].path, 'docs/åäö\ntext.md');
  for (const raw of [record.slice(0,-1), 'M\0docs/a.md\0', record.replace(' M\0',' R100\0')]) assert.throws(() => parseDiff(raw));
});

test('client-only PRs avoid production reads; server, migration and uncertain changes retain readiness', () => {
  for (const path of ['apps/admin/components/editor.tsx', 'apps/web/components/button.tsx',
    'apps/admin/client/admin/lib/navigation.mjs', 'apps/admin/test/editor.test.mjs', 'test/rooms.mjs']) {
    assert.equal(migrationReadinessRequired([change(path), change('docs/guide.md')]), false, path);
  }
  for (const path of ['ops/neon-studio/012-example.sql', 'apps/admin/lib/studio-repository.mjs',
    'services/game/studio-repository.mjs', 'apps/admin/app/api/rooms/route.ts', 'apps/admin/package-lock.json',
    '.github/workflows/croupier.yml', 'unknown.mjs', 'apps/admin/components/../lib/store.mjs']) {
    assert.equal(migrationReadinessRequired([change('apps/admin/components/editor.tsx'), change(path)]), true, path);
  }
  assert.equal(migrationReadinessRequired([]), true);
  assert.equal(migrationReadinessRequired([change('apps/admin/components/link.mjs', {after:'120000'})]), true);
  for (const event of ['push', 'workflow_dispatch', 'schedule']) {
    assert.deepEqual(ciSelection({env:{GITHUB_EVENT_NAME:event}}), complete);
  }
});

test('client-directory dependencies, schemas and configuration cannot bypass migration readiness', () => {
  const sensitive = [
    'apps/admin/client/package.json', 'apps/admin/client/package-lock.json',
    'apps/admin/client/pnpm-lock.yaml', 'apps/admin/client/yarn.lock',
    'apps/admin/client/bun.lockb', 'apps/admin/client/.npmrc',
    'apps/admin/client/tsconfig.json', 'apps/admin/client/next.config.mjs',
    'apps/admin/client/build.mjs', 'apps/admin/client/.env.production',
    'apps/admin/client/migrations/020-studio.sql', 'apps/admin/client/admin/lib/studio.schema.json',
    'apps/admin/client/admin/lib/schema.ts', 'apps/admin/client/config/runtime.mjs',
    'apps/admin/components/configuration.mjs', 'apps/web/components/schema.prisma',
  ];
  for (const path of sensitive) for (const extra of [
    {}, {status:'A', before:'000000'}, {status:'D', after:'000000'},
  ]) {
    assert.equal(migrationReadinessRequired([change('apps/admin/client/admin/lib/navigation.mjs'), change(path, extra)]), true, path);
  }
  for (const path of ['apps/admin/client/admin/components/editor.tsx',
    'apps/admin/client/runtime/preview.css', 'apps/admin/client/admin/lib/navigation.test.mjs',
    'apps/admin/components/editor.tsx', 'apps/web/components/button.tsx',
    'test/fixtures/package.json', 'apps/admin/test/fixtures/schema.sql']) {
    assert.equal(migrationReadinessRequired([change(path)]), false, path);
  }
});

test('regression setup stays with its owning suite in full, narrow and unknown scopes', () => {
  const owners = { policy: 'contracts', postgres: 'database', build: 'access', speech_node: 'speech' };
  for (const scope of [...Object.keys(SCOPE_LEGS), 'unknown']) {
    const legs = regressionLegs(scope);
    assert.deepEqual(legs.map(({ leg }) => leg), SCOPE_LEGS[scope] ?? SCOPE_LEGS.full, scope);
    const suites = legs.flatMap(({ suites }) => suites.split(' '));
    assert.equal(new Set(suites).size, suites.length, `${scope}: no repeated suite`);
    // studio runs both halves, so a scope selects either studio or its halves, each on its own leg.
    const studio = legs.filter(leg => leg.suites.split(' ').some(suite => /^studio(?:-|$)/.test(suite)));
    assert.deepEqual(studio.map(({ suites }) => suites.split(' ').filter(suite => suite.startsWith('studio'))),
      scope === 'openclaw-deploy' || scope === 'admin-styles' ? [['studio']] : legs.length ? [['studio-a'], ['studio-b']] : [], scope);
    for (const leg of legs) for (const [flag, suite] of Object.entries(owners)) {
      assert.equal(leg[flag] === true, leg.suites.split(' ').includes(suite), `${scope}/${leg.leg}: ${flag} belongs to ${suite}`);
    }
    if (scope === 'openclaw-deploy' || scope === 'admin-styles') {
      assert.deepEqual([...suites].sort(), ['access', 'admin', 'contracts', 'presentation', 'studio'], scope);
      assert.ok(legs.every(leg => !leg.postgres && !leg.speech_node), `${scope}: no unrelated acceptance steps`);
    }
  }
});

test('CI runs every full-regression suite exactly once across its parallel legs and keeps blocking product checks', () => {
  const yaml = readFileSync(new URL('../../.github/workflows/croupier.yml',import.meta.url),'utf8').replaceAll('\r\n', '\n');
  const fullHook = readFileSync(new URL('../../.githooks/pre-commit-full',import.meta.url),'utf8');
  // check-orphan-tests audits executable registration. Suite ownership may use
  // explicit files or globs, and retired tests need no permanent name here.
  // The hook's own suite list is the registry; CI may neither drop nor repeat a suite.
  // studio is the hook's local name for both Studio halves (studio-a, studio-b), which full CI runs as
  // their own legs; test/delivery/regression-group.mjs proves that studio selects exactly those two.
  const hookSuites = fullHook.match(/^  all\|([a-z|-]+)\) ;;$/m)?.[1].split('|').filter(suite => suite !== 'studio');
  assert.ok(hookSuites?.includes('engine') && hookSuites.includes('container'));
  const dealer = yaml.split('\n  dealer-regression:\n')[1]?.split('\n  browser-regression:\n')[0];
  assert.ok(dealer, 'the regression job must exist');
  const browser = yaml.split('\n  browser-regression:\n')[1]?.split('\n  browser-advisory:\n')[0];
  assert.ok(browser, 'the Chrome acceptance job must exist');
  assert.match(dealer, /strategy:\n      fail-fast: false\n      matrix: \$\{\{ fromJSON\(needs\.changes\.outputs\.matrix\) \}\}\n/, 'one failing leg must not cancel the others; the classifier selects the legs');
  assert.match(dealer, /\n    if: always\(\) && needs\.changes\.result == 'success' && needs\.changes\.outputs\.draft != 'true' && needs\.changes\.outputs\.heavy == 'true' && needs\.changes\.outputs\.legs != '\[\]'\n/, 'drafts, unlabeled PRs and leg-less scopes run no regression leg');
  // The leg table is the classifier's; each leg names its suites and boolean step selectors.
  const legs = REGRESSION_LEGS.map(({ leg, suites, ...flags }) => ({ leg, suites: suites.split(' ').filter(Boolean),
    flags: Object.entries(flags).filter(([, value]) => value === true).map(([name]) => name) }));
  // Setup cost informs grouping; coverage and selectors decide correctness,
  // not a fixed number of independent CI machines.
  for (const { leg, suites } of legs) assert.ok(suites.length > 0, `${leg} runs at least one suite`);
  assert.equal(new Set(legs.map(({ leg }) => leg)).size, legs.length);
  for (const { leg, flags } of legs) {
    assert.match(leg, /^[a-z][a-z0-9-]*$/);
    for (const flag of flags) assert.ok(dealer.includes(`matrix.${flag}`), `${leg}: selector ${flag} is read by a step`);
  }
  for (const selector of [...new Set(dealer.match(/matrix\.([a-z_]+)/g))].map(name => name.slice('matrix.'.length))) {
    assert.ok(['leg', 'suites'].includes(selector) || legs.some(({ flags }) => flags.includes(selector)), `step selector ${selector} exists in a leg`);
  }
  const matrixSuites = legs.flatMap(leg => leg.suites);
  const container = yaml.split('\n  gateway-container:\n')[1]?.split('\n  migration-readiness:\n')[0];
  assert.match(container, /run: sh \.githooks\/pre-commit-full container\n/);
  // engine skips without PostgreSQL; CI runs exactly its list through the TLS harness.
  const changesJob = yaml.split('\n  changes:\n')[1]?.split('\n  documentation:\n')[0];
  assert.match(changesJob, /sh \.githooks\/pre-commit-full repository\n/);
  assert.deepEqual([...matrixSuites, 'container', 'engine', 'repository'].sort(), [...hookSuites].sort(), 'every suite runs exactly once');
  assert.equal(new Set(matrixSuites).size, matrixSuites.length);
  const suitesStep = dealer.split('      - name: Regression suites\n')[1]?.split('\n      - name: ')[0];
  assert.match(suitesStep, /sh \.githooks\/pre-commit-full "\$suite" \|\| failed=1/);
  assert.match(suitesStep, /exit "\$failed"/);
  const steps = dealer.split('      - name: ');
  const postgresLeg = legs.filter(leg => leg.flags.includes('postgres'));
  assert.equal(postgresLeg.length, 1, 'one leg owns the isolated PostgreSQL acceptance');
  for (const name of ['Existing isolated Studio SQL', 'Real engine over HTTP on isolated PostgreSQL']) {
    const step = steps.find(step => step.startsWith(name));
    assert.match(step, /if: \$\{\{ !cancelled\(\) && matrix\.postgres \}\}/, name);
  }
  assert.match(steps.find(step => step.startsWith('Existing isolated Studio SQL')), /tools\/studio-isolated-qa\.mjs/);
  assert.match(steps.find(step => step.startsWith('Real engine over HTTP')), /node tools\/regression-group\.mjs engine\/http-postgres \d+ node tools\/run-engine-qa\.mjs/);
  // One job runs every browser test; its own if is the classifier's browser mode, and its steps never skip.
  assert.doesNotMatch(dealer, /CROUPIER_BROWSER_FIXTURE_MODULE=/, 'the regression legs leave the browser fixture unset');
  assert.match(browser, /^    name: Regression \(browser\)\n    needs: changes\n    if: always\(\) && needs\.changes\.result == 'success' && needs\.changes\.outputs\.draft != 'true' && needs\.changes\.outputs\.heavy == 'true' && needs\.changes\.outputs\.browser == 'required'\n/);
  const browserSteps = browser.split('      - name: ');
  const chrome = browserSteps.find(step => step.startsWith('Real browser acceptance'));
  assert.match(chrome, /git grep -l -F -e process\.env\.CROUPIER_BROWSER_FIXTURE_MODULE /, 'discovery matches files that read the variable, not files that mention it');
  assert.match(chrome, /CROUPIER_BROWSER_FIXTURE_CHANNEL=chrome/);
  assert.match(chrome, /node tools\/regression-group\.mjs browser\/chrome \d+ node --test /);
  assert.doesNotMatch(browser.split('\n    steps: &browser-regression-steps\n')[1], /^\s+if: (?!always\(\))/m, 'browser steps run whenever the job runs');
  assert.equal(legs.filter(leg => leg.flags.includes('build')).length, 1, 'the real Studio build runs once');
  assert.match(steps.find(step => step.startsWith('Build the real studio')), /npm --prefix apps\/admin run build\n\s+node tools\/check-admin-build\.mjs/, 'validate real artifacts immediately after the existing build');
  const advisory = yaml.split('\n  browser-advisory:\n')[1]?.split('\n  gateway-container:\n')[0];
  assert.match(advisory, /steps: \*browser-regression-steps/, 'advisory runs identical browser coverage');
  for (const mode of ['required', 'advisory', 'none']) for (const draft of ['true', 'false']) {
    for (const [job, expected] of [[browser, 'required'], [advisory, 'advisory']]) {
      const condition = job.match(/\n    if: (.+)\n/)?.[1];
      assert.ok(condition);
      const evalIf = (heavy) => runInNewContext(condition, { always: () => true, needs: { changes: { result: 'success', outputs: { browser: mode, draft, heavy } } } });
      assert.equal(evalIf('true'), draft === 'false' && mode === expected);
      assert.equal(evalIf('false'), false, 'unlabeled PRs skip Chrome');
    }
  }
  // schedule-gate is skipped on PR/push/dispatch; GitHub's implicit success() would skip
  // every later job unless its if names a status function.
  const statusGuard = "always() && needs.changes.result == 'success'";
  for (const [name, block] of [
    ['documentation', yaml.split('\n  documentation:\n')[1]?.split('\n  targeted:\n')[0]],
    ['targeted', yaml.split('\n  targeted:\n')[1]?.split('\n  dealer-regression:\n')[0]],
    ['dealer-regression', dealer],
    ['browser-regression', browser],
    ['browser-advisory', advisory],
    ['gateway-container', container],
    ['migration-readiness', yaml.split('\n  migration-readiness:\n')[1]?.split('\n  moving-worker:')[0]],
    ['moving-worker', yaml.split('\n  moving-worker:\n')[1]?.split('\n  ci:\n')[0]],
  ]) {
    const ifLine = block?.match(/\n    if: (.+)\n/)?.[1];
    assert.ok(ifLine?.includes(statusGuard), `${name} must override implicit success() after a skipped schedule-gate: ${ifLine}`);
  }

  // Every job that runs suites installs the toolchain once: ffmpeg and the package trees from the shared cache.
  for (const [name, job] of [['dealer-regression', dealer], ['browser-regression', browser],
    ['targeted', yaml.split('\n  targeted:\n')[1]?.split('\n  dealer-regression:\n')[0]]]) {
    assert.equal(job.match(/uses: \.\/\.github\/actions\/setup-ffmpeg/g)?.length, 1, `${name}: ffmpeg once`);
    assert.equal(job.match(/uses: \.\/\.github\/actions\/install-dependencies/g)?.length, 1, `${name}: package trees once`);
    assert.doesNotMatch(job, /npm --prefix \S+ ci|pnpm/, `${name}: no second install outside the shared action`);
  }
  // Each soft step is a timing receipt or main's cache upkeep; checks themselves never fail softly.
  const soft = yaml.split('\n      - ').filter(step => /\n\s+continue-on-error: true/.test(step));
  assert.equal(yaml.match(/continue-on-error:/g)?.length, soft.length);
  assert.deepEqual(soft.map(step => step.split('\n')[0]), ['name: Keep the shared package-tree cache current on main',
    'name: Save regression group timings', 'name: Save regression group timings'], 'only the timing receipts and cache upkeep may fail softly');
  const upkeep = soft[0];
  assert.match(upkeep, /\n\s+if: needs\.changes\.outputs\.scope == 'integration'\n/, 'cache upkeep runs on integration (main and preview)');
  assert.match(upkeep, /uses: \.\/\.github\/actions\/install-dependencies\n\s+with:\n\s+warm: 'true'/);
  // SQLite imports and dependency manifests have runtime roles and always select
  // regression. Guard execution is tested through the actual full hook.
  const timings = steps.find(step => /^Save regression group timings/.test(step));
  assert.match(timings, /if: always\(\)/);
  assert.match(timings, /continue-on-error: true/);
  assert.match(timings, /name: dealer-regression-timing-\$\{\{ matrix\.leg \}\}-/, 'each leg keeps its own timing receipt');
  assert.match(browserSteps.find(step => /^Save regression group timings/.test(step)), /name: dealer-regression-timing-browser-/);
  assert.match(yaml, /if: always\(\)[\s\S]*dealer-regression-timing\.jsonl/);
  const push = readFileSync(new URL('../../tools/check-push-target.mjs',import.meta.url),'utf8');
  assert.doesNotMatch(push, /system-map/);
});

test('documentation and contract checks run Atlas tests and strict anchors once and propagate failure', () => {
  const yaml = readFileSync(new URL('../../.github/workflows/croupier.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const job = yaml.split('\n  documentation:\n')[1]?.split('\n  dealer-regression:')[0];
  const body = job?.match(/\n        run: \|\n((?:          .*(?:\n|$))+)/)?.[1]
    .split('\n').map(line => line.slice(10)).join('\n');
  assert.ok(body);
  const commands = ['-m unittest discover -s test/system-map -v', 'tools/system-map.py --strict-anchors'];
  const wrapper = ['set -eu', 'python() {', '  printf "%s\\n" "$*"',
    '  if [ "$*" = "$MAP_TEST_FAIL" ]; then return 7; fi', '}',
    'node() { if [ "$1" = tools/regression-group.mjs ]; then shift 3; if [ "$1" = python ]; then shift; python "$@"; fi; fi; }',
    'npm() { echo "Package installation is forbidden in the contracts fixture" >&2; return 99; }',
    'npx() { npm "$@"; }',
    'git() { :; }', ''].join('\n');
  const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : '/bin/bash';
  // Never run extracted workflow commands inside a checkout with dependency junctions.
  const fixture = mkdtempSync(join(tmpdir(), 'ci-contracts-'));
  try {
    mkdirSync(join(fixture, '.githooks'));
    writeFileSync(join(fixture, '.githooks/pre-commit-full'), readFileSync(new URL('../../.githooks/pre-commit-full', import.meta.url)));
    for (const install of ['npm ci', 'npx --yes example']) {
      const blocked = spawnSync(bash, ['-c', wrapper + install], { cwd: fixture, encoding: 'utf8', timeout: 10000 });
      assert.ifError(blocked.error);
      assert.equal(blocked.status, 99);
      assert.match(blocked.stderr, /Package installation is forbidden/);
    }
    for (const script of [body, 'set -- contracts\n. .githooks/pre-commit-full']) {
      for (const fail of ['', ...commands]) {
        const result = spawnSync(bash, ['-c', wrapper + script], {
          cwd: fixture, encoding: 'utf8', timeout: 10000,
          env: { ...process.env, MAP_TEST_FAIL: fail },
        });
        assert.ifError(result.error);
        assert.equal(result.status, fail ? 7 : 0, result.stderr);
        assert.deepEqual(result.stdout.trim().split(/\r?\n/), fail === commands[0] ? commands.slice(0, 1) : commands);
      }
    }
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test('repository limits tests execute once across changes and regression, and once in local all', () => {
  const yaml = readFileSync(new URL('../../.github/workflows/croupier.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const changesJob = yaml.split('\n  changes:\n')[1]?.split('\n  documentation:\n')[0];
  // check-repo-limits --ci completes the shallow history; classification after it can prove a push range.
  assert.ok(changesJob.indexOf('node tools/check-repo-limits.mjs --ci') > 0
    && changesJob.indexOf('node tools/check-repo-limits.mjs --ci') < changesJob.indexOf('run: node tools/ci-changes.mjs'),
    'the size-limit step (which unshallows) runs before the classifier');
  const limitsStep = changesJob.split('      - name: Repository size limits (shrinking allowlist)\n')[1];
  const body = limitsStep.match(/(?:^|\n)        run: \|\n((?:          .*(?:\n|$))+)/)?.[1]
    .split('\n').map(line => line.slice(10)).join('\n');
  assert.ok(body);
  const gate = yaml.split('\n  ci:\n')[1];
  assert.match(gate, /needs: \[[^\]\n]*\bchanges\b/);
  const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : '/bin/bash';
  const fixture = mkdtempSync(join(tmpdir(), 'ci-repository-registration-'));
  const wrapper = ['set -eu',
    'node() { printf "%s\\n" "$*"; case "$*" in *test/delivery/check-repo-limits.mjs*) return "$LIMITS_TEST_EXIT" ;; esac; }',
    // Source the real registry with a fake node: record scheduling without running suites.
    'sh() { ( script=$1; shift; . "$script" ); }', ''].join('\n');
  try {
    mkdirSync(join(fixture, '.githooks'));
    writeFileSync(join(fixture, '.githooks/pre-commit-full'), readFileSync(new URL('../../.githooks/pre-commit-full', import.meta.url)));
    const scenarios = Object.keys(SCOPE_LEGS).map(scope => {
      const suites = regressionLegs(scope).flatMap(({ suites }) => suites.split(' ').filter(Boolean));
      return [scope, body + '\n' + suites.map(suite => `sh .githooks/pre-commit-full ${suite}`).join('\n')];
    });
    for (const [name, scheduled] of [...scenarios, ['local all', 'sh .githooks/pre-commit-full']]) {
      const result = spawnSync(bash, ['-c', wrapper + scheduled], {
        cwd: fixture, encoding: 'utf8', timeout: 10000, env: { ...process.env, LIMITS_TEST_EXIT: '0' },
      });
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stdout.split(/\r?\n/).filter(line => line.includes('test/delivery/check-repo-limits.mjs')).length, 1, name);
      if (name === 'local all') assert.match(result.stdout, /tools\/check-repo-limits\.mjs\r?\n/, 'local Git-object gate remains');
      else assert.match(result.stdout, /tools\/check-repo-limits\.mjs --ci\r?\n/, 'CI Git-object gate remains');
    }
    const failed = spawnSync(bash, ['-c', wrapper + body], {
      cwd: fixture, encoding: 'utf8', timeout: 10000, env: { ...process.env, LIMITS_TEST_EXIT: '7' },
    });
    assert.ifError(failed.error);
    assert.equal(failed.status, 7, 'a failed repository test fails changes');
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test('the shared package-tree cache is keyed on every installed lockfile and manifest and saves only a clean install', () => {
  const action = readFileSync(new URL('../../.github/actions/install-dependencies/action.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  // One package manager: every tree is an npm lockfile installed with npm ci.
  assert.doesNotMatch(action, /pnpm|yarn/);
  const installs = [...action.matchAll(/npm --prefix (\S+) ci\b/g)].map(match => ({ dir: match[1], lock: 'package-lock.json' }));
  assert.deepEqual(installs.map(({ dir }) => dir).sort(), ['apps/admin', 'apps/speech', 'apps/studio', 'apps/web',
    'services/game']);
  const key = action.match(/\n        key: (.+)\n/)?.[1];
  assert.match(key, /runner\.os.*runner\.arch.*steps\.node\.outputs\.abi.*hashFiles\(/, 'OS, architecture and Node ABI are part of the key');
  const hashed = [...key.matchAll(/'([^']+)'/g)].map(match => match[1]);
  const paths = action.split('path: |\n').slice(1).map(block => block.split('\n').filter(line => /^ {10}\S/.test(line)).map(line => line.trim()));
  assert.equal(paths.length, 2);
  assert.deepEqual(paths[0], paths[1], 'restore and save cover the same trees');
  for (const { dir, lock } of installs) {
    for (const file of [`${dir}/${lock}`, `${dir}/package.json`]) assert.ok(hashed.includes(file), `key hashes ${file}`);
    assert.ok(paths[0].includes(`${dir}/node_modules`), `cache holds ${dir}/node_modules`);
  }
  // A file: dependency is a copy inside the cached tree; its sources must change the key.
  // The changes job includes every installed manifest in its sparse checkout.
  // Missing input is a broken check, never permission to skip cache validation.
  for (const { dir } of installs) {
    const manifestUrl = new URL(`../../${dir}/package.json`, import.meta.url);
    const manifest = JSON.parse(readFileSync(manifestUrl, 'utf8'));
    for (const spec of Object.values({ ...manifest.dependencies, ...manifest.devDependencies, ...manifest.optionalDependencies })) {
      if (!String(spec).startsWith('file:')) continue;
      const source = posix.normalize(posix.join(dir, String(spec).slice(5)));
      assert.ok(hashed.includes(`${source}/**`), `key hashes the copied ${source} of ${dir}`);
      // install-links in the consumer's .npmrc decides copy or symlink.
      assert.ok(hashed.includes(`${dir}/.npmrc`), `key hashes ${dir}/.npmrc`);
    }
  }
  assert.doesNotMatch(action, /restore-keys/, 'only an exact key skips the install');
  const steps = action.split('\n    - ').slice(1);
  const installSteps = steps.filter(step => /npm --prefix|actions\/cache\/save/.test(step));
  assert.equal(installSteps.length, 2, 'npm trees, save');
  for (const step of installSteps) {
    assert.match(step, /\n\s+if: steps\.cache\.outputs\.cache-hit != 'true'\n/, 'install and save run only on a miss');
  }
  assert.match(action, /lookup-only: \$\{\{ inputs\.warm == 'true' \}\}/);
});

test('the sparse changes checkout enforces manifests and newly copied dependencies', () => {
  const yaml = readFileSync(new URL('../../.github/workflows/croupier.yml', import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const changesJob = yaml.split('\n  changes:\n')[1]?.split('\n  documentation:\n')[0];
  const sparse = changesJob.match(/sparse-checkout: \|\n((?:            .+\n)+)/)?.[1].trim().split('\n').map(line => line.trim());
  assert.ok(sparse?.length);
  const fixture = mkdtempSync(join(tmpdir(), 'ci-sparse-cache-'));
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const cacheCheck = () => spawnSync(process.execPath, ['--test', '--test-concurrency=1',
    '--test-name-pattern=^the shared package-tree cache is keyed', 'test/delivery/ci-changes.mjs'], {
    cwd: fixture, encoding: 'utf8', timeout: 15000, env,
  });
  try {
    for (const path of sparse) {
      const target = join(fixture, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, readFileSync(new URL(`../../${path}`, import.meta.url)));
    }
    const valid = cacheCheck();
    assert.ifError(valid.error);
    assert.equal(valid.status, 0, valid.stdout + valid.stderr);
    assert.match(valid.stdout, /the shared package-tree cache is keyed/, 'the child must execute the cache check');
    const manifestPath = join(fixture, 'apps/web/package.json');
    const original = readFileSync(manifestPath, 'utf8');
    rmSync(manifestPath);
    const missing = cacheCheck();
    assert.ifError(missing.error);
    assert.notEqual(missing.status, 0, `an absent installed manifest must fail: ${missing.stdout}${missing.stderr}`);
    assert.match(missing.stdout + missing.stderr, /ENOENT/);
    const manifest = JSON.parse(original);
    manifest.dependencies = { ...manifest.dependencies, 'cache-fixture': 'file:../../packages/cache-fixture' };
    writeFileSync(manifestPath, JSON.stringify(manifest));
    const unhashed = cacheCheck();
    assert.ifError(unhashed.error);
    assert.notEqual(unhashed.status, 0, 'a newly copied dependency outside the source hash must fail');
    assert.match(unhashed.stdout + unhashed.stderr, /key hashes the copied packages\/cache-fixture of apps\/web/);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test('real PR merge diff detects an earlier code commit even when the final commit is documentation', () => {
  const root = mkdtempSync(join(tmpdir(), 'croupier-ci-scope-'));
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null' };
  for (const key of Object.keys(env)) if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES)$/.test(key)) delete env[key];
  const git = (...args) => execFileSync('git', args, { cwd:root, env, encoding:'utf8', stdio:['ignore','pipe','pipe'] }).trim();
  const put = (path,text) => writeFileSync(join(root,path),text);
  const commit = message => { git('add','.'); git('commit','-qm',message); };
  try {
    git('init','-q','-b','main'); git('config','user.name','CI fixture'); git('config','user.email','ci@example.invalid');
    git('config','core.hooksPath',join(root,'no-hooks'));
    mkdirSync(join(root,'docs')); put('README.md','base\n'); put('app.mjs','export const version = 1;\n');
    mkdirSync(join(root, 'apps/admin/components/admin/tool-css'), { recursive: true });
    for (const path of ADMIN_STYLE_PATHS) put(path, 'body { color: black; }\n');
    commit('base');
    git('checkout','-qb','docs'); put('docs/guide.md','guide\n'); commit('docs');
    git('checkout','main'); put('app.mjs','export const version = 2;\n'); commit('main advanced');
    git('merge','--no-ff','docs','-m','test merge');
    const prEnv = () => ({ GITHUB_EVENT_NAME:'pull_request',GITHUB_REF:'refs/pull/1/merge',GITHUB_SHA:git('rev-parse','HEAD') });
    assert.equal(ciScope({cwd:root,env:prEnv()}),'documentation','main-only code is excluded');
    // Match the actual checkout depth, including both merge parents.
    const shallow = join(root,'shallow'); git('clone','-q','--depth=2',pathToFileURL(root).href,shallow);
    assert.equal(ciScope({cwd:shallow,env:prEnv()}),'documentation');
    rmSync(shallow,{recursive:true,force:true});
    git('checkout','-qb','guides');
    for (const path of ['docs/NEXT-AGENT.md','docs/README.md','START-HERE.md']) put(path,'reviewed guide\n');
    commit('reviewed guides');
    git('checkout','main'); git('merge','--no-ff','guides','-m','test guide merge');
    assert.deepEqual(ciSelection({cwd:root,env:prEnv()}),{scope:'documentation',migration:false,moving:false,gateway:false,draft:false,browser:'none',heavy:false});
    // The draft flag comes from the event payload; a draft never changes the scope itself.
    const eventPath=join(root,'.git','pr-event.json');
    writeFileSync(eventPath,JSON.stringify({pull_request:{draft:true}}));
    assert.deepEqual(ciSelection({cwd:root,env:{...prEnv(),GITHUB_EVENT_PATH:eventPath}}),{scope:'documentation',migration:false,moving:false,gateway:false,draft:true,browser:'none',heavy:false});
    git('checkout','-qb','ui'); mkdirSync(join(root,'apps', 'admin','components'),{recursive:true});
    put('apps/admin/components/editor.tsx','export const label = "Editor";\n'); commit('client-only edit');
    git('checkout','main'); git('merge','--no-ff','ui','-m','test UI merge');
    // PRs never run the heavy regression, including with a label leftover.
    assert.deepEqual(ciSelection({cwd:root,env:prEnv()}),cheapFull);
    assert.deepEqual(ciSelection({cwd:root,env:{...prEnv(),GITHUB_EVENT_PATH:eventPath}}),{...cheapFull,draft:true});
    for (const [branch, path] of [['admin-client','apps/admin/client/admin/router.tsx'],['game-client','services/game/public/js/table.js']]) {
      git('checkout','-qb',branch); mkdirSync(join(root,...path.split('/').slice(0,-1)),{recursive:true});
      put(path,'export const view = 1;\n'); commit(branch+' edit');
      git('checkout','main'); git('merge','--no-ff',branch,'-m','test '+branch+' merge');
      const cheap = ciSelection({cwd:root,env:prEnv()});
      assert.equal(cheap.scope,'full',path); assert.equal(cheap.heavy,false); assert.equal(cheap.browser,'none',path);
      assert.equal(ciSelection({cwd:root,env:{...prEnv(),GITHUB_EVENT_PATH:eventPath}}).browser,'none','a draft runs no Chrome: '+path);
    }
    git('checkout','-qb','admin-styles'); put(ADMIN_STYLE_PATHS[1], 'body { color: white; }\n'); commit('Admin CSS only');
    git('checkout','main'); git('merge','--no-ff','admin-styles','-m','test Admin CSS merge');
    const styles = ciSelection({cwd:root,env:prEnv()});
    assert.deepEqual(styles, {scope:'admin-styles',migration:false,moving:false,gateway:false,draft:false,browser:'none',heavy:false});
    const styleOutputs = ciOutputs(styles);
    assert.equal(styleOutputs.legs, '[]');
    assert.deepEqual(ciSelection({cwd:root,env:{...prEnv(),GITHUB_EVENT_PATH:eventPath}}), {...styles,draft:true});
    for (const event of ['schedule', 'workflow_dispatch']) assert.deepEqual(ciSelection({cwd:root,env:{...prEnv(),GITHUB_EVENT_NAME:event}}), complete);
    const cssPush = join(root, '.git', 'css-push.json');
    writeFileSync(cssPush, JSON.stringify({before:git('rev-parse','HEAD^1'),after:prEnv().GITHUB_SHA}));
    assert.deepEqual(ciSelection({cwd:root,env:{...prEnv(),GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/preview',GITHUB_EVENT_PATH:cssPush}}),
      {...integration, gateway: false}, 'a verified CSS-only push to preview stays cheap');
    assert.deepEqual(ciSelection({cwd:root,env:{...prEnv(),GITHUB_SHA:'f'.repeat(40)}}), cheapUncertain, 'unproven merge identity stays cheap and fail-closes readiness');
    git('checkout','-qb','runtime-then-css'); put('app.mjs','export const version = 7;\n'); commit('runtime change');
    put(ADMIN_STYLE_PATHS[1], 'body { color: blue; }\n'); commit('last commit is CSS only');
    git('checkout','main'); git('merge','--no-ff','runtime-then-css','-m','test mixed CSS merge');
    assert.equal(ciScope({cwd:root,env:prEnv()}), 'full', 'CSS at the tip cannot hide earlier runtime changes');
    git('checkout','-qb','rename-css'); git('mv', ADMIN_STYLE_PATHS[0], 'apps/admin/components/admin/tool-css/renamed.css'); commit('rename CSS');
    git('checkout','main'); git('merge','--no-ff','rename-css','-m','test CSS rename merge');
    assert.equal(ciScope({cwd:root,env:prEnv()}), 'full', 'real rename is classified from both deletion and addition');
    git('checkout','-qb','deploy'); mkdirSync(join(root,'services','openclaw','lab','deploy'),{recursive:true});
    put('services/openclaw/lab/deploy/start-gateway.mjs','export const gateway = 1;\n'); commit('gateway deploy edit');
    git('checkout','main'); git('merge','--no-ff','deploy','-m','test deploy merge');
    assert.deepEqual(ciSelection({cwd:root,env:prEnv()}),{scope:'openclaw-deploy',migration:true,moving:false,gateway:false,draft:false,browser:'none',heavy:false});
    git('checkout','-qb','moving'); mkdirSync(join(root,'services','moving-gpu-worker'),{recursive:true});
    put('services/moving-gpu-worker/serverless.py','fixture = True\n'); commit('worker edit');
    git('checkout','main'); git('merge','--no-ff','moving','-m','test worker merge');
    assert.equal(ciSelection({cwd:root,env:prEnv()}).moving,false);
    assert.equal(ciSelection({cwd:root,env:prEnv()}).migration,true,'worker PRs still require Neon readiness');
    git('checkout','-qb','code'); put('app.mjs','export const version = 3;\n'); commit('code');
    put('docs/guide.md','last push is just prose\n'); commit('docs followup');
    git('checkout','main'); git('merge','--no-ff','code','-m','test mixed merge');
    assert.equal(ciScope({cwd:root,env:prEnv()}),'full');
    assert.equal(ciScope({cwd:root,env:{...prEnv(),GITHUB_SHA:'0'.repeat(40)}}),'full');
    for (const event of ['push','workflow_dispatch','schedule']) assert.equal(ciScope({cwd:root,env:{GITHUB_EVENT_NAME:event}}),'full');
    git('checkout','-qb','rename'); git('mv','app.mjs','docs/renamed.md'); commit('move code under docs');
    git('checkout','main'); git('merge','--no-ff','rename','-m','test rename merge');
    assert.equal(ciScope({cwd:root,env:prEnv()}),'full','deleted runtime side of a rename must be checked');
  } finally { rmSync(root,{recursive:true,force:true}); }
});

test('push main and preview stay cheap integration; only dispatch and schedule are complete', () => {
  const root = mkdtempSync(join(tmpdir(),'croupier-main-worker-'));
  const env = {...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null'};
  for(const key of Object.keys(env))if(/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES)$/.test(key))delete env[key];
  const git=(...args)=>execFileSync('git',args,{cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  const put=(path,text)=>{mkdirSync(join(root,...path.split('/').slice(0,-1)),{recursive:true});writeFileSync(join(root,path),text);};
  const commit=message=>{git('add','.');git('commit','-qm',message);};
  try{
    git('init','-q','-b','main');git('config','user.name','CI fixture');git('config','user.email','ci@example.invalid');git('config','core.hooksPath',join(root,'no-hooks'));
    put('services/moving-gpu-worker/serverless.py','worker = 1\n');put('services/openclaw/lab/deploy/start-gateway.mjs','export const gateway=1;\n');
    put('app.mjs','export const version=1;\n');put('README.md','base\n');commit('base');const base=git('rev-parse','HEAD');
    const eventPath=join(root,'.git','push-event.json');
    const push=(before=base,ref='refs/heads/preview')=>{const head=git('rev-parse','HEAD');writeFileSync(eventPath,JSON.stringify({before,after:head}));
      return {GITHUB_EVENT_NAME:'push',GITHUB_REF:ref,GITHUB_SHA:head,GITHUB_EVENT_PATH:eventPath};};
    put('app.mjs','export const version=2;\n');commit('unrelated product edit');
    const cheap = (extra = {}) => ({ ...integration, gateway: false, ...extra });
    for (const ref of ['refs/heads/preview','refs/heads/main']) {
      assert.deepEqual(ciSelection({cwd:root,env:push(base,ref)}),cheap(),ref+' stays cheap integration');
    }
    put('README.md','followup prose\n');commit('docs after code');
    assert.deepEqual(ciSelection({cwd:root,env:push()}),cheap(),'documentation follow-up stays cheap');
    const shallow=join(root,'shallow');git('clone','-q','--depth=2',pathToFileURL(root).href,shallow);
    assert.deepEqual(ciSelection({cwd:shallow,env:push()}),integration,'an unavailable range still builds the Gateway image');
    assert.deepEqual(ciSelection({cwd:shallow,env:push(base,'refs/heads/main')}),integration);
    execFileSync('git',['fetch','-q','--unshallow','origin'],{cwd:shallow,env,stdio:['ignore','pipe','pipe']});
    assert.deepEqual(ciSelection({cwd:shallow,env:push()}),cheap(),'a completed history proves the cheap batch');
    rmSync(shallow,{recursive:true,force:true});
    const beforeRevert=git('rev-parse','HEAD');put('services/moving-gpu-worker/serverless.py','worker = 9\n');commit('worker edit');
    git('revert','--no-edit','HEAD');
    assert.deepEqual(ciSelection({cwd:root,env:push(beforeRevert)}),integration,'an empty verified range fail-closes Gateway');
    git('checkout','-qb','side',base);put('README.md','side branch\n');commit('unrelated history');const side=git('rev-parse','HEAD');git('checkout','main');
    assert.deepEqual(ciSelection({cwd:root,env:push(side)}),integration,'a non-ancestor is not a push range');
    for (const ref of ['refs/heads/preview','refs/heads/main']) {
      const valid=push(base,ref);
      for(const changes of [{GITHUB_SHA:'f'.repeat(40)},{GITHUB_EVENT_PATH:join(root,'absent')}])
        assert.deepEqual(ciSelection({cwd:root,env:{...valid,...changes}}),integration,ref);
      for(const payload of ['not JSON',JSON.stringify({before:'0'.repeat(40),after:valid.GITHUB_SHA}),JSON.stringify({before:base,after:'f'.repeat(40)}),JSON.stringify({before:valid.GITHUB_SHA,after:valid.GITHUB_SHA})]){
        writeFileSync(eventPath,payload);assert.deepEqual(ciSelection({cwd:root,env:valid}),integration,ref+' '+payload);
      }
    }
    const valid=push();
    for(const changes of [{GITHUB_REF:'refs/heads/feature'},{GITHUB_EVENT_NAME:'workflow_dispatch'},{GITHUB_EVENT_NAME:'schedule',GITHUB_REF:'refs/heads/main'}])
      assert.deepEqual(ciSelection({cwd:root,env:{...valid,...changes}}),complete,'feature pushes, manual and weekly runs verify the complete product');
    const previous=git('rev-parse','HEAD');put('services/moving-gpu-worker/serverless.py','worker = 2\n');commit('worker change');put('README.md','last commit is only prose\n');commit('docs after worker');
    assert.deepEqual(ciSelection({cwd:root,env:push(previous,'refs/heads/main')}),cheap(),'push main does not rebuild the worker image');
    const beforeGateway=git('rev-parse','HEAD');put('services/openclaw/lab/deploy/start-gateway.mjs','export const gateway=2;\n');commit('gateway edit');put('README.md','prose after the gateway\n');commit('docs after gateway');
    assert.deepEqual(ciSelection({cwd:root,env:push(beforeGateway,'refs/heads/main')}),integration,'an earlier Gateway input change in the range builds its image');
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('final CI gate fails for missing, failed, cancelled or unexpectedly skipped work', () => {
  const yaml = readFileSync(new URL('../../.github/workflows/croupier.yml',import.meta.url),'utf8').replaceAll('\r\n', '\n');
  const script = yaml.split('// Final gate script\n')[1]?.split('          NODE')[0]
    .split('\n').filter(line=>line.trim()).map(line=>line.slice(10)).join('\n');
  assert.ok(script,'workflow must expose its actual gate script');
  const run = (needs, eventName = 'pull_request') => spawnSync(process.execPath,['--input-type=module','-e',script],{
    encoding:'utf8',env:{...process.env,CI_NEEDS:JSON.stringify(needs),GITHUB_EVENT_NAME:eventName},
  }).status;
  const allLegs = JSON.stringify(SCOPE_LEGS.full);
  // A complete (dispatch/weekly) full-scope run: every leg, Chrome advisory.
  const full = { changes:{result:'success',outputs:{scope:'full',migration:'true',moving:'false',gateway:'true',draft:'false',heavy:'true',browser:'advisory',legs:allLegs}},
    documentation:{result:'skipped'}, targeted:{result:'skipped'},
    'dealer-regression':{result:'success'}, 'browser-regression':{result:'skipped'}, 'gateway-container':{result:'success'},
    'migration-readiness':{result:'success'}, 'moving-worker':{result:'skipped'} };
  assert.equal(run(full),0);
  const cheap = structuredClone(full);
  Object.assign(cheap.changes.outputs, { heavy: 'false', browser: 'none', legs: '[]', migration: 'false', gateway: 'false', moving: 'false' });
  cheap['dealer-regression'].result = 'skipped'; cheap['browser-regression'].result = 'skipped';
  cheap['gateway-container'].result = 'skipped'; cheap['migration-readiness'].result = 'skipped';
  assert.equal(run(cheap), 0, 'unlabeled PRs pass the required CI without regression');
  const cheapHeavy = structuredClone(cheap); cheapHeavy['dealer-regression'].result = 'success';
  assert.notEqual(run(cheapHeavy), 0, 'a cheap run must not run regression');
  const cheapSchema = structuredClone(cheap); cheapSchema.changes.outputs.migration = 'true'; cheapSchema['migration-readiness'].result = 'success';
  assert.equal(run(cheapSchema), 0, 'schema-sensitive cheap PRs still require Neon readiness');
  const cheapSchemaSkip = structuredClone(cheapSchema); cheapSchemaSkip['migration-readiness'].result = 'skipped';
  assert.notEqual(run(cheapSchemaSkip), 0, 'a cheap schema PR cannot skip Neon readiness');
  const idleNightly = { 'schedule-gate': { result: 'success', outputs: { run: 'false' } }, changes: { result: 'skipped' } };
  assert.equal(run(idleNightly, 'schedule'), 0, 'idle or insubstantial weeks skip the regression');
  assert.notEqual(run(idleNightly), 0, 'a skipped classifier is only legal on a gated weekly schedule');
  const freshSkip = { 'schedule-gate': { result: 'success', outputs: { run: 'true' } }, changes: { result: 'skipped' } };
  assert.notEqual(run(freshSkip, 'schedule'), 0, 'a substantial weekly run must not skip classification');
  const failedAge = { 'schedule-gate': { result: 'failure' }, changes: { result: 'skipped' } };
  assert.notEqual(run(failedAge, 'schedule'), 0, 'unreadable schedule gate must not skip the regression');
  for (const result of ['failure', 'cancelled', 'skipped', undefined]) {
    const broken = structuredClone(full); broken.changes.result = result;
    assert.notEqual(run(broken), 0, `changes owns mandatory repository/cache checks: ${result}`);
  }
  const styles = structuredClone(full);
  Object.assign(styles.changes.outputs, ciOutputs({scope:'admin-styles',migration:false,moving:false,gateway:false,draft:false,browser:'required'}));
  styles['browser-regression'].result='success'; styles['gateway-container'].result='skipped'; styles['migration-readiness'].result='skipped';
  assert.equal(run(styles),0,'Admin CSS requires UI/build and Chrome');
  for (const browser of ['none','advisory',undefined]) {
    const broken=structuredClone(styles); broken.changes.outputs.browser=browser; broken['browser-regression'].result='skipped';
    assert.notEqual(run(broken),0,'Admin CSS cannot downgrade browser acceptance: '+browser);
  }
  for (const legs of [[],['studio-admin-contracts'],['access-presentation'],['studio-admin-contracts','studio-admin-contracts'],['studio-admin-contracts','unknown']]) {
    const broken=structuredClone(styles); broken.changes.outputs.legs=JSON.stringify(legs);
    assert.notEqual(run(broken),0,'Admin CSS cannot lose a UI/build leg: '+JSON.stringify(legs));
  }
  for (const job of ['dealer-regression','browser-regression']) for (const result of ['failure','cancelled','skipped',undefined]) {
    const broken=structuredClone(styles); broken[job].result=result; assert.notEqual(run(broken),0,`Admin CSS requires ${job}: ${result}`);
  }
  const draftStyles=structuredClone(styles); draftStyles.changes.outputs.draft='true'; draftStyles.changes.outputs.heavy='false'; draftStyles.changes.outputs.browser='none';
  draftStyles.targeted.result='success'; draftStyles['dealer-regression'].result='skipped'; draftStyles['browser-regression'].result='skipped';
  assert.equal(run(draftStyles),0,'draft remains targeted with no required check named CI');
  const docs = structuredClone(full); docs.changes.outputs.scope='documentation'; docs.changes.outputs.migration='false'; docs.changes.outputs.gateway='false'; docs.changes.outputs.legs='[]'; docs.documentation.result='success';
  docs.changes.outputs.browser='none'; docs['browser-regression'].result='skipped';
  docs['dealer-regression'].result='skipped'; delete docs['dealer-regression'].outputs;
  docs['gateway-container'].result='skipped'; docs['migration-readiness'].result='skipped';
  assert.equal(run(docs),0);
  // Advisory is not in CI.needs: its absence or unfinished result cannot delay the gate.
  for (const result of ['in_progress','failure','cancelled','skipped',undefined]) {
    const advisory=structuredClone(full); advisory['browser-advisory']={result}; assert.equal(run(advisory),0,'advisory Chrome does not block: '+result);
  }
  for (const result of ['success','failure','cancelled',undefined]) {
    const broken=structuredClone(full); broken['browser-regression'].result=result; assert.notEqual(run(broken),0,'required job must skip in advisory mode: '+result);
  }
  for (const value of ['',undefined,'unknown',true,'false']) {
    const broken=structuredClone(full); broken.changes.outputs.browser=value; assert.notEqual(run(broken),0,'unreported browser selection is rejected: '+value);
  }
  for (const mode of ['required','advisory']) {
    const contradictory=structuredClone(docs); contradictory.changes.outputs.browser=mode; contradictory['browser-regression'].result='success';
    assert.notEqual(run(contradictory),0,'documentation runs no Chrome acceptance: '+mode);
  }
  // Nightly, weekly and manual runs require Chrome.
  const nightly = structuredClone(full); nightly.changes.outputs.browser='required'; nightly.changes.outputs.moving='true'; nightly['moving-worker'].result='success'; nightly['browser-regression'].result='success';
  assert.equal(run(nightly),0);
  for (const result of ['failure','cancelled','skipped',undefined]) {
    const broken=structuredClone(nightly); broken['browser-regression'].result=result; assert.notEqual(run(broken),0,'required Chrome: '+result);
  }
  const noBrowserJob=structuredClone(nightly); delete noBrowserJob['browser-regression']; assert.notEqual(run(noBrowserJob),0);
  // Selection none: the job must not have run at all.
  for (const result of ['success','failure']) {
    const broken=structuredClone(full); broken.changes.outputs.browser='none'; broken['browser-regression'].result=result; assert.notEqual(run(broken),0,'browser ran against the classification: '+result);
  }
  // Push main (cheap integration): documentation, readiness, gateway when classified; no regression.
  const main = structuredClone(docs);
  Object.assign(main.changes.outputs, { scope: 'integration', heavy: 'false', migration: 'true', moving: 'false', gateway: 'false', browser: 'none', legs: '[]' });
  main.documentation.result = 'success';
  main['migration-readiness'].result = 'success';
  main['dealer-regression'].result = 'skipped';
  main['browser-regression'].result = 'skipped';
  assert.equal(run(main), 0, 'push main passes on cheap integration');
  const mainGateway = structuredClone(main); mainGateway.changes.outputs.gateway='true'; mainGateway['gateway-container'].result='success';
  assert.equal(run(mainGateway),0,'push main builds the Gateway image when its inputs changed');
  for (const result of ['skipped','failure','cancelled',undefined]) {
    const broken=structuredClone(mainGateway); broken['gateway-container'].result=result; assert.notEqual(run(broken),0,'main gateway: '+result);
  }
  for (const job of ['documentation','migration-readiness']) for (const result of ['skipped','failure','cancelled',undefined]) {
    const broken=structuredClone(main); broken[job].result=result; assert.notEqual(run(broken),0,`main ${job}: ${result}`);
  }
  for (const job of ['dealer-regression','browser-regression']) {
    const broken=structuredClone(main); broken[job]={result:'success'}; assert.notEqual(run(broken),0,`main must not run ${job}`);
  }
  const mainDraft=structuredClone(main); mainDraft.changes.outputs.draft='true'; assert.notEqual(run(mainDraft),0,'a push is never a draft');
  const mainNoReadiness=structuredClone(main); mainNoReadiness.changes.outputs.migration='false'; mainNoReadiness['migration-readiness'].result='skipped';
  assert.notEqual(run(mainNoReadiness),0,'every push to main checks the live migration ledger');
  const client = structuredClone(full); client.changes.outputs.migration='false';
  client['migration-readiness'].result='skipped';
  assert.equal(run(client),0,'client-only changes need no production access');
  // Gateway container: required exactly when the classifier asked for it.
  const noGateway = structuredClone(full); noGateway.changes.outputs.gateway='false'; noGateway['gateway-container'].result='skipped';
  assert.equal(run(noGateway),0,'an unchanged Gateway image needs no build');
  for (const result of ['success','failure','cancelled',undefined]) {
    const broken=structuredClone(noGateway); broken['gateway-container'].result=result; assert.notEqual(run(broken),0,'gateway ran against the classification: '+result);
  }
  for (const value of ['',undefined,'unknown',true]) {
    const broken=structuredClone(full); broken.changes.outputs.gateway=value; assert.notEqual(run(broken),0,'unreported gateway selection is rejected');
  }
  // Narrow scope: only its legs ran.
  const deploy = structuredClone(full); deploy.changes.outputs.scope='openclaw-deploy'; deploy.changes.outputs.legs=JSON.stringify(SCOPE_LEGS['openclaw-deploy']);
  deploy.changes.outputs.browser='none'; deploy['browser-regression'].result='skipped';
  assert.equal(run(deploy),0,'openclaw-deploy requires its legs and the Gateway container');
  const deployNoGateway = structuredClone(deploy); deployNoGateway.changes.outputs.gateway='false'; deployNoGateway['gateway-container'].result='skipped';
  assert.equal(run(deployNoGateway),0);
  for (const result of ['failure','cancelled','skipped',undefined]) {
    const broken=structuredClone(deploy); broken['dealer-regression'].result=result; assert.notEqual(run(broken),0,'narrow scope still needs its legs: '+result);
  }
  for (const legs of ['','not json','{}','[1]','[""]',undefined]) {
    const broken=structuredClone(full); broken.changes.outputs.legs=legs; assert.notEqual(run(broken),0,'malformed leg list: '+legs);
  }
  const emptyFull = structuredClone(full); emptyFull.changes.outputs.legs='[]'; emptyFull['dealer-regression'].result='skipped';
  assert.notEqual(run(emptyFull),0,'a full scope without legs verifies nothing');
  // Draft runs: only the targeted job (or documentation) may run; the gate is not named CI there.
  const draft = structuredClone(full); draft.changes.outputs.draft='true'; draft.changes.outputs.heavy='false'; draft.changes.outputs.browser='none'; draft.targeted.result='success';
  for (const job of ['dealer-regression','browser-regression','gateway-container','migration-readiness']) { draft[job].result='skipped'; delete draft[job].outputs; }
  assert.equal(run(draft),0,'a draft passes on the targeted job alone');
  const draftDocs = structuredClone(docs); draftDocs.changes.outputs.draft='true'; draftDocs.changes.outputs.heavy='false';
  assert.equal(run(draftDocs),0,'a documentation draft passes on the documentation job');
  for (const result of ['failure','cancelled','skipped',undefined]) {
    const broken=structuredClone(draft); broken.targeted.result=result; assert.notEqual(run(broken),0,'draft targeted: '+result);
    const brokenDocs=structuredClone(draftDocs); brokenDocs.documentation.result=result; assert.notEqual(run(brokenDocs),0,'draft documentation: '+result);
  }
  for (const job of ['dealer-regression','browser-regression','gateway-container','migration-readiness','moving-worker','documentation']) {
    for (const result of ['success','failure']) {
      const broken=structuredClone(draft); broken[job].result=result; assert.notEqual(run(broken),0,`a draft must not run ${job} (${result})`);
    }
  }
  const draftAdvisory=structuredClone(draft); draftAdvisory.changes.outputs.browser='advisory'; assert.notEqual(run(draftAdvisory),0,'a draft selects no Chrome acceptance');
  for (const value of ['',undefined,'unknown',true,'yes']) {
    const broken=structuredClone(full); broken.changes.outputs.draft=value; assert.notEqual(run(broken),0,'unreported draft selection is rejected');
  }
  // A ready run never accepts the targeted job in place of regression.
  const readyTargeted = structuredClone(full); readyTargeted.targeted.result='success';
  assert.notEqual(run(readyTargeted),0);
  const readyNoRegression = structuredClone(full); readyNoRegression.targeted.result='success'; readyNoRegression['dealer-regression'].result='skipped'; delete readyNoRegression['dealer-regression'].outputs;
  assert.notEqual(run(readyNoRegression),0);
  for (const result of [undefined,'','skipped','failure','cancelled']) {
    const broken=structuredClone(full); broken['migration-readiness'].result=result;
    assert.notEqual(run(broken),0,'required readiness must have a successful job: '+result);
  }
  const unreportedReadiness=structuredClone(full); delete unreportedReadiness['migration-readiness'];
  assert.notEqual(run(unreportedReadiness),0);
  for (const value of [undefined,'','unknown',true,false]) {
    const broken=structuredClone(full); broken.changes.outputs.migration=value;
    assert.notEqual(run(broken),0,'unreported or malformed migration selection is rejected');
  }
  const inconsistentDocs=structuredClone(docs); inconsistentDocs.changes.outputs.migration='true';
  assert.notEqual(run(inconsistentDocs),0,'documentation cannot claim to have run required readiness');
  const docsWithLegs=structuredClone(docs); docsWithLegs.changes.outputs.legs=allLegs;
  assert.notEqual(run(docsWithLegs),0,'documentation scope and a leg list contradict each other');
  const readiness = yaml.split('\n  migration-readiness:\n')[1]?.split('\n  moving-worker:')[0];
  assert.ok(readiness?.includes('run: node tools/check-migration-readiness.mjs'));
  assert.ok(readiness.includes('CROUPIER_GAME_DATABASE_URL: $'+'{{ secrets.CROUPIER_GAME_DATABASE_URL }}'));
  assert.doesNotMatch(readiness,/continue-on-error:/);
  assert.equal(yaml.match(/secrets\.CROUPIER_GAME_DATABASE_URL/g)?.length,1,'only the readiness job receives production access');
  const ifLine=readiness.match(/\n    if: (.+)\n/)?.[1];
  assert.equal(ifLine, 'always() && needs.changes.result == \'success\'');
  assert.match(readiness, /Refuse production ledger access on fork PRs/);
  assert.match(readiness, /github\.event\.pull_request\.head\.repo\.fork/);
  const condition=ifLine.startsWith('${{') ? ifLine.replace(/^\$\{\{\s*/,'').replace(/\s*\}\}$/,'') : ifLine;
  assert.equal(runInNewContext(condition,{always:()=>true,needs:{changes:{result:'success'}}}), true);
  assert.equal(runInNewContext(condition,{always:()=>true,needs:{changes:{result:'failure'}}}), false);
  for (const migration of ['true','false']) {
    const result=structuredClone(full); result.changes.outputs.migration=migration;
    result['migration-readiness'].result=migration==='true'?'success':'success';
    assert.equal(run(result), 0, 'readiness may no-op with success when it is not required: '+migration);
  }
  for (const job of ['dealer-regression','gateway-container']) {
    const missing=structuredClone(full); delete missing[job]; assert.notEqual(run(missing),0,job);
    for (const result of ['failure','cancelled','skipped']) {
      const broken=structuredClone(full); broken[job].result=result; assert.notEqual(run(broken),0,job+' '+result);
    }
  }
  for (const result of ['failure','cancelled','skipped']) {
    const missingDocs=structuredClone(docs); missingDocs.documentation.result=result; assert.notEqual(run(missingDocs),0);
    const broken=structuredClone(docs); broken.changes.result=result; assert.notEqual(run(broken),0);
  }
  const moving = structuredClone(full); moving.changes.outputs.moving='true'; moving['moving-worker'].result='success';
  assert.equal(run(moving),0);
  for (const result of ['failure','cancelled','skipped',undefined]) {
    const broken=structuredClone(moving); broken['moving-worker'].result=result; assert.notEqual(run(broken),0);
  }
  for (const value of ['',undefined,'unknown']) {
    const broken=structuredClone(full); broken.changes.outputs.moving=value; assert.notEqual(run(broken),0);
  }
  const unreported=structuredClone(full); delete unreported['moving-worker']; assert.notEqual(run(unreported),0);
  assert.notEqual(run({}),0);
  // Draft runs are not the required check: the gate job is renamed, so CI stays missing on that head.
  const gate = yaml.split('\n  ci:\n')[1];
  assert.match(gate, /^    name: \$\{\{ needs\.changes\.outputs\.draft == 'true' && 'CI \(utkast\)' \|\| 'CI' \}\}\n/, 'only ready runs report the check named CI');
  for (const [draftFlag, expected] of [['true','CI (utkast)'],['false','CI'],['','CI'],[undefined,'CI']]) {
    const name = runInNewContext("draft == 'true' && 'CI (utkast)' || 'CI'", { draft: draftFlag });
    assert.equal(name, expected);
  }
});

test('migration readiness reads the preview ledger on preview runs, production otherwise, with no fallback to production', () => {
  const yaml = readFileSync(new URL('../../.github/workflows/croupier.yml',import.meta.url),'utf8').replaceAll('\r\n', '\n');
  const readiness = yaml.split('\n  migration-readiness:\n')[1]?.split('\n  moving-worker:')[0];
  assert.ok(readiness, 'the readiness job must exist');
  const steps = readiness.split('\n      - ').slice(1).map(step => '      - ' + step);
  const named = name => {
    const found = steps.filter(step => step.startsWith(`      - name: ${name}\n`));
    assert.equal(found.length, 1, 'exactly one step: ' + name);
    return found[0];
  };
  // No expression anywhere in the workflow may pick a secret with a || reserve: a && b || c returns c when b is empty.
  for (const expression of yaml.match(/\$\{\{[^}]*\}\}/g) ?? []) {
    if (expression.includes('secrets.')) assert.doesNotMatch(expression, /\|\||&&/, 'a secret is never chosen with && / ||: ' + expression);
  }
  assert.equal(yaml.match(/secrets\.CROUPIER_PREVIEW_DATABASE_URL/g)?.length, 2, 'the preview secret is read only by the readiness job (presence check and preview step)');
  assert.equal(readiness.match(/secrets\.CROUPIER_PREVIEW_DATABASE_URL/g)?.length, 2);
  const preview = named('Studio migration readiness (preview ledger)');
  const production = named('Studio migration readiness (production ledger)');
  assert.ok(preview.includes("\n        if: needs.changes.outputs.migration == 'true' && needs.changes.outputs.draft != 'true' && steps.ledger.outputs.environment == 'preview'\n"));
  assert.ok(preview.includes('CROUPIER_GAME_DATABASE_URL: $'+'{{ secrets.CROUPIER_PREVIEW_DATABASE_URL }}'));
  assert.doesNotMatch(preview, /secrets\.CROUPIER_GAME_DATABASE_URL/, 'the preview step never receives production credentials');
  assert.ok(production.includes("\n        if: needs.changes.outputs.migration == 'true' && needs.changes.outputs.draft != 'true' && steps.ledger.outputs.environment == 'production'\n"));
  assert.ok(production.includes('CROUPIER_GAME_DATABASE_URL: $'+'{{ secrets.CROUPIER_GAME_DATABASE_URL }}'));
  assert.doesNotMatch(production, /CROUPIER_PREVIEW_DATABASE_URL/);
  for (const step of [preview, production]) assert.ok(step.includes('\n        run: node tools/check-migration-readiness.mjs\n'));
  const select = named('Select the migration ledger (preview or production)');
  assert.ok(steps.indexOf(select) < steps.indexOf(preview) && steps.indexOf(select) < steps.indexOf(production), 'the ledger is chosen before readiness runs');
  assert.ok(select.includes('\n        id: ledger\n') && select.includes('\n        shell: bash\n'));
  assert.ok(select.includes("PREVIEW_SECRET_SET: $"+"{{ secrets.CROUPIER_PREVIEW_DATABASE_URL != '' }}"), 'the selector sees only whether the preview secret exists');
  assert.doesNotMatch(select, /secrets\.CROUPIER_GAME_DATABASE_URL/);
  const script = select.split('\n        run: |\n')[1]?.split('\n').map(line => line.slice(10)).join('\n');
  assert.ok(script?.includes('GITHUB_OUTPUT'), 'the selector script must be extractable');
  const root = mkdtempSync(join(tmpdir(), 'ci-ledger-'));
  try {
    let n = 0;
    const choose = (env) => {
      const output = join(root, `output-${n++}`);
      writeFileSync(output, '');
      const shell = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : '/bin/bash';
      const result = spawnSync(shell, ['-c', script], {encoding: 'utf8', env: {PATH: process.env.PATH, GITHUB_OUTPUT: output, GITHUB_REF: '', GITHUB_BASE_REF: '', ...env}});
      assert.ifError(result.error);
      return {status: result.status, output: readFileSync(output, 'utf8'), log: result.stdout + result.stderr};
    };
    const cases = [
      [{GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/preview'}, 'preview'],
      [{GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/preview'}, 'preview'],
      [{GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/7/merge', GITHUB_BASE_REF: 'preview'}, 'preview'],
      [{GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main'}, 'production'],
      [{GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/7/merge', GITHUB_BASE_REF: 'main'}, 'production'],
      [{GITHUB_EVENT_NAME: 'schedule', GITHUB_REF: 'refs/heads/main'}, 'production'],
      [{GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main'}, 'production'],
      [{GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/jakob/codex-fixture'}, 'production'],
      [{GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/tags/preview'}, 'production'],
      [{GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/heads/preview', GITHUB_BASE_REF: 'main'}, 'production'],
    ];
    for (const [context, ledger] of cases) {
      const chosen = choose({...context, PREVIEW_SECRET_SET: 'true'});
      assert.equal(chosen.status, 0, JSON.stringify(context));
      assert.equal(chosen.output, `environment=${ledger}\n`, 'ledger for ' + JSON.stringify(context));
      const missing = choose({...context, PREVIEW_SECRET_SET: 'false'});
      if (ledger === 'production') {
        assert.equal(missing.status, 0, 'production does not need the preview secret');
        assert.equal(missing.output, 'environment=production\n');
      } else {
        assert.equal(missing.status, 1, 'a missing preview secret fails: ' + JSON.stringify(context));
        assert.equal(missing.output, '', 'a missing preview secret selects no ledger at all');
        assert.match(missing.log, /::error title=Preview migration readiness::.*CROUPIER_PREVIEW_DATABASE_URL/);
      }
    }
  } finally { rmSync(root, {recursive: true, force: true}); }
});

test('classifier rejects an unavailable or incompatible preinstalled Node runtime', () => {
  const yaml = readFileSync(new URL('../../.github/workflows/croupier.yml',import.meta.url),'utf8').replaceAll('\r\n','\n');
  const changes = yaml.split('  changes:\n')[1]?.split('  documentation:\n')[0];
  assert.ok(changes);
  assert.doesNotMatch(changes,/actions\/setup-node/);
  const changesSteps = changes.split('\n    steps:\n')[1];
  assert.ok(changesSteps, 'the classifier job must have steps');
  assert.doesNotMatch(changesSteps,/^\s+(?:if|continue-on-error):/m,'classifier and runtime checks must remain mandatory');
  const guard = changes.match(/- name: Verify preinstalled Node 24\n\s+run: node -e "([^"\n]+)"/)?.[1];
  assert.ok(guard,'the installed runtime must be checked before running policy code');
  assert.ok(changes.indexOf('Verify preinstalled Node 24') < changes.indexOf('Verify CI selection and final gate'));
  for (const version of ['24.21.0','24.22.0']) runInNewContext(guard,{process:{versions:{node:version}}});
  for (const version of ['','22.23.1','25.0.0']) {
    assert.throws(()=>runInNewContext(guard,{process:{versions:{node:version}}}),/Preinstalled Node 24 is required/);
  }
  const shell = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : '/bin/bash';
  const unavailable = spawnSync(shell,['--noprofile','--norc','-e','-o','pipefail','-c',
    'node() { return 127; }\nnode -e "' + guard + '"\necho classifier-continued'],{encoding:'utf8'});
  assert.ifError(unavailable.error);
  assert.equal(unavailable.status,127);
  assert.equal(unavailable.stdout,'','an unavailable runtime must not continue classification');
});

test('sparse checkout retains the full commit diff and every policy dependency', () => {
  const yaml = readFileSync(new URL('../../.github/workflows/croupier.yml',import.meta.url),'utf8').replaceAll('\r\n','\n');
  const changes = yaml.split('  changes:\n')[1]?.split('  documentation:\n')[0];
  assert.match(changes,/runs-on: ubuntu-slim/);
  assert.match(changes,/fetch-depth: 2/);
  assert.match(changes,/sparse-checkout-cone-mode: false/);
  assert.doesNotMatch(changes,/^\s+filter:/m,'filter overrides checkout sparse patterns');
  assert.doesNotMatch(changes,/^\s+(?:ref|repository):/m,'checkout must retain the event repository and commit');
  const files = changes.match(/sparse-checkout: \|\n((?:            [^\n]+\n)+)/)?.[1].trim().split('\n').map(line=>line.trim());
  assert.ok(files?.length, 'sparse checkout must declare its policy inputs');
  // The classifier job itself runs every policy test in this sparse checkout, so a
  // missing policy input fails CI there; this fixture proves selection and fail-closed
  // classification without re-running the whole file inside it.
  const root = mkdtempSync(join(tmpdir(),'ci-sparse-policy-'));
  const env = {...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:process.platform==='win32'?'NUL':'/dev/null'};
  for (const key of Object.keys(env)) if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES)$/.test(key)) delete env[key];
  const git = (...args)=>execFileSync('git',args,{cwd:root,env,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  const put = (path,text)=>{mkdirSync(join(root,...path.split('/').slice(0,-1)),{recursive:true});writeFileSync(join(root,path),text);};
  const commit = message=>{git('add','.');git('commit','-qm',message);};
  try {
    git('init','-q','-b','main');git('config','user.name','CI fixture');git('config','user.email','ci@example.invalid');git('config','core.hooksPath',join(root,'no-hooks'));
    for (const path of files) put(path,readFileSync(new URL('../../'+path,import.meta.url),'utf8'));
    put('services/moving-gpu-worker/serverless.py','worker = 1\n');
    put('services/game/server.mjs','export const version=1;\n');
    put('outside/runtime.mjs','export const version=1;\n');
    put('README.md','base\n');
    commit('base');const base=git('rev-parse','HEAD');
    const cases = [
      {path:'services/moving-gpu-worker/serverless.py',expected:cheapUncertain},
      {path:'services/game/server.mjs',expected:cheapUncertain},
      {path:'outside/runtime.mjs',expected:cheapUncertain},
      {path:'services/moving-gpu-worker/serverless.py',remove:true,expected:cheapUncertain},
      {path:'outside/runtime.mjs',rename:true,expected:cheapUncertain},
      {path:'README.md',expected:{scope:'documentation',migration:false,moving:false,gateway:false,draft:false,browser:'none',heavy:false}},
    ];
    for (const [index,item] of cases.entries()) {
      const branch='case-'+index;git('checkout','-qb',branch,base);
      if (item.remove) git('rm',item.path);
      else if (item.rename) {mkdirSync(join(root,'docs'));git('mv',item.path,'docs/runtime.md');}
      else put(item.path,'changed\n');
      commit(branch);git('checkout','-B','main',base);git('merge','--no-ff',branch,'-m','fixture merge');
      item.head=git('rev-parse','HEAD');
    }
    git('sparse-checkout','set','--no-cone',...files.map(path=>'/'+path));
    for (const item of cases) {
      git('checkout','--detach',item.head);
      assert.throws(()=>readFileSync(join(root,item.path)),{code:'ENOENT'},'changed product/prose files must actually be absent');
      const pr={GITHUB_EVENT_NAME:'pull_request',GITHUB_REF:'refs/pull/1/merge',GITHUB_SHA:item.head};
      assert.deepEqual(ciSelection({cwd:root,env:pr}),item.expected,item.path);
      for (const invalid of [{GITHUB_REF:'refs/heads/main'},{GITHUB_SHA:'0'.repeat(40)}]) {
        assert.deepEqual(ciSelection({cwd:root,env:{...pr,...invalid}}),cheapUncertain,'uncertain PR identity stays cheap and fail-closes readiness');
      }
      assert.deepEqual(ciSelection({cwd:root,env:{...pr,GITHUB_EVENT_NAME:'unknown'}}),complete,'unknown events still verify the complete product');
    }
    rmSync(join(root,'tools','documentation-paths.mjs'));
    const missing = spawnSync(process.execPath,['tools/ci-changes.mjs'],{
      cwd:root,env:{...env,GITHUB_EVENT_NAME:'pull_request',GITHUB_REF:'refs/pull/1/merge',GITHUB_SHA:git('rev-parse','HEAD')},encoding:'utf8',
    });
    assert.ifError(missing.error);
    assert.notEqual(missing.status,0,'a missing transitive dependency must fail the classifier');
    assert.match(missing.stderr,/ERR_MODULE_NOT_FOUND|Cannot find module/);
  } finally { rmSync(root,{recursive:true,force:true}); }
});
