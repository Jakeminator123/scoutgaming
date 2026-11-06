import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fixtureDatabaseUrl } from '../fixtures/database-url.mjs';
import { blobIndexPaths, blobTokenStore, buildReport, checkBlobStores, checkEnvironment, describeRoles, dockerfileEnvNames, emptyTally, environmentReport, formatBytes, formatFindings, KEYLESS_NOTE, loadManifest, main, MEDIA_ROLES, mediaRole, memoized, orderedRoles, parseArgs, parseEnvFile, registryNames, RENDER_NOTE, SKAPA_PREFIX, STAGED_ROLES, storeEnvironment, storeSummary, tallyBlobObjects, validateManifest, VERCEL_KEY_ALTERNATIVE } from '../../tools/check-environments.mjs';
import { mediaBlobPath } from '../../packages/studio-registry/server/private-media-contract.mjs';

// tools/check-environments.mjs reads tools/environments.json and compares it with GitHub, Vercel,
// Render, the team's Blob stores and the migration ledger. Every platform call is injected here, so the
// test never touches the network, and every finding is checked to carry names only, never a token, a
// connection string or a listed object's URL.
const manifest = JSON.parse(readFileSync(new URL('../../tools/environments.json', import.meta.url), 'utf8'));
const registry = JSON.parse(readFileSync(new URL('../../docs/environment-variables.json', import.meta.url), 'utf8'));
const HEAD = '9c4f2806c1234567890abcdef1234567890abcde';
const OTHER = 'f'.repeat(40);
const SECRET_TOKEN = 'vercel-token-EXAMPLE-not-real';
// The connection string comes from the shared fixture (made-up host, a fresh random password per run), so no
// credential-shaped Neon literal lies in the source; ENDPOINT is swapped for the endpoint each case expects.
const ENDPOINT = 'ep-example-endpoint';
const SECRET_URL = fixtureDatabaseUrl(`postgresql://${ENDPOINT}-pooler.c-0.eu-central-1.aws.neon.tech/croupier_game?sslmode=verify-full`, 'croupier_game');
const SECRET_PASSWORD = new URL(SECRET_URL).password;
// Any trace of a fake credential, including the generated database password.
const SECRET = new RegExp(`EXAMPLE|pw-|${SECRET_PASSWORD}`);
const prod = manifest.environments.find(environment => environment.id === 'main');
const preview = manifest.environments.find(environment => environment.id === 'preview');
const envNames = services => [...registryNames(registry, services).names];
// Two register paths: one with the size the register promises, one without (the size is then not compared).
const BLOB_PATHS = [{ logicalPath: 'game/a.png', pathname: 'croupier/media/game/a-1.png', size: 10 }, { logicalPath: 'game/b.json', pathname: 'croupier/media/game/b-2.json', size: null }];
const blobTokenFor = environment => `vercel_blob_rw_${environment.blob.storeId.replace(/^store_/, '')}_EXAMPLEsecret`;
const deployment = (ref, sha, id = 'dpl_1') => ({ id, uid: id, readyState: 'READY', meta: { githubCommitRef: ref, githubCommitSha: sha } });
// What a listing of the store returns: two register objects under game/runtime, three dealer objects of two
// dealers and a background. Only pathname and size may be read; the URL fields carry the canary.
const BLOB_OBJECTS = [
  { pathname: 'croupier/media/game/runtime/assets/a/a-1.png', size: 10, url: 'https://x.public.blob.vercel-storage.com/EXAMPLE-url', downloadUrl: 'https://x.public.blob.vercel-storage.com/EXAMPLE-url?download=1' },
  { pathname: 'croupier/media/game/runtime/audio/b/b-2.mp3', size: 20 },
  { pathname: 'croupier/media/dealers/kevin-v3/runtime/moving-bank/c/c.mp4', size: 1000 },
  { pathname: 'croupier/media/dealers/kevin-v3/source/d/d.mp4', size: 2000 },
  { pathname: 'croupier/media/dealers/mannen-i-blatt/source/e/e.mp4', size: 3000 },
  { pathname: 'croupier/media/backgrounds/layer-1/f.webp', size: 400 },
];
const CONTENT_ROLES = 'dealers 3 objekt (6,0 kB, 2 dealers), backgrounds 1 objekt (400 byte), game/runtime 2 objekt (30 byte)';
// The team's store list as Vercel answers it (GET /v1/storage/stores): a blob row with size, object count and
// its connected project (whose metadata includes variable values that must never be kept), and the Neon
// integration row with its secrets and billing data.
const storeRow = environment => ({ id: environment.blob.storeId, name: environment.blob.store, type: 'blob', region: 'arn1', size: 1283541464, count: 1130, access: 'private', status: 'available', isTokenExpired: false,
  projectsMetadata: [{ id: 'meta-1', projectId: environment.vercel.projectId, name: environment.vercel.project, framework: 'services', environmentVariables: { BLOB_READ_WRITE_TOKEN: 'EXAMPLE-value' } }] });
const integrationRow = environment => ({ id: `store_int${environment.id}`, type: 'integration', name: environment.neon.project, projectsMetadata: [], product: { slug: 'neon', name: 'Neon' }, externalResourceId: environment.neon.projectId,
  metadata: { region: 'fra1' }, secrets: [{ name: 'DATABASE_URL', length: 180 }], billingData: { billingTotal: 'EXAMPLE' } });

// A platform that agrees with the manifest for `environment`; `overrides` patch responses by URL fragment
// (the longest matching fragment wins, so a full path with its query can override a bare path).
function platform(environment, overrides = {}) {
  const calls = [];
  const engineNames = envNames([environment.render.engine.registryService]);
  const vercelNames = envNames(environment.vercel.registryServices).slice(0, 6);
  const responses = {
    '/__cloud/version': { status: 200, body: { schemaVersion: 1, provider: 'render', commitSha: HEAD.slice(0, 9) } },
    '/__cloud/health': { status: 200, body: 'ok' },
    '/healthz': { status: 200, body: { ok: true } },
    [`/services/${environment.render.engine.id}/deploys`]: { status: 200, body: [{ deploy: { id: 'dep-1', status: 'live', commit: { id: HEAD } } }] },
    [`/services/${environment.render.engine.id}/env-vars`]: { status: 200, body: engineNames.map(key => ({ envVar: { key, value: 'SECRET-VALUE-EXAMPLE' }, cursor: key })) },
    [`/services/${environment.render.engine.id}`]: { status: 200, body: { name: environment.render.engine.name, branch: environment.branch, autoDeploy: 'yes', suspended: 'not_suspended', serviceDetails: { url: environment.render.engine.url, envSpecificDetails: { dockerfilePath: `./${environment.render.engine.dockerfile}` } } } },
    [`/v9/projects/${environment.vercel.projectId}/domains`]: { status: 200, body: { domains: environment.vercel.domains.map(name => ({ name, gitBranch: environment.vercel.gitBranch, verified: true })) } },
    [`/v9/projects/${environment.vercel.projectId}/env`]: { status: 200, body: { envs: vercelNames.map(key => ({ key, value: 'ENCRYPTED-EXAMPLE', type: 'sensitive', target: ['production'] })) } },
    [`/v9/projects/${environment.vercel.projectId}`]: { status: 200, body: { name: environment.vercel.project, framework: 'services', link: { productionBranch: environment.branch }, targets: { production: deployment(environment.branch, HEAD) } } },
    '/v1/storage/stores': { status: 200, body: { stores: [storeRow(environment)] } },
    'https://vercel.com/api/blob?url=': { status: 200, body: { size: 10, contentType: 'image/png' } },
    'https://vercel.com/api/blob?limit=': { status: 200, body: { blobs: BLOB_OBJECTS, cursor: null, hasMore: false } },
  };
  for (const [kind, service] of Object.entries(environment.render)) {
    if (!service || kind === 'engine') continue;
    responses[`/services/${service.id}/deploys`] = { status: 200, body: [{ deploy: { id: 'dep-2', status: 'live', commit: { id: HEAD } } }] };
    responses[`/services/${service.id}/env-vars`] = { status: 200, body: envNames([service.registryService]).map(key => ({ envVar: { key, value: 'SECRET-VALUE-EXAMPLE' }, cursor: key })) };
    responses[`/services/${service.id}`] = { status: 200, body: { name: service.name, branch: environment.branch, autoDeploy: 'no', suspended: 'not_suspended', serviceDetails: { url: service.url, envSpecificDetails: { dockerfilePath: `./${service.dockerfile}` } } } };
  }
  const fetchJson = async (url, headers) => {
    calls.push({ url, headers });
    const key = Object.keys({ ...responses, ...overrides }).sort((a, b) => b.length - a.length).find(fragment => url.includes(fragment));
    const response = (key && (overrides[key] ?? responses[key])) ?? { status: 404, body: 'not found' };
    if (response instanceof Error) throw response;
    return response;
  };
  const git = argv => ({ status: 0, stdout: argv[0] === 'ls-remote' ? `${HEAD}\t${argv.at(-1)}\n` : '' });
  const run = (command, argv, extra) => {
    calls.push({ run: argv, env: Object.keys(extra) });
    return { status: 0, stdout: `${JSON.stringify({ database: environment.neon.database, role: environment.neon.readinessRole, ready: true, pending: [], optionalPending: ['game-013'] })}\n`, stderr: '' };
  };
  const secrets = { vercelToken: SECRET_TOKEN, renderKey: 'render-key-EXAMPLE', databaseUrl: () => SECRET_URL.replace(ENDPOINT, environment.neon.endpoint), blobToken: name => name === environment.blob.tokenVariable ? blobTokenFor(environment) : null };
  return { calls, deps: { fetchJson, git, run, secrets } };
}

