import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { discoverEnvFiles, fingerprint, loadManifest, maskEmail, parseArgs, renderText, runEnvPing } from '../../tools/env-ping.mjs';

// Inga nätanrop: fetch och databasfrågan är fejkade. Värdena byggs vid körningen och får aldrig
// synas i utskriften.
const secret = label => `fixture-${label}-${randomUUID()}`;
const manifest = loadManifest();
const main = manifest.stores.find(store => store.tokenVariable === 'BLOB_READ_WRITE_TOKEN');
const preview = manifest.stores.find(store => store.tokenVariable === 'PREVIEW_BLOB_READ_WRITE_TOKEN');
const mainDb = manifest.databases.find(entry => entry.database === 'scoutgaming_main');
const blobToken = storeId => ['vercel', 'blob', 'rw', storeId.replace(/^store_/, ''), randomUUID().replaceAll('-', '')].join('_');
const databaseUrl = (host, user) => {
  const url = new URL(`postgresql://${host}/scoutgaming_main?sslmode=require`);
  url.username = user;
  url.password = randomUUID();
  return url.href;
};
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });

function fixture(lines) {
  const dir = mkdtempSync(join(tmpdir(), 'env-ping-'));
  const path = join(dir, '.env.local');
  writeFileSync(path, lines.join('\n'));
  return { dir, file: { path, label: '.env.local', readers: 'prov' } };
}

const registry = { services: { prov: { sources: [], required: [], firstBoot: [], managed: [], blocked: [],
  conditional: ['RUNPOD_API_KEY', 'RENDER_API_KEY', 'VERCEL_TOKEN_SCOUTGAMING', 'NEON_API_KEY', 'BLOB_READ_WRITE_TOKEN', 'PREVIEW_BLOB_READ_WRITE_TOKEN',
    'ELEVENLABS_API_KEY', 'SCOUTGAMING_MAIN_APP_URL', 'SCOUTGAMING_MAIN_MIGRATOR_URL', 'RUNWAY_API_KEY', 'JAKOB_ADMIN_LOGIN_PW', 'MOVING_CALLBACK_ORIGIN', 'VERCEL_OIDC_TOKEN', 'OPENAI_API_KEY', 'EXTRA_SETTING'] } } };

