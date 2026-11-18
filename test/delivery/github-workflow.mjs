import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chainView, environmentBranches, environmentSources, isEnvironmentBranch, isolationEnvironments, promotionChain, redactSecrets, validatePush } from '../../tools/check-push-target.mjs';
import { NIGHTLY_CRON, WEEKLY_CRON } from '../../tools/ci-changes.mjs';
import { deliver, divergenceAdvice, parseDeliveryArgs, planGithubDelivery } from '../../tools/push-github-work.mjs';
import { readYaml } from '../fixtures/yaml-subset.mjs';

const policy = JSON.parse(await readFile(new URL('../../tools/repository-policy.json', import.meta.url), 'utf8'));
const url = `git@github.com:${policy.repository}.git`;
const sha = char => char.repeat(40);
const update = `HEAD ${sha('a')} refs/heads/${policy.branch} ${sha('b')}`;
const feature = (name, local = sha('c'), remote = sha('d')) => `refs/heads/${name} ${local} refs/heads/${name} ${remote}`;

test('only the approved GitHub branch can be pushed', () => {
  assert.equal(policy.repository, 'Jakeminator123/scoutgaming');
  assert.equal(policy.branch, 'main');
  assert.deepEqual(policy.featureBranches, ['jakob/*']);
  assert.doesNotThrow(() => validatePush(url, update, policy, () => true));
  assert.throws(() => validatePush(url, update, policy, () => false), /force push/);
  assert.doesNotThrow(() => validatePush(url, update.replace(sha('b'), sha('0')), policy, () => false));
  assert.throws(() => validatePush('git@gitlab.com:scout-gg/croupier.git', update, policy), /approved GitHub/);
  assert.throws(() => validatePush(url, update.replace(`refs/heads/${policy.branch}`, 'refs/heads/jakemanator123-github-work'), policy), /feature branches/);
  assert.throws(() => validatePush(url, update.replace(sha('a'), sha('0')), policy, () => true, () => sha('e')), /deletion is not allowed for main/);
  assert.throws(() => validatePush('git@github.com:someone/else.git', update, policy), error =>
    /^Push only to the approved GitHub repository \(policy\.repository\)\.$/.test(error.message));
});
test('the policy carries only fields a tool reads', () => {
  // check-push-target/push-github-work/merge-pr/foreign-branch-guard: mode, repository, branch, the branch lists
  // and promotionChain (dev → preview → main, off until the cloud side is ready);
  // security-status/gitguardian-read: repository, branch and the gitguardian binding.
  assert.deepEqual(Object.keys(policy).sort(), ['branch', 'environmentBranches', 'featureBranches', 'gitguardian', 'mode', 'promotionChain', 'protectedBranches', 'repository']);
  assert.equal(policy.promotionChain.enabled, false, 'the chain stays off until its own PR turns it on');
  assert.deepEqual(policy.gitguardian, { workspaceId: 795524, sourceId: 30689542 });
});
test('feature branches can be created and fast-forwarded', () => {
  for (const name of ['jakob/repo-ordning', 'jakob/claude-example', 'jakob/a03-agent-rules-delivery-ff96', 'jakob/a/b']) {
    assert.doesNotThrow(() => validatePush(url, feature(name, sha('c'), sha('0')), policy, () => { throw new Error('new branch'); }));
    assert.doesNotThrow(() => validatePush(url, feature(name), policy, () => true));
    assert.throws(() => validatePush(url, feature(name), policy, () => false), /force push/);
  }
  const https = `https://github.com/${policy.repository}`;
  assert.doesNotThrow(() => validatePush(https, feature('jakob/example', sha('c'), sha('0')), policy, () => true));
  assert.doesNotThrow(() => validatePush(`https://github.com/${policy.repository}.git`, `${update}\n${feature('jakob/claude-example')}`, policy, () => true));
});
test('the preview environment branch can be fast-forwarded from the policy but never deleted or rewritten', () => {
  assert.deepEqual(policy.environmentBranches, ['preview', 'dev']);
  assert.deepEqual(environmentBranches(policy), ['preview', 'dev']);
  assert.equal(isEnvironmentBranch('preview', policy), true);
  assert.equal(isEnvironmentBranch('dev', policy), true);
  assert.equal(isEnvironmentBranch('main', policy), false);
  assert.equal(isEnvironmentBranch('jakob/preview', policy), false);
  const preview = (local = sha('c'), remote = sha('d')) => `refs/heads/jakob/x ${local} refs/heads/preview ${remote}`;
  assert.doesNotThrow(() => validatePush(url, preview(sha('c'), sha('0')), policy, () => { throw new Error('new branch'); }), 'created from a feature branch');
  assert.doesNotThrow(() => validatePush(url, `HEAD ${sha('a')} refs/heads/preview ${sha('b')}`, policy, () => true), 'fast-forward from main');
  assert.doesNotThrow(() => validatePush(url, preview(), policy, () => true));
  assert.throws(() => validatePush(url, preview(), policy, () => false), /force push/);
  assert.throws(() => validatePush(url, `(delete) ${sha('0')} refs/heads/preview ${sha('d')}`, policy, () => true, () => sha('e')), /deletion is not allowed for environment branch preview/);
  assert.throws(() => validatePush(url, feature('previews', sha('c'), sha('0')), policy), /feature branches/);
  assert.throws(() => validatePush(url, feature('preview/x', sha('c'), sha('0')), policy), /feature branches/);
  // The refusal names the environment branches without widening feature-branch matching.
  assert.throws(() => validatePush(url, feature('kevin', sha('c'), sha('0')), policy), /environment branches \(preview, dev\)/);
  // A policy without the field is still valid; a malformed one is refused before any ref is judged.
  assert.doesNotThrow(() => validatePush(url, update, { ...policy, environmentBranches: undefined, promotionChain: undefined }, () => true));
  // Invalid ref names are refused by the same rules as the feature patterns: HEAD, "..", ".lock", trailing dot, "@{".
  for (const bad of [['main'], ['jakob/preview'], ['kevin'], ['kevin-staging'], ['jakob-gren'], ['pre*'], [''], ['preview', 42], 'preview',
    ['HEAD'], ['a..b'], ['x.lock'], ['x.'], ['a@{b'], ['-x'], ['pre/view']]) {
    assert.throws(() => validatePush(url, update, { ...policy, environmentBranches: bad, promotionChain: undefined }, () => true), /environmentBranches/, JSON.stringify(bad));
  }
  assert.doesNotThrow(() => validatePush(url, update, { ...policy, environmentBranches: ['preview', 'preview-2', 'v1.0'], promotionChain: undefined }, () => true));
  assert.doesNotThrow(() => validatePush(url, update, { ...policy, environmentBranches: ['preview', 'dev', 'v1.0'] }, () => true), 'extra environments beside the chain are fine');
  // The hook judges the remote ref, so a local checkout of someone else's branch is refused as a source too.
  for (const pattern of ['kevin*', 'codex/kevin-*', 'john*', 'codex/john-*', 'emil*', 'codex/emil-*', 'roulette-on-kevin-staging']) {
    assert.ok(policy.protectedBranches.includes(pattern), pattern);
  }
  // Letter case does not make someone else's branch Jakob's (matches merge-pr and the Foreign branch guard).
  for (const local of ['kevin', 'kevin-staging', 'kevin-merge-admin', 'kevin/x', 'codex/kevin-fix', 'john', 'john/x', 'codex/john-fix',
    'emil', 'emil/x', 'codex/emil-fix', 'jakob-gren', 'roulette-on-kevin-staging', 'Kevin-x', 'KEVIN', 'Codex/Kevin-fix', 'John/x', 'EMIL']) {
    assert.throws(() => validatePush(url, `refs/heads/${local} ${sha('c')} refs/heads/preview ${sha('d')}`, policy, () => true), /Pushing from protected branch/, local);
    assert.throws(() => validatePush(url, `refs/heads/${local} ${sha('c')} refs/heads/jakob/port ${sha('0')}`, policy, () => true), /Pushing from protected branch/, local);
  }
  assert.doesNotThrow(() => validatePush(url, `refs/heads/main ${sha('a')} refs/heads/preview ${sha('b')}`, policy, () => true), 'main is a source for preview');
  assert.doesNotThrow(() => validatePush(url, `HEAD ${sha('c')} refs/heads/preview ${sha('d')}`, policy, () => true), 'a detached HEAD is judged by its target only');
});
test('merged feature branches can be deleted; main, protected and unmerged branches cannot', () => {
  const main = () => sha('e');
  const deletion = name => `(delete) ${sha('0')} refs/heads/${name} ${sha('d')}`;
  const calls = [];
  const merged = (before, after) => { calls.push([before, after]); return true; };
  assert.doesNotThrow(() => validatePush(url, deletion('jakob/claude-old'), policy, merged, main));
  assert.deepEqual(calls, [[sha('d'), sha('e')]], 'the remote head is checked against origin/main');
  assert.throws(() => validatePush(url, deletion('jakob/claude-open'), policy, () => false, main), /Radering nekad för 1 av 1 brancher; inget raderades\.\n  jakob\/claude-open \(d{10}\): inte bevisat säker; inget underlag utöver origin\/main\./);
  assert.throws(() => validatePush(url, deletion('jakob/claude-old'), policy, merged, () => null), /refs\/remotes\/origin\/main saknas och kunde inte hämtas/);
  assert.throws(() => validatePush(url, `(delete) ${sha('0')} refs/heads/jakob/gone ${sha('0')}`, policy, merged, main), /does not exist/);
  assert.throws(() => validatePush(url, deletion('main'), policy, merged, main), /deletion is not allowed for main/);
  assert.deepEqual(policy.protectedBranches.includes('kevin*'), true);
  for (const name of ['kevin', 'kevin-staging', 'kevin-merge-admin', 'kevin/x', 'codex/kevin-fix', 'john', 'john/x', 'codex/john-fix',
    'emil', 'emil/x', 'codex/emil-fix', 'jakob-export', 'jakob-gren', 'roulette-on-kevin-staging', 'codex/pr-automation']) {
    assert.throws(() => validatePush(url, deletion(name), policy, merged, main), /protected branch/, name);
  }
  assert.throws(() => validatePush(url, deletion('codex/example'), policy, merged, main), /feature branches/);
  assert.throws(() => validatePush(url, `(delete) ${sha('0')} refs/tags/Jakobs-v1 ${sha('d')}`, policy, merged, main), /Tag/);
  assert.throws(() => validatePush(url, `(delete) ${sha('0')} refs/notes/commits ${sha('d')}`, policy, merged, main), /feature branches/);
});
test('push rejects tags, other branches and other repositories', () => {
  assert.throws(() => validatePush(url, `refs/tags/Jakobs-v1 ${sha('c')} refs/tags/Jakobs-v1 ${sha('0')}`, policy), /Tag/);
  assert.throws(() => validatePush(url, `refs/tags/Jakobs-v1 ${sha('c')} refs/tags/Jakobs-v1 ${sha('d')}`, policy), /Tag/);
  for (const name of ['kevin', 'john', 'emil', 'jakob-export', 'jakob', 'codex/example', 'cursor/a03-example', 'jakob/', 'jakob/../main', 'jakob/name.lock']) {
    assert.throws(() => validatePush(url, feature(name, sha('c'), sha('0')), policy), /feature branches/);
  }
  assert.throws(() => validatePush(url, `refs/notes/commits ${sha('c')} refs/notes/commits ${sha('0')}`, policy), /feature branches/);
  assert.throws(() => validatePush('https://github.com/someone/else.git', update, policy), /approved GitHub/);
  assert.throws(() => validatePush('http://github.com/Jakeminator123/scoutgaming.git', update, policy), /approved GitHub/);
  const leaked = 'https://x-access-token:example-token@github.com/someone/else.git';
  assert.throws(() => validatePush(leaked, update, policy), error => {
    assert.match(error.message, /approved GitHub/);
    assert.equal(error.message.includes('example-token'), false);
    return true;
  });
  for (const credentialUrl of [
    'https://x-access-token:example-token@github.com/jakeminator123/scoutgaming',
    'https://example-token@github.com/jakeminator123/scoutgaming.git',
    'https://example-token:@github.com/Jakeminator123/scoutgaming',
  ]) {
    assert.throws(() => validatePush(credentialUrl, update, policy, () => true), error => {
      assert.match(error.message, /approved GitHub/);
      assert.equal(error.message.includes('example-token'), false);
      return true;
    }, credentialUrl);
  }
  for (const text of [
    'fatal: https://x-access-token:example-token@github.com/jakeminator123/scoutgaming/info/refs',
    "fatal: unable to access 'https://example-token@github.com/Jakeminator123/scoutgaming.git/': denied",
    'remote: https://user@github.com/x/y and ssh://example-token@github.com/x/y',
  ]) assert.equal(redactSecrets(text).includes('example-token') || redactSecrets(text).includes('user@'), false, text);
});
test('delivery plans a feature branch and an explicit main emergency path', () => {
  assert.deepEqual(parseDeliveryArgs(['--check']), { check: true, adminMain: false, environment: null });
  assert.deepEqual(parseDeliveryArgs(['--environment', 'preview', '--check']), { check: true, adminMain: false, environment: 'preview' });
  for (const args of [['--force'], ['--environment'], ['--environment', '--check'], ['--environment', 'a', '--environment', 'b'], ['--admin-main', '--environment', 'preview']]) {
    assert.throws(() => parseDeliveryArgs(args), /Usage/, args.join(' '));
  }
  const plan = planGithubDelivery({ branch: 'jakob/claude-a03-example', policy });
  assert.equal(plan.ref, 'refs/heads/jakob/claude-a03-example');
  assert.equal(plan.emergency, false);
  assert.equal(plan.environment, false);
  assert.equal(plan.pullRequest, 'gh pr create --repo Jakeminator123/scoutgaming --base main --head jakob/claude-a03-example');
  assert.equal(planGithubDelivery({ branch: 'main', adminMain: true, policy }).emergency, true);
  assert.equal(planGithubDelivery({ branch: 'main', adminMain: true, policy }).pullRequest, null);
  assert.throws(() => planGithubDelivery({ branch: 'main', policy }), /admin emergency/);
  assert.throws(() => planGithubDelivery({ branch: 'kevin', policy }), /not a delivery branch/);
  assert.throws(() => planGithubDelivery({ branch: 'jakob/claude-a03-example', adminMain: true, policy }), /only pushes main/);
  assert.throws(() => planGithubDelivery({ branch: 'jakob/example', policy: { ...policy, featureBranches: [] } }), /featureBranches/);
});
test('delivery to the preview environment branch is a fast-forward from main, a feature branch or preview itself, never a PR', () => {
  const expected = source => ({ branch: 'preview', source, ref: 'refs/heads/preview', emergency: false, environment: true, pullRequest: null });
  // Standing on a local preview is not a request to push it: the environment is always named.
  assert.throws(() => planGithubDelivery({ branch: 'preview', policy }), /preview is an environment branch, not a delivery branch\. Pass --environment preview/);
  assert.deepEqual(planGithubDelivery({ branch: 'preview', environment: 'preview', policy }), expected('preview'));
  assert.deepEqual(planGithubDelivery({ branch: 'main', environment: 'preview', policy }), expected('main'));
  assert.deepEqual(planGithubDelivery({ branch: 'jakob/claude-x', environment: 'preview', policy }), expected('jakob/claude-x'));
  for (const branch of ['kevin', 'kevin/port', 'codex/kevin-x', 'john', 'jakob-export', '']) {
    assert.throws(() => planGithubDelivery({ branch, environment: 'preview', policy }), /may be pushed to preview/, branch || '(detached)');
  }
  assert.throws(() => planGithubDelivery({ branch: 'jakob/claude-x', environment: 'kevin', policy }), /not an environment branch/);
  assert.throws(() => planGithubDelivery({ branch: 'jakob/claude-x', environment: 'main', policy }), /not an environment branch/);
  assert.throws(() => planGithubDelivery({ branch: 'preview', policy: { ...policy, environmentBranches: [], promotionChain: undefined } }), /not a delivery branch\. Use jakob/);
  assert.deepEqual(planGithubDelivery({ branch: 'main', environment: 'dev', policy }), { branch: 'dev', source: 'main', ref: 'refs/heads/dev', emergency: false, environment: true, pullRequest: null });
  assert.throws(() => planGithubDelivery({ branch: 'preview', adminMain: true, policy }), /only pushes main/);
  const local = sha('c');
  const { calls, git } = fakeGit({
    'branch --show-current': 'jakob/claude-x',
    'remote get-url --push --all origin': 'https://github.com/Jakeminator123/scoutgaming',
    'rev-parse HEAD': local,
    [`merge-base --is-ancestor ${sha('d')} ${local}`]: '',
    [`push origin ${local}:refs/heads/preview`]: '',
    'fetch --no-tags https://github.com/Jakeminator123/scoutgaming refs/heads/preview:refs/remotes/origin/preview': '',
    'rev-parse refs/remotes/origin/preview': local,
    'config --get-all remote.origin.fetch': '+refs/heads/main:refs/remotes/origin/main',
    'remote set-branches --add origin preview': '',
  });
  let reads = 0;
  const wrapped = (...args) => {
    if (args[0] === 'ls-remote') return ++reads === 1 ? `${sha('d')}\trefs/heads/preview` : local;
    return git(...args);
  };
  const logs = [];
  const plan = deliver({ args: ['--environment', 'preview'], policy, git: wrapped, log: line => logs.push(line) });
  assert.equal(plan.environment, true);
  assert.deepEqual(JSON.parse(logs[0]), { branch: 'preview', source: 'jakob/claude-x', local, remote: sha('d'), emergency: false, environment: true, pullRequest: null });
  assert.ok(calls.includes(`push origin ${local}:refs/heads/preview`));
  assert.ok(calls.includes('remote set-branches --add origin preview'), 'preview becomes fetchable');
  assert.equal(calls.some(call => call.startsWith('branch --set-upstream-to')), false, 'the feature branch keeps its own upstream');
  assert.equal(logs.some(line => line.includes('gh pr create')), false);
  assert.ok(logs.includes(`GitHub verified: ${local}`));
  const diverged = fakeGit({
    'branch --show-current': 'main',
    'remote get-url --push --all origin': 'https://github.com/Jakeminator123/scoutgaming',
    'rev-parse HEAD': local,
    'ls-remote --heads https://github.com/Jakeminator123/scoutgaming refs/heads/preview': sha('b'),
    [`merge-base --is-ancestor ${sha('b')} ${local}`]: new Error('not ancestor'),
  });
  // Divergence is resolved on GitHub's side (a PR with base preview); origin/preview is never merged into main or a feature branch.
  const advice = /open a pull request from main with base preview, merged with node tools\/merge-pr\.mjs <nr> --head <sha> --base preview; never merge origin\/preview into main\)\. No force push/;
  assert.throws(() => deliver({ args: ['--environment', 'preview'], policy, git: diverged.git, log() {} }), advice);
  assert.equal(diverged.calls.some(call => call.startsWith('push ')), false);
  assert.match(divergenceAdvice({ environment: true, branch: 'preview', source: 'jakob/claude-x' }, 'jakob/claude-x'), /from jakob\/claude-x with base preview.*never merge origin\/preview into jakob\/claude-x/);
  assert.doesNotMatch(divergenceAdvice({ environment: true, branch: 'preview', source: 'jakob/claude-x' }, 'jakob/claude-x'), /\(merge origin\/preview into jakob/);
  assert.equal(divergenceAdvice({ environment: true, branch: 'preview', source: 'preview' }, 'preview'), ' (merge origin/preview into your local preview first)');
  assert.equal(divergenceAdvice({ environment: false, branch: 'jakob/x', source: 'jakob/x' }, 'jakob/x'), '');
  // From a local kevin checkout the plan itself refuses, before the hook would.
  const foreign = fakeGit({ 'branch --show-current': 'kevin' });
  assert.throws(() => deliver({ args: ['--environment', 'preview'], policy, git: foreign.git, log() {} }), /may be pushed to preview; not kevin/);
  assert.equal(foreign.calls.some(call => call.startsWith('push ')), false);
});