const leak = findings => findings.filter(finding => SECRET.test(finding.detail) || /Bearer|vercel_blob_rw/.test(finding.detail));
const reportFindings = report => report.environments.flatMap(entry => entry.findings.map(finding => ({ ...finding, environment: entry.id })));
const byCheck = (findings, check) => findings.find(finding => finding.check === check);
const context = { registry, team: manifest.vercelTeam, blobPaths: BLOB_PATHS };

test('the manifest is valid, names today\'s two environments and rejects malformed entries', () => {
  assert.deepEqual(validateManifest(manifest), []);
  assert.deepEqual(manifest.environments.map(environment => environment.id), ['main', 'preview']);
  assert.equal(loadManifest().vercelTeam, manifest.vercelTeam);
  const broken = patch => validateManifest(patch(structuredClone(manifest)));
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
  assert.deepEqual(parseArgs([]), { environment: null, json: false, report: null, envFile: null, keyless: false });
  assert.deepEqual(parseArgs(['--environment', 'preview', '--json', '--report', 'out.json', '--env-file', '.env.local', '--keyless']), { environment: 'preview', json: true, report: 'out.json', envFile: '.env.local', keyless: true });
  for (const args of [['--environment'], ['--environment', '../x'], ['--json', '--json'], ['--keyless', '--keyless'], ['--report'], ['--report', '--json'], ['--env-file'], ['--bogus']]) {
    assert.throws(() => parseArgs(args), /Usage/, args.join(' '));
  }
  const values = parseEnvFile('# comment\nRENDER_API_KEY=abc\nexport VERCEL_TOKEN="quoted" # cli\nlower=ignored\nCROUPIER_PREVIEW_DATABASE_URL=\'postgres://u:p@h/db\'\n');
  assert.deepEqual([...values.keys()].sort(), ['CROUPIER_PREVIEW_DATABASE_URL', 'RENDER_API_KEY', 'VERCEL_TOKEN']);
  assert.equal(values.get('VERCEL_TOKEN'), 'quoted', 'dotenv quoting and trailing comments follow node:util parseEnv');
  assert.equal(values.get('CROUPIER_PREVIEW_DATABASE_URL'), 'postgres://u:p@h/db');
});

test('a platform that matches the manifest yields only ok findings, with names and never values', async () => {
  for (const environment of [prod, preview]) {
    const { calls, deps } = platform(environment);
    const findings = await checkEnvironment(environment, { ...context, deps });
    assert.deepEqual(findings.filter(finding => finding.status !== 'ok').map(finding => `${finding.check}: ${finding.detail}`), [], environment.id);
    assert.deepEqual(leak(findings), [], 'no secret in any finding');
    assert.ok(byCheck(findings, 'render-engine').detail.includes(`kör ${HEAD.slice(0, 9)}`));
    assert.ok(byCheck(findings, 'vercel-domains').detail.includes(environment.vercel.domains[0]));
    assert.ok(byCheck(findings, 'vercel-deploy').detail.includes(`serverar ${HEAD.slice(0, 12)} = origin/${environment.branch}`));
    assert.ok(byCheck(findings, 'migration-ledger').detail.includes(`${environment.neon.database} som ${environment.neon.readinessRole}`));
    assert.equal(byCheck(findings, 'blob-paths').detail, `2 av 2 sökvägar ur media/blob-index.json finns i ${environment.blob.store} med registrets storlek`);
    // The Blob lookup carries the environment's own token and store, and asks for the pathname only.
    const blobCalls = calls.filter(call => call.url?.startsWith('https://vercel.com/api/blob?url='));
    assert.deepEqual(blobCalls.map(call => decodeURIComponent(call.url.split('url=')[1])), BLOB_PATHS.map(file => file.pathname));
    assert.ok(blobCalls.every(call => call.headers.Authorization === `Bearer ${blobTokenFor(environment)}` && call.headers['x-vercel-blob-store-id'] === environment.blob.storeId.replace(/^store_/, '')));
    assert.equal(byCheck(findings, 'blob-store').detail, `${environment.blob.store} kopplat till ${environment.vercel.project}: 1,3 GB, 1130 objekt`);
    // The listing is read with the same token and store, and counted per role; no row's URL reaches a finding.
    assert.equal(byCheck(findings, 'blob-contents').detail, `${environment.blob.store}: 6 objekt, 6,4 kB; ${CONTENT_ROLES}; inget utanför croupier/media/`);
    const listCalls = calls.filter(call => call.url?.startsWith('https://vercel.com/api/blob?limit='));
    assert.deepEqual(listCalls.map(call => call.url), ['https://vercel.com/api/blob?limit=1000']);
    assert.ok(listCalls.every(call => call.headers.Authorization === `Bearer ${blobTokenFor(environment)}` && call.headers['x-vercel-blob-store-id'] === environment.blob.storeId.replace(/^store_/, '') && call.headers['x-api-version'] === '12'));
    // Vercel calls carry the team and the token header; the readiness tool receives the URL as CROUPIER_GAME_DATABASE_URL only.
    assert.ok(calls.filter(call => call.url?.startsWith('https://api.vercel.com/')).every(call => call.url.includes(`teamId=${manifest.vercelTeam}`) && call.headers.Authorization === `Bearer ${SECRET_TOKEN}`));
    assert.ok(calls.filter(call => call.url?.startsWith('https://api.render.com/')).every(call => call.headers.Authorization === 'Bearer render-key-EXAMPLE'));
    assert.ok(calls.some(call => call.url?.endsWith('/env-vars?limit=100')), 'Render variables are read in full pages');
    assert.deepEqual(calls.find(call => call.run)?.env, ['CROUPIER_GAME_DATABASE_URL']);
    assert.ok(!calls.some(call => call.url?.includes('decrypt')), 'Vercel values are never requested decrypted');
    const lines = formatFindings(findings);
    assert.match(lines.at(-1), /^\d+ ok, 0 varningar, 0 hoppade$/);
    assert.ok(lines.every(line => !SECRET.test(line)));
  }
  assert.equal(byCheck(await checkEnvironment(prod, { ...context, deps: platform(prod).deps }), 'render-director').detail, 'croupier-lab-director: /healthz svarade 200');
});