test('pings each known provider once, masks identities and never prints a value', async () => {
  const values = {
    RUNPOD_API_KEY: secret('runpod'), RENDER_API_KEY: secret('render'), VERCEL_TOKEN_SCOUTGAMING: secret('vercel'), NEON_API_KEY: secret('neon'),
    BLOB_READ_WRITE_TOKEN: blobToken(main.storeId), PREVIEW_BLOB_READ_WRITE_TOKEN: blobToken(main.storeId),
    ELEVENLABS_API_KEY: secret('eleven'), RUNWAY_API_KEY: secret('runway'), OPENAI_API_KEY: secret('openai'),
    SCOUTGAMING_MAIN_APP_URL: databaseUrl(`${mainDb.endpoint}-pooler.c-2.eu-central-1.aws.neon.tech`, 'scoutgaming_main_app'),
    SCOUTGAMING_MAIN_MIGRATOR_URL: databaseUrl(`${mainDb.endpoint}-pooler.c-2.eu-central-1.aws.neon.tech`, 'scoutgaming_main_migrator'),
    JAKOB_ADMIN_LOGIN_PW: secret('login'), MOVING_CALLBACK_ORIGIN: manifest.engines[0].url, EXTRA_SETTING: secret('extra'), UNLISTED_NAME: secret('unlisted'), EMPTY_ONE: '',
  };
  const { dir, file } = fixture(Object.entries(values).map(([name, value]) => `${name}=${value}`));
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push(url);
    assert.equal(options.redirect, 'error');
    assert.ok(options.signal, 'every request has a timeout signal');
    const auth = options.headers.Authorization ?? options.headers['xi-api-key'];
    if (url === 'https://api.runpod.io/graphql') return json({ data: { myself: { id: 'user-1', email: 'person.name@example.org' } } });
    if (url.startsWith('https://api.render.com/v1/owners')) return json([{ owner: { id: 'tea-1', email: 'team@example.com', name: 'Team' }, cursor: 'c' }]);
    if (url === 'https://api.vercel.com/v2/user') return json({ user: { email: 'someone@example.net' } });
    if (url === 'https://console.neon.tech/api/v2/users/me') return json({ email: 'x@example.io' }, 401);
    if (url.startsWith('https://vercel.com/api/blob')) return json({ blobs: [], hasMore: false });
    if (url === 'https://api.elevenlabs.io/v1/user') return json({ user_id: 'eleven-user', subscription: { tier: 'creator' } });
    if (url === 'https://api.dev.runwayml.com/v1/organization') return json({ creditBalance: 42 });
    if (url === 'https://api.openai.com/v1/models') { const error = new Error('aborted'); error.name = 'TimeoutError'; throw error; }
    assert.fail(`unexpected request ${url} ${auth ? 'with auth' : ''}`);
  };
  const queries = [];
  const query = async url => { queries.push(new URL(url).username); return { current_user: new URL(url).username, current_database: 'scoutgaming_main' }; };
  try {
    const report = await runEnvPing({ files: [file], registry, manifest, fetchImpl, query });
    const text = renderText(report) + JSON.stringify(report);
    for (const [name, value] of Object.entries(values)) if (value && !/^https:/.test(value)) assert.ok(!text.includes(value), `${name} value leaked`);
    assert.ok(!text.includes('person.name'), 'only the e-mail domain is shown');
    const by = name => report.results.find(result => result.name === name);
    assert.equal(by('RUNPOD_API_KEY').status, 'ok');
    assert.equal(by('RUNPOD_API_KEY').identity, `*@example.org id:${fingerprint('user-1')}`);
    assert.equal(by('RENDER_API_KEY').identity, '1 ägare, *@example.com');
    assert.equal(by('VERCEL_TOKEN_SCOUTGAMING').identity, '*@example.net');
    assert.deepEqual([by('NEON_API_KEY').status, by('NEON_API_KEY').detail], ['fel', 'HTTP 401']);
    assert.deepEqual([by('OPENAI_API_KEY').status, by('OPENAI_API_KEY').detail], ['fel', 'tidsgräns 10 s']);
    assert.equal(by('RUNWAY_API_KEY').identity, '42 krediter');
    assert.match(by('BLOB_READ_WRITE_TOKEN').identity, new RegExp(`^${main.storeId}`));
    assert.equal(by('BLOB_READ_WRITE_TOKEN').deviation, undefined);
    assert.match(by('PREVIEW_BLOB_READ_WRITE_TOKEN').deviation, new RegExp(`väntat ${preview.storeId}`), 'a preview token for the main store is a deviation');
    assert.equal(by('SCOUTGAMING_MAIN_APP_URL').identity, `scoutgaming_main_app@scoutgaming_main, ${mainDb.endpoint} (pooler), ${mainDb.environment}`);
    assert.equal(by('SCOUTGAMING_MAIN_MIGRATOR_URL').deviation, 'pooler, väntat direkt värd');
    assert.deepEqual(queries.sort(), ['scoutgaming_main_app', 'scoutgaming_main_migrator']);
    assert.deepEqual([by('JAKOB_ADMIN_LOGIN_PW').status, by('JAKOB_ADMIN_LOGIN_PW').detail], ['ej provad', 'inloggning, provas inte']);
    assert.deepEqual([by('EXTRA_SETTING').status, by('EXTRA_SETTING').detail], ['ej provad', 'ingen känd leverantör']);
    assert.equal(by('EMPTY_ONE').detail, 'tomt värde');
    assert.match(by('MOVING_CALLBACK_ORIGIN').identity, new RegExp(manifest.engines[0].name));
    assert.deepEqual(report.files[0].unregistered, ['EMPTY_ONE', 'UNLISTED_NAME']);
    assert.ok(report.warnings.some(warning => warning.category === 'fel' && /NEON_API_KEY/.test(warning.detail)));
    assert.ok(report.warnings.some(warning => warning.category === 'registry' && /UNLISTED_NAME/.test(warning.detail)));
    assert.equal(calls.filter(url => url.startsWith('https://vercel.com/api/blob')).length, 2, 'one list call per distinct token');
    assert.equal(report.schemaVersion, 1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the same value in two files is pinged once; --names makes no requests', async () => {
  const key = secret('eleven');
  const a = fixture([`ELEVENLABS_API_KEY=${key}`]);
  const b = fixture([`ELEVENLABS_API_KEY="${key}"`]);
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return json({ detail: { status: 'missing_permissions' } }, 401); };
  try {
    const files = [a.file, { ...b.file, label: 'services/studio-worker/dealer-factory/.env' }];
    const report = await runEnvPing({ files, registry, manifest, fetchImpl, query: async () => assert.fail('no database') });
    assert.equal(calls, 1);
    assert.deepEqual(report.results.map(result => [result.status, result.identity]), [['ok', 'giltig, saknar rättigheten user_read'], ['ok', 'giltig, saknar rättigheten user_read']]);
    assert.equal(report.results[1].detail, 'samma värde som ELEVENLABS_API_KEY i .env.local');
    const names = await runEnvPing({ files, registry, manifest, fetchImpl: async () => assert.fail('no request'), names: true });
    assert.deepEqual(names.results, []);
    assert.deepEqual(names.files.map(file => file.names), [['ELEVENLABS_API_KEY'], ['ELEVENLABS_API_KEY']]);
    assert.ok(!renderText(names, true).includes(key));
  } finally { for (const dir of [a.dir, b.dir]) rmSync(dir, { recursive: true, force: true }); }
});