function fakeGit(responses) {
  const calls = [];
  const git = (...args) => {
    calls.push(args.join(' '));
    const key = args.join(' ');
    if (!Object.hasOwn(responses, key)) throw new Error(`unexpected git ${key}`);
    const value = responses[key];
    if (value instanceof Error) throw value;
    return value;
  };
  return { calls, git };
}

// The promotion chain dev → preview → main is declared in the policy and switched off until the
// cloud side exists. On: environment branches move only through pull requests, except their creation.
const chainOn = { ...policy, promotionChain: { enabled: true, order: ['dev', 'preview', 'main'] } };

test('the promotion chain is declared, validated and off; on, environment branches are PR-only except creation', () => {
  assert.deepEqual(policy.promotionChain, { enabled: false, order: ['dev', 'preview', 'main'] });
  assert.deepEqual(promotionChain(policy), { enabled: false, order: ['dev', 'preview', 'main'] });
  assert.deepEqual(promotionChain({ ...policy, promotionChain: undefined }), { enabled: false, order: [] }, 'an absent field is off');
  assert.deepEqual(promotionChain(chainOn), { enabled: true, order: ['dev', 'preview', 'main'] });
  assert.deepEqual(chainView(chainOn), { main: 'main', environments: ['preview', 'dev'], chain: { enabled: true, order: ['dev', 'preview', 'main'] } });
  for (const bad of [true, [], ['dev', 'preview', 'main'], { enabled: 'yes', order: ['dev', 'preview', 'main'] }, { enabled: true },
    { enabled: true, order: ['dev', 'preview'] }, { enabled: true, order: ['main'] }, { enabled: true, order: ['kevin', 'main'] },
    { enabled: true, order: ['dev', 'dev', 'main'] }, { enabled: false, order: ['preview', 'main', 'dev'] }, { enabled: true, order: ['jakob/x', 'main'] }]) {
    assert.throws(() => promotionChain({ ...policy, promotionChain: bad }), /promotionChain/, JSON.stringify(bad));
  }
  // Heads into each base. Off: main may enter an environment branch, nothing enters main.
  assert.deepEqual(environmentSources('main', chainView(policy)), []);
  assert.deepEqual(environmentSources('preview', chainView(policy)), ['main']);
  assert.deepEqual(environmentSources('dev', chainView(policy)), ['main']);
  assert.deepEqual(environmentSources('kevin', chainView(policy)), []);
  // On: the predecessor promotes, every successor syncs downwards; dev never skips preview.
  assert.deepEqual(environmentSources('main', chainView(chainOn)), ['preview']);
  assert.deepEqual(environmentSources('preview', chainView(chainOn)), ['dev', 'main']);
  assert.deepEqual(environmentSources('dev', chainView(chainOn)), ['preview', 'main']);
  // Isolation: main keeps every environment's history out; on, a chain member also keeps the lower members out.
  assert.deepEqual(isolationEnvironments('main', chainView(policy)), ['preview', 'dev']);
  assert.deepEqual(isolationEnvironments('preview', chainView(policy)), []);
  assert.deepEqual(isolationEnvironments('main', chainView(chainOn)), ['preview', 'dev']);
  assert.deepEqual(isolationEnvironments('preview', chainView(chainOn)), ['dev']);
  assert.deepEqual(isolationEnvironments('dev', chainView(chainOn)), []);
  // An environment branch outside the chain keeps the old rules even when the chain is on, and its
  // history stays out of main and of every chain member.
  const extra = { ...chainOn, environmentBranches: ['preview', 'dev', 'qa'] };
  assert.deepEqual(environmentSources('qa', chainView(extra)), ['main']);
  assert.deepEqual(isolationEnvironments('qa', chainView(extra)), []);
  assert.deepEqual(isolationEnvironments('main', chainView(extra)), ['preview', 'dev', 'qa']);
  assert.deepEqual(isolationEnvironments('preview', chainView(extra)), ['dev', 'qa']);
  assert.deepEqual(isolationEnvironments('dev', chainView(extra)), ['qa']);
  // The hook: off, fast-forward of an existing environment branch passes (today's rule).
  const existing = name => `refs/heads/jakob/x ${sha('c')} refs/heads/${name} ${sha('d')}`;
  const creation = name => `refs/heads/main ${sha('a')} refs/heads/${name} ${sha('0')}`;
  for (const name of ['preview', 'dev']) {
    assert.doesNotThrow(() => validatePush(url, existing(name), policy, () => true), name);
    assert.doesNotThrow(() => validatePush(url, creation(name), policy, () => true), name);
    // On: only the creation is a push, and only from a local main; an existing environment branch takes pull requests.
    assert.throws(() => validatePush(url, existing(name), chainOn, () => true), new RegExp(`Promotion chain is on: ${name} is updated only through pull requests`), name);
    assert.doesNotThrow(() => validatePush(url, creation(name), chainOn, () => true), `${name} creation`);
    assert.throws(() => validatePush(url, `refs/heads/jakob/x ${sha('c')} refs/heads/${name} ${sha('0')}`, chainOn, () => true), /is created from a local main checkout only, not from jakob\/x/, `${name} from a feature tip`);
    assert.throws(() => validatePush(url, `HEAD ${sha('c')} refs/heads/${name} ${sha('0')}`, chainOn, () => true), /not from a detached HEAD/, `${name} detached`);
    assert.throws(() => validatePush(url, `(delete) ${sha('0')} refs/heads/${name} ${sha('d')}`, chainOn, () => true, () => sha('e')), /deletion is not allowed for environment branch/, name);
  }
  assert.doesNotThrow(() => validatePush(url, update, chainOn, () => true), 'main itself is judged as before');
  assert.doesNotThrow(() => validatePush(url, feature('jakob/claude-x'), chainOn, () => true));
  // Deleting a merged feature branch: off, only origin/main counts; on, a branch held in dev or preview counts too.
  const deletion = `(delete) ${sha('0')} refs/heads/jakob/claude-old ${sha('d')}`;
  const tips = { main: sha('e'), preview: sha('f'), dev: sha('1') };
  const mergedInto = (...names) => (before, after) => names.some(name => tips[name] === after) && before === sha('d');
  assert.throws(() => validatePush(url, deletion, policy, mergedInto('dev'), name => tips[name]), /Radering nekad för 1 av 1 brancher[\s\S]*jakob\/claude-old/);
  assert.doesNotThrow(() => validatePush(url, deletion, chainOn, mergedInto('dev'), name => tips[name]));
  assert.doesNotThrow(() => validatePush(url, deletion, chainOn, mergedInto('preview'), name => tips[name]));
  assert.doesNotThrow(() => validatePush(url, deletion, chainOn, mergedInto('main'), name => tips[name]));
  assert.throws(() => validatePush(url, deletion, chainOn, () => false, name => tips[name]), /Radering nekad för 1 av 1 brancher/);
  assert.throws(() => validatePush(url, deletion, policy, () => false, name => tips[name]), error => !/git fetch origin/.test(error.message), 'the hook fetches by itself, so no fetch advice');
  assert.throws(() => validatePush(url, deletion, chainOn, mergedInto('dev'), name => name === 'main' ? tips.main : null), /Radering nekad/, 'an unfetched environment tracking ref proves nothing');
  assert.throws(() => validatePush(url, deletion, chainOn, mergedInto('dev'), () => null), /refs\/remotes\/origin\/main saknas/);
  // push-github-work: the plan is unchanged, but delivering to an existing environment branch is refused when the chain is on.
  assert.deepEqual(planGithubDelivery({ branch: 'main', environment: 'preview', policy: chainOn }).environment, true);
  const local = sha('c');
  const refused = fakeGit({
    'branch --show-current': 'main',
    'remote get-url --push --all origin': 'https://github.com/Jakeminator123/scoutgaming',
    'rev-parse HEAD': local,
    'ls-remote --heads https://github.com/Jakeminator123/scoutgaming refs/heads/preview': `${sha('d')}\trefs/heads/preview`,
  });
  assert.throws(() => deliver({ args: ['--environment', 'preview'], policy: chainOn, git: refused.git, log() {} }),
    /Promotion chain is on: preview is updated only through pull requests \(gh pr create --repo Jakeminator123\/scoutgaming --base preview --head main\)/);
  assert.equal(refused.calls.some(call => call.startsWith('push ')), false);
  // Standing on the local environment branch, the advice names the heads a PR may come from.
  const onPreview = fakeGit({
    'branch --show-current': 'preview',
    'remote get-url --push --all origin': 'https://github.com/Jakeminator123/scoutgaming',
    'rev-parse HEAD': local,
    'ls-remote --heads https://github.com/Jakeminator123/scoutgaming refs/heads/preview': `${sha('d')}\trefs/heads/preview`,
  });
  assert.throws(() => deliver({ args: ['--environment', 'preview'], policy: chainOn, git: onPreview.git, log() {} }), /--base preview --head <jakob\/\* or main>\)/);
  // An environment branch outside the chain is still fast-forwarded (the hook agrees).
  const outside = { ...chainOn, environmentBranches: ['preview', 'dev', 'qa'] };
  assert.doesNotThrow(() => validatePush(url, `refs/heads/jakob/x ${sha('c')} refs/heads/qa ${sha('d')}`, outside, () => true));
  const qa = fakeGit({
    'branch --show-current': 'jakob/x',
    'remote get-url --push --all origin': 'https://github.com/Jakeminator123/scoutgaming',
    'rev-parse HEAD': local,
    'ls-remote --heads https://github.com/Jakeminator123/scoutgaming refs/heads/qa': `${sha('d')}\trefs/heads/qa`,
    [`merge-base --is-ancestor ${sha('d')} ${local}`]: '',
  });
  const qaLogs = [];
  deliver({ args: ['--environment', 'qa', '--check'], policy: outside, git: qa.git, log: line => qaLogs.push(line) });
  assert.equal(JSON.parse(qaLogs[0]).branch, 'qa');
  const created = fakeGit({
    'branch --show-current': 'main',
    'remote get-url --push --all origin': 'https://github.com/Jakeminator123/scoutgaming',
    'rev-parse HEAD': local,
    [`push origin ${local}:refs/heads/dev`]: '',
    'fetch --no-tags https://github.com/Jakeminator123/scoutgaming refs/heads/dev:refs/remotes/origin/dev': '',
    'rev-parse refs/remotes/origin/dev': local,
    'config --get-all remote.origin.fetch': '+refs/heads/*:refs/remotes/origin/*',
  });
  let reads = 0;
  const creating = (...args) => args[0] === 'ls-remote' ? (++reads === 1 ? '' : local) : created.git(...args);
  const logs = [];
  assert.equal(deliver({ args: ['--environment', 'dev'], policy: chainOn, git: creating, log: line => logs.push(line) }).branch, 'dev');
  assert.ok(created.calls.includes(`push origin ${local}:refs/heads/dev`), 'creating the branch is still a push');
  assert.ok(logs.includes(`GitHub verified: ${local}`));
});