test('each deviation is reported as a warning, naming the expected and actual identity', async () => {
  const check = async (overrides, name, pattern, environment = prod) => {
    const findings = await checkEnvironment(environment, { ...context, deps: platform(environment, overrides).deps });
    const warnings = findings.filter(finding => finding.check === name && finding.status === 'warning');
    assert.ok(warnings.length, `${name} has no warning: ${JSON.stringify(findings.filter(entry => entry.check === name))}`);
    assert.ok(warnings.some(finding => pattern.test(finding.detail)), `${name}: ${warnings.map(finding => finding.detail).join(' | ')}`);
    assert.deepEqual(leak(findings), []);
    return findings;
  };
  const project = `/v9/projects/${prod.vercel.projectId}`;
  await check({ '/__cloud/version': { status: 200, body: { commitSha: OTHER.slice(0, 9) } } }, 'render-engine', /kör fffffffff, origin\/main är 9c4f2806c123/);
  await check({ '/__cloud/version': { status: 503, body: 'down' } }, 'render-engine', /svarade 503/);
  await check({ '/__cloud/version': new Error('ECONNRESET') }, 'render-engine', /kunde inte nås/);
  await check({ '/__cloud/health': { status: 500, body: '' } }, 'render-engine', /health svarade 500/);
  await check({ [`/services/${prod.render.engine.id}`]: { status: 200, body: { name: 'croupier-v3', branch: 'preview', autoDeploy: 'yes', suspended: 'suspended', serviceDetails: { url: prod.render.engine.url } } } }, 'render-engine-service', /branch preview ≠ main; tjänsten är suspended/);
  await check({ [`/services/${prod.render.engine.id}/deploys`]: { status: 200, body: [{ deploy: { status: 'live', commit: { id: OTHER } } }] } }, 'render-engine-deploy', /senaste deploy ffffffffffff/);
  await check({ [`/services/${prod.render.engine.id}/env-vars`]: { status: 200, body: [{ envVar: { key: 'CROUPIER_GAME_DATABASE_URL', value: 'x' } }, { envVar: { key: 'SOMETHING_NEW', value: 'y' } }] } }, 'render-engine-env', /saknar .*; utanför registret: SOMETHING_NEW/);
  await check({ [project]: { status: 200, body: { name: 'scoutgaming', link: { productionBranch: 'preview' }, targets: { production: deployment('main', HEAD) } } } }, 'vercel-project', /productionBranch preview ≠ main/);
  await check({ [`${project}/domains`]: { status: 200, body: { domains: [{ name: 'www.scoutgaming.tech', gitBranch: 'dev' }] } } }, 'vercel-domains', /följer dev, väntat produktionsbranchen/);
  await check({ [`${project}/domains`]: { status: 200, body: { domains: [] } } }, 'vercel-domains', /www\.scoutgaming\.tech saknas/);
  // The served deployment is the project's production target, not the newest build: a rollback shows up.
  await check({ [project]: { status: 200, body: { name: 'scoutgaming', link: { productionBranch: 'main' }, targets: { production: deployment('main', OTHER) } } } }, 'vercel-deploy', /serverar ffffffffffff, origin\/main är 9c4f2806c123/);
  await check({ [project]: { status: 200, body: { name: 'scoutgaming', link: { productionBranch: 'main' }, targets: { production: { id: 'dpl_rest', readyState: 'READY', meta: {} } } } } }, 'vercel-deploy', /dpl_rest\) saknar Git-metadata/);
  await check({ [project]: { status: 200, body: { name: 'scoutgaming', link: { productionBranch: 'main' }, targets: {} } } }, 'vercel-deploy', /deployen bakom produktionsmålet kunde inte läsas/);
  await check({ [`${project}/env`]: { status: 200, body: { envs: [{ key: 'UNKNOWN_NAME', value: 'x', target: ['production'] }] } } }, 'vercel-env', /utanför registret: UNKNOWN_NAME/);
  await check({ '/v1/storage/stores': { status: 200, body: { stores: [{ id: prod.blob.storeId, name: prod.blob.store, projectsMetadata: [] }] } } }, 'blob-store', /inte kopplat till scoutgaming/);
  await check({ '/v1/storage/stores': { status: 200, body: { stores: [] } } }, 'blob-store', /finns inte i teamet/);
  await check({ '/v1/storage/stores': { status: 200, body: { stores: [{ id: prod.blob.storeId, name: 'renamed', projectsMetadata: [{ projectId: prod.vercel.projectId }] }] } } }, 'blob-store', /heter renamed, väntat scoutgaming-main-media/);
  await check({ '/v1/storage/stores': new Error('timeout') }, 'blob-store', /lagren kunde inte nås/);
  // Render pages variables 100 at a time: the second page is read and its names count.
  const first = Array.from({ length: 100 }, (_, i) => ({ envVar: { key: `NAME_${i}`, value: 'x' }, cursor: `c${i}` }));
  const paged = await check({
    [`/services/${prod.render.engine.id}/env-vars?limit=100`]: { status: 200, body: first },
    [`/services/${prod.render.engine.id}/env-vars?limit=100&cursor=c99`]: { status: 200, body: [{ envVar: { key: 'LAST_ONE', value: 'x' }, cursor: 'c100' }] },
  }, 'render-engine-env', /utanför registret: LAST_ONE, NAME_0/);
  assert.ok(byCheck(paged, 'render-engine-env').detail.includes('NAME_99'));
  // Branch-bound preview variables and a branch domain (the target state) are judged by branch; the served
  // deployment comes from the domain's alias, and branchless Preview entries are flagged.
  const branched = { ...preview, vercel: { ...preview.vercel, projectId: prod.vercel.projectId, project: 'scoutgaming', target: 'preview', gitBranch: 'preview' } };
  const names = envNames(preview.vercel.registryServices).slice(0, 3);
  const envs = [...names.map(key => ({ key, value: 'x', target: ['preview'], gitBranch: 'preview' })), { key: 'OPENAI_API_KEY', value: 'x', target: ['preview'] }];
  const findings = await checkEnvironment(branched, { ...context, deps: platform(branched, {
    [`${project}/env`]: { status: 200, body: { envs } },
    [`${project}/domains`]: { status: 200, body: { domains: [{ name: 'preview.scoutgaming.tech', gitBranch: 'preview' }] } },
    [project]: { status: 200, body: { name: 'scoutgaming', framework: 'services', link: { productionBranch: 'main' }, previewDeploymentsDisabled: true, targets: { production: deployment('main', OTHER) } } },
    '/v4/aliases/preview.scoutgaming.tech': { status: 200, body: { deploymentId: 'dpl_preview' } },
    '/v13/deployments/dpl_preview': { status: 200, body: deployment('preview', HEAD, 'dpl_preview') },
  }).deps });
  assert.match(byCheck(findings, 'vercel-env').detail, /branchlösa Preview-poster: OPENAI_API_KEY/);
  assert.match(byCheck(findings, 'vercel-project').detail, /previewDeploymentsDisabled är true/);
  assert.equal(byCheck(findings, 'vercel-domains').status, 'ok');
  assert.equal(byCheck(findings, 'vercel-deploy').status, 'ok', byCheck(findings, 'vercel-deploy').detail);
  const wrongBranch = await checkEnvironment(branched, { ...context, deps: platform(branched, {
    '/v4/aliases/preview.scoutgaming.tech': { status: 200, body: { deploymentId: 'dpl_main' } },
    '/v13/deployments/dpl_main': { status: 200, body: deployment('main', HEAD, 'dpl_main') },
  }).deps });
  assert.match(byCheck(wrongBranch, 'vercel-deploy').detail, /preview\.scoutgaming\.tech serverar main 9c4f2806c123, inte preview/);
});

test('the ledger check compares database, role and pending versions, never queries another endpoint, and keeps the URL private', async () => {
  const { deps } = platform(prod);
  const run = (report, status = 0, stderr = '') => ({ ...deps, run: () => ({ status, stdout: report === null ? '' : `${JSON.stringify(report)}\n`, stderr }) });
  const ledger = async overrides => byCheck(await checkEnvironment(prod, { ...context, deps: overrides }), 'migration-ledger');
  assert.match((await ledger(run({ database: 'scoutgaming_main', role: 'scoutgaming_main_app', ready: false, pending: ['studio-024'] }, 1))).detail, /ready false; väntande: studio-024/);
  assert.match((await ledger(run({ database: 'neondb', role: 'neondb_owner', ready: true, pending: [] }))).detail, /databas neondb ≠ scoutgaming_main; roll neondb_owner är varken läsrollen scoutgaming_main_readonly eller approllen scoutgaming_main_app/);
  // Until the read role exists, the readiness URL runs as the app role: a warning that names both roles.
  const asApp = await ledger(run({ database: 'scoutgaming_main', role: 'scoutgaming_main_app', ready: true, pending: [] }));
  assert.equal(asApp.status, 'warning');
  assert.match(asApp.detail, /^readiness körde som approllen scoutgaming_main_app, inte läsrollen scoutgaming_main_readonly/);
  assert.match((await ledger(run(null, 2, 'migration_check_host_rejected\n'))).detail, /inget läsbart svar \(exit 2, migration_check_host_rejected\)/);
  assert.match((await ledger(run(null, 2, 'postgres://u:pw-EXAMPLE@h/db\n'))).detail, /inget läsbart svar \(exit 2\)$/, 'only safe codes are quoted');
  let ran = false;
  const elsewhere = { ...deps, run: () => { ran = true; return { status: 0, stdout: '', stderr: '' }; }, secrets: { ...deps.secrets, databaseUrl: () => SECRET_URL.replace(ENDPOINT, 'ep-other-example') } };
  const findings = await checkEnvironment(prod, { ...context, deps: elsewhere });
  const ledgers = findings.filter(finding => finding.check === 'migration-ledger');
  assert.equal(ledgers.length, 1);
  assert.match(ledgers[0].detail, new RegExp(`pekar på en annan endpoint, väntat ${prod.neon.endpoint}; ledgern läses inte`));
  assert.equal(ran, false, 'a misdirected URL is never used to connect');
  assert.deepEqual(leak(findings), []);
});