test('a Vercel OIDC token is judged by its expiry only, a database error by its SQLSTATE', async () => {
  const part = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = [part({ alg: 'none' }), part({ exp: Date.parse('2026-11-01T00:00:00Z') / 1000 }), 'sig'].join('.');
  const url = databaseUrl('ep-unknown-1.example.test', 'scoutgaming_main_worker');
  const { dir, file } = fixture([`VERCEL_OIDC_TOKEN=${token}`, `SCOUTGAMING_MAIN_WORKER_URL=${url}`]);
  try {
    const report = await runEnvPing({ files: [file], registry, manifest, fetchImpl: async () => assert.fail('no request'),
      query: async () => { throw Object.assign(new Error(`password authentication failed ${url}`), { code: '28P01' }); }, now: () => Date.parse('2026-11-10T00:00:00Z') });
    assert.deepEqual(report.results.map(result => [result.name, result.status, result.detail]), [
      ['SCOUTGAMING_MAIN_WORKER_URL', 'fel', 'SQLSTATE 28P01'], ['VERCEL_OIDC_TOKEN', 'fel', 'utgick 2026-11-01 00:00 UTC']]);
    assert.ok(!JSON.stringify(report).includes(url) && !JSON.stringify(report).includes(token));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('known locations are found in the worktree first and in the main checkout, without duplicates', () => {
  const mainRoot = resolve('/main'), worktree = resolve('/wt');
  const present = new Set([resolve(mainRoot, '.env.local'), resolve(mainRoot, 'services/studio-worker/dealer-factory/.env'), resolve(worktree, '.env.local')]);
  const files = discoverEnvFiles({ main: mainRoot, worktree }, path => present.has(path));
  assert.equal(files[0].path, resolve(worktree, '.env.local'));
  assert.deepEqual(files.map(file => file.label).slice(1), ['.env.local', 'services/studio-worker/dealer-factory/.env']);
  assert.equal(files.length, 3);
  assert.ok(files.every(file => file.readers));
});

test('arguments and masking', () => {
  assert.deepEqual(parseArgs(['--env-file', 'a', '--env-file', 'b', '--json']), { envFiles: ['a', 'b'], json: true, names: false });
  assert.throws(() => parseArgs(['--env-file']), /Användning/);
  assert.throws(() => parseArgs(['--write']), /Användning/);
  assert.equal(maskEmail('First.Last@Example.COM'), '*@example.com');
  assert.equal(maskEmail('no-at-sign'), 'e-post okänd');
  assert.match(fingerprint('x'), /^[0-9a-f]{6}$/);
});
