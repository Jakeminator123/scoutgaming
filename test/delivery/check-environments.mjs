import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkEnvironment, formatFindings, loadManifest, main, parseArgs, parseEnvFile, registryNames, validateManifest } from '../../tools/check-environments.mjs';

// tools/check-environments.mjs reads tools/environments.json and compares it with GitHub, Vercel,
// Render and the migration ledger. Every platform call is injected here, so the test never touches
// the network, and every finding is checked to carry names only, never a token or a connection string.
const manifest = JSON.parse(readFileSync(new URL('../../tools/environments.json', import.meta.url), 'utf8'));
const registry = JSON.parse(readFileSync(new URL('../../docs/environment-variables.json', import.meta.url), 'utf8'));
const HEAD = '9c4f2806c1234567890abcdef1234567890abcde';
const SECRET_TOKEN = 'vercel-token-EXAMPLE-not-real';
const SECRET_URL = 'postgresql://croupier_game:pw-EXAMPLE@ep-fragrant-meadow-b1qzb0qv-pooler.c-5.eu-central-1.aws.neon.tech/croupier_game?sslmode=verify-full';
const prod = manifest.environments.find(environment => environment.id === 'main');
const preview = manifest.environments.find(environment => environment.id === 'preview');
const envNames = services => [...registryNames(registry, services).names];

// A platform that agrees with the manifest for `environment`; `overrides` patch responses by URL fragment.
function platform(environment, overrides = {}) {
  const calls = [];
  const engineNames = envNames([environment.render.engine.registryService]);
  const vercelNames = envNames(environment.vercel.registryServices).slice(0, 6);
  const responses = {
    '/__cloud/version': { status: 200, body: { schemaVersion: 1, provider: 'render', commitSha: HEAD.slice(0, 9) } },
    '/__cloud/health': { status: 200, body: 'ok' },
    '/healthz': { status: 200, body: { ok: true } },
    [`/services/${environment.render.engine.id}/deploys`]: { status: 200, body: [{ deploy: { id: 'dep-1', status: 'live', commit: { id: HEAD } } }] },
    [`/services/${environment.render.engine.id}/env-vars`]: { status: 200, body: engineNames.map(key => ({ envVar: { key, value: 'SECRET-VALUE-EXAMPLE' } })) },
    [`/services/${environment.render.engine.id}`]: { status: 200, body: { name: environment.render.engine.name, branch: environment.branch, autoDeploy: 'yes', suspended: 'not_suspended', serviceDetails: { url: environment.render.engine.url } } },
    [`/v9/projects/${environment.vercel.projectId}/domains`]: { status: 200, body: { domains: environment.vercel.domains.map(name => ({ name, gitBranch: environment.vercel.gitBranch, verified: true })) } },
    [`/v9/projects/${environment.vercel.projectId}/env`]: { status: 200, body: { envs: vercelNames.map(key => ({ key, value: 'ENCRYPTED-EXAMPLE', type: 'sensitive', target: ['production'] })) } },
    [`/v9/projects/${environment.vercel.projectId}`]: { status: 200, body: { name: environment.vercel.project, framework: 'services', link: { productionBranch: environment.branch } } },
    '/v6/deployments': { status: 200, body: { deployments: [{ uid: 'dpl_1', readyState: 'READY', target: 'production', meta: { githubCommitRef: environment.branch, githubCommitSha: HEAD } }] } },
    '/v1/storage/stores': { status: 200, body: { stores: [{ id: environment.blob.storeId, name: environment.blob.store, type: 'blob', projectsMetadata: [{ projectId: environment.vercel.projectId }] }] } },
  };
  for (const [kind, service] of Object.entries(environment.render)) {
    if (!service || kind === 'engine') continue;
    responses[`/services/${service.id}/deploys`] = { status: 200, body: [{ deploy: { id: 'dep-2', status: 'live', commit: { id: HEAD } } }] };
    responses[`/services/${service.id}/env-vars`] = { status: 200, body: envNames([service.registryService]).map(key => ({ envVar: { key, value: 'SECRET-VALUE-EXAMPLE' } })) };
    responses[`/services/${service.id}`] = { status: 200, body: { name: service.name, branch: environment.branch, autoDeploy: 'no', suspended: 'not_suspended', serviceDetails: { url: service.url } } };
  }
  const fetchJson = async (url, headers) => {
    calls.push({ url, headers });
    const key = Object.keys({ ...responses, ...overrides }).sort((a, b) => b.length - a.length).find(fragment => url.includes(fragment));
    return (key && (overrides[key] ?? responses[key])) ?? { status: 404, body: 'not found' };
  };
  const git = argv => ({ status: 0, stdout: argv[0] === 'ls-remote' ? `${HEAD}\t${argv.at(-1)}\n` : '' });
  const run = (command, argv, extra) => {
    calls.push({ run: argv, env: Object.keys(extra) });
    return { status: 0, stdout: `${JSON.stringify({ database: environment.neon.database, role: environment.neon.role, ready: true, pending: [], optionalPending: ['game-013'] })}\n` };
  };
  const secrets = { vercelToken: SECRET_TOKEN, renderKey: 'render-key-EXAMPLE', databaseUrl: () => SECRET_URL.replace('ep-fragrant-meadow-b1qzb0qv', environment.neon.endpoint) };
  return { calls, deps: { fetchJson, git, run, secrets } };
}