test('missing credentials skip their checks with a note, and the branch head is still read', async () => {
  const { deps } = platform(prod);
  const findings = await checkEnvironment(prod, { ...context, deps: { ...deps, secrets: { vercelToken: null, renderKey: null, databaseUrl: () => null } } });
  assert.deepEqual(findings.filter(finding => finding.status === 'skipped').map(finding => `${finding.check}: ${finding.detail}`),
    ['render-engine-service: RENDER_API_KEY saknas', 'render-director-service: RENDER_API_KEY saknas', 'render-gateway-service: RENDER_API_KEY saknas', 'vercel: VERCEL_TOKEN saknas',
      'blob-paths: BLOB_READ_WRITE_TOKEN saknas; registrets 2 sökvägar i scoutgaming-main-media kontrolleras inte', 'blob-contents: BLOB_READ_WRITE_TOKEN saknas; innehållet i scoutgaming-main-media räknas inte',
      'migration-ledger: CROUPIER_GAME_DATABASE_URL saknas']);
  const noPaths = await checkEnvironment(prod, { ...context, blobPaths: [], deps });
  assert.equal(byCheck(noPaths, 'blob-paths').detail, 'media/blob-index.json listar inga sökvägar');
  assert.equal(byCheck(findings, 'branch').status, 'ok');
  assert.equal(byCheck(findings, 'render-engine').status, 'ok', 'the public version endpoint needs no credential');
  const offline = await checkEnvironment(prod, { ...context, deps: { ...deps, git: () => ({ status: 128, stdout: '' }) } });
  assert.match(byCheck(offline, 'branch').detail, /origin\/main kunde inte läsas/);
  assert.equal(byCheck(offline, 'render-engine').status, 'warning');
});

