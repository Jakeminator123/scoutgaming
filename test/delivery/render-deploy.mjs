import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEPLOY_TIMEOUT_MS, MAX_TRANSIENT_POLL_ERRORS, POLL_INTERVAL_MS, VERIFY_ATTEMPTS, loadRegistry, parseCommand, readRenderKey, runRenderDeploy } from '../../tools/render-deploy.mjs';

const SHA = 'a'.repeat(40), OTHER = 'b'.repeat(40);
const KEY = 'rnd_fixtureOnlyNotARealKey123', MARKER = 'DO_NOT_OUTPUT_PROVIDER_BODY';
const API = 'https://api.render.com/v1';
const ENGINE = 'srv-dbd6nfon74is73aiblf0', PREVIEW = 'srv-dbf61l0m7kps73ft7mk0', DIRECTOR = 'srv-danhlpjtqb8s73bv530g';
const NAMES = { [ENGINE]: 'croupier-v3', [PREVIEW]: 'scoutgaming-preview-engine', [DIRECTOR]: 'croupier-lab-director' };
const BRANCHES = { [ENGINE]: 'main', [PREVIEW]: 'preview', [DIRECTOR]: 'main' };
const DEPLOY = 'dep-' + 'c'.repeat(20), OLD_DEPLOY = 'dep-' + 'd'.repeat(20);
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } });
const record = (id, extra = {}) => ({ id, name: NAMES[id], ownerId: 'tea-d19jsa63jp1c73ch0sc0', repo: 'https://github.com/Jakeminator123/scoutgaming',
  branch: BRANCHES[id], suspended: 'not_suspended', envVars: MARKER, ...extra });
const deploy = (status, commit = SHA, id = DEPLOY) => ({ id, status, commit: { id: commit, message: MARKER }, createdAt: '2026-11-04T10:00:00Z' });

// One fake world: Render API, the service's cloud endpoints, Git and a clock.
function world({ service = {}, created = () => json(deploy('created'), 201), statuses = ['build_in_progress', 'live'],
  versions = [SHA], health = 200, inBranch = true, earlier = [deploy('live', OTHER, OLD_DEPLOY)], pollFailures = [] } = {}) {
  const calls = [], git = [], logs = [];
  let clock = Date.parse('2026-11-04T10:00:00Z'), polls = 0, checks = 0, posted = false, pollCalls = 0;
  const fetchImpl = async (url, options) => {
    calls.push({ url, method: options.method, body: options.body, auth: options.headers?.Authorization });
    assert.equal(options.redirect, 'error');
    const path = url.startsWith(API) ? url.slice(API.length) : null;
    const id = /^\/services\/(srv-[a-z0-9]{20})/.exec(path ?? '')?.[1];
    if (path === `/services/${id}` && options.method === 'GET') return json(record(id, service));
    if (path === `/services/${id}/deploys` && options.method === 'POST') { posted = true; return created(); }
    if (path === `/services/${id}/deploys/${DEPLOY}`) {
      const failure = pollFailures[pollCalls++];
      if (failure === 'transport') throw new TypeError('fetch failed');
      if (failure) return new Response(MARKER, { status: failure });
      return json(deploy(statuses[Math.min(polls++, statuses.length - 1)]));
    }
    if (path === `/services/${id}/deploys?limit=20`) return json([...(posted ? [deploy('created')] : []), ...earlier].map(row => ({ cursor: 'x', deploy: row })));
    if (url.endsWith('/__cloud/version')) return json({ schemaVersion: 1, provider: 'render', commitSha: versions[Math.min(checks++, versions.length - 1)] });
    if (url.endsWith('/__cloud/health')) return new Response('ok', { status: health });
    assert.fail(`unexpected request ${options.method} ${url}`);
  };
  const adapters = {
    fetchImpl, log: line => logs.push(line), now: () => clock, sleep: async ms => { clock += ms; },
    readText: async path => { assert.match(path, /\.env\.local$/); return `OTHER=1\nRENDER_API_KEY="${KEY}"\n`; },
    git: {
      fetchBranch: async branch => { git.push(['fetch', branch]); },
      containsCommit: async (branch, sha) => { git.push(['contains', branch, sha]); return inBranch; },
      envFiles: async () => ['C:/repo/.env.local'],
    },
  };
  return { calls, git, logs, adapters, writes: () => calls.filter(call => call.method !== 'GET') };
}
const run = (argv, fixture) => runRenderDeploy(argv, fixture.adapters);
const rejectsWith = (promise, code, exitCode) => assert.rejects(promise, error => error.code === code && error.exitCode === exitCode);

