import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  parseStagedChanges, readStagedChanges, readCommittedChanges, readMergeHead, verificationMode, parseArgs, runChecks, isolatedGitEnvironment, checkPlan, focusedTests, changesTestRegistration,
  describeCheck, SOURCE_CONSUMER_LIMIT, SOURCE_CONSUMER_SEARCH_LIMIT,
} from '../../tools/precommit-checks.mjs';

const change = (path, status = 'M') => ({ path, status });
const mode = changes => verificationMode(changes, { env: {} });

test('documentation and indexing-only changes use quick checks', () => {
  assert.equal(mode([
    change('docs/history/JOHN-HANDOFF-2026-10.md'), change('README.md'),
    change('.ignore'), change('.cursorignore'),
    change('docs/obsolete.md', 'D'),
  ]), 'documentation');
});

test('reviewed folder guides use quick checks without exempting sibling code or arbitrary README files', () => {
  const guides = [
    'apps/web/README.md', 'apps/admin/README.md',
    'apps/admin/docs/new-guide.md',
    'packages/presentation/README.md', 'apps/admin/client/README.md',
    'tools/system-map/README.md', 'ops/cloud/CONTAINER-CONTEXT.md', 'ops/cloud/README.md',
    'START-HERE.md', 'inbox/README.md',
    'services/game/README.md', 'services/game/public/README.md', 'services/game/storage/README.md',
  ];
  for (const status of ['A', 'M', 'D']) {
    assert.equal(mode(guides.map(path => change(path, status))), 'documentation', status);
  }
  for (const path of [
    'tools/system-map/build.sh', 'apps/admin/client/build.mjs',
    'inbox/people.json', 'ops/cloud/deploy/README.md', 'docs/history/run.mjs',
    'services/game/.github/workflows/checks.yml',
    'services/game/speech/auth.mjs', 'services/game/storage/package.json',
    'tools/system-map/runtime-bundle/README.md', 'services/game/public/lab/README.md',
    'web/../tools/system-map/README.md', 'web\\README.md',
  ]) {
    assert.equal(mode([...guides.map(path => change(path)), change(path)]), 'focused', path);
  }
  assert.equal(mode([change('services/game/README.md', 'T')]), 'focused', 'guide symlink/type changes');
});

test('local code and deletions use focused checks; only CI or explicit full runs the complete product', () => {
  for (const path of [
    'services/game/public/app.mjs', 'test/access/player-auth.mjs', 'docs/dealer-sync-baseline.json',
    'services/openclaw/lab/deploy/runtime-bundle/knowledge/croupier-model.md',
    'content/staging/REVIEW.md', '.dockerignore', '.gitignore',
    'apps/admin/.env.example', '.githooks/pre-commit', 'tools/precommit-checks.mjs',
    '.agents/skills/ping-croupier/SKILL.md', 'package.json',
    'docs/../web/player.md', 'docs\\guide.md',
  ]) {
    assert.equal(mode([change('docs/NEXT-AGENT.md'), change(path, 'D')]), 'focused', path);
  }
  assert.equal(mode([change('docs/README.md', 'T')]), 'focused', 'symlink/type changes');
  assert.deepEqual(checkPlan(mode([])), [['git', 'diff', '--cached', '--check']], 'empty index needs no full build');
});

test('CI and explicit --full cannot take the quick path', () => {
  const changes = [change('docs/NEXT-AGENT.md')];
  for (const options of [{ env: { CI: 'true' } }, { env: { GITHUB_ACTIONS: 'true' } }, { forceFull: true, env: {} }]) {
    assert.equal(verificationMode(changes, options), 'full');
  }
  assert.deepEqual(parseArgs(['--full', '--plan']), { forceFull: true, planOnly: true, prDiff: false });
  assert.deepEqual(parseArgs(['--pr-diff']), { forceFull: false, planOnly: false, prDiff: true });
  assert.throws(() => parseArgs(['--skip']), /Usage/);
  assert.throws(() => parseArgs(['--full', '--pr-diff']), /Usage/);
});