test('main selects environments, resolves the private file and report against the working directory, reads each URL once, and exits 2 only for usage errors', async () => {
  const lines = [];
  const blobIndex = { schemaVersion: 1, files: BLOB_PATHS.map(file => ({ logicalPath: file.logicalPath, storage: { provider: 'vercel-blob', pathname: file.pathname, ...(file.size === null ? {} : { size: file.size }) } })) };
  const files = { 'tools/environments.json': JSON.stringify(manifest), 'docs/environment-variables.json': JSON.stringify(registry), 'media/blob-index.json': JSON.stringify(blobIndex),
    'ops/cloud/Dockerfile.game': 'FROM node\nENV NODE_ENV=production\n', 'services/openclaw/lab/Dockerfile': 'FROM node\n', 'services/openclaw/lab/deploy/Dockerfile.gateway': 'FROM node\n',
    'secrets/.env.local': `VERCEL_TOKEN=${SECRET_TOKEN}\nRENDER_API_KEY=render-key-EXAMPLE\nPREVIEW_BLOB_READ_WRITE_TOKEN=${blobTokenFor(preview)}\nCROUPIER_PREVIEW_DATABASE_URL=${SECRET_URL.replace('croupier_game', 'croupier_staging').replace(ENDPOINT, preview.neon.endpoint)}\n` };
  const normalized = path => String(path).replaceAll('\\', '/');
  const read = path => { const key = Object.keys(files).find(name => normalized(path).endsWith(`/${name}`)); if (!key) throw Error(`missing ${normalized(path)}`); return files[key]; };
  const { calls, deps } = platform(preview);
  const written = {};
  const code = await main({ args: ['--environment', 'preview', '--env-file', '.env.local', '--report', 'out/report.json'], env: {}, cwd: '/work/secrets', read,
    write: (path, text) => { written[normalized(path)] = text; }, fetchJson: deps.fetchJson, git: deps.git, run: deps.run, log: line => lines.push(line) });
  assert.equal(code, 0, lines.join('\n'));
  assert.ok(lines.some(line => /^ok {5} preview vercel-domains: preview\.scoutgaming\.tech/.test(line)), lines.join('\n'));
  assert.ok(lines.every(line => !line.includes(' main ')), 'only the selected environment');
  assert.ok(lines.every(line => !SECRET.test(line)));
  const reportPath = Object.keys(written).find(path => path.endsWith('/work/secrets/out/report.json'));
  assert.ok(reportPath, `report written next to the working directory, got ${Object.keys(written)}`);
  const report = JSON.parse(written[reportPath]);
  // The report form Atlas and tools/check-all.mjs read (tools/system-map/README.md).
  assert.deepEqual(Object.keys(report), ['schemaVersion', 'warnings', 'environments', 'branches', 'stores']);
  assert.equal(report.schemaVersion, 1);
  assert.deepEqual(report.branches, [{ name: 'preview', environment: 'preview' }]);
  assert.deepEqual(report.environments.map(entry => entry.id), ['preview']);
  const [entry] = report.environments;
  assert.equal(entry.head, HEAD);
  assert.deepEqual(entry.render, [{ kind: 'engine', service: preview.render.engine.name, host: new URL(preview.render.engine.url).host, serviceId: preview.render.engine.id, runningCommit: HEAD.slice(0, 9), deployedCommit: HEAD }]);
  assert.equal(entry.vercel.servedCommit, HEAD);
  assert.equal(entry.neon.ledgerRole, preview.neon.readinessRole);
  // The Blob row: the store list's size, count and project, the register paths, and the listing's counts per role.
  assert.deepEqual(entry.blob, { store: preview.blob.store, storeId: preview.blob.storeId, size: 1283541464, count: 1130, region: 'arn1', projects: ['scoutgaming-preview'], registryPaths: 2, registryFound: 2,
    objects: 6, bytes: 6430, roles: { 'game/runtime': { objects: 2, bytes: 30 }, dealers: { objects: 3, bytes: 6000 }, backgrounds: { objects: 1, bytes: 400 } },
    dealers: { 'kevin-v3': { objects: 2, bytes: 3000 }, 'mannen-i-blatt': { objects: 1, bytes: 3000 } }, skapa: { objects: 0, bytes: 0 }, outside: { objects: 0, bytes: 0, examples: [] } });
  assert.equal(byCheck(entry.findings, 'blob-paths').status, 'ok', 'the preview Blob token comes from the env file');
  assert.equal(byCheck(entry.findings, 'blob-contents').status, 'ok');
  // The team's stores, even when one environment is selected; the row keeps identity and counts only.
  assert.deepEqual(report.stores, [{ id: preview.blob.storeId, name: preview.blob.store, type: 'blob', region: 'arn1', size: 1283541464, count: 1130, projects: [{ projectId: preview.vercel.projectId, name: preview.vercel.project }], environment: 'preview' }]);
  assert.ok(lines.some(line => /^ok {5} team blob-stores: scoutgaming-preview-blob \(preview\): 1,3 GB, 1130 objekt, arn1, kopplat till scoutgaming-preview$/.test(line)), lines.join('\n'));
  assert.ok(!SECRET.test(JSON.stringify(report)) && !JSON.stringify(report).includes('vercel_blob_rw') && !JSON.stringify(report).includes('blob.vercel-storage.com'), 'no credential and no object URL in the report');
  assert.deepEqual(report.warnings, []);
  const json = [];
  const both = platform(preview);
  const shared = async (url, headers) => (url.includes(prod.vercel.projectId) || url.includes(prod.render.engine.id) || url.includes(prod.blob.storeId)) ? platform(prod).deps.fetchJson(url, headers) : both.deps.fetchJson(url, headers);
  const seen = [];
  assert.equal(await main({ args: ['--json'], env: { VERCEL_TOKEN: SECRET_TOKEN }, read, fetchJson: (url, headers) => { seen.push(url); return shared(url, headers); }, git: deps.git, run: deps.run, log: line => json.push(line) }), 0);
  const parsed = reportFindings(JSON.parse(json[0]));
  assert.deepEqual([...new Set(parsed.map(finding => finding.environment))], ['main', 'preview']);
  assert.ok(parsed.some(finding => finding.check === 'render-engine-service' && finding.status === 'skipped'), 'no Render key in the environment');
  assert.equal(seen.filter(url => url.includes('/v1/storage/stores')).length, 1, 'the team-wide store list is fetched once per run');
  // A listing page carries every object's URL and is read once, so the run's memo passes it through unkept.
  const raw = [];
  const memo = memoized(async url => { raw.push(url); return { status: 200, body: {} }; });
  for (const url of ['https://api.vercel.com/v1/storage/stores', 'https://api.vercel.com/v1/storage/stores', 'https://vercel.com/api/blob?limit=1000', 'https://vercel.com/api/blob?limit=1000']) await memo(url, {});
  assert.deepEqual(raw, ['https://api.vercel.com/v1/storage/stores', 'https://vercel.com/api/blob?limit=1000', 'https://vercel.com/api/blob?limit=1000']);
  // Without either Vercel name, the note names both.
  const bare = [];
  assert.equal(await main({ args: ['--json', '--environment', 'preview'], env: {}, read, fetchJson: shared, git: deps.git, run: deps.run, log: line => bare.push(line) }), 0);
  assert.equal(reportFindings(JSON.parse(bare[0])).find(finding => finding.check === 'vercel').detail, `VERCEL_TOKEN (eller ${VERCEL_KEY_ALTERNATIVE}) saknas`);
  // --keyless: CI's unprotected job. No credential from the shell or the env file reaches a request.
  const keyless = [];
  const keylessUrls = [];
  const keylessHeaders = [];
  const keylessRead = path => { if (normalized(path).endsWith('.env.local')) throw Error('--keyless must not read the env file'); return read(path); };
  assert.equal(await main({ args: ['--json', '--keyless', '--env-file', '.env.local'], cwd: '/work/secrets', env: { VERCEL_TOKEN: SECRET_TOKEN, RENDER_API_KEY: 'render-key-EXAMPLE', CROUPIER_GAME_DATABASE_URL: SECRET_URL }, read: keylessRead,
    fetchJson: (url, headers) => { keylessUrls.push(url); keylessHeaders.push(JSON.stringify(headers)); return shared(url, headers); }, git: deps.git, run: () => { throw Error('the ledger tool must not run keyless'); }, log: line => keyless.push(line) }), 0);
  const keylessFindings = reportFindings(JSON.parse(keyless[0]));
  const skipped = keylessFindings.filter(finding => finding.status === 'skipped');
  assert.ok(['vercel', 'migration-ledger', 'render-engine-service', 'blob-paths'].every(check => skipped.some(finding => finding.check === check)), JSON.stringify(skipped));
  assert.ok(skipped.every(finding => finding.detail.includes('--keyless')), 'each skipped check names --keyless');
  // Render's key never lies in GitHub, so its checks run only locally; Vercel and the ledger also run in kretslopp-moln.
  const renderSkips = skipped.filter(finding => finding.check.startsWith('render-'));
  assert.ok(renderSkips.length && renderSkips.every(finding => finding.detail === `RENDER_API_KEY används inte (--keyless); ${RENDER_NOTE}`), JSON.stringify(renderSkips));
  // The Blob tokens are local only too, so the path check says "körs lokalt", not kretslopp-moln.
  const blobSkips = skipped.filter(finding => finding.check === 'blob-paths');
  assert.ok(blobSkips.length === 2 && blobSkips.every(finding => /^(PREVIEW_)?BLOB_READ_WRITE_TOKEN används inte \(--keyless\); körs lokalt; /.test(finding.detail)), JSON.stringify(blobSkips));
  assert.ok(skipped.filter(finding => finding.check === 'blob-contents').every(finding => /^(PREVIEW_)?BLOB_READ_WRITE_TOKEN används inte \(--keyless\); körs lokalt; innehållet i /.test(finding.detail)), JSON.stringify(skipped));
  assert.ok(skipped.filter(finding => !finding.check.startsWith('render-') && !finding.check.startsWith('blob-')).every(finding => finding.detail.includes(KEYLESS_NOTE)), 'each other skipped check says where it runs');
  assert.ok(keyless[0].includes('"stores":[]'), 'no token, no store list');
  assert.ok(keylessFindings.some(finding => finding.check === 'branch' && finding.status === 'ok'), 'the keyless checks still run');
  assert.ok(keylessUrls.every(url => !url.startsWith('https://api.vercel.com') && !url.startsWith('https://api.render.com')), keylessUrls.join(' '));
  assert.ok(keylessHeaders.every(headers => !SECRET.test(headers) && !/Authorization/.test(headers)), 'no credential is sent');
  // The cloud job: GitHub Actions with only VERCEL_TOKEN. The Vercel checks run; the Render API checks are
  // skipped as "körs lokalt", and a RENDER_API_KEY that someone added to GitHub anyway is never sent.
  const cloud = [];
  const cloudCalls = [];
  assert.equal(await main({ args: ['--json', '--environment', 'main'], env: { GITHUB_ACTIONS: 'true', VERCEL_TOKEN: SECRET_TOKEN, RENDER_API_KEY: 'render-key-EXAMPLE', BLOB_READ_WRITE_TOKEN: blobTokenFor(prod) }, read,
    fetchJson: (url, headers) => { cloudCalls.push({ url, headers }); return platform(prod).deps.fetchJson(url, headers); }, git: deps.git, run: deps.run, log: line => cloud.push(line) }), 0);
  const cloudReport = JSON.parse(cloud[0]);
  const cloudFindings = reportFindings(cloudReport);
  assert.deepEqual(cloudFindings.filter(finding => finding.status === 'skipped').map(finding => `${finding.check}: ${finding.detail}`),
    ['render-engine-service', 'render-director-service', 'render-gateway-service'].map(check => `${check}: RENDER_API_KEY används inte i CI; ${RENDER_NOTE}`)
      .concat(`blob-paths: BLOB_READ_WRITE_TOKEN används inte i CI; ${RENDER_NOTE}; registrets 2 sökvägar i scoutgaming-main-media kontrolleras inte`,
        `blob-contents: BLOB_READ_WRITE_TOKEN används inte i CI; ${RENDER_NOTE}; innehållet i scoutgaming-main-media räknas inte`, 'migration-ledger: CROUPIER_GAME_DATABASE_URL saknas'));
  assert.deepEqual(cloudReport.warnings, []);
  for (const check of ['vercel-project', 'vercel-domains', 'vercel-deploy', 'vercel-env', 'blob-store']) assert.equal(byCheck(cloudFindings, check)?.status, 'ok', check);
  assert.deepEqual(cloudReport.stores.map(store => store.environment), ['main'], 'the store list is read with VERCEL_TOKEN alone');
  assert.ok(!cloudCalls.some(call => call.url.startsWith('https://api.render.com/') || JSON.stringify(call.headers).includes('render-key')), 'no Render API request from CI');
  assert.ok(!cloudCalls.some(call => call.url.startsWith('https://vercel.com/api/blob') || JSON.stringify(call.headers).includes('vercel_blob_rw')), 'a Blob token in GitHub is never sent');
  assert.equal(byCheck(cloudFindings, 'render-engine').status, 'ok', 'the public Render version still runs in CI');
  // VERCEL_TOKEN_SCOUTGAMING (the name in Jakob's .env.local) is read when VERCEL_TOKEN is absent, and stays as private.
  const alternative = [];
  const alternativeCalls = [];
  assert.equal(await main({ args: ['--json', '--environment', 'main'], env: { [VERCEL_KEY_ALTERNATIVE]: SECRET_TOKEN }, read,
    fetchJson: (url, headers) => { alternativeCalls.push({ url, headers }); return platform(prod).deps.fetchJson(url, headers); }, git: deps.git, run: deps.run, log: line => alternative.push(line) }), 0);
  const alternativeReport = JSON.parse(alternative[0]);
  assert.equal(byCheck(reportFindings(alternativeReport), 'vercel-project')?.status, 'ok', 'the alternative name opens the Vercel checks');
  assert.deepEqual(alternativeReport.stores.map(store => store.environment), ['main']);
  const vercelCalls = alternativeCalls.filter(call => call.url.startsWith('https://api.vercel.com/'));
  assert.ok(vercelCalls.length && vercelCalls.every(call => call.headers.Authorization === `Bearer ${SECRET_TOKEN}`));
  assert.ok(!SECRET.test(JSON.stringify(alternativeReport)) && !alternative.join('\n').includes(VERCEL_KEY_ALTERNATIVE), 'the value is sent, never printed');
  const usage = [];
  assert.equal(await main({ args: ['--environment', 'nowhere'], env: {}, read, log: line => usage.push(line) }), 2);
  assert.match(usage.join('\n'), /okänd miljö nowhere; manifestet har main, preview/);
  assert.equal(await main({ args: ['--nope'], env: {}, read, log: line => usage.push(line) }), 2);
  assert.equal(await main({ args: [], env: {}, read: path => normalized(path).endsWith('environments.json') ? '{"schemaVersion":1}' : read(path), log: line => usage.push(line) }), 2);
  assert.equal(await main({ args: ['--env-file', 'nowhere.env'], env: {}, read, log: line => usage.push(line) }), 2, 'an unreadable env file is a usage error, reported without its path contents');
  assert.equal(await main({ args: [], env: {}, read: path => normalized(path).endsWith('blob-index.json') ? '{"files":{}}' : read(path), log: line => usage.push(line) }), 2, 'a malformed media register is a usage error');
  assert.equal(await main({ args: [], env: {}, read: path => { if (normalized(path).endsWith('Dockerfile.game')) throw Error('missing Dockerfile'); return read(path); }, log: line => usage.push(line) }), 2, 'a Dockerfile the manifest names must exist');
});