const leak = findings => findings.filter(finding => /EXAMPLE|pw-|Bearer/.test(finding.detail));
const byCheck = (findings, check) => findings.find(finding => finding.check === check);

test('the manifest is valid, names today\'s two environments and rejects malformed entries', () => {
  assert.deepEqual(validateManifest(manifest), []);
  assert.deepEqual(manifest.environments.map(environment => environment.id), ['main', 'preview']);
  assert.equal(loadManifest().vercelTeam, manifest.vercelTeam);
  const broken = patch => validateManifest(JSON.parse(JSON.stringify(manifest), (key, value) => value) && patch(structuredClone(manifest)));
  assert.ok(broken(data => { data.schemaVersion = 2; return data; }).some(error => /schemaVersion/.test(error)));
  assert.ok(broken(data => { data.environments[1].id = 'main'; return data; }).some(error => /unique/.test(error)));
  assert.ok(broken(data => { data.environments[0].render.engine = null; return data; }).some(error => /render\.engine is required/.test(error)));
  assert.ok(broken(data => { data.environments[0].neon.databaseUrlVariable = 'lower'; return data; }).some(error => /databaseUrlVariable/.test(error)));
  assert.ok(broken(data => { data.environments[0].vercel.domains = []; return data; }).some(error => /domains/.test(error)));
  assert.ok(broken(data => { data.environments[0].blob.storeId = 'x'; return data; }).some(error => /blob/.test(error)));
  assert.ok(broken(data => { data.environments = []; return data; }).some(error => /at least one/.test(error)));
  assert.throws(() => loadManifest(() => JSON.stringify({ schemaVersion: 1 })), /tools\/environments\.json: /);
});

test('arguments and env files are parsed strictly and never echoed', () => {
  assert.deepEqual(parseArgs([]), { environment: null, json: false, report: null, envFile: null });
  assert.deepEqual(parseArgs(['--environment', 'preview', '--json', '--report', 'out.json', '--env-file', '.env.local']), { environment: 'preview', json: true, report: 'out.json', envFile: '.env.local' });
  for (const args of [['--environment'], ['--environment', '../x'], ['--json', '--json'], ['--report'], ['--report', '--json'], ['--env-file'], ['--bogus']]) {
    assert.throws(() => parseArgs(args), /Usage/, args.join(' '));
  }
  const values = parseEnvFile('# comment\nRENDER_API_KEY=abc\nexport VERCEL_TOKEN="quoted"\nlower=ignored\nCROUPIER_PREVIEW_DATABASE_URL=\'postgres://u:p@h/db\'\n');
  assert.deepEqual([...values.keys()], ['RENDER_API_KEY', 'VERCEL_TOKEN', 'CROUPIER_PREVIEW_DATABASE_URL']);
  assert.equal(values.get('VERCEL_TOKEN'), 'quoted');
  assert.equal(values.get('CROUPIER_PREVIEW_DATABASE_URL'), 'postgres://u:p@h/db');
});