test('delivery helper pushes the feature branch and only prints the pull-request command', () => {
  const local = sha('c');
  const { calls, git } = fakeGit({
    'branch --show-current': 'jakob/claude-a03-example',
    'remote get-url --push --all origin': 'https://github.com/Jakeminator123/scoutgaming',
    'rev-parse HEAD': local,
    'ls-remote --heads https://github.com/Jakeminator123/scoutgaming refs/heads/jakob/claude-a03-example': '',
    [`push origin ${local}:refs/heads/jakob/claude-a03-example`]: '',
    'fetch --no-tags https://github.com/Jakeminator123/scoutgaming refs/heads/jakob/claude-a03-example:refs/remotes/origin/jakob/claude-a03-example': '',
    'rev-parse refs/remotes/origin/jakob/claude-a03-example': local,
    'config --get-all remote.origin.fetch': '+refs/heads/*:refs/remotes/origin/*',
    [`branch --set-upstream-to=origin/jakob/claude-a03-example jakob/claude-a03-example`]: '',
  });
  let remoteReads = 0;
  const wrapped = (...args) => {
    if (args[0] === 'ls-remote') {
      remoteReads += 1;
      if (remoteReads === 2) return local;
    }
    return git(...args);
  };
  const logs = [];
  const plan = deliver({ args: [], policy, git: wrapped, log: line => logs.push(line) });
  assert.equal(plan.pullRequest.includes('gh pr create'), true);
  assert.equal(calls.some(call => call.startsWith('push ')), true);
  assert.equal(logs.some(line => line.startsWith('Pull request command (not created by this tool): gh pr create ')), true);
  assert.equal(logs.join('\n').includes('gh pr create --repo Jakeminator123/scoutgaming --base main --head jakob/claude-a03-example'), true);
  assert.equal(calls.some(call => call.split(' ')[0] === 'gh'), false);
});
test('delivery check does not push, and main requires the admin flag', () => {
  const local = sha('e');
  const checked = fakeGit({
    'branch --show-current': 'jakob/claude-example',
    'remote get-url --push --all origin': 'git@github.com:Jakeminator123/scoutgaming.git',
    'rev-parse HEAD': local,
    'ls-remote --heads git@github.com:Jakeminator123/scoutgaming.git refs/heads/jakob/claude-example': `${sha('d')}\trefs/heads/jakob/claude-example`,
    [`merge-base --is-ancestor ${sha('d')} ${local}`]: '',
  });
  const logs = [];
  deliver({ args: ['--check'], policy, git: checked.git, log: line => logs.push(line) });
  assert.equal(checked.calls.some(call => call.startsWith('push ')), false);
  assert.match(logs.at(-1), /gh pr create --repo Jakeminator123\/scoutgaming --base main --head jakob\/claude-example/);

  const blocked = fakeGit({ 'branch --show-current': 'main' });
  assert.throws(() => deliver({ args: [], policy, git: blocked.git, log() {} }), /admin emergency/);
  assert.equal(blocked.calls.some(call => call.startsWith('push ')), false);

  const emergency = fakeGit({
    'branch --show-current': 'main',
    'remote get-url --push --all origin': 'https://github.com/Jakeminator123/scoutgaming.git',
    'rev-parse HEAD': local,
    'ls-remote --heads https://github.com/Jakeminator123/scoutgaming.git refs/heads/main': '',
    [`push origin ${local}:refs/heads/main`]: '',
    'fetch --no-tags https://github.com/Jakeminator123/scoutgaming.git refs/heads/main:refs/remotes/origin/main': '',
    'rev-parse refs/remotes/origin/main': local,
    'config --get-all remote.origin.fetch': '+refs/heads/*:refs/remotes/origin/*',
    'branch --set-upstream-to=origin/main main': '',
  });
  let reads = 0;
  const emergencyGit = (...args) => {
    if (args[0] === 'ls-remote') {
      reads += 1;
      return reads === 1 ? '' : local;
    }
    return emergency.git(...args);
  };
  const emergencyLogs = [];
  deliver({ args: ['--admin-main'], policy, git: emergencyGit, log: line => emergencyLogs.push(line) });
  assert.equal(emergencyLogs.some(line => line.includes('gh pr create')), false);
  assert.equal(JSON.parse(emergencyLogs[0]).emergency, true);

  const diverged = fakeGit({
    'branch --show-current': 'jakob/example',
    'remote get-url --push --all origin': 'https://github.com/Jakeminator123/scoutgaming',
    'rev-parse HEAD': local,
    'ls-remote --heads https://github.com/Jakeminator123/scoutgaming refs/heads/jakob/example': sha('b'),
    [`merge-base --is-ancestor ${sha('b')} ${local}`]: new Error('not ancestor'),
  });
  assert.throws(() => deliver({ args: [], policy, git: diverged.git, log() {} }), /No force push/);
  assert.equal(diverged.calls.some(call => call.startsWith('push ')), false);
  const wrong = fakeGit({
    'branch --show-current': 'jakob/example',
    'remote get-url --push --all origin': 'https://github.com/someone/else.git',
  });
  assert.throws(() => deliver({ args: ['--check'], policy, git: wrong.git, log() {} }), /approved GitHub/);
});