test('the media register is checked path by path in the environment\'s own store, by metadata and never by value', async () => {
  const blob = async (overrides, secretPatch = {}) => {
    const { deps } = platform(prod, overrides);
    const findings = await checkEnvironment(prod, { ...context, deps: { ...deps, secrets: { ...deps.secrets, ...secretPatch } } });
    assert.deepEqual(leak(findings), []);
    return byCheck(findings, 'blob-paths');
  };
  const first = `url=${encodeURIComponent(BLOB_PATHS[0].pathname)}`;
  const second = `url=${encodeURIComponent(BLOB_PATHS[1].pathname)}`;
  assert.match((await blob({ [first]: { status: 404, body: 'not found' } })).detail, /scoutgaming-main-media: saknas: game\/a\.png$/);
  assert.match((await blob({ [first]: { status: 200, body: { size: 11 } } })).detail, /annan storlek: game\/a\.png \(11 byte, registret 10\)/);
  const mismatch = {};
  await checkEnvironment(prod, { ...context, observed: mismatch, deps: platform(prod, { [first]: { status: 200, body: { size: 11 } } }).deps });
  assert.deepEqual([mismatch.blob.registryPaths, mismatch.blob.registryFound], [2, 1], 'a path with another size is not counted as found');
  assert.match((await blob({ 'https://vercel.com/api/blob?url=': { status: 400, body: 'bad request' } })).detail, /^scoutgaming-main-media: inget uppslag lyckades; kontrollera BLOB_READ_WRITE_TOKEN och Blob-API:ts version \(12\); kunde inte läsas: /);
  assert.equal((await blob({ [second]: { status: 200, body: { size: 999 } } })).status, 'ok', 'a path without a register size is found by presence');
  assert.match((await blob({ [second]: { status: 403, body: 'forbidden' } })).detail, /kunde inte läsas: game\/b\.json \(svarade 403\)/);
  assert.match((await blob({ [second]: new Error('ECONNRESET') })).detail, /game\/b\.json \(kunde inte nås\)/);
  // A token of another store would answer for that store, so it is never sent.
  const { calls, deps } = platform(prod);
  const other = await checkEnvironment(prod, { ...context, deps: { ...deps, secrets: { ...deps.secrets, blobToken: () => 'vercel_blob_rw_7E06N1P4w9Mu1dZD_EXAMPLEsecret' } } });
  assert.match(byCheck(other, 'blob-paths').detail, /^BLOB_READ_WRITE_TOKEN hör till ett annat lager än scoutgaming-main-media; sökvägarna kontrolleras inte$/);
  assert.ok(!calls.some(call => call.url?.startsWith('https://vercel.com/api/blob')), 'no lookup with a foreign token');
  assert.match((await blob({}, { blobToken: () => 'not-a-token-EXAMPLE' })).detail, /har inte formen av en Blob-token/);
  assert.equal(blobTokenStore('vercel_blob_rw_AqwvebTbBHarOjvG_EXAMPLEsecret'), 'AqwvebTbBHarOjvG');
  assert.equal(blobTokenStore('vercel_blob_rw_'), null);
  // The real register parses, and a malformed entry is refused rather than counted as none.
  const real = blobIndexPaths(JSON.parse(readFileSync(new URL('../../media/blob-index.json', import.meta.url), 'utf8')));
  assert.ok(real.length > 0 && real.every(file => file.pathname.startsWith('croupier/media/')));
  assert.throws(() => blobIndexPaths({ files: [{ storage: { pathname: '../escape' } }] }), /plain path/);
  assert.throws(() => blobIndexPaths({}), /files must be a list/);
});

test('the team\'s stores are listed once with size, count and project, blob stores judged against the manifest, and other rows listed only', async () => {
  // An unknown blob store is warned; an integration row and a store of another type (not named by the manifest)
  // are listed without a judgement.
  const rows = [storeRow(prod), storeRow(preview), integrationRow(prod), integrationRow(preview),
    { id: 'store_Unknown123', name: 'gammalt-lager', type: 'blob', region: 'fra1', size: 2048, count: 3, projectsMetadata: [] },
    { id: 'store_Edge1', name: 'flaggor', type: 'edge-config', projectsMetadata: [] }];
  const { calls, deps } = platform(prod, { '/v1/storage/stores': { status: 200, body: { stores: rows } } });
  const { findings, stores } = await checkBlobStores(manifest, { deps });
  assert.deepEqual(leak(findings), []);
  assert.ok(findings.every(finding => finding.environment === 'team' && finding.check === 'blob-stores'));
  const unknown = 'okänt lager gammalt-lager (store_Unknown123): 2,0 kB, 3 objekt, fra1, inget kopplat projekt; ingen miljö i tools/environments.json äger det';
  assert.deepEqual(findings.map(finding => `${finding.status}: ${finding.detail}`), [
    'ok: scoutgaming-main-media (main): 1,3 GB, 1130 objekt, arn1, kopplat till scoutgaming',
    'ok: scoutgaming-preview-blob (preview): 1,3 GB, 1130 objekt, arn1, kopplat till scoutgaming-preview',
    `warning: ${unknown}`,
    'ok: 3 övriga poster listas utan bedömning: croupier-production (neon, main), scoutgaming-preview (neon, preview), flaggor (edge-config)',
  ]);
  assert.deepEqual(stores.map(store => [store.id, store.type, store.environment]), [[prod.blob.storeId, 'blob', 'main'], [preview.blob.storeId, 'blob', 'preview'], ['store_intmain', 'integration', 'main'], ['store_intpreview', 'integration', 'preview'], ['store_Unknown123', 'blob', null], ['store_Edge1', 'edge-config', null]]);
  assert.deepEqual(stores[2], { id: 'store_intmain', name: 'croupier-production', type: 'integration', region: 'fra1', projects: [], product: 'neon', resource: prod.neon.projectId, environment: 'main' });
  assert.ok(!SECRET.test(JSON.stringify(stores)) && !JSON.stringify(stores).includes('secrets') && !JSON.stringify(stores).includes('billing'), 'the rows keep identity, counts and project names only');
  const storeCalls = calls.filter(call => call.url?.includes('/v1/storage/stores'));
  assert.equal(storeCalls.length, 1);
  assert.ok(storeCalls[0].url.includes(`teamId=${manifest.vercelTeam}`) && storeCalls[0].headers.Authorization === `Bearer ${SECRET_TOKEN}`);
  // No token: skipped with the run's note; an unreachable API: a warning; an owned store without a project or
  // with an expired token is noted, not warned (blob-store warns per environment).
  const none = await checkBlobStores(manifest, { deps: { ...deps, secrets: { ...deps.secrets, vercelToken: null, missing: name => `${name} används inte (--keyless)` } } });
  assert.deepEqual(none.findings.map(finding => `${finding.status}: ${finding.detail}`), ['skipped: VERCEL_TOKEN används inte (--keyless)']);
  assert.deepEqual(none.stores, []);
  const down = await checkBlobStores(manifest, { deps: platform(prod, { '/v1/storage/stores': new Error('timeout') }).deps });
  assert.deepEqual(down.findings.map(finding => `${finding.status}: ${finding.detail}`), ['warning: lagren kunde inte nås']);
  const refused = await checkBlobStores(manifest, { deps: platform(prod, { '/v1/storage/stores': { status: 403, body: { error: 'forbidden' } } }).deps });
  assert.deepEqual(refused.findings.map(finding => `${finding.status}: ${finding.detail}`), ['warning: lagren svarade 403']);
  const owned = await checkBlobStores(manifest, { deps: platform(prod, { '/v1/storage/stores': { status: 200, body: { stores: [{ ...storeRow(prod), projectsMetadata: [], isTokenExpired: true }] } } }).deps });
  assert.deepEqual(owned.findings.map(finding => `${finding.status}: ${finding.detail}`), ['ok: scoutgaming-main-media (main): 1,3 GB, 1130 objekt, arn1, inget kopplat projekt, token utgången']);
  // The report carries the team's warnings first, under the environment "team", and the store rows.
  const report = buildReport([environmentReport(prod, [{ check: 'branch', status: 'warning', detail: 'x' }])], { findings, stores });
  assert.deepEqual(report.warnings, [{ file: null, line: null, category: 'blob-stores', environment: 'team', detail: `team: ${unknown}` }, { file: null, line: null, category: 'branch', environment: 'main', detail: 'main: x' }]);
  assert.equal(report.stores, stores);
  assert.equal(formatFindings(findings)[2], `varning team blob-stores: ${unknown}`);
  // The row readers are strict about identities and drop what is not a plain field.
  assert.deepEqual(storeSummary({ id: 'store_A1', name: 'x', type: 'blob', size: -1, count: 'many', projectsMetadata: [{ projectId: 'nope' }, { projectId: 'prj_1', name: 'p' }, null] }), { id: 'store_A1', name: 'x', type: 'blob', projects: [{ projectId: 'prj_1', name: 'p' }] });
  assert.deepEqual(storeSummary({ id: 'bad id', projectsMetadata: 'none' }), { type: 'okänd', projects: [] });
  assert.equal(storeEnvironment({ type: 'integration', product: 'neon', resource: prod.neon.projectId }, manifest.environments), 'main');
  assert.equal(storeEnvironment({ type: 'integration', product: 'upstash', resource: prod.neon.projectId }, manifest.environments), null);
  assert.equal(storeEnvironment({ type: 'blob', id: 'store_Unknown123' }, manifest.environments), null);
});