test('a platform that matches the manifest yields only ok findings, with names and never values', async () => {
  for (const environment of [prod, preview]) {
    const { calls, deps } = platform(environment);
    const findings = await checkEnvironment(environment, { registry, team: manifest.vercelTeam, deps });
    assert.deepEqual(findings.filter(finding => finding.status !== 'ok').map(finding => `${finding.check}: ${finding.detail}`), [], environment.id);
    assert.deepEqual(leak(findings), [], 'no secret in any finding');
    assert.ok(byCheck(findings, 'render-engine').detail.includes(`kör ${HEAD.slice(0, 9)}`));
    assert.ok(byCheck(findings, 'vercel-domains').detail.includes(environment.vercel.domains[0]));
    assert.ok(byCheck(findings, 'migration-ledger').detail.includes(`${environment.neon.database} som ${environment.neon.role}`));
    assert.ok(byCheck(findings, 'blob-store').detail.includes(environment.blob.store));
    // Vercel calls carry the team and the token header; the readiness tool receives the URL as CROUPIER_GAME_DATABASE_URL only.
    assert.ok(calls.filter(call => call.url?.startsWith('https://api.vercel.com/')).every(call => call.url.includes(`teamId=${manifest.vercelTeam}`) && call.headers.Authorization === `Bearer ${SECRET_TOKEN}`));
    assert.ok(calls.filter(call => call.url?.startsWith('https://api.render.com/')).every(call => call.headers.Authorization === 'Bearer render-key-EXAMPLE'));
    assert.deepEqual(calls.find(call => call.run)?.env, ['CROUPIER_GAME_DATABASE_URL']);
    assert.ok(!calls.some(call => call.url?.includes('decrypt')), 'Vercel values are never requested decrypted');
    const lines = formatFindings(findings);
    assert.match(lines.at(-1), /^\d+ ok, 0 varningar, 0 hoppade$/);
    assert.ok(lines.every(line => !/EXAMPLE|pw-/.test(line)));
  }
  assert.equal(byCheck(await checkEnvironment(prod, { registry, team: manifest.vercelTeam, deps: platform(prod).deps }), 'render-director').detail, 'croupier-lab-director: /healthz svarade 200');
});