test('delivery with a narrow fetch mapping creates only its own tracking branch and is repeatable', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'croupier-delivery-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const repository = join(temp, 'work'), remote = join(temp, 'remote.git');
  const approved = 'https://github.com/Jakeminator123/scoutgaming.git';
  const env = { ...process.env };
  for (const name of Object.keys(env)) if (name.startsWith('GIT_')) delete env[name];
  // A machine-wide rewrite such as url.git@github.com:.insteadOf https://github.com/ would send the
  // fixture's ls-remote to GitHub instead of the owned bare repository; only the fixture's own config counts.
  await writeFile(join(temp, 'gitconfig'), '');
  Object.assign(env, { GIT_CONFIG_GLOBAL: join(temp, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' });
  const run = (cwd, args) => {
    const result = spawnSync('git', args, { cwd, env, encoding: 'utf8', timeout: 10000, windowsHide: true });
    assert.ifError(result.error);
    if (result.status !== 0) throw new Error(result.stderr.trim());
    return result.stdout.trim();
  };
  run(temp, ['init', '--bare', '--initial-branch=main', remote]);
  run(temp, ['init', '--initial-branch=main', repository]);
  const git = (...args) => run(repository, args);
  git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','commit','--allow-empty','-m','Initial fixture');
  git('remote','add','origin',approved);
  git('config','remote.origin.fetch','+refs/heads/main:refs/remotes/origin/main');
  git('switch','-c','jakob/narrow-fetch');
  const local = git('rev-parse','HEAD'), logs = [], calls = [];
  const deliveryGit = (...args) => {
    calls.push(args);
    // Keep the actual Git protocol, refs and config local to this test. Only
    // network commands redirect the validated GitHub URL to the owned bare repo.
    return ['push','fetch','ls-remote'].includes(args[0])
      ? git('-c', `url.${remote.replaceAll('\\','/')}.insteadOf=${approved}`, ...args)
      : git(...args);
  };
  for (let attempt=0; attempt<2; attempt++) deliver({ policy, git:deliveryGit, log:line=>logs.push(line) });
  assert.equal(git('rev-parse','@{upstream}'),local);
  assert.equal(run(remote,['rev-parse','refs/heads/jakob/narrow-fetch']),local);
  assert.equal(git('config','branch.jakob/narrow-fetch.remote'),'origin');
  assert.equal(git('config','branch.jakob/narrow-fetch.merge'),'refs/heads/jakob/narrow-fetch');
  assert.deepEqual(git('config','--get-all','remote.origin.fetch').split(/\r?\n/),[
    '+refs/heads/main:refs/remotes/origin/main',
    '+refs/heads/jakob/narrow-fetch:refs/remotes/origin/jakob/narrow-fetch',
  ]);
  assert.equal(calls.filter(args=>args[0]==='remote'&&args[1]==='set-branches').length,1);
  assert.equal(logs.filter(line=>line===`GitHub verified: ${local}`).length,2);
  assert.equal(calls.some(args=>args.includes('--force')||args.includes('--force-with-lease')),false);
});

test('delivery never configures upstream or reports success when remote verification changes', () => {
  for (const stage of ['after-push','after-fetch']) {
    const calls=[], logs=[], local=sha('c'); let reads=0;
    const git=(...args)=>{
      calls.push(args);
      if(args[0]==='branch'&&args[1]==='--show-current')return 'jakob/verification';
      if(args[0]==='remote'&&args[1]==='get-url')return 'https://github.com/Jakeminator123/scoutgaming.git';
      if(args[0]==='rev-parse')return args[1]==='HEAD'?local:sha('d');
      if(args[0]==='ls-remote')return ++reads===1?'':stage==='after-push'?sha('d'):local;
      if(['push','fetch'].includes(args[0]))return '';
      throw Error('Unexpected command');
    };
    assert.throws(()=>deliver({policy,git,log:line=>logs.push(line)}),stage==='after-push'?/does not match/:/changed while fetching/);
    assert.equal(calls.some(args=>args[0]==='config'||args[1]==='set-branches'||args[1]?.startsWith('--set-upstream-to')),false);
    assert.equal(logs.some(line=>line.startsWith('GitHub verified:')),false);
  }
});


import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test('Chrome discovery finds root and nested browser tests once while excluding fixture modules', async t => {
  const root = await mkdtemp(join(tmpdir(), 'browser-discovery-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const workflow = await readFile(new URL('../../.github/workflows/croupier.yml', import.meta.url), 'utf8');
  const line = workflow.split(/\r?\n/).find(line => line.includes('mapfile -t files < <(git grep'));
  const pathspecs = [...line.split(' -- ')[1].matchAll(/'([^']+)'/g)].map(match => match[1]);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  const run = args => {
    const result = spawnSync('git', args, { cwd: root, env, encoding: 'utf8', windowsHide: true });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  run(['init', '-q']);
  const files = ['test/root.mjs', 'test/rooms/deep/browser.mjs', 'test/rooms/fixtures/helper.mjs',
    'test/fixtures/helper.mjs', 'apps/admin/test/feature/browser.test.mjs', 'apps/web/test/browser.mjs', 'other/browser.mjs'];
  const marker = 'process.env.' + 'CROUPIER_BROWSER_FIXTURE_MODULE';
  for (const file of files) {
    await mkdir(join(root, file, '..'), { recursive: true });
    await writeFile(join(root, file), `const driver = ${marker};\n`);
  }
  run(['add', '--', ...files]);
  const selected = run(['grep', '-l', '-F', '-e', marker, '--', ...pathspecs]).split(/\r?\n/).sort();
  assert.deepEqual(selected, ['test/root.mjs', 'test/rooms/deep/browser.mjs', 'apps/admin/test/feature/browser.test.mjs', 'apps/web/test/browser.mjs'].sort());
});

for (const scenario of ['warm', 'cold', 'incomplete', 'missing-tool']) {
  test(`FFmpeg installer: ${scenario} cache and tool readiness`, async () => {
    const temp = await mkdtemp(join(tmpdir(), 'croupier-ffmpeg-'));
    const slash = value => value.replaceAll('\\', '/');
    const cache = slash(join(temp, 'cache'));
    const output = join(temp, 'outputs');
    const calls = join(temp, 'apt-calls');
    const copy = join(temp, 'install.sh');
    const source = await readFile(new URL('../../tools/ci-install-ffmpeg.sh', import.meta.url), 'utf8');
    // Only relocate the protected cache into this fixture; execute the actual installer.
    await writeFile(copy, source.replaceAll('/home/runner/apt-cache/ffmpeg', cache));
    await writeFile(output, '');
    await writeFile(calls, '');
    const driver = `
      installed=0
      tried_cache=0
      command() {
        if [[ "$1" == -v && ( "$2" == ffmpeg || "$2" == ffprobe || "$2" == jq ) ]]; then
          [[ "$installed" == 1 ]] || return 1
          [[ "$SCENARIO" != missing-tool || "$2" != ffprobe ]] || return 1
          return 0
        fi
        builtin command "$@"
      }
      sudo() { if [[ "$1" == chown ]]; then return 0; fi; "$@"; }
      apt-get() {
        printf '%s\\n' "$*" >> "$APT_CALLS"
        if [[ " $* " == *" --no-download "* ]]; then
          # APT refuses uncached archives when downloads are disabled.
          [[ " $* " == *"Dir::Cache::archives=\${FFMPEG_CACHE_DIR}/"* ]] || return 1
          if [[ "$SCENARIO" == incomplete && "$tried_cache" == 0 ]]; then
            tried_cache=1
            return 1
          fi
          installed=1
        elif [[ " $* " == *" --download-only "* ]]; then
          touch "$FFMPEG_CACHE_DIR/ffmpeg.deb"
        fi
      }
      ffmpeg() { echo 'ffmpeg fixture'; }
      jq() { echo 'jq fixture'; }
      mkdir -p "$FFMPEG_CACHE_DIR"
      if [[ "$SCENARIO" == warm || "$SCENARIO" == incomplete ]]; then
        touch "$FFMPEG_CACHE_DIR/ffmpeg.deb"
      fi
      source "$1"
    `;
    try {
      const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : '/bin/bash';
      const run = spawnSync(bash, ['-c', driver, '--', slash(copy)], {
        encoding: 'utf8', timeout: 15000,
        env: { ...process.env, USER: process.env.USER || "fixture", SCENARIO: scenario, FFMPEG_CACHE_DIR: cache,
          GITHUB_OUTPUT: output, APT_CALLS: slash(calls) },
      });
      assert.ifError(run.error);
      const apt = await readFile(calls, 'utf8');
      const outputs = await readFile(output, 'utf8');
      if (scenario === 'missing-tool') {
        assert.notEqual(run.status, 0);
        assert.doesNotMatch(outputs, /save=true/);
      } else {
        assert.equal(run.status, 0, run.stderr);
        if (scenario === 'warm') {
          assert.match(apt, /--no-download install/);
          assert.doesNotMatch(apt, /update|--download-only/);
          assert.match(outputs, /save=false/);
        } else {
          assert.match(apt, /update/);
          assert.match(apt, /--download-only/);
          assert.match(apt, /--no-download install/);
          assert.match(outputs, /save=true/);
        }
      }
    } finally { await rm(temp, { recursive: true, force: true }); }
  });
}

test('the required CI gate waits for all blocking jobs, excludes advisory and runs even when one fails', async () => {
  const yaml = (await readFile(new URL('../../.github/workflows/croupier.yml', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  const jobs = [...yaml.split('\njobs:\n')[1].matchAll(/^  ([a-z][a-z0-9-]*):\n/gm)].map(match => match[1]);
  assert.ok(jobs.includes('ci') && jobs.includes('dealer-regression') && jobs.includes('browser-regression') && jobs.includes('schedule-gate'));
  const gate = yaml.split('\n  ci:\n')[1];
  // The ruleset requires the check named CI; a draft run renames the gate so that check stays missing.
  assert.match(gate, /^    name: \$\{\{ needs\.changes\.outputs\.draft == 'true' && 'CI \(utkast\)' \|\| 'CI' \}\}\n/);
  assert.match(gate, /\n    if: always\(\)\n/);
  const needs = gate.match(/\n    needs: \[([^\]]+)\]\n/)?.[1].split(',').map(name => name.trim());
  assert.deepEqual([...needs].sort(), jobs.filter(name => !['ci', 'browser-advisory'].includes(name)).sort(), 'only browser advisory may run outside the required gate');
  assert.ok(jobs.includes('browser-advisory') && !needs.includes('browser-advisory'), 'advisory never delays the required gate');
  assert.ok(jobs.includes('targeted'), 'draft PRs run the targeted job');
  const header = yaml.split('\njobs:\n')[0];
  const { on: triggers } = readYaml(header), sorted = list => [...list].sort();
  assert.deepEqual(sorted(Object.keys(triggers)), ['pull_request', 'push', 'schedule', 'workflow_dispatch'], 'pushes, pull requests, nightly and on demand');
  // main and preview share the gate; only branch and type lists, so no path filter can skip it.
  // PRs stay cheap; the complete regression is dispatch / gated nightly / weekly only.
  assert.deepEqual({ ...triggers.push, branches: sorted(triggers.push.branches) }, { branches: ['main', 'preview'] });
  assert.deepEqual({ ...triggers.pull_request, branches: sorted(triggers.pull_request.branches), types: sorted(triggers.pull_request.types) },
    { branches: ['main', 'preview'], types: ['opened', 'ready_for_review', 'reopened', 'synchronize'] });
  assert.deepEqual(sorted(triggers.schedule.map(row => row.cron)), sorted([NIGHTLY_CRON, WEEKLY_CRON]));
  assert.match(header, /\n  cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}\n/, 'only PR runs are replaced by a newer push');
  // Event and ref both name the group, so a queued push on main never replaces the pending nightly run.
  assert.match(header, /\n  group: croupier-\$\{\{ github\.workflow \}\}-\$\{\{ github\.event_name \}\}-\$\{\{ github\.ref \}\}\n/);
  assert.match(yaml, /\n  schedule-gate:\n    if: github.event_name == 'schedule'\n/);
  assert.match(yaml, /if: always\(\) && \(github.event_name != 'schedule' \|\| needs\.schedule-gate\.result != 'success' \|\| needs\.schedule-gate\.outputs\.run == 'true'\)/);
  // merge-pr.mjs and the ruleset identify the required check by this workflow name and the job name CI.
  assert.match(yaml, /^name: Croupier GitHub checks\n/);
});