test('the store\'s content is listed page by page and counted per role, per dealer and outside the contract, never by URL', async () => {
  const list = 'https://vercel.com/api/blob?limit=1000';
  const contents = async (overrides, secretPatch = {}) => {
    const observed = {};
    const { calls, deps } = platform(prod, overrides);
    const findings = await checkEnvironment(prod, { ...context, observed, deps: { ...deps, secrets: { ...deps.secrets, ...secretPatch } } });
    assert.deepEqual(leak(findings), []);
    return { finding: byCheck(findings, 'blob-contents'), observed, calls };
  };
  // Two pages: the first page's cursor is followed while hasMore is true. Objects outside croupier/media/ are
  // counted and at most three plain paths are named; a path with a space is counted but not named.
  const outside = [{ pathname: 'uploads/old/x.bin', size: 5 }, { pathname: 'astrid/y.mp4', size: 7 }, { pathname: 'z.json', size: 1 }, { pathname: 'legacy/w.png', size: 2 }, { pathname: 'has space.png', size: 3 }];
  const paged = await contents({ [list]: { status: 200, body: { blobs: BLOB_OBJECTS.slice(0, 3), cursor: 'c1', hasMore: true } }, [`${list}&cursor=c1`]: { status: 200, body: { blobs: [...BLOB_OBJECTS.slice(3), ...outside], cursor: 'c2', hasMore: false } } });
  assert.equal(paged.finding.status, 'warning');
  assert.equal(paged.finding.detail, `scoutgaming-main-media: 11 objekt, 6,4 kB; ${CONTENT_ROLES}; 5 objekt (18 byte) utanför croupier/media/, t.ex. uploads/old/x.bin, astrid/y.mp4, z.json`);
  assert.deepEqual(paged.observed.blob.outside, { objects: 5, bytes: 18, examples: ['uploads/old/x.bin', 'astrid/y.mp4', 'z.json'] });
  assert.deepEqual({ ...paged.observed.blob.dealers }, { 'kevin-v3': { objects: 2, bytes: 3000 }, 'mannen-i-blatt': { objects: 1, bytes: 3000 } });
  // The report carries the roles in display order (contract folders first), which Atlas keeps.
  assert.deepEqual(Object.keys(paged.observed.blob.roles), ['dealers', 'backgrounds', 'game/runtime']);
  assert.deepEqual([paged.observed.blob.objects, paged.observed.blob.bytes], [11, 6448]);
  const listCalls = paged.calls.filter(call => call.url?.startsWith(list));
  assert.deepEqual(listCalls.map(call => call.url), [list, `${list}&cursor=c1`]);
  assert.ok(listCalls.every(call => call.headers.Authorization === `Bearer ${blobTokenFor(prod)}` && call.headers['x-vercel-blob-store-id'] === '2JzgrF9f6fNlHVTZ' && call.headers['x-api-version'] === '12'));
  assert.ok(!JSON.stringify(paged.observed).includes('blob.vercel-storage.com') && !SECRET.test(JSON.stringify(paged.observed)), 'no listed URL is kept');
  // A failing page is a warning without counts; a listing that hands out a cursor again stops there instead of
  // counting the same page twice; a listing that never ends stops at the page cap. None reports counts.
  const failed = await contents({ [list]: { status: 200, body: { blobs: BLOB_OBJECTS, cursor: 'c1', hasMore: true } }, [`${list}&cursor=c1`]: { status: 403, body: 'forbidden' } });
  assert.equal(failed.finding.detail, 'scoutgaming-main-media: listningen svarade 403 efter 6 objekt; innehållet räknas inte');
  assert.equal(failed.observed.blob.objects, undefined);
  const unreachable = await contents({ [list]: new Error('ECONNRESET') });
  assert.equal(unreachable.finding.detail, 'scoutgaming-main-media: listningen kunde inte nås efter 0 objekt; innehållet räknas inte');
  const repeated = await contents({ [list]: { status: 200, body: { blobs: [BLOB_OBJECTS[0]], cursor: 'loop', hasMore: true } }, [`${list}&cursor=loop`]: { status: 200, body: { blobs: [BLOB_OBJECTS[0]], cursor: 'loop', hasMore: true } } });
  assert.equal(repeated.finding.detail, 'scoutgaming-main-media: listningen upprepade en cursor efter 2 objekt; innehållet räknas inte');
  assert.equal(repeated.calls.filter(call => call.url?.startsWith(list)).length, 2);
  assert.equal(repeated.observed.blob.objects, undefined);
  const pages = Object.fromEntries(Array.from({ length: 100 }, (_, page) => [page ? `${list}&cursor=p${page}` : list, { status: 200, body: { blobs: [BLOB_OBJECTS[0]], cursor: `p${page + 1}`, hasMore: true } }]));
  const endless = await contents(pages);
  assert.equal(endless.finding.detail, 'scoutgaming-main-media: fler än 100000 objekt; räkningen avbröts och rapporteras inte');
  assert.equal(endless.calls.filter(call => call.url?.startsWith(list)).length, 100);
  assert.equal(endless.observed.blob.objects, undefined);
  // No token, or another store's token: skipped here (blob-paths carries that warning), and nothing is listed.
  const none = await contents({}, { blobToken: () => null });
  assert.deepEqual([none.finding.status, none.finding.detail], ['skipped', 'BLOB_READ_WRITE_TOKEN saknas; innehållet i scoutgaming-main-media räknas inte']);
  const foreign = await contents({}, { blobToken: () => 'vercel_blob_rw_7E06N1P4w9Mu1dZD_EXAMPLEsecret' });
  assert.deepEqual([foreign.finding.status, foreign.finding.detail], ['skipped', 'BLOB_READ_WRITE_TOKEN hör inte till scoutgaming-main-media; innehållet räknas inte']);
  assert.ok(!foreign.calls.some(call => call.url?.startsWith('https://vercel.com/api/blob')));
  // Pure counting: a staged role under a folder outside the contract's stages, a loose file, a file directly
  // under dealers/ (the role, but no dealer), a row without a pathname (outside, unnamed) and a file lying
  // directly under site/ without a size.
  const tally = tallyBlobObjects([{ pathname: 'croupier/media/game/other/x.png', size: 1 }, { pathname: 'croupier/media/loose.txt', size: 2 }, { pathname: 'croupier/media/dealers/index.json', size: 3 }, { size: 4 }, { pathname: 'croupier/media/site/logo.svg' }]);
  assert.deepEqual({ ...tally, roles: { ...tally.roles }, dealers: { ...tally.dealers } }, { objects: 5, bytes: 10, roles: { 'game/other': { objects: 1, bytes: 1 }, '(rot)': { objects: 1, bytes: 2 }, dealers: { objects: 1, bytes: 3 }, site: { objects: 1, bytes: 0 } },
    dealers: {}, skapa: { objects: 0, bytes: 0 }, outside: { objects: 1, bytes: 4, examples: [] } });
  assert.equal(describeRoles(tally), 'dealers 1 objekt (3 byte, 0 dealers), site 1 objekt (0 byte), game/other 1 objekt (1 byte), (rot) 1 objekt (2 byte)');
  assert.equal(describeRoles(emptyTally()), 'inga objekt under croupier/media/');
  // Display order: contract folders in MEDIA_ROLES order (a staged role with its folder, stages by name), then
  // the other folders by name.
  const bucket = { objects: 1, bytes: 1 };
  assert.deepEqual(Object.keys(orderedRoles({ zeta: bucket, 'game/source': bucket, '(rot)': bucket, backgrounds: bucket, 'game/runtime': bucket, dealers: bucket })), ['dealers', 'backgrounds', 'game/runtime', 'game/source', '(rot)', 'zeta']);
  // Folder names from the listing are own keys of prototype-less buckets, never Object.prototype.
  const hostile = tallyBlobObjects([{ pathname: 'croupier/media/__proto__/x.png', size: 1 }, { pathname: 'croupier/media/dealers/constructor/x.png', size: 2 }]);
  assert.deepEqual([Object.keys(hostile.roles), Object.keys(hostile.dealers), Object.keys(orderedRoles(hostile.roles))], [['__proto__', 'dealers'], ['constructor'], ['dealers', '__proto__']]);
  assert.equal(Object.getPrototypeOf(hostile.roles), null);
  assert.equal({}.objects, undefined, 'Object.prototype is untouched');
  assert.equal(JSON.stringify(orderedRoles(hostile.roles)), '{"dealers":{"objects":1,"bytes":2},"__proto__":{"objects":1,"bytes":1}}', 'the report keeps the folder as a plain key');
  // MEDIA_ROLES follows the path contract: the contract accepts a path in every listed role (dealers, game and
  // site per stage, the others directly) and the check counts it under that role; game or site without a stage
  // and another role with one are refused, so STAGED_ROLES names exactly the staged folders.
  assert.deepEqual(MEDIA_ROLES, ['dealers', 'backgrounds', 'tables', 'illustrations', 'background-audio', 'portraits', 'details', 'site', 'game']);
  const ID = '12345678-1234-1234-1234-123456789abc', HASH = 'a'.repeat(64);
  const staged = role => STAGED_ROLES.includes(role);
  const directory = role => role === 'dealers' ? 'dealers/kevin-v3/runtime' : staged(role) ? `${role}/runtime` : role;
  assert.deepEqual(MEDIA_ROLES.map(role => mediaRole(mediaBlobPath(directory(role), ID, HASH, 'png'))), MEDIA_ROLES.map(role => staged(role) ? `${role}/runtime` : role));
  for (const role of MEDIA_ROLES.filter(role => role !== 'dealers')) assert.throws(() => mediaBlobPath(staged(role) ? role : `${role}/runtime`, ID, HASH, 'png'), /Ogiltig logisk mediasökväg/, role);
  assert.deepEqual(['croupier/media/game/runtime/x', 'croupier/media/game/x', 'croupier/media/site/source/a/b', 'croupier/media/dealers', 'croupier/media/tables/t/x.png'].map(mediaRole), ['game/runtime', 'game', 'site/source', '(rot)', 'tables']);
  // A value that rounds up to 1000 of a unit is shown in the next unit.
  assert.deepEqual([0, 999, 1000, 1283541464, 486652760, 999949, 999960, 999960000, 'x', -1, null].map(formatBytes), ['0 byte', '999 byte', '1,0 kB', '1,3 GB', '486,7 MB', '999,9 kB', '1,0 MB', '1,0 GB', 'okänd storlek', 'okänd storlek', 'okänd storlek']);
});