test('the registry names the five Render services and refuses inconsistent entries', async () => {
  const { readFile } = await import('node:fs/promises');
  const registry = loadRegistry(await readFile(new URL('../../tools/render-services.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.fromEntries(Object.entries(registry.services).map(([name, entry]) => [name, [entry.id, entry.branch, entry.production]])), {
    'croupier-v3': [ENGINE, 'main', true], 'scoutgaming-preview-engine': [PREVIEW, 'preview', false],
    'croupier-lab-director': [DIRECTOR, 'main', true], 'croupier-lab-openclaw': ['srv-danhiv3tqb8s73burkq0', 'main', true],
    'scoutgaming-studio-worker': ['srv-dbmgohdbedkc73e2lc90', 'main', true] });
  const base = JSON.parse(await readFile(new URL('../../tools/render-services.json', import.meta.url), 'utf8'));
  for (const change of [{ branch: 'preview' }, { production: false }, { origin: 'https://example.com' }, { id: 'srv-bad' }]) {
    const broken = structuredClone(base); Object.assign(broken.services['croupier-v3'], change);
    assert.throws(() => loadRegistry(JSON.stringify(broken)), error => error.code === 'registry_invalid');
  }
});

test('arguments require a service and a full 40-hex commit; unknown flags are refused', () => {
  assert.deepEqual(parseCommand(['--service', 'croupier-v3', '--commit', SHA, '--wait', '--dry-run', '--production']),
    { service: 'croupier-v3', commit: SHA, production: true, wait: true, dryRun: true, clearCache: false });
  for (const argv of [['--service', 'croupier-v3'], ['--service', 'croupier-v3', '--commit', 'abc123'], ['--service', 'x', '--commit', SHA.toUpperCase()],
    ['--service', 'x', '--commit', SHA, '--force'], ['--service', 'x', '--commit', SHA, 'extra']]) {
    assert.throws(() => parseCommand(argv), error => error.exitCode === 2, argv.join(' '));
  }
});

test('production needs --production, and --production is refused on preview, before Git or Render', async () => {
  const fixture = world();
  await rejectsWith(run(['--service', 'croupier-v3', '--commit', SHA], fixture), 'production_flag_required', 2);
  await rejectsWith(run(['--service', 'croupier-lab-director', '--commit', SHA, '--dry-run'], fixture), 'production_flag_required', 2);
  await rejectsWith(run(['--service', PREVIEW, '--commit', SHA, '--production'], fixture), 'production_flag_on_non_production_service', 2);
  await rejectsWith(run(['--service', 'croupier-v4', '--commit', SHA], fixture), 'unknown_service', 2);
  assert.deepEqual(fixture.git, []); assert.deepEqual(fixture.calls, []);
});

test('a commit outside the freshly fetched service branch is refused before any Render call', async () => {
  const prod = world({ inBranch: false });
  await rejectsWith(run(['--service', 'croupier-v3', '--commit', SHA, '--production'], prod), 'commit_not_in_branch', 2);
  assert.deepEqual(prod.git, [['fetch', 'main'], ['contains', 'main', SHA]]); assert.deepEqual(prod.calls, []);
  const preview = world({ inBranch: false });
  await rejectsWith(run(['--service', 'scoutgaming-preview-engine', '--commit', SHA], preview), 'commit_not_in_branch', 2);
  assert.deepEqual(preview.git, [['fetch', 'preview'], ['contains', 'preview', SHA]]); assert.deepEqual(preview.calls, []);
});

test('dry run reads the service record only and reports the planned pinned deploy', async () => {
  const fixture = world();
  const result = await run(['--service', ENGINE, '--commit', SHA, '--production', '--dry-run', '--wait'], fixture);
  assert.equal(result.result, 'dry_run'); assert.equal(result.service, 'croupier-v3');
  assert.deepEqual(fixture.calls.map(call => `${call.method} ${call.url}`), [`GET ${API}/services/${ENGINE}`, `GET ${API}/services/${ENGINE}/deploys?limit=20`]);
  assert.equal(fixture.calls[0].auth, `Bearer ${KEY}`);
  assert.match(fixture.logs.at(-1), new RegExp(`would POST /v1/services/${ENGINE}/deploys commitId=${SHA} clearCache=do_not_clear`));
  const printed = JSON.stringify([result, fixture.logs]);
  assert.equal(printed.includes(KEY), false); assert.equal(printed.includes(MARKER), false);
});

test('a Render service record that disagrees with the registry or is suspended blocks the write', async () => {
  for (const [service, code] of [[{ branch: 'feature' }, 'service_record_mismatch'], [{ ownerId: 'tea-' + 'x'.repeat(20) }, 'service_record_mismatch'], [{ name: 'other' }, 'service_record_mismatch'],
    [{ repo: 'https://github.com/Other/repo' }, 'service_record_mismatch'], [{ suspended: 'suspended' }, 'service_suspended']]) {
    const fixture = world({ service });
    await rejectsWith(run(['--service', 'croupier-v3', '--commit', SHA, '--production'], fixture), code, 2);
    assert.deepEqual(fixture.writes(), []);
  }
});

test('an in-flight deploy of the same commit blocks a second one; a .git repo URL still matches', async () => {
  for (const status of ['created', 'build_in_progress', 'update_in_progress']) {
    const fixture = world({ earlier: [deploy(status)] });
    await rejectsWith(run(['--service', 'croupier-v3', '--commit', SHA, '--production', '--dry-run'], fixture), 'same_commit_deploy_in_progress', 2);
    assert.deepEqual(fixture.writes(), []);
  }
  const redeploy = world({ earlier: [deploy('live', SHA, OLD_DEPLOY)], service: { repo: 'https://github.com/jakeminator123/scoutgaming.git' } });
  assert.equal((await run(['--service', 'croupier-v3', '--commit', SHA, '--production'], redeploy)).result, 'created');
});

test('--wait pins the commit, polls every 30 s until live, then verifies version and health', async () => {
  const fixture = world({ statuses: ['build_in_progress', 'update_in_progress', 'live'], versions: [OTHER, SHA.toUpperCase()] });
  const result = await run(['--service', 'croupier-v3', '--commit', SHA, '--production', '--wait'], fixture);
  assert.equal(result.result, 'live_verified'); assert.equal(result.deployId, DEPLOY);
  const [post] = fixture.writes();
  assert.equal(post.url, `${API}/services/${ENGINE}/deploys`);
  assert.deepEqual(JSON.parse(post.body), { commitId: SHA, clearCache: 'do_not_clear' });
  assert.equal(fixture.calls.filter(call => call.url.endsWith(`/deploys/${DEPLOY}`)).length, 3);
  assert.deepEqual(fixture.calls.filter(call => call.url.includes('/__cloud/')).map(call => [call.url, call.auth]), [
    ['https://croupier-v3.onrender.com/__cloud/version', undefined], ['https://croupier-v3.onrender.com/__cloud/health', undefined],
    ['https://croupier-v3.onrender.com/__cloud/version', undefined], ['https://croupier-v3.onrender.com/__cloud/health', undefined]]);
  const printed = JSON.stringify([result, fixture.logs]);
  assert.equal(printed.includes(KEY), false); assert.equal(printed.includes(MARKER), false);
});

test('cache is cleared only with --clear-cache; without --wait the tool returns after creating the deploy', async () => {
  const fixture = world();
  const result = await run(['--service', 'scoutgaming-preview-engine', '--commit', SHA, '--clear-cache'], fixture);
  assert.equal(result.result, 'created');
  assert.deepEqual(JSON.parse(fixture.writes()[0].body), { commitId: SHA, clearCache: 'clear' });
  assert.equal(fixture.calls.some(call => call.url.includes('/__cloud/') || call.url.includes(`/deploys/${DEPLOY}`)), false);
});

test('a failed deploy, a wrong deploy commit or the 25-minute limit exit 1', async () => {
  await rejectsWith(run(['--service', PREVIEW, '--commit', SHA, '--wait'], world({ statuses: ['build_in_progress', 'build_failed'] })), 'deploy_failed', 1);
  await rejectsWith(run(['--service', PREVIEW, '--commit', SHA, '--wait'], world({ created: () => json(deploy('created', OTHER), 201) })), 'deploy_commit_mismatch', 1);
  const slow = world({ statuses: ['build_in_progress'] });
  await rejectsWith(run(['--service', PREVIEW, '--commit', SHA, '--wait'], slow), 'deploy_wait_timeout', 1);
  assert.equal(slow.calls.filter(call => call.url.endsWith(`/deploys/${DEPLOY}`)).length, DEPLOY_TIMEOUT_MS / POLL_INTERVAL_MS);
});

test('transient poll errors are retried within the window; repeated ones and a lost create response fail', async () => {
  const blip = world({ pollFailures: [502, 'transport', 429], statuses: ['live'] });
  assert.equal((await run(['--service', PREVIEW, '--commit', SHA, '--wait'], blip)).result, 'live_verified');
  const down = world({ pollFailures: Array(MAX_TRANSIENT_POLL_ERRORS + 1).fill(503) });
  await rejectsWith(run(['--service', PREVIEW, '--commit', SHA, '--wait'], down), 'render_http_failed', 1);
  await rejectsWith(run(['--service', PREVIEW, '--commit', SHA, '--wait'], world({ pollFailures: [401] })), 'render_http_failed', 1);
  const lost = world({ created: () => { throw new TypeError('fetch failed'); } });
  await rejectsWith(run(['--service', PREVIEW, '--commit', SHA, '--wait'], lost), 'deploy_create_unconfirmed', 1);
  assert.equal(lost.writes().length, 1);
});

test('live is not enough when the public version never reports the commit or health is not 200', async () => {
  for (const options of [{ versions: [OTHER] }, { health: 503 }]) {
    const fixture = world(options);
    await rejectsWith(run(['--service', 'croupier-v3', '--commit', SHA, '--production', '--wait'], fixture), 'cloud_check_failed', 1);
    assert.equal(fixture.calls.filter(call => call.url.endsWith('/__cloud/version')).length, VERIFY_ATTEMPTS);
  }
});

test('a queued deploy (202) is the new deploy of the commit; services without a public version endpoint stop at live', async () => {
  const fixture = world({ created: () => new Response(null, { status: 202 }), earlier: [deploy('live', SHA, OLD_DEPLOY)] });
  const result = await run(['--service', 'croupier-lab-director', '--commit', SHA, '--production', '--wait'], fixture);
  assert.deepEqual([result.result, result.deployId, result.cloudCheck], ['live', DEPLOY, 'no_public_version_endpoint']);
  assert.equal(fixture.calls.filter(call => call.url.endsWith('/deploys?limit=20')).length, 2);
  assert.equal(fixture.calls.some(call => call.url.includes('/__cloud/')), false);
});

test('Render error bodies are never read and errors carry only the HTTP status', async () => {
  const leaky = new Response(JSON.stringify({ message: MARKER, key: KEY }), { status: 400, headers: { 'content-type': 'application/json' } });
  const fixture = world({ created: () => leaky });
  await assert.rejects(run(['--service', PREVIEW, '--commit', SHA], fixture), error => {
    assert.equal(error.code, 'render_http_failed'); assert.equal(error.detail.status, 400);
    assert.equal(JSON.stringify(error.detail).includes(MARKER), false); assert.equal(JSON.stringify(error.detail).includes(KEY), false);
    return true;
  });
  assert.equal(leaky.bodyUsed, false);
});

test('the key is read from the first .env.local that has it, and a malformed value is refused', async () => {
  const files = { 'C:/worktree/.env.local': 'A=1\nRENDER_API_KEY=\n', 'C:/repo/.env.local': `export RENDER_API_KEY='${KEY}'\r\n` };
  assert.equal(await readRenderKey(['C:/missing/.env.local', 'C:/worktree/.env.local', 'C:/repo/.env.local'],
    async path => { if (!(path in files)) throw Object.assign(Error('missing'), { code: 'ENOENT' }); return files[path]; }), KEY);
  await assert.rejects(readRenderKey(['x'], async () => 'RENDER_API_KEY=has space\n'), error => error.code === 'render_key_invalid');
  await assert.rejects(readRenderKey(['x'], async () => ''), error => error.code === 'render_key_missing');
});

test('the CLI exits 2 with a refusal code and no request for an unknown service', () => {
  const tool = fileURLToPath(new URL('../../tools/render-deploy.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [tool, '--service', 'croupier-v4', '--commit', SHA], { encoding: 'utf8', windowsHide: true, timeout: 15000, env: { PATH: process.env.PATH ?? '' } });
  assert.equal(result.status, 2); assert.match(result.stderr, /refused unknown_service/); assert.equal(result.stdout, '');
});