test('each deviation is reported as a warning, naming the expected and actual identity', async () => {
  const check = async (overrides, name, pattern, environment = prod) => {
    const findings = await checkEnvironment(environment, { registry, team: manifest.vercelTeam, deps: platform(environment, overrides).deps });
    const warnings = findings.filter(finding => finding.check === name && finding.status === 'warning');
    assert.ok(warnings.length, `${name} has no warning: ${JSON.stringify(findings.filter(entry => entry.check === name))}`);
    assert.ok(warnings.some(finding => pattern.test(finding.detail)), `${name}: ${warnings.map(finding => finding.detail).join(' | ')}`);
    assert.deepEqual(leak(findings), []);
  };
  const other = 'f'.repeat(40);
  await check({ '/__cloud/version': { status: 200, body: { commitSha: other.slice(0, 9) } } }, 'render-engine', /kör fffffffff, origin\/main är 9c4f2806c123/);
  await check({ '/__cloud/version': { status: 503, body: 'down' } }, 'render-engine', /svarade 503/);
  await check({ '/__cloud/health': { status: 500, body: '' } }, 'render-engine', /health svarade 500/);
  await check({ [`/services/${prod.render.engine.id}`]: { status: 200, body: { name: 'croupier-v3', branch: 'preview', autoDeploy: 'yes', suspended: 'suspended', serviceDetails: { url: prod.render.engine.url } } } }, 'render-engine-service', /branch preview ≠ main; tjänsten är suspended/);
  await check({ [`/services/${prod.render.engine.id}/deploys`]: { status: 200, body: [{ deploy: { status: 'live', commit: { id: other } } }] } }, 'render-engine-deploy', /senaste deploy ffffffffffff/);
  await check({ [`/services/${prod.render.engine.id}/env-vars`]: { status: 200, body: [{ envVar: { key: 'CROUPIER_GAME_DATABASE_URL', value: 'x' } }, { envVar: { key: 'SOMETHING_NEW', value: 'y' } }] } }, 'render-engine-env', /saknar .*; utanför registret: SOMETHING_NEW/);
  await check({ [`/v9/projects/${prod.vercel.projectId}`]: { status: 200, body: { name: 'scoutgaming', link: { productionBranch: 'preview' } } } }, 'vercel-project', /productionBranch preview ≠ main/);
  await check({ [`/v9/projects/${prod.vercel.projectId}/domains`]: { status: 200, body: { domains: [{ name: 'www.scoutgaming.tech', gitBranch: 'dev' }] } } }, 'vercel-domains', /följer dev, väntat produktionsbranchen/);
  await check({ [`/v9/projects/${prod.vercel.projectId}/domains`]: { status: 200, body: { domains: [] } } }, 'vercel-domains', /www\.scoutgaming\.tech saknas/);
  await check({ '/v6/deployments': { status: 200, body: { deployments: [{ readyState: 'READY', meta: { githubCommitRef: 'main', githubCommitSha: other } }] } } }, 'vercel-deploy', /kör ffffffffffff, origin\/main är/);
  await check({ '/v6/deployments': { status: 200, body: { deployments: [{ readyState: 'ERROR', meta: { githubCommitRef: 'main', githubCommitSha: HEAD } }] } } }, 'vercel-deploy', /ingen READY-deploy av main/);
  await check({ [`/v9/projects/${prod.vercel.projectId}/env`]: { status: 200, body: { envs: [{ key: 'UNKNOWN_NAME', value: 'x', target: ['production'] }] } } }, 'vercel-env', /utanför registret: UNKNOWN_NAME/);
  await check({ '/v1/storage/stores': { status: 200, body: { stores: [{ id: prod.blob.storeId, name: prod.blob.store, projectsMetadata: [] }] } } }, 'blob-store', /inte kopplat till scoutgaming/);
  await check({ '/v1/storage/stores': { status: 200, body: { stores: [] } } }, 'blob-store', /finns inte i teamet/);
  await check({ '/v1/storage/stores': { status: 200, body: { stores: [{ id: prod.blob.storeId, name: 'renamed', projectsMetadata: [{ projectId: prod.vercel.projectId }] }] } } }, 'blob-store', /heter renamed, väntat croupier-media-private/);
  // Branch-bound preview variables (the target state) are judged by branch, and branchless Preview entries are flagged.
  const branched = { ...preview, vercel: { ...preview.vercel, projectId: prod.vercel.projectId, project: 'scoutgaming', target: 'preview', gitBranch: 'preview' } };
  const names = envNames(preview.vercel.registryServices).slice(0, 3);
  const envs = [...names.map(key => ({ key, value: 'x', target: ['preview'], gitBranch: 'preview' })), { key: 'OPENAI_API_KEY', value: 'x', target: ['preview'] }];
  const findings = await checkEnvironment(branched, { registry, team: manifest.vercelTeam, deps: platform(branched, {
    [`/v9/projects/${prod.vercel.projectId}/env`]: { status: 200, body: { envs } },
    [`/v9/projects/${prod.vercel.projectId}/domains`]: { status: 200, body: { domains: [{ name: 'preview.scoutgaming.tech', gitBranch: 'preview' }] } },
    [`/v9/projects/${prod.vercel.projectId}`]: { status: 200, body: { name: 'scoutgaming', framework: 'services', link: { productionBranch: 'main' }, previewDeploymentsDisabled: true } },
    '/v6/deployments': { status: 200, body: { deployments: [{ readyState: 'READY', target: null, meta: { githubCommitRef: 'preview', githubCommitSha: HEAD } }] } },
  }).deps });
  assert.match(byCheck(findings, 'vercel-env').detail, /branchlösa Preview-poster: OPENAI_API_KEY/);
  assert.match(byCheck(findings, 'vercel-project').detail, /previewDeploymentsDisabled är true/);
  assert.equal(byCheck(findings, 'vercel-domains').status, 'ok');
  assert.equal(byCheck(findings, 'vercel-deploy').status, 'ok');
});

test('the ledger check compares database, role and pending versions, and the URL stays private', async () => {
  const { deps } = platform(prod);
  const run = (report, status = 0) => ({ ...deps, run: () => ({ status, stdout: report === null ? 'migration_check_unreachable\n' : `${JSON.stringify(report)}\n` }) });
  const ledger = async overrides => byCheck(await checkEnvironment(prod, { registry, team: manifest.vercelTeam, deps: overrides }), 'migration-ledger');
  assert.match((await ledger(run({ database: 'croupier_game', role: 'croupier_game', ready: false, pending: ['studio-024'] }, 1))).detail, /ready false; väntande: studio-024/);
  assert.match((await ledger(run({ database: 'neondb', role: 'neondb_owner', ready: true, pending: [] }))).detail, /databas neondb ≠ croupier_game; roll neondb_owner ≠ croupier_game/);
  assert.match((await ledger(run(null, 2))).detail, /inget läsbart svar \(exit 2\)/);
  const elsewhere = { ...deps, secrets: { ...deps.secrets, databaseUrl: () => 'postgresql://u:pw-EXAMPLE@ep-other-b9yu49xi.c-7.eu-central-1.aws.neon.tech/croupier_game' } };
  const findings = await checkEnvironment(prod, { registry, team: manifest.vercelTeam, deps: elsewhere });
  assert.match(findings.find(finding => finding.check === 'migration-ledger' && finding.status === 'warning').detail, /pekar på en annan endpoint, väntat ep-fragrant-meadow-b1qzb0qv/);
  assert.deepEqual(leak(findings), []);
});