test('the video studio\'s drafts under croupier/skapa/ are their own entry, never outside the contract or under a media role', async () => {
  assert.equal(SKAPA_PREFIX, 'croupier/skapa/');
  const drafts = [{ pathname: `croupier/skapa/media/${'a'.repeat(64)}.mp4`, size: 700 }, { pathname: 'croupier/skapa/media/index.json', size: 200 }, { pathname: 'croupier/skapa/coordinates/tables/olive-blackjack-v1.json', size: 100 }];
  const tally = tallyBlobObjects([...drafts, { pathname: 'croupier/media/backgrounds/layer-1/f.webp', size: 400 }, { pathname: 'croupier/skapad/x.png', size: 5 }]);
  assert.deepEqual(tally.skapa, { objects: 3, bytes: 1000 });
  assert.deepEqual({ ...tally.roles }, { backgrounds: { objects: 1, bytes: 400 } });
  // A neighbouring name is not the prefix: croupier/skapad/ stays outside the contract.
  assert.deepEqual(tally.outside, { objects: 1, bytes: 5, examples: ['croupier/skapad/x.png'] });
  // With only contract objects and drafts the listing is ok and names the drafts beside the roles.
  const list = 'https://vercel.com/api/blob?limit=1000';
  const observed = {};
  const { deps } = platform(prod, { [list]: { status: 200, body: { blobs: [...BLOB_OBJECTS, ...drafts], cursor: null, hasMore: false } } });
  const finding = byCheck(await checkEnvironment(prod, { ...context, observed, deps }), 'blob-contents');
  assert.equal(finding.status, 'ok');
  assert.equal(finding.detail, `${prod.blob.store}: 9 objekt, 7,4 kB; ${CONTENT_ROLES}; videostudions utkast under croupier/skapa/: 3 objekt (1,0 kB); inget utanför croupier/media/`);
  assert.deepEqual(observed.blob.skapa, { objects: 3, bytes: 1000 });
  assert.deepEqual(observed.blob.outside, { objects: 0, bytes: 0, examples: [] });
});

test('names an image sets with ENV count as present, so NODE_ENV from Dockerfile.game is no missing panel entry', async () => {
  assert.deepEqual([...dockerfileEnvNames('FROM node\nENV NODE_ENV=production HOST=0.0.0.0 \\\n  PORT=4188\nenv LEGACY value here\nRUN echo ENV NOT=this\n')].sort(), ['HOST', 'LEGACY', 'NODE_ENV', 'PORT']);
  assert.deepEqual([...dockerfileEnvNames('ENV A=1 \\\r\n B=2\r\n')].sort(), ['A', 'B']);
  // Only the final stage counts, with what it inherits from a named stage; quoted values and comment
  // lines inside a continuation add no names.
  const stages = 'FROM node AS base\nENV BASE_NAME=1\nFROM base AS build\nENV BUILD_ONLY=1\nFROM base\nENV QUOTED="x HIDDEN=1" PLAIN=a\\ b \\\n# COMMENTED=1\n  LAST=1\n';
  assert.deepEqual([...dockerfileEnvNames(stages)].sort(), ['BASE_NAME', 'LAST', 'PLAIN', 'QUOTED']);
  assert.deepEqual([...dockerfileEnvNames('FROM node AS build\nENV ONLY_BUILD=1\nFROM node:24-slim\nENV RUNTIME=1\n')], ['RUNTIME']);
  assert.deepEqual([...dockerfileEnvNames(readFileSync(new URL('../../ops/cloud/Dockerfile.game', import.meta.url), 'utf8'))].includes('NODE_ENV'), true, 'the real engine image sets NODE_ENV');
  const required = [...registryNames(registry, [prod.render.engine.registryService]).names];
  assert.ok(required.includes('NODE_ENV'), 'the registry lists NODE_ENV for the engine');
  const withoutNodeEnv = { [`/services/${prod.render.engine.id}/env-vars`]: { status: 200, body: envNames([prod.render.engine.registryService]).filter(key => key !== 'NODE_ENV').map(key => ({ envVar: { key, value: 'x' }, cursor: key })) } };
  const imageNames = new Map([[prod.render.engine.dockerfile, new Set(['NODE_ENV'])]]);
  const fromImage = byCheck(await checkEnvironment(prod, { ...context, imageNames, deps: platform(prod, withoutNodeEnv).deps }), 'render-engine-env');
  assert.equal(fromImage.status, 'ok', fromImage.detail);
  assert.match(fromImage.detail, /NODE_ENV sätts i ops\/cloud\/Dockerfile\.game/);
  const notInImage = byCheck(await checkEnvironment(prod, { ...context, deps: platform(prod, withoutNodeEnv).deps }), 'render-engine-env');
  assert.equal(notInImage.status, 'warning');
  assert.match(notInImage.detail, /saknar NODE_ENV/);
  // The image counts only when Render builds from the Dockerfile the manifest names.
  const service = `/services/${prod.render.engine.id}`;
  const elsewhere = { ...withoutNodeEnv, [service]: { status: 200, body: { name: prod.render.engine.name, branch: 'main', autoDeploy: 'yes', suspended: 'not_suspended', serviceDetails: { url: prod.render.engine.url, envSpecificDetails: { dockerfilePath: './Dockerfile.other' } } } } };
  const moved = await checkEnvironment(prod, { ...context, imageNames, deps: platform(prod, elsewhere).deps });
  assert.match(byCheck(moved, 'render-engine-service').detail, /byggs från Dockerfile\.other, manifestet anger ops\/cloud\/Dockerfile\.game/);
  assert.match(byCheck(moved, 'render-engine-env').detail, /saknar NODE_ENV/);
  const unknown = { ...withoutNodeEnv, [service]: { status: 200, body: { name: prod.render.engine.name, branch: 'main', autoDeploy: 'yes', suspended: 'not_suspended', serviceDetails: { url: prod.render.engine.url } } } };
  assert.match(byCheck(await checkEnvironment(prod, { ...context, imageNames, deps: platform(prod, unknown).deps }), 'render-engine-env').detail, /saknar NODE_ENV/, 'no dockerfilePath from Render: the image is not assumed');
});

test('the manifest names both roles, the Blob token variable and repository Dockerfiles', () => {
  const broken = patch => validateManifest(patch(structuredClone(manifest)));
  assert.ok(broken(data => { data.environments[0].neon.role = 'croupier_game'; return data; }).some(error => /neon\.role is split/.test(error)));
  assert.ok(broken(data => { delete data.environments[0].neon.readinessRole; return data; }).some(error => /readinessRole/.test(error)));
  assert.ok(broken(data => { data.environments[1].blob.tokenVariable = 'lower'; return data; }).some(error => /tokenVariable/.test(error)));
  assert.ok(broken(data => { data.environments[0].render.engine.dockerfile = '../Dockerfile'; return data; }).some(error => /dockerfile must be a repository-relative path/.test(error)));
  for (const environment of manifest.environments) for (const service of Object.values(environment.render).filter(Boolean)) {
    assert.ok(service.dockerfile && readFileSync(new URL(`../../${service.dockerfile}`, import.meta.url), 'utf8').length, `${environment.id} ${service.name} names an existing Dockerfile`);
  }
  const report = buildReport([environmentReport(preview, [{ check: 'blob-paths', status: 'warning', detail: 'x' }, { check: 'branch', status: 'ok', detail: 'y' }])]);
  assert.deepEqual(report.warnings, [{ file: null, line: null, category: 'blob-paths', environment: 'preview', detail: 'preview: x' }]);
  assert.equal(report.environments[0].head, null);
  assert.equal(report.environments[0].neon.readinessRole, preview.neon.readinessRole);
});