test('--pr-diff plans targeted checks on the committed merge diff, never the full product, even in CI', async () => {
  await fixture(async root => {
    const commit = message => git(root, ['-c', 'user.name=Hook Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', message]);
    await mkdir(join(root, 'docs'));
    await writeFile(join(root, 'docs', 'guide.md'), 'guide\n');
    git(root, ['add', '-A']); commit('base');
    await mkdir(join(root, 'apps', 'admin', 'lib'), { recursive: true });
    await writeFile(join(root, 'apps', 'admin', 'lib', 'room.mjs'), 'export {};\n');
    git(root, ['add', '-A']); commit('code');
    assert.deepEqual(readCommittedChanges(root), [change('apps/admin/lib/room.mjs', 'A')]);
    assert.deepEqual(readStagedChanges(root), [], 'the index is not what --pr-diff reads');
    const plan = checkPlan('focused', { changes: readCommittedChanges(root), root, committed: true });
    assert.deepEqual(plan[0], ['git', 'diff', '--check', 'HEAD^1', 'HEAD']);
    assert.ok(plan.every(args => !args.includes('--cached')), 'no index reads on a committed range');
    assert.ok(plan.some(args => args.includes('--check') && args.includes('apps/admin/lib/room.mjs')));
    assert.ok(plan.every(args => !args.includes('.githooks/pre-commit-full')));
    assert.equal(await runChecks(plan, { cwd: root, log: () => {} }), 0);
    const unreadable = await mkdtemp(join(tmpdir(), 'croupier-hook-nocommit-'));
    try { assert.throws(() => readCommittedChanges(unreadable), /Cannot inspect committed changes/); }
    finally { await rm(unreadable, { recursive: true, force: true }); }
    // The real CLI in a CI-like environment: focused, not full.
    await mkdir(join(root, 'tools'));
    for (const name of ['precommit-checks.mjs', 'documentation-paths.mjs']) {
      await writeFile(join(root, 'tools', name), await readFile(new URL('../../tools/' + name, import.meta.url)));
    }
    const env = { ...isolatedGitEnvironment(), CI: 'true', GITHUB_ACTIONS: 'true' };
    const result = spawnSync(process.execPath, ['tools/precommit-checks.mjs', '--pr-diff', '--plan'], { cwd: root, env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.mode, 'focused');
    assert.deepEqual(parsed.commands[0], ['git', 'diff', '--check', 'HEAD^1', 'HEAD']);
    assert.ok(parsed.commands.every(args => !args.includes('.githooks/pre-commit-full')));
  });
});

test('test additions, deletions, moves and runner changes check registrations against the commit index', () => {
  for (const path of ['test/new-rule.mjs', 'apps/admin/test/new.test.mjs', 'apps/admin/components/panel.test.mjs',
    'services/openclaw/lab/deploy/new.test.mjs', 'packages/presentation/test/contract.mjs', 'ops/cloud/test/image.test.mjs', 'apps/web/test/landing.mjs']) {
    for (const status of ['A', 'D', 'T']) assert.equal(changesTestRegistration([change(path, status)]), true, `${path} ${status}`);
    assert.equal(changesTestRegistration([change(path, 'M')]), false, `${path} modified`);
  }
  for (const path of ['test/fixtures/helper.mjs', 'apps/admin/test/fixtures/cloud.mjs', 'docs/test/notes.md', 'services/game/server.mjs',
    'apps/admin/lib/room.mjs', 'services/moving-gpu-worker/tests/test_bank.py']) {
    assert.equal(changesTestRegistration([change(path, 'A')]), false, path);
  }
  assert.equal(changesTestRegistration([change('apps/worker/checks.mjs', 'D')]), true, 'explicit node --test supports nonstandard names');
  const audit = [process.execPath, 'tools/check-orphan-tests.mjs', '--cached'];
  for (const path of ['.githooks/pre-commit-full', '.github/workflows/test.yml', 'apps/worker/package.json',
    'tools/check-orphan-tests.mjs', 'tools/orphan-tests-exceptions.json']) {
    for (const status of ['A', 'M', 'D']) {
      assert.equal(changesTestRegistration([change(path, status)]), true, `${path} ${status}`);
    }
  }
  assert.ok(checkPlan('focused', { changes: [change('.githooks/pre-commit-full')] }).some(args => args.join(' ') === audit.join(' ')));
  for (const changes of [[change('test/new-rule.mjs', 'A')], [change('test/old-rule.mjs', 'D')],
    [change('test/old-rule.mjs', 'D'), change('test/new-rule.mjs', 'A')]]) {
    assert.ok(checkPlan('focused', { changes }).some(args => args.join(' ') === audit.join(' ')));
    const committed = checkPlan('focused', { changes, committed: true }).find(args => args[1] === 'tools/check-orphan-tests.mjs');
    assert.deepEqual(committed, audit.slice(0, -1), 'committed CI uses the checkout, not a local index');
  }
  assert.ok(checkPlan('focused', { changes: [change('test/new-rule.mjs', 'M')] }).every(args => args.join(' ') !== audit.join(' ')));
  assert.ok(checkPlan('documentation', { changes: [change('docs/test/x.md', 'A')] }).every(args => args.join(' ') !== audit.join(' ')));
});

test('the focused hook runs the environment guard for changed source files, not for prose', () => {
  const guard = [process.execPath, 'tools/check-environment-variables.mjs'].join(' ');
  const runs = plan => plan.filter(args => args.join(' ') === guard).length;
  for (const path of ['services/game/server.mjs', 'apps/admin/next.config.mjs', 'test/new-rule.mjs', 'vercel.json']) {
    assert.equal(runs(checkPlan('focused', { changes: [change(path)] })), 1, path);
  }
  assert.equal(runs(checkPlan('focused', { changes: [change('docs/guide.md')] })), 0);
  assert.equal(runs(checkPlan('documentation', { changes: [change('docs/environment-variables.json')] })), 1);
  assert.equal(runs(checkPlan('documentation', { changes: [change('docs/guide.md')] })), 0);
});

test('the focused hook checks the GHCR image ledger for its own files and for files that lock a worker image or are named in it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'image-ledger-plan-'));
  try {
    await mkdir(join(root, 'tools'), { recursive: true });
    await mkdir(join(root, 'docs/operations'), { recursive: true });
    await mkdir(join(root, 'services/prep'), { recursive: true });
    await writeFile(join(root, 'tools/image-inventory.mjs'), '');
    await writeFile(join(root, 'docs/operations/images.json'), JSON.stringify({ versions: [{ usedBy: ['services/prep/old.py'] }] }));
    await writeFile(join(root, 'services/prep/Dockerfile'), `FROM ghcr.io/jakeminator123/moving-gpu-worker@sha256:${'e'.repeat(64)}\n`);
    await writeFile(join(root, 'services/prep/other.py'), 'print(1)\n');
    const guard = [process.execPath, 'tools/image-inventory.mjs', '--check'].join(' ');
    const runs = (mode, path, status = 'M') => checkPlan(mode, { changes: [change(path, status)], root }).filter(args => args.join(' ') === guard).length;
    for (const path of ['tools/image-inventory.mjs', 'docs/operations/images.json', 'services/prep/Dockerfile']) assert.equal(runs('focused', path), 1, path);
    assert.equal(runs('focused', 'services/prep/old.py', 'D'), 1, 'a deleted file the ledger names');
    assert.equal(runs('documentation', 'docs/operations/IMAGES.md'), 1);
    assert.equal(runs('focused', 'services/prep/other.py'), 0);
    assert.equal(runs('documentation', 'docs/guide.md'), 0);
    assert.equal(describeCheck([process.execPath, 'tools/image-inventory.mjs', '--check']).name, 'GPU-images i GHCR (docs/operations/images.json)');
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('the focused hook checks Admin\'s import graph for Admin source, modules it can reach and the check itself, not for prose or tests', () => {
  const guard = [process.execPath, 'tools/check-admin-imports.mjs'].join(' ');
  const runs = plan => plan.filter(args => args.join(' ') === guard).length;
  for (const path of ['apps/admin/lib/dealers/talbank-bank.mjs', 'apps/admin/app/api/jobs/[[...path]]/route.ts', 'apps/admin/components/admin/kit.tsx',
    'services/game/storage/blob-media.mjs', 'packages/presentation/server/record.mjs', 'ops/neon-studio/provenance.mjs', 'tools/check-admin-imports.mjs']) {
    assert.equal(runs(checkPlan('focused', { changes: [change(path)] })), 1, path);
  }
  for (const path of ['docs/guide.md', 'apps/admin/test/jobs/talbank-route.test.mjs', 'services/game/speech/x.test.mjs', 'apps/admin/next.config.mjs', 'apps/web/app/page.tsx', 'tools/merge-pr.mjs']) {
    assert.equal(runs(checkPlan('focused', { changes: [change(path)] })), 0, path);
  }
  assert.equal(runs(checkPlan('documentation', { changes: [change('docs/guide.md')] })), 0);
  assert.equal(describeCheck([process.execPath, 'tools/check-admin-imports.mjs']).name, 'Admins importer (Vercel-bygget)');
});

test('staged parser preserves unusual filenames and rejects malformed output', () => {
  assert.deepEqual(parseStagedChanges('A\0docs/åäö with space\nname.md\0'), [change('docs/åäö with space\nname.md', 'A')]);
  assert.deepEqual(parseStagedChanges(''), []);
  for (const output of ['M\0docs/x.md', 'M\0', 'R100\0a\0b\0']) {
    assert.throws(() => parseStagedChanges(output));
  }
});

function git(root, args) {
  const result = spawnSync('git', args, { cwd: root, encoding: 'utf8', env: isolatedGitEnvironment() });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}
async function fixture(run) {
  const root = await mkdtemp(join(tmpdir(), 'croupier-hook-'));
  try {
    git(root, ['init', '-q']);
    git(root, ['config', 'core.hooksPath', join(root, 'no-hooks')]);
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('real Git index chooses docs, then focused when a test is staged', async () => {
  await fixture(async root => {
    await mkdir(join(root, 'docs'));
    await writeFile(join(root, 'docs', 'kort guide.md'), 'guide\n');
    git(root, ['add', '--', 'docs/kort guide.md']);
    assert.equal(mode(readStagedChanges(root)), 'documentation');
    await mkdir(join(root, 'test'));
    await writeFile(join(root, 'test', 'account.mjs'), 'export {};\n');
    git(root, ['add', '--', 'test/account.mjs']);
    assert.equal(mode(readStagedChanges(root)), 'focused');
  });
});

test('real Git rename from code to documentation still selects code checks', async () => {
  await fixture(async root => {
    await mkdir(join(root, 'services', 'game'), {recursive:true});
    await mkdir(join(root, 'docs'));
    await writeFile(join(root, 'services', 'game', 'player.mjs'), 'export {};\n');
    git(root, ['add', '--', 'services/game/player.mjs']);
    git(root, ['-c', 'user.name=Hook Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture']);
    git(root, ['mv', '--', 'services/game/player.mjs', 'docs/player.md']);
    const changes = readStagedChanges(root);
    assert.ok(changes.some(entry => entry.path === 'services/game/player.mjs' && entry.status === 'D'));
    assert.equal(mode(changes), 'focused');
  });
});

test('failed Git inspection cannot silently select quick checks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'croupier-hook-invalid-'));
  try { assert.throws(() => readStagedChanges(root), /Cannot inspect staged changes/); }
  finally { await rm(root, { recursive: true, force: true }); }
});

test('hook Git environment cannot redirect fixtures or staged reads into the invoking repository', async () => {
  await fixture(async parent => {
    await writeFile(join(parent, 'parent.md'), 'parent\n');
    git(parent, ['add', '--', 'parent.md']);
    const before = readStagedChanges(parent);
    const hooks = git(parent, ['config', 'core.hooksPath']);
    const names = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_PREFIX'];
    const previous = Object.fromEntries(names.map(name => [name, process.env[name]]));
    Object.assign(process.env, { GIT_DIR: join(parent, '.git'), GIT_WORK_TREE: parent,
      GIT_INDEX_FILE: join(parent, '.git', 'index'), GIT_COMMON_DIR: join(parent, '.git'), GIT_PREFIX: 'wrong/' });
    try {
      await fixture(async root => {
        await writeFile(join(root, 'owned.md'), 'fixture\n');
        git(root, ['add', '--', 'owned.md']);
        assert.deepEqual(readStagedChanges(root), [change('owned.md', 'A')]);
        const child = "const {spawnSync}=require('node:child_process');const r=spawnSync('git',['diff','--cached','--name-only'],{encoding:'utf8'});process.exit(r.status===0&&r.stdout.trim()==='owned.md'?0:1);";
        assert.equal(await runChecks([[process.execPath, '-e', child]], { cwd: root, log: () => {} }), 0);
        // A non-repository cwd must not inherit the parent's staged files.
        const invalid = await mkdtemp(join(tmpdir(), 'croupier-hook-poisoned-'));
        try { assert.throws(() => readStagedChanges(invalid), /Cannot inspect staged changes/); }
        finally { await rm(invalid, { recursive: true, force: true }); }
      });
      assert.deepEqual(readStagedChanges(parent), before);
      assert.equal(git(parent, ['config', 'core.hooksPath']), hooks);
      assert.equal(git(parent, ['config', 'core.bare']).trim(), 'false');
    } finally {
      for (const name of names) {
        if (previous[name] === undefined) delete process.env[name];
        else process.env[name] = previous[name];
      }
    }
  });
});

test('the hook inspects its own commit index while child checks remain isolated', async () => {
  await fixture(async root => {
    await mkdir(join(root, 'docs'));
    await writeFile(join(root, 'docs', 'guide.md'), 'guide\n');
    git(root, ['add', '--', 'docs/guide.md']);
    assert.equal(mode(readStagedChanges(root)), 'documentation');
    await writeFile(join(root, 'code.mjs'), 'export {};\n');
    const env = { ...isolatedGitEnvironment(), GIT_INDEX_FILE: join(root, '.git', 'commit-index') };
    // Exercise a local commit even when the parent test runner is GitHub CI.
    delete env.CI;
    delete env.GITHUB_ACTIONS;
    const staged = spawnSync('git', ['add', '--', 'code.mjs'], { cwd: root, env, encoding: 'utf8' });
    assert.equal(staged.status, 0, staged.stderr);
    await mkdir(join(root, 'tools'));
    const script = join(root, 'tools', 'precommit-checks.mjs');
    await writeFile(script, await readFile(new URL('../../tools/precommit-checks.mjs', import.meta.url)));
    await writeFile(join(root, 'tools', 'documentation-paths.mjs'), await readFile(new URL('../../tools/documentation-paths.mjs', import.meta.url)));
    await mkdir(join(root,'test'));
    await writeFile(join(root,'test','code.mjs'),'import "node:test";\n');
    delete env.CROUPIER_PRECOMMIT_TEST_WORKERS;
    const plan = spawnSync(process.execPath, [script, '--plan'], { cwd: root, env, encoding: 'utf8' });
    assert.equal(plan.status, 0, plan.stderr);
    assert.equal(JSON.parse(plan.stdout).mode, 'focused');
    const baseline=JSON.parse(plan.stdout).commands;
    assert.ok(baseline.some(command=>command.includes('--test-concurrency=4')));
    for(const workers of ['1','2','3','4']){
      const limited=spawnSync(process.execPath,[script,'--plan'],{cwd:root,env:{...env,CROUPIER_PRECOMMIT_TEST_WORKERS:workers},encoding:'utf8'});
      assert.equal(limited.status,0,limited.stderr);
      assert.deepEqual(JSON.parse(limited.stdout).commands,baseline.map(command=>command.map(arg=>arg==='--test-concurrency=4'?`--test-concurrency=${workers}`:arg)),
        'worker selection must not remove or replace any check');
    }
    for(const workers of ['0','5','-1','2.0','02',' 2','1\n','1\r','','unbounded']){
      const invalid=spawnSync(process.execPath,[script,'--plan'],{cwd:root,env:{...env,CROUPIER_PRECOMMIT_TEST_WORKERS:workers},encoding:'utf8'});
      assert.notEqual(invalid.status,0);assert.match(invalid.stderr,/CROUPIER_PRECOMMIT_TEST_WORKERS/);
    }
    for (const flags of [{ CI: 'true' }, { GITHUB_ACTIONS: 'true' }]) {
      const ciPlan = spawnSync(process.execPath, [script, '--plan'], { cwd: root, env: { ...env, ...flags,CROUPIER_PRECOMMIT_TEST_WORKERS:'invalid' }, encoding: 'utf8' });
      assert.equal(ciPlan.status, 0, ciPlan.stderr);
      assert.equal(JSON.parse(ciPlan.stdout).mode, 'full');
      assert.deepEqual(JSON.parse(ciPlan.stdout).commands,[['sh','.githooks/pre-commit-full']]);
    }
    const full=spawnSync(process.execPath,[script,'--full','--plan'],{cwd:root,env:{...env,CROUPIER_PRECOMMIT_TEST_WORKERS:'1'},encoding:'utf8'});
    assert.equal(full.status,0,full.stderr);assert.deepEqual(JSON.parse(full.stdout).commands,[['sh','.githooks/pre-commit-full']]);
    assert.equal(mode(readStagedChanges(root)), 'documentation', 'the default index remains unchanged');
  });
});

test('a failed, unstartable or interrupted check fails the hook; every check runs and every failure is shown with the command to rerun', async () => {
  for (const result of [{ status: 7 }, { error: Error('unavailable') }, { status: null, signal: 'SIGTERM' }]) {
    let calls = 0;
    const out = [];
    const exit = await runChecks([['one'], ['two']], { run: () => { calls++; return result; }, log: (...items) => out.push(...items) });
    assert.ok(exit > 0);
    assert.equal(calls, 2, 'one failure does not hide another');
    assert.equal(out.filter(line => /^FEL /.test(line)).length, 2);
    assert.equal(out.filter(line => line.startsWith('--- FEL:')).length, 2);
    assert.ok(out.includes('Kör om: one') && out.includes('Kör om: two'));
    assert.match(out.at(-1), /^2 av 2 kontroller föll/);
  }
});

test('focused selection follows changed and deleted sources without running unrelated tests', async () => {
  await fixture(async root => {
    await mkdir(join(root, 'apps', 'admin', 'lib'), {recursive: true});
    await mkdir(join(root, 'apps', 'admin', 'test'));
    await writeFile(join(root, 'apps', 'admin', 'lib', 'room.mjs'), 'export {};\n');
    await writeFile(join(root, 'apps', 'admin', 'test', 'room.test.mjs'),
      'import test from "node:test"; import { writeFileSync } from "node:fs";\n'
      + 'test("selected room test executes", () => writeFileSync(new URL("./executed.txt", import.meta.url), "ran"));\n');
    await writeFile(join(root, 'apps', 'admin', 'test', 'unrelated.test.mjs'), 'throw Error("must not run");\n');
    const changes = [change('apps/admin/lib/room.mjs')];
    assert.deepEqual(focusedTests(changes, root), ['apps/admin/test/room.test.mjs']);
    const plan = checkPlan('focused', {changes, root});
    assert.ok(plan.some(args => args.includes('--check') && args.includes('apps/admin/lib/room.mjs')));
    assert.ok(plan.some(args => args.includes('--test-concurrency=4') && args.includes('apps/admin/test/room.test.mjs')));
    assert.ok(plan.every(args => !args.includes('.githooks/pre-commit-full')));
    const run = (command, args, options) => {
      const env = { ...options.env };
      delete env.NODE_TEST_CONTEXT;
      const result = spawnSync(command, args, { ...options, env, stdio: 'pipe', encoding: 'utf8' });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      return result;
    };
    assert.equal(await runChecks(plan, { cwd: root, run, log: () => {} }), 0);
    assert.equal(await readFile(join(root, 'apps/admin/test/executed.txt'), 'utf8'), 'ran');
    for(const testWorkers of [0,5,-1,1.5,'2',null])assert.throws(()=>checkPlan('focused',{changes,root,testWorkers}),/integer from 1 to 4/);
    await rm(join(root, 'apps', 'admin', 'lib', 'room.mjs'));
    const deleted = checkPlan('focused', {changes: [change('apps/admin/lib/room.mjs', 'D')], root});
    assert.ok(deleted.some(args => args.includes('apps/admin/test/room.test.mjs')));
    assert.ok(deleted.every(args => !args.includes('apps/admin/lib/room.mjs')));
    assert.deepEqual(focusedTests([change('apps/admin/test/room.test.mjs', 'A')], root), ['apps/admin/test/room.test.mjs']);
    await rm(join(root, 'apps', 'admin', 'test', 'room.test.mjs'));
    assert.deepEqual(focusedTests([change('apps/admin/test/room.test.mjs', 'D')], root), []);
  });
});

test('focused selection follows a feature module to its matching nested test directory', async () => {
  await fixture(async root => {
    await mkdir(join(root, 'apps/admin/lib/dealers'), { recursive: true });
    await mkdir(join(root, 'apps/admin/test/dealers'), { recursive: true });
    await writeFile(join(root, 'apps/admin/lib/dealers/lifecycle.mjs'), 'export {};\n');
    await writeFile(join(root, 'apps/admin/test/dealers/lifecycle.test.mjs'), 'import "node:test";\n');
    await writeFile(join(root, 'apps/admin/test/dealers/unrelated.test.mjs'), 'throw Error("must not run");\n');
    assert.deepEqual(focusedTests([change('apps/admin/lib/dealers/lifecycle.mjs')], root),
      ['apps/admin/test/dealers/lifecycle.test.mjs']);
    await rm(join(root, 'apps/admin/lib/dealers/lifecycle.mjs'));
    assert.deepEqual(focusedTests([change('apps/admin/lib/dealers/lifecycle.mjs', 'D')], root),
      ['apps/admin/test/dealers/lifecycle.test.mjs']);
  });
});

test('focused selection rejects traversal and option-like paths', () => {
  for (const path of ['../outside.mjs', 'web/../outside.mjs', '/outside.mjs', '--help', 'web\\outside.mjs']) {
    assert.throws(() => checkPlan('focused', {changes: [change(path)]}), /Invalid changed path/);
  }
});

test('focused selection runs nested root tests once and never executes fixture modules as tests', async () => {
  await fixture(async root => {
    await writeTree(root, {
      'test/cards/deep/round.mjs': "import '../../fixtures/shared.mjs';\n",
      'test/fixtures/shared.mjs': "throw Error('helper must not run');\n",
    });
    const changes = [change('test/cards/deep/round.mjs', 'A'), change('test/fixtures/shared.mjs')];
    assert.deepEqual(focusedTests(changes, root), ['test/cards/deep/round.mjs']);
    const plan = checkPlan('focused', { changes, root, testWorkers: 2 });
    assert.deepEqual(plan.find(args => args.includes('--test')),
      [process.execPath, '--test', '--test-concurrency=2', 'test/cards/deep/round.mjs']);
    await rm(join(root, 'test/cards/deep/round.mjs'));
    assert.deepEqual(focusedTests([change('test/cards/deep/round.mjs', 'D')], root), []);
  });
});

test('a source change still runs its nested basename test when the import path is computed', async () => {
  await fixture(async root => {
    await writeTree(root, {
      'services/widget.mjs': 'export const value = 42;\n',
      'test/feature/deep/widget.mjs': "import test from 'node:test'; import assert from 'node:assert/strict';\n"
        + "const base = '../../../services', name = 'widget';\n"
        + "test('computed source', async () => assert.equal((await import(`${base}/${name}.mjs`)).value, 42));\n",
      'test/feature/fixtures/widget.mjs': "throw Error('fixture must not execute');\n",
      'test/feature/__fixtures__/widget.mjs': "throw Error('fixture must not execute');\n",
      'test/feature/__fixtures__/helper-only.mjs': "export const value = 42;\n",
      'test/feature/deep/consumer.mjs': "import test from 'node:test'; import assert from 'node:assert/strict';\n"
        + "import { value } from '../__fixtures__/helper-only.mjs';\n"
        + "test('helper consumer', () => assert.equal(value, 42));\n",
      'test/.hidden/widget.mjs': "throw Error('hidden test must not execute');\n",
      'test/node_modules/widget.mjs': "throw Error('dependency must not execute');\n",
      'test/arkiv/widget.mjs': "throw Error('archive must not execute');\n",
      'outside/widget.mjs': "throw Error('junction target must not execute');\n",
      'apps/admin/lib/editor.mjs': 'export const value = 24;\n',
      'apps/admin/test/feature/deep/editor.test.mjs': "import test from 'node:test'; import assert from 'node:assert/strict';\n"
        + "const base = '../../../lib', name = 'editor';\n"
        + "test('computed studio source', async () => assert.equal((await import(`${base}/${name}.mjs`)).value, 24));\n",
      'apps/admin/test/fixtures/editor.test.mjs': "throw Error('Studio fixture must not execute');\n",
      'apps/admin/test/__fixtures__/editor.test.mjs': "throw Error('Studio fixture must not execute');\n",
      'outside/editor.test.mjs': "throw Error('Studio junction target must not execute');\n",
    });
    const link = join(root, 'test', 'linked');
    const studioLink = join(root, 'apps/admin/test/linked');
    await symlink(join(root, 'outside'), link, process.platform === 'win32' ? 'junction' : 'dir');
    await symlink(join(root, 'outside'), studioLink, process.platform === 'win32' ? 'junction' : 'dir');
    const run = (command, args, options) => {
      const env = { ...options.env };
      delete env.NODE_TEST_CONTEXT;
      const result = spawnSync(command, ['--test-reporter=tap', ...args], { ...options, env, stdio: 'pipe', encoding: 'utf8' });
      assert.equal(result.status, 0, result.stdout + result.stderr);
      assert.match(result.stdout, /# tests [1-9]\d*\b/, 'the selected tests actually execute outside the parent test context');
      return result;
    };
    try {
      const changes = [change('services/widget.mjs'), change('apps/admin/lib/editor.mjs')];
      const expected = ['apps/admin/test/feature/deep/editor.test.mjs', 'test/feature/deep/widget.mjs'];
      assert.deepEqual(focusedTests(changes, root), expected);
      const command = checkPlan('focused', { changes, root, testWorkers: 2 }).find(args => args.includes('--test'));
      assert.deepEqual(command, [process.execPath, '--test', '--test-concurrency=2', ...expected]);
      assert.equal(await runChecks([command], { cwd: root, run, log: () => {} }), 0);
      const helperChange = [change('test/feature/__fixtures__/helper-only.mjs')];
      assert.deepEqual(focusedTests(helperChange, root), ['test/feature/deep/consumer.mjs']);
      const helperCommand = checkPlan('focused', { changes: helperChange, root, testWorkers: 2 }).find(args => args.includes('--test'));
      assert.equal(await runChecks([helperCommand], { cwd: root, run, log: () => {} }), 0);
      await rm(join(root, 'test/feature/__fixtures__/helper-only.mjs'));
      assert.deepEqual(focusedTests([change('test/feature/__fixtures__/helper-only.mjs', 'D')], root),
        ['test/feature/deep/consumer.mjs'], 'deleting the helper still selects its actual test consumer');
      for (const path of expected) await rm(join(root, path));
      assert.deepEqual(focusedTests(changes, root), [], 'same-name helpers and linked tests never substitute for the removed test');
    } finally {
      await rm(link, { recursive: false, force: true });
      await rm(studioLink, { recursive: false, force: true });
    }
  });
});

test('fixture discovery follows feature-local and shared helpers through nested directories', async () => {
  await fixture(async root => {
    await writeTree(root, {
      'test/cards/deep/round.mjs': "import '../fixtures/wrapper.mjs';\n",
      'test/cards/fixtures/wrapper.mjs': "export { helper } from '../../fixtures/shared.mjs';\n",
      'test/fixtures/shared.mjs': "import '../cards/fixtures/wrapper.mjs';\nimport '../../services/widget.mjs';\nexport const helper = 1;\n",
      'test/other/unused.mjs': "// import '../fixtures/shared.mjs';\n",
    });
    for (const path of ['test/cards/fixtures/wrapper.mjs', 'test/fixtures/shared.mjs', 'services/widget.mjs']) {
      assert.deepEqual(focusedTests([change(path)], root), ['test/cards/deep/round.mjs'], path);
    }
    await rm(join(root, 'test/cards/fixtures/wrapper.mjs'));
    assert.deepEqual(focusedTests([change('test/cards/fixtures/wrapper.mjs', 'D')], root), ['test/cards/deep/round.mjs']);
  });
});

test('focused selection follows static fixture imports, including cycles and deleted targets, without executing helpers', async () => {
  await fixture(async root => {
    await mkdir(join(root, 'test', 'fixtures'), { recursive: true });
    const files = {
      'test/direct.mjs': "import './fixtures/shared.mjs';\n",
      'test/transitive.mjs': "import { helper } from './fixtures/wrapper.mjs';\n",
      'test/fixtures/wrapper.mjs': "export { helper } from './shared.mjs';\n",
      'test/fixtures/shared.mjs': "import './wrapper.mjs';\nimport '../../services/widget.mjs';\nthrow Error('fixture must only be read');\nexport const helper = 1;\n",
      'test/unrelated.mjs': "// import './fixtures/shared.mjs';\nconst example = `import './fixtures/shared.mjs';`;\nimport './fixtures/other.mjs';\n",
      'test/fixtures/other.mjs': 'export {};\n',
    };
    for (const [path, content] of Object.entries(files)) await writeFile(join(root, path), content);
    const expected = ['test/direct.mjs', 'test/transitive.mjs'];
    for (const changed of ['test/fixtures/shared.mjs', 'services/widget.mjs']) {
      assert.deepEqual(focusedTests([change(changed)], root), expected);
    }
    await rm(join(root, 'test', 'fixtures', 'shared.mjs'));
    assert.deepEqual(focusedTests([change('test/fixtures/shared.mjs', 'D')], root), expected);
    const commands = checkPlan('focused', { changes: [change('test/fixtures/shared.mjs', 'D')], root });
    assert.deepEqual(commands.find(args => args.includes('--test')), [process.execPath, '--test', '--test-concurrency=4', ...expected]);
    assert.ok(commands.every(args => !args.includes('.githooks/pre-commit-full')));
  });
});

test('fixture discovery does not follow linked directories, linked files or production imports', async () => {
  await fixture(async root => {
    const outside = await mkdtemp(join(tmpdir(), 'croupier-hook-outside-'));
    try {
      await mkdir(join(root, 'test', 'fixtures'), { recursive: true });
      await symlink(outside, join(root, 'test', 'linked-group'), process.platform === 'win32' ? 'junction' : 'dir');
      await mkdir(join(root, 'services'));
      await writeFile(join(root, 'test', 'linked.mjs'), "import './fixtures/linked/helper.mjs';\nimport './fixtures/file.mjs';\n");
      await writeFile(join(root, 'test', 'production.mjs'), "import '../services/widget.mjs';\n");
      await writeFile(join(root, 'services', 'widget.mjs'), "import '../test/fixtures/target.mjs';\n");
      await writeFile(join(outside, 'helper.mjs'), "import '../../../target.mjs';\n");
      await writeFile(join(outside, 'test.mjs'), "import '../fixtures/target.mjs';\n");
      await symlink(outside, join(root, 'test', 'fixtures', 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
      // A directory link at a module filename catches file-path traversal too,
      // and works on Windows without the privilege required for file symlinks.
      await symlink(outside, join(root, 'test', 'fixtures', 'file.mjs'), process.platform === 'win32' ? 'junction' : 'dir');
      assert.deepEqual(focusedTests([change('test/fixtures/linked/helper.mjs')], root), []);
      assert.deepEqual(focusedTests([change('test/fixtures/file.mjs')], root), []);
      assert.deepEqual(focusedTests([change('test/fixtures/target.mjs')], root), []);
      assert.deepEqual(focusedTests([change('services/widget.mjs')], root), []);
    } finally {
      await rm(join(root, 'test', 'linked-group'), { force: true, recursive: true });
      await rm(join(root, 'test', 'fixtures', 'linked'), { force: true, recursive: true });
      await rm(join(root, 'test', 'fixtures', 'file.mjs'), { force: true, recursive: true });
      await rm(outside, { force: true, recursive: true });
    }
  });
});

test('focused selection runs the delivery tests that read the policy, the shared CI actions and the ffmpeg installer', () => {
  const delivery = ['test/delivery/ci-changes.mjs', 'test/delivery/github-workflow.mjs', 'test/delivery/precommit-checks.mjs'];
  for (const path of ['.github/actions/setup-ffmpeg/action.yml', '.github/actions/install-dependencies/action.yml', 'tools/ci-install-ffmpeg.sh']) {
    const selected = focusedTests([change(path)]);
    for (const file of delivery) assert.ok(selected.includes(file), `${path} -> ${file}`);
  }
  const policy = focusedTests([change('tools/repository-policy.json')]);
  for (const file of ['test/delivery/merge-pr.mjs', 'test/delivery/github-workflow.mjs', 'test/delivery/security-status.mjs',
    'test/delivery/gitguardian-read.mjs', 'test/delivery/inbox.mjs']) assert.ok(policy.includes(file), file);
});

test('focused selection includes the chat visibility test for chat control changes', () => {
  assert.ok(focusedTests([change('services/game/public/dealer-chat-controls.mjs')]).includes('test/speech/chat/dealer-chat-visibility.mjs'));
});

// Components whose tests live in components/admin/lib or apps/admin/test: no file stem
// leads there, so a wording change used to pass locally and fail first in CI. Which
// test loads them may change; the fixture tests below pin the rules. Here only that
// the repository still yields some consumers, and none of the measured false ones.
test('focused selection finds registered tests that load a changed component from another folder', () => {
  const components = ['apps/admin/components/admin/tools/environment-workspace.tsx',
    'apps/admin/components/admin/tools/ai-background-dialog.tsx', 'apps/admin/components/layer-asset-manager.tsx'];
  const selections = components.map(path => focusedTests([change(path)]));
  for (const [i, selected] of selections.entries()) {
    assert.ok(selected.length > 0 && selected.length <= SOURCE_CONSUMER_LIMIT, components[i]);
    // Path lists in classification tests are data, not a load of the component.
    assert.ok(!selected.includes('test/delivery/ci-changes.mjs') && !selected.includes('test/delivery/precommit-checks.mjs'), components[i]);
  }
  const run = checkPlan('focused', { changes: components.map(path => change(path)) }).find(args => args.includes('--test'));
  for (const file of selections.flat()) assert.ok(run.includes(file), file);
  // Measured false consumers: a manifest, a lockfile, and file names such as page.tsx
  // or room.mjs that other tests use for other files. A manifest or lockfile selects only the
  // explicit toolchain matrix check.
  assert.deepEqual(focusedTests([change('services/game/package-lock.json')]), ['test/delivery/toolchain-versions.mjs']);
  assert.deepEqual(focusedTests([change('apps/web/package.json')]), ['test/delivery/toolchain-versions.mjs']);
  assert.ok(!focusedTests([change('apps/web/app/about/page.tsx')]).includes('apps/admin/test/access/partner-set-password.test.mjs'));
  assert.ok(!focusedTests([change('apps/admin/lib/room.mjs')]).includes('test/delivery/precommit-checks.mjs'));
});

async function writeTree(root, files) {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), content);
  }
}

const consumerRegistry = 'run_node_tests admin consumers apps/admin/client/admin/lib/*.test.mjs apps/admin/test/*.test.mjs test/*.mjs\n';

test('source consumers are registered tests that load the path; data, comments and unregistered tests do not count', async () => {
  await fixture(async root => {
    await writeTree(root, {
      '.githooks/pre-commit-full': consumerRegistry,
      'apps/admin/client/admin/components/studio/panel.tsx': 'export {};\n',
      'apps/admin/client/admin/components/studio/hub-panel.tsx': 'export {};\n',
      'apps/admin/client/admin/components/ui/dialog.tsx': 'export {};\n',
      'apps/admin/components/editor.tsx': 'export {};\n',
      'apps/admin/lib/room.mjs': 'export {};\n',
      // Exact: a relative string resolved from the test's folder, and a root path given to a loader.
      'apps/admin/client/admin/lib/panel-view.test.mjs':
        "const source = readFileSync(new URL('../components/studio/panel.tsx', import.meta.url), 'utf8');\n",
      'test/editor-source.mjs': "const source = readFileSync(resolve(root, 'apps/admin/components/editor.tsx'), 'utf8');\n",
      // Loose: a hyphenated name and a trailing part given to a compile helper. The stub
      // comparison is no load and adds nothing to the exact name above.
      'apps/admin/client/admin/lib/hub.test.mjs':
        "const tsx = name => compile('../components/studio/' + name + '.tsx');\nrun(tsx('hub-panel'));\nrun(tsx('ui/dialog'));\n"
        + "const stub = name => name.endsWith('studio/panel') ? {} : null;\n",
      // Data, comments and plain words: none of these may select a test.
      'test/classification.mjs': "for (const path of ['apps/admin/client/admin/components/studio/hub-panel.tsx']) check(path);\n"
        + "assert.equal(mode([change('apps/admin/components/editor.tsx')]), 'focused');\nconst panel = 'hub-panel';\n"
        + "// readFileSync(new URL('../apps/admin/client/admin/components/ui/dialog.tsx', import.meta.url));\n"
        + "/* import '../apps/admin/client/admin/components/studio/hub-panel.tsx'; */\n",
      'apps/admin/test/roles.test.mjs': "screen.getByRole('dialog'); open('dialog');\nconst example = `../components/studio/${'panel'}.tsx`;\n",
      // A component's own test wins; other tests that load it are left to CI.
      'apps/admin/test/room.test.mjs': 'export {};\n',
      'apps/admin/test/room-user.test.mjs': "import '../lib/room.mjs';\n",
      // Not registered by any runner, so CI would not run it either.
      'apps/admin/client/admin/opt-in/panel.test.mjs': "import '../components/studio/panel.tsx';\n",
      // The measured false consumers: a lockfile and a manifest read by an install test,
      // and generic file names that name another page or a fixture file.
      'apps/admin/client/admin/components/studio/connected-clip-card.tsx': 'export {};\n',
      'apps/admin/client/admin/lib/clip-layout.test.mjs': "compile(readFileSync(new URL('../components/studio/connected-clip-card.tsx', import.meta.url)), 'connected-clip-card.tsx');\n",
      'apps/admin/test/install.test.mjs': "same(join(dirname(modules),'package-lock.json'), readFileSync(resolve(root, 'apps/web/package.json')));\n",
      'apps/admin/test/set-password.test.mjs': "compile(readFileSync(new URL('../app/partner/set-password/page.tsx', import.meta.url)), 'page.tsx');\n",
      'test/repo-fixture.mjs': "await writeFile(join(root, 'apps', 'admin', 'lib', 'layout.mjs'), '');\n",
    });
    const tests = path => focusedTests([change(path)], root);
    assert.deepEqual(tests('apps/admin/client/admin/components/studio/panel.tsx'), ['apps/admin/client/admin/lib/panel-view.test.mjs']);
    assert.deepEqual(tests('apps/admin/components/editor.tsx'), ['test/editor-source.mjs']);
    assert.deepEqual(tests('apps/admin/client/admin/components/studio/hub-panel.tsx'), ['apps/admin/client/admin/lib/hub.test.mjs']);
    assert.deepEqual(tests('apps/admin/client/admin/components/ui/dialog.tsx'), ['apps/admin/client/admin/lib/hub.test.mjs']);
    assert.deepEqual(tests('apps/admin/lib/room.mjs'), ['apps/admin/test/room.test.mjs']);
    // A hyphenated file name with extension is a loose name; it adds nothing to the exact path.
    assert.deepEqual(tests('apps/admin/client/admin/components/studio/connected-clip-card.tsx'), ['apps/admin/client/admin/lib/clip-layout.test.mjs']);
    for (const path of ['services/game/package-lock.json', 'apps/web/package.json', 'apps/web/app/about/page.tsx', 'apps/admin/lib/layout.mjs']) {
      assert.deepEqual(tests(path), [], path);
    }
    // A deleted component still runs the tests that would now fail.
    await rm(join(root, 'apps/admin/client/admin/components/studio/panel.tsx'));
    assert.deepEqual(focusedTests([change('apps/admin/client/admin/components/studio/panel.tsx', 'D')], root),
      ['apps/admin/client/admin/lib/panel-view.test.mjs']);
    // Documentation never searches for consumers.
    await writeTree(root, { 'docs/plans/receipt.md': '# Kvitto\n', 'test/receipt-reader.mjs': "readFileSync(resolve(root, 'docs/plans/receipt.md'));\n" });
    assert.deepEqual(tests('docs/plans/receipt.md'), []);
    // Negative: nothing loads this component.
    await writeTree(root, { 'apps/admin/client/admin/components/studio/unused-card.tsx': 'export {};\n' });
    assert.deepEqual(tests('apps/admin/client/admin/components/studio/unused-card.tsx'), []);
  });
});

test('a source loaded by more tests than the limit is a shared contract left to the full regression', async () => {
  await fixture(async root => {
    const loader = name => [`apps/admin/test/${name}.test.mjs`, "import '../lib/shared-contract.mjs';\n"];
    await writeTree(root, {
      '.githooks/pre-commit-full': consumerRegistry,
      'apps/admin/lib/shared-contract.mjs': 'export {};\n',
      ...Object.fromEntries(Array.from({ length: SOURCE_CONSUMER_LIMIT }, (_, i) => loader(`user-${i}`))),
    });
    const changes = [change('apps/admin/lib/shared-contract.mjs')];
    assert.equal(focusedTests(changes, root).length, SOURCE_CONSUMER_LIMIT);
    await writeTree(root, Object.fromEntries([loader('one-more')]));
    assert.deepEqual(focusedTests(changes, root), []);
  });
});

test('a sweep of more changed sources than the search limit leaves consumers to the full regression', async () => {
  await fixture(async root => {
    await writeTree(root, {
      '.githooks/pre-commit-full': consumerRegistry,
      'apps/admin/test/user.test.mjs': "import '../lib/swept-0.mjs';\n",
    });
    const sweep = count => Array.from({ length: count }, (_, i) => change(`apps/admin/lib/swept-${i}.mjs`));
    assert.deepEqual(focusedTests(sweep(SOURCE_CONSUMER_SEARCH_LIMIT), root), ['apps/admin/test/user.test.mjs']);
    // Lockfiles never search, so they do not count toward the limit either.
    assert.deepEqual(focusedTests([...sweep(SOURCE_CONSUMER_SEARCH_LIMIT), change('services/game/package-lock.json')], root),
      ['apps/admin/test/user.test.mjs']);
    assert.deepEqual(focusedTests(sweep(SOURCE_CONSUMER_SEARCH_LIMIT + 1), root), []);
  });
});

test('a runner file the orphan audit cannot read skips the consumer search with a warning', async t => {
  await fixture(async root => {
    await writeTree(root, {
      '.githooks/pre-commit-full': consumerRegistry,
      'apps/admin/package.json': '{ "scripts": ',
      'apps/admin/client/admin/lib/panel-view.test.mjs': "import '../components/studio/panel.tsx';\n",
    });
    const warn = t.mock.method(console, 'warn', () => {});
    assert.deepEqual(focusedTests([change('apps/admin/client/admin/components/studio/panel.tsx')], root), []);
    assert.equal(warn.mock.callCount(), 1);
    assert.match(warn.mock.calls[0].arguments[0], /^Source consumer search skipped: /);
  });
});

test('--plan lists source consumers, and a checkout without the orphan audit still plans', async () => {
  await fixture(async root => {
    await writeTree(root, {
      '.githooks/pre-commit-full': consumerRegistry,
      'apps/admin/client/admin/components/studio/panel.tsx': 'export {};\n',
      'apps/admin/client/admin/lib/panel-view.test.mjs': "import '../components/studio/panel.tsx';\n",
    });
    for (const name of ['precommit-checks.mjs', 'documentation-paths.mjs']) {
      await writeTree(root, { [`tools/${name}`]: await readFile(new URL('../../tools/' + name, import.meta.url)) });
    }
    git(root, ['add', '--', 'apps/admin/client/admin/components/studio/panel.tsx']);
    const env = isolatedGitEnvironment();
    for (const name of ['CI', 'GITHUB_ACTIONS', 'CROUPIER_PRECOMMIT_TEST_WORKERS']) delete env[name];
    let stderr;
    const plan = () => {
      const result = spawnSync(process.execPath, ['tools/precommit-checks.mjs', '--plan'], { cwd: root, env, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      stderr = result.stderr;
      return JSON.parse(result.stdout).commands.find(args => args.includes('--test')) ?? [];
    };
    // Like CI's sparse classifier checkout: no audit, no consumers, no failure.
    assert.ok(!plan().includes('apps/admin/client/admin/lib/panel-view.test.mjs'));
    assert.equal(stderr, '');
    await writeTree(root, { 'tools/check-orphan-tests.mjs': await readFile(new URL('../../tools/check-orphan-tests.mjs', import.meta.url)) });
    assert.ok(plan().includes('apps/admin/client/admin/lib/panel-view.test.mjs'));
    // A broken audit costs the search, never the hook.
    await writeTree(root, { 'tools/check-orphan-tests.mjs': 'export function auditOrphanTests( {\n' });
    assert.ok(!plan().includes('apps/admin/client/admin/lib/panel-view.test.mjs'));
    assert.match(stderr, /Source consumer search skipped: /);
  });
});

test('documentation and focused commits both run the repo-limit guard on the staged diff', () => {
  const guard = [process.execPath, 'tools/check-repo-limits.mjs', '--cached'];
  for (const changes of [[change('docs/NEXT-AGENT.md')], [change('media/new.png', 'A')], [change('tools/precommit-checks.mjs')]]) {
    const plan = checkPlan(mode(changes), { changes });
    assert.deepEqual(plan.slice(0, 2), [['git', 'diff', '--cached', '--check'], guard], changes[0].path);
  }
  assert.equal(mode([change('docs/NEXT-AGENT.md')]), 'documentation');
  assert.ok(checkPlan('documentation', { changes: [] }).every(command => !command.includes('tools/check-repo-limits.mjs')));
});

test('cached checks keep the commit index while test subprocesses lose repository overrides', async () => {
  const saved = process.env.GIT_INDEX_FILE;
  process.env.GIT_INDEX_FILE = 'temporary-commit-index';
  const seen = new Map();
  try {
    assert.equal(await runChecks([['git', 'diff', '--cached', '--check'], [process.execPath, '--test', 'fixture.mjs'],
      [process.execPath, 'tools/check-repo-limits.mjs', '--cached'], [process.execPath, 'other.mjs', '--cached'],
        [process.execPath, 'tools/check-documentation.mjs', '--cached'],
        [process.execPath, 'tools/check-orphan-tests.mjs', '--cached']], {
      run(command, args, options) { seen.set(command === 'git' ? 'git' : args[0], options.env); return {status: 0}; }, log() {},
    }), 0);
    assert.equal(seen.get('git').GIT_INDEX_FILE, 'temporary-commit-index');
    assert.equal(seen.get('--test').GIT_INDEX_FILE, undefined);
    assert.equal(seen.get('tools/check-repo-limits.mjs').GIT_INDEX_FILE, 'temporary-commit-index', 'the repo-limit guard judges the commit index');
    assert.equal(seen.get('other.mjs').GIT_INDEX_FILE, undefined);
    assert.equal(seen.get('tools/check-documentation.mjs').GIT_INDEX_FILE, 'temporary-commit-index', 'documentation judges the commit index');
    assert.equal(seen.get('tools/check-orphan-tests.mjs').GIT_INDEX_FILE, 'temporary-commit-index', 'test registrations judge the commit index');
  } finally {
    if (saved === undefined) delete process.env.GIT_INDEX_FILE;
    else process.env.GIT_INDEX_FILE = saved;
  }
});

async function mergeFixture(run) {
  await fixture(async root => {
    const commit = message => git(root, ['-c', 'user.name=Hook Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', message]);
    const write = async (path, content) => { await mkdir(join(root, path, '..'), { recursive: true }); await writeFile(join(root, path), content); };
    for (const [path, content] of Object.entries({ 'shared.mjs': 'export const v = 0;\n', 'gone.mjs': 'export {};\n',
      'docs/guide.md': 'guide\n', 'kept.mjs': 'export const k = 0;\n' })) await write(path, content);
    git(root, ['add', '-A']);
    commit('base');
    git(root, ['branch', '-M', 'trunk']);
    git(root, ['checkout', '-qb', 'feature']);
    await write('feature.mjs', 'export const f = 1;\n');
    git(root, ['add', '-A']);
    commit('feature');
    git(root, ['checkout', '-q', 'trunk']);
    await write('apps/admin/client/lobby/main.mjs', 'export const lobby = 1;\n');
    await write('kept.mjs', 'export const k = 1;\n');
    await rm(join(root, 'gone.mjs'));
    git(root, ['add', '-A']);
    commit('trunk');
    await run({ root, write, commit });
  });
}

test('a clean merge stages only own edits, not the merged branch', async () => {
  await mergeFixture(async ({ root, write }) => {
    git(root, ['checkout', '-q', 'feature']);
    git(root, ['update-ref', 'refs/remotes/origin/main', 'trunk']);
    git(root, ['-c', 'user.name=Hook Fixture', '-c', 'user.email=fixture@example.invalid', 'merge', '-q', '--no-ff', '--no-commit', 'trunk']);
    assert.match(git(root, ['rev-parse', '-q', '--verify', 'MERGE_HEAD']), /^[a-f0-9]{40}/);
    assert.deepEqual(readStagedChanges(root), [], 'added, modified and deleted files from trunk are not this commit');
    assert.equal(mode(readStagedChanges(root)), 'documentation');
    // An edit made during the merge differs from both sides and is checked.
    await write('kept.mjs', 'export const k = 2;\n');
    await write('docs/guide.md', 'own guide\n');
    git(root, ['add', '--', 'kept.mjs', 'docs/guide.md']);
    assert.deepEqual(readStagedChanges(root), [change('docs/guide.md'), change('kept.mjs')]);
    // Deleting a file the merged branch still has is own work too.
    git(root, ['rm', '-q', '--', 'shared.mjs']);
    assert.deepEqual(readStagedChanges(root), [change('docs/guide.md'), change('kept.mjs'), change('shared.mjs', 'D')]);
    git(root, ['merge', '--abort']);
    assert.deepEqual(readStagedChanges(root), [], 'no merge, nothing staged');
  });
});

test('a conflicted merge checks resolutions that differ from both sides', async () => {
  await mergeFixture(async ({ root, write, commit }) => {
    await write('shared.mjs', 'export const v = 1;\n');
    git(root, ['add', '-A']);
    commit('trunk shared');
    git(root, ['checkout', '-q', 'feature']);
    git(root, ['update-ref', 'refs/remotes/origin/main', 'trunk']);
    await write('shared.mjs', 'export const v = 2;\n');
    git(root, ['add', '-A']);
    commit('feature shared');
    const merge = spawnSync('git', ['-c', 'user.name=Hook Fixture', '-c', 'user.email=fixture@example.invalid', 'merge', '-q', '--no-ff', 'trunk'],
      { cwd: root, encoding: 'utf8', env: isolatedGitEnvironment() });
    assert.notEqual(merge.status, 0, 'the fixture must conflict');
    assert.deepEqual(readStagedChanges(root), [change('shared.mjs', 'U')], 'an unresolved path is never dropped');
    await write('shared.mjs', 'export const v = 3;\n');
    git(root, ['add', '--', 'shared.mjs']);
    const own = readStagedChanges(root);
    assert.deepEqual(own, [change('shared.mjs')]);
    assert.equal(mode(own), 'focused');
    assert.ok(checkPlan('focused', { changes: own, root }).every(args => !args.includes('apps/admin/client/lobby/main.mjs')));
    // Taking the merged side's version, or keeping our own, adds nothing new.
    git(root, ['checkout', '-q', 'trunk', '--', 'shared.mjs']);
    assert.deepEqual(readStagedChanges(root), []);
    git(root, ['checkout', '-q', 'HEAD', '--', 'shared.mjs']);
    assert.deepEqual(readStagedChanges(root), []);
  });
});

test('merge-state inspection fails closed outside a repository', async () => {
  const root = await mkdtemp(join(tmpdir(), 'croupier-hook-nomerge-'));
  try {
    assert.equal(readMergeHead(root), null);
    assert.throws(() => readStagedChanges(root), /Cannot inspect staged changes/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('a merge of anything but main keeps every staged path', async () => {
  await mergeFixture(async ({ root }) => {
    git(root, ['checkout', '-q', 'feature']);
    const merge = () => git(root, ['-c', 'user.name=Hook Fixture', '-c', 'user.email=fixture@example.invalid', 'merge', '-q', '--no-ff', '--no-commit', 'trunk']);
    const all = [change('apps/admin/client/lobby/main.mjs', 'A'), change('gone.mjs', 'D'), change('kept.mjs')];
    // No origin/main at all: nothing is known to be checked.
    merge();
    assert.deepEqual(readStagedChanges(root), all);
    git(root, ['merge', '--abort']);
    // origin/main behind the merged branch: trunk's newest commit was never checked on main.
    git(root, ['update-ref', 'refs/remotes/origin/main', 'trunk~1']);
    merge();
    assert.deepEqual(readStagedChanges(root), all);
    assert.equal(mode(readStagedChanges(root)), 'focused');
    git(root, ['merge', '--abort']);
    // Once origin/main contains it, the merged files are filtered again.
    git(root, ['update-ref', 'refs/remotes/origin/main', 'trunk']);
    merge();
    assert.deepEqual(readStagedChanges(root), []);
  });
});