test('missing credentials skip their checks with a note, and the branch head is still read', async () => {
  const { deps } = platform(prod);
  const findings = await checkEnvironment(prod, { registry, team: manifest.vercelTeam, deps: { ...deps, secrets: { vercelToken: null, renderKey: null, databaseUrl: () => null } } });
  assert.deepEqual(findings.filter(finding => finding.status === 'skipped').map(finding => `${finding.check}: ${finding.detail}`),
    ['render-engine-service: RENDER_API_KEY saknas', 'render-director-service: RENDER_API_KEY saknas', 'render-gateway-service: RENDER_API_KEY saknas', 'vercel: VERCEL_TOKEN saknas', 'migration-ledger: CROUPIER_GAME_DATABASE_URL saknas']);
  assert.equal(byCheck(findings, 'branch').status, 'ok');
  assert.equal(byCheck(findings, 'render-engine').status, 'ok', 'the public version endpoint needs no credential');
  const offline = await checkEnvironment(prod, { registry, team: manifest.vercelTeam, deps: { ...deps, git: () => ({ status: 128, stdout: '' }) } });
  assert.match(byCheck(offline, 'branch').detail, /origin\/main kunde inte läsas/);
  assert.equal(byCheck(offline, 'render-engine').status, 'warning');
});

test('main selects environments, reads credentials from the environment or a private file, and exits 2 only for usage errors', async () => {
  const lines = [];
  const files = { 'tools/environments.json': JSON.stringify(manifest), 'docs/environment-variables.json': JSON.stringify(registry), '.env.local': `VERCEL_TOKEN=${SECRET_TOKEN}\nRENDER_API_KEY=render-key-EXAMPLE\nCROUPIER_PREVIEW_DATABASE_URL=${SECRET_URL.replace('croupier_game', 'croupier_staging')}\n` };
  const read = path => { if (!(path in files)) throw Error(`missing ${path}`); return files[path]; };
  const { deps } = platform(preview);
  const written = {};
  const code = await main({ args: ['--environment', 'preview', '--env-file', '.env.local', '--report', 'out.json'], env: {}, read, write: (path, text) => { written[path] = text; },
    fetchJson: deps.fetchJson, git: deps.git, run: deps.run, log: line => lines.push(line) });
  assert.equal(code, 0);
  assert.ok(lines.some(line => /^ok {5} preview vercel-domains: preview\.scoutgaming\.tech/.test(line)), lines.join('\n'));
  assert.ok(lines.every(line => !line.includes('main ')), 'only the selected environment');
  assert.ok(lines.every(line => !/EXAMPLE|pw-/.test(line)));
  const report = JSON.parse(written['out.json']);
  assert.ok(Array.isArray(report) && report.every(finding => finding.environment === 'preview' && !/EXAMPLE|pw-/.test(finding.detail)));
  const json = [];
  assert.equal(await main({ args: ['--json'], env: { VERCEL_TOKEN: SECRET_TOKEN }, read, fetchJson: deps.fetchJson, git: deps.git, run: deps.run, log: line => json.push(line) }), 0);
  const parsed = JSON.parse(json[0]);
  assert.deepEqual([...new Set(parsed.map(finding => finding.environment))], ['main', 'preview']);
  assert.ok(parsed.some(finding => finding.check === 'render-engine-service' && finding.status === 'skipped'), 'no Render key in the environment');
  const usage = [];
  assert.equal(await main({ args: ['--environment', 'nowhere'], env: {}, read, log: line => usage.push(line) }), 2);
  assert.match(usage.join('\n'), /okänd miljö nowhere; manifestet har main, preview/);
  assert.equal(await main({ args: ['--nope'], env: {}, read, log: line => usage.push(line) }), 2);
  assert.equal(await main({ args: [], env: {}, read: path => path.endsWith('environments.json') ? '{"schemaVersion":1}' : read(path), log: line => usage.push(line) }), 2);
});
