import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { Agent, createServer, request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { childSpecifications, inspectCloudBootstrap, validateCloudConfig } from '../config.mjs';
import { RETIRED_STORAGE_KEYS } from '../retired-storage.mjs';
import { createCloudGateway, proxyHeaders, upstreamForRequest } from '../gateway.mjs';
import { startChildren, terminateChild, observeChildStdout, closeGateway } from '../process-group.mjs';
import { PassThrough } from 'node:stream';
import { assertCloudAccessReady, main, openCheckedGateway } from '../start.mjs';
import { fixtureDatabaseUrl } from '../../../test/fixtures/database-url.mjs';

// Inert, per-run fixture credentials (test/fixtures/database-url.mjs), never a static password in Git.
const gameDatabaseUrl = fixtureDatabaseUrl('postgresql://game.neon.tech/game?sslmode=require', 'game');
const zonesDatabaseUrl = fixtureDatabaseUrl('postgresql://zones.neon.tech/neondb?sslmode=require', 'zones');
const zonesDatabaseUrlWithoutTls = fixtureDatabaseUrl('postgresql://zones.neon.tech/neondb', 'zones');

// The one production shape: one public origin behind signed Vercel ingress, Neon, Blob, no disk.
const fixture = () => ({
  NODE_ENV: 'production', PORT: '10000',
  CROUPIER_GAME_DATABASE_URL:gameDatabaseUrl,
  CROUPIER_STUDIO_ENVIRONMENT_ID:'production', CROUPIER_STUDIO_WORKSPACE_ID:'croupier',
  BLOB_READ_WRITE_TOKEN:'fixture-private-blob-token',
  PUBLIC_URL: 'https://game.example.test', CROUPIER_PUBLIC_ORIGIN: 'https://game.example.test',
  CROUPIER_VERCEL_TRANSPORT_ORIGIN: 'https://engine.example.test', RENDER_EXTERNAL_URL: 'https://engine.example.test',
  CROUPIER_VERCEL_INGRESS_SECRET: 'fixture-runtime-ingress-'.repeat(2),
  BETTALOTTO_PARTNER_BASE_URL: 'https://game.example.test',
  OPENCLAW_PRODUCT_SPEECH_URL: 'https://speech.example.test',
  OPENCLAW_PRODUCT_SPEECH_TOKEN: 'fixture-product-speech-token',
});
const transportHost = 'engine.example.test';

test('retired switches nothing reads change nothing and never reach the game child', () => {
  const expected = childSpecifications(validateCloudConfig(fixture()), fixture());
  for (const key of ['CROUPIER_P6_QA_ROUTER', 'CROUPIER_P6_BOUNDED_TEST', 'CROUPIER_CLOUD_LAB_CHILD', 'CROUPIER_LISSABON_PROFILES']) {
    for (const value of [undefined, '', '0', '1', 'true']) {
      const env = { ...fixture(), [key]: value, CROUPIER_P6_SDK_WORKER_TOKEN: 'unused-fixture-private-token',
        CROUPIER_P6_SDK_OPENAI_API_KEY: 'unused-fixture-provider-token' };
      const specs = childSpecifications(validateCloudConfig(env), env);
      assert.deepEqual(specs, expected, key + '=' + value);
      assert.equal(Object.keys(specs.web.env).some(name => name.startsWith('CROUPIER_P6_') || name === key), false);
    }
  }
});

test('chat deadline reaches only the product relay and does not extend Director advice', () => {
  const env = { ...fixture(), OPENCLAW_TIMEOUT_MS: '8000', OPENCLAW_SPEECH_TIMEOUT_MS: '20000',
    OPENCLAW_SPEECH_ROUTING: 'adaptive', OPENCLAW_SPEECH_DEEP_MODEL: 'gpt-6-sol' };
  const specs = childSpecifications(validateCloudConfig(env), env);
  assert.equal(specs.web.env.OPENCLAW_SPEECH_TIMEOUT_MS, '20000');
  assert.equal(specs.web.env.OPENCLAW_TIMEOUT_MS, '8000');
  for (const name of ['OPENCLAW_SPEECH_ROUTING', 'OPENCLAW_SPEECH_DEEP_MODEL']) {
    assert.equal(specs.web.env[name], undefined, 'routing policy belongs to the Director');
  }
  assert.equal(validateCloudConfig(fixture()).speechTimeoutMs, 8000);
  for (const value of ['', '0', '999', '30001', 'NaN', '20000.5']) {
    assert.throws(() => validateCloudConfig({ ...fixture(), OPENCLAW_SPEECH_TIMEOUT_MS: value }), /OPENCLAW_SPEECH_TIMEOUT_MS/);
  }
});

test('private media credentials reach only the game and zones credentials stay outside it', () => {
  const env = { ...fixture(), BLOB_READ_WRITE_TOKEN: 'fixture-private-blob-token',
    CROUPIER_ZONES_DATABASE_URL: zonesDatabaseUrl,
    DATABASE_URL: 'postgresql://game:never-forward@game.example/game', NEXT_PUBLIC_BLOB_READ_WRITE_TOKEN: 'never-forward' };
  const specs = childSpecifications(validateCloudConfig(env), env);
  for (const server of Object.values(specs)) {
    assert.equal(server.env.BLOB_READ_WRITE_TOKEN, env.BLOB_READ_WRITE_TOKEN);
    assert.equal(server.env.DATABASE_URL, undefined);
    assert.equal(server.env.NEXT_PUBLIC_BLOB_READ_WRITE_TOKEN, undefined);
  }
  assert.equal(specs.web.env.CROUPIER_ZONES_DATABASE_URL, undefined);
  for (const change of [
    { BLOB_READ_WRITE_TOKEN: '' }, { BLOB_READ_WRITE_TOKEN: 'token with space' },
    { CROUPIER_ZONES_DATABASE_URL: 'https://zones.example.test/database' },
    { CROUPIER_ZONES_DATABASE_URL: zonesDatabaseUrlWithoutTls },
  ]) {
    assert.throws(() => validateCloudConfig({ ...env, ...change }), /Invalid or missing/);
  }
});

test('player registration is opt-in and reaches only the Web child', () => {
  for (const value of ['', '0', '1']) {
    const env = { ...fixture(), CROUPIER_PLAYER_ACCOUNTS: value };
    const specs = childSpecifications(validateCloudConfig(env), env);
    assert.equal(specs.web.env.CROUPIER_PLAYER_ACCOUNTS, value === '1' ? '1' : '');
  }
  assert.throws(() => validateCloudConfig({ ...fixture(), CROUPIER_PLAYER_ACCOUNTS: 'yes' }));
});

test('shared tables reach the game process only through the validated cloud flag', () => {
  const name = 'CROUPIER_SHARED_TABLE_ENABLED';
  for (const value of [undefined, '0', '1']) {
    const env = { ...fixture(), ...(value === undefined ? {} : { [name]: value }) };
    const config = validateCloudConfig(env);
    // A later raw environment cannot turn on a feature validated as disabled.
    const specs = childSpecifications(config, { ...env, [name]: value === '1' ? '0' : '1' });
    const received = execFileSync(specs.web.command, ['-e',
      `process.stdout.write(JSON.stringify(process.env.${name} ?? null))`],
    { cwd: specs.web.cwd, env: specs.web.env, encoding: 'utf8', windowsHide: true, timeout: 10000 });
    assert.equal(JSON.parse(received), value === '1' ? '1' : '0');
  }
  for (const value of ['', 'true', 'false', '01', '1 ', '2', true]) {
    assert.throws(() => validateCloudConfig({ ...fixture(), [name]: value }), /CROUPIER_SHARED_TABLE_ENABLED/);
  }
  for (const change of [{ CROUPIER_GAME_DATABASE_URL: undefined },
    { CROUPIER_STUDIO_ENVIRONMENT_ID: '' }]) {
    assert.throws(() => validateCloudConfig({ ...fixture(), ...change, [name]: '1' }));
  }
});

test('one exact Vercel frontend origin is opt-in and reaches only Web', () => {
  const name = 'CROUPIER_VERCEL_FRONTEND_ORIGIN';
  const disabled = childSpecifications(validateCloudConfig(fixture()), fixture());
  assert.equal(disabled.web.env[name], '');
  const origin = 'https://preview.example.vercel.app';
  const env = { ...fixture(), [name]: origin };
  const config = validateCloudConfig(env);
  const specs = childSpecifications(config, env);
  assert.equal(config.frontendOrigin, origin);
  assert.equal(specs.web.env[name], origin);
  for (const bad of ['https://*.vercel.app', 'http://preview.example.vercel.app',
    'https://preview.example.vercel.app/', 'https://preview.example.vercel.app/path',
    'https://preview.example.vercel.app:443', 'https://user@preview.example.vercel.app', env.PUBLIC_URL]) {
    assert.throws(() => validateCloudConfig({ ...env, [name]: bad }), name);
  }
});

test('the one public origin and one game process; only allowlisted environment reaches the child', () => {
  const env = fixture();
  const config = validateCloudConfig(env);
  const specs = childSpecifications(config, { PATH: '/usr/bin', UNRELATED_SECRET: 'never-forward',
    NODE_EXTRA_CA_CERTS: '/never/forwarded.pem', SSL_CERT_FILE: '/never/forwarded.pem', SSL_CERT_DIR: '/never',
    NODE_OPTIONS: '--require=/never.js', LD_PRELOAD: '/never.so' });
  assert.equal(specs.web.env.PATH, '/usr/bin');
  for (const name of ['NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_OPTIONS', 'LD_PRELOAD']) assert.equal(specs.web.env[name], undefined, name);
  assert.equal(specs.web.env.HOST, '127.0.0.1');
  assert.equal(specs.web.env.PUBLIC_URL, config.gameOrigin);
  assert.equal(specs.web.env.LAB_PUBLIC_URL, config.gameOrigin);
  for (const name of ['LAB_STUDIO_DATA_DIR','CROUPIER_PRESENTATION_STUDIO_DIR','CROUPIER_GENERATIONS_DIR','CROUPIER_GENERATED_SPEECH_DIR']) {
    assert.equal(specs.web.env[name], undefined);
  }
  assert.equal(specs.web.env.CROUPIER_DATA_DIR, undefined);
  assert.equal(specs.web.env.CROUPIER_CLOUD_RUNTIME, '1');
  assert.equal(specs.web.env.OPENCLAW_TIMEOUT_MS, '8000');
  assert.equal(specs.web.env.UNRELATED_SECRET, undefined);
  assert.equal(specs.web.env.DEMO_GUEST_ACCESS, '');
  assert.equal(specs.web.env.CROUPIER_LAB_INTERNAL_SECRET, undefined);
});

test('configuration rejects local or ambiguous exposure and conflicting storage', () => {
  for (const change of [
    { PUBLIC_URL: 'https://game.example.test:444' },
    { PUBLIC_URL: 'http://game.example.test' },
    { PUBLIC_URL: 'https://game.example.test/path' },
    { PORT: '4173' },
    { DEMO_GUEST_ACCESS: '1' },
    { OPENCLAW_PRODUCT_SPEECH_URL: '' },
    { OPENCLAW_TIMEOUT_MS: '100' },
    { CROUPIER_GENERATED_SPEECH_STREAMING: '1' },
    { LAB_STUDIO_DATA_DIR: join(tmpdir(), 'unrelated-studio') },
    { CROUPIER_PRESENTATION_STUDIO_DIR: join(tmpdir(), 'unrelated-studio') },
    { CROUPIER_GENERATIONS_DIR: join(tmpdir(), 'generations') },
    { CROUPIER_GENERATED_SPEECH_DIR: join(tmpdir(), 'speech') },
    { CROUPIER_CLOUD_DATA_ROOT: '.' },
    { CROUPIER_DATA_DIR: join(tmpdir(), 'players') },
    { CROUPIER_STREAM_LANE: 'lissabon-stream' }, { CROUPIER_STREAM_LANE: 'Lane With Spaces' },
  ]) {
    assert.throws(() => validateCloudConfig({ ...fixture(), ...change }));
  }
});

test('Postgres, Neon and private Blob start with no disk; every retired storage or maintenance key stops startup', () => {
  const config = validateCloudConfig(fixture());
  for (const key of ['dataRoot', 'paths', 'videoArchive', 'storageExport', 'database']) assert.equal(Object.hasOwn(config, key), false, key);
  const specs = childSpecifications(config, fixture());
  for (const name of RETIRED_STORAGE_KEYS) assert.equal(specs.web.env[name], undefined, name);
  for (const name of RETIRED_STORAGE_KEYS) for (const value of ['', '/var/data', 'studio-export']) {
    assert.throws(() => validateCloudConfig({ ...fixture(), [name]: value }), /no disk or maintenance mode/, name);
  }
  for (const patch of [{CROUPIER_STUDIO_ENVIRONMENT_ID:''},{CROUPIER_STUDIO_WORKSPACE_ID:''},{BLOB_READ_WRITE_TOKEN:''},
    {CROUPIER_GAME_DATABASE_URL:fixtureDatabaseUrl('postgresql://game.example.test/game?sslmode=require','game')}]) {
    assert.throws(() => validateCloudConfig({...fixture(),...patch}));
  }
});

test('the stream lane keeps its default; only off is another choice and a typo stops startup', () => {
  const lane = env => childSpecifications(validateCloudConfig(env), env).web.env.CROUPIER_STREAM_LANE;
  for (const value of [undefined, '', 'lissabon-stream-lane']) assert.equal(lane({ ...fixture(), CROUPIER_STREAM_LANE: value }), 'lissabon-stream-lane', String(value));
  assert.equal(lane({ ...fixture(), CROUPIER_STREAM_LANE: 'off' }), 'off');
  for (const value of ['other-lane', 'lissabon-stream', 'Off', ' off', 'x'.repeat(65)]) {
    assert.throws(() => validateCloudConfig({ ...fixture(), CROUPIER_STREAM_LANE: value }), /CROUPIER_STREAM_LANE/, value);
  }
});

test('cloud bootstrap and paid speech credentials are opt-in and Web-only', () => {
  const env = { ...fixture(),
    CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER: 'cloudadmin',
    CROUPIER_CLOUD_BOOTSTRAP_ADMIN_PASSWORD: 'fixture-private-passphrase-2026',
    CROUPIER_GENERATED_SPEECH: '1', CROUPIER_CLOUD_GENERATED_SPEECH: '1',
    CARTESIA_API_KEY: 'fixture-cartesia-key', RUNPOD_API_KEY: 'fixture-runpod-key',
    CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID: 'fixture-endpoint', OPENCLAW_TIMEOUT_MS: '12000',
    CROUPIER_SPEECH_FULLFILE_RESERVE_USD:'0.5', CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD:'1',
    AMBIENT_SECRET: 'do-not-forward',
  };
  const specs = childSpecifications(validateCloudConfig(env), env);
  assert.equal(specs.web.env.CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER, env.CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER);
  assert.equal(specs.web.env.CROUPIER_CLOUD_BOOTSTRAP_ADMIN_PASSWORD, env.CROUPIER_CLOUD_BOOTSTRAP_ADMIN_PASSWORD);
  assert.equal(specs.web.env.CROUPIER_GENERATED_SPEECH, '1');
  assert.equal(specs.web.env.CROUPIER_CLOUD_GENERATED_SPEECH, '1');
  // Without streaming no speech path reads paid credentials or the removed full-file reserve.
  for (const key of ['CARTESIA_API_KEY', 'RUNPOD_API_KEY', 'CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID',
    'CROUPIER_SPEECH_FULLFILE_RESERVE_USD', 'CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD']) assert.equal(specs.web.env[key], undefined, key);
  assert.equal(specs.web.env.OPENCLAW_TIMEOUT_MS, '12000');
  assert.equal(specs.web.env.AMBIENT_SECRET, undefined);
  assert.equal(specs.web.env.CROUPIER_GENERATED_SPEECH_STREAMING, '');
  for (const change of [
    { CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER: '' },
    { CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER: 'kevin' },
    { CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER: 'CloudAdmin' },
    { CROUPIER_CLOUD_BOOTSTRAP_ADMIN_PASSWORD: 'short' },
    { CROUPIER_GENERATED_SPEECH: '0' },
  ]) assert.throws(() => validateCloudConfig({ ...env, ...change }));
  const inactive = childSpecifications(validateCloudConfig(fixture()), fixture());
  assert.equal(inactive.web.env.CROUPIER_GENERATED_SPEECH, '');
  assert.equal(inactive.web.env.CROUPIER_CLOUD_BOOTSTRAP_ADMIN_PASSWORD, undefined);
});

test('streaming secrets and switch reach Web only after explicit paid speech opt-in', () => {
  const env = { ...fixture(), CROUPIER_GENERATED_SPEECH: '1', CROUPIER_CLOUD_GENERATED_SPEECH: '1',
    CROUPIER_GENERATED_SPEECH_STREAMING: '1', CARTESIA_API_KEY: 'fixture-cartesia',
    RUNPOD_API_KEY: 'fixture-runpod', CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID: 'fixture-endpoint',
    CROUPIER_SPEECH_STREAM_WORKER_SECRET: 'fixture-worker-secret-longer-than-32-characters',
    CROUPIER_SPEECH_STREAM_TICKET_SECRET: 'fixture-ticket-secret-longer-than-32-characters',
    CROUPIER_SPEECH_RUNPOD_SESSION_RESERVE_USD: '0.25', CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD: '9.94' };
  const config = validateCloudConfig(env);
  const specs = childSpecifications(config, env);
  assert.equal(config.streaming, true);
  const ownProfiles={...env,CROUPIER_DEALER_SPEECH_PROFILES:'1',ELEVENLABS_API_KEY:'fixture-own-voice-key'};
  const ownSpecs=childSpecifications(validateCloudConfig(ownProfiles),ownProfiles);
  assert.equal(ownSpecs.web.env.CROUPIER_DEALER_SPEECH_PROFILES,'1');
  assert.equal(ownSpecs.web.env.ELEVENLABS_API_KEY,ownProfiles.ELEVENLABS_API_KEY);
  const off={...env,ELEVENLABS_API_KEY:'must-not-leak',ELEVENLABS_VIDEO_KEY:'different-account',ELEVENLABS_OC_API:'different-purpose'};
  const offSpecs=childSpecifications(validateCloudConfig(off),off);
  for(const key of ['ELEVENLABS_API_KEY','ELEVENLABS_VIDEO_KEY','ELEVENLABS_OC_API'])assert.equal(offSpecs.web.env[key],undefined);
  for(const patch of [{CROUPIER_DEALER_SPEECH_PROFILES:'yes'},{CROUPIER_GENERATED_SPEECH_STREAMING:'0'},{ELEVENLABS_API_KEY:'key\r\ninjection'}])assert.throws(()=>validateCloudConfig({...ownProfiles,...patch}));
  assert.equal(specs.web.env.CROUPIER_GENERATED_SPEECH_STREAMING, '1');
  assert.equal(specs.web.env.CROUPIER_SPEECH_STREAM_WORKER_SECRET, env.CROUPIER_SPEECH_STREAM_WORKER_SECRET);
  assert.equal(specs.web.env.CROUPIER_SPEECH_STREAM_TICKET_SECRET, env.CROUPIER_SPEECH_STREAM_TICKET_SECRET);
  assert.equal(specs.web.env.CROUPIER_SPEECH_RUNPOD_SESSION_RESERVE_USD, '0.25');
  assert.equal(specs.web.env.CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD, '9.94');
  for (const change of [
    { CROUPIER_GENERATED_SPEECH: '0' }, { CROUPIER_SPEECH_STREAM_WORKER_SECRET: '' },
    { CROUPIER_SPEECH_STREAM_TICKET_SECRET: env.CROUPIER_SPEECH_STREAM_WORKER_SECRET },
  ]) assert.throws(() => validateCloudConfig({ ...env, ...change }));
  // Ceilings 18 USD per session and 80 USD per day (Jakob 2026-11-07).
  for (const value of ['', '0', '-1', '18.01', '18.000001', 'Infinity', '1e-2', ' 0.25', '0.0000001']) {
    assert.throws(() => validateCloudConfig({ ...env, CROUPIER_SPEECH_RUNPOD_SESSION_RESERVE_USD: value, CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD: '80' }), /CROUPIER_SPEECH_RUNPOD_SESSION_RESERVE_USD/);
  }
  for (const value of ['0.000001', '10', '18']) assert.equal(validateCloudConfig({ ...env, CROUPIER_SPEECH_RUNPOD_SESSION_RESERVE_USD: value, CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD: '18' }).streamSecrets.sessionReserveUsd, value);
  for(const value of ['10.01','20','80']) assert.equal(validateCloudConfig({...env,CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD:value}).streamSecrets.dailyBudgetUsd,value);
  const raised = validateCloudConfig({ ...env, CROUPIER_SPEECH_RUNPOD_SESSION_RESERVE_USD: '18', CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD: '80' }).streamSecrets;
  assert.deepEqual([raised.sessionReserveUsd, raised.dailyBudgetUsd], ['18', '80']);
  // The reserve may never exceed the daily budget.
  assert.throws(() => validateCloudConfig({ ...env, CROUPIER_SPEECH_RUNPOD_SESSION_RESERVE_USD: '18', CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD: '17.99' }), /CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD/);
  for (const value of ['', '0', '-1', '80.01', '80.000001', 'NaN', '0.20']) {
    assert.throws(() => validateCloudConfig({ ...env, CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD: value }), /CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD/);
  }
});

test('Cartesia stands alone; the still-image RunPod pair is optional and a partial pair only turns still speech off', () => {
  const env = { ...fixture(), CROUPIER_GENERATED_SPEECH: '1', CROUPIER_CLOUD_GENERATED_SPEECH: '1',
    CROUPIER_GENERATED_SPEECH_STREAMING: '1', CROUPIER_DEALER_SPEECH_PROFILES: '1', CARTESIA_API_KEY: 'fixture-cartesia',
    CROUPIER_SPEECH_STREAM_WORKER_SECRET: 'fixture-worker-secret-longer-than-32-characters',
    CROUPIER_SPEECH_STREAM_TICKET_SECRET: 'fixture-ticket-secret-longer-than-32-characters',
    CROUPIER_SPEECH_RUNPOD_SESSION_RESERVE_USD: '0.25', CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD: '9.94' };
  // Each unusable pair is classified by variable name, never by value; no pair at all is deliberate.
  for (const [patch, warning] of [[{}, null],
    [{ RUNPOD_API_KEY: 'fixture-dead-runpod' }, { reason: 'missing', variable: 'CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID' }],
    [{ CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID: 'fixture-endpoint' }, { reason: 'missing', variable: 'RUNPOD_API_KEY' }],
    [{ RUNPOD_API_KEY: 'fixture runpod', CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID: 'fixture-endpoint' }, { reason: 'invalid', variable: 'RUNPOD_API_KEY' }],
    [{ RUNPOD_API_KEY: 'fixture-runpod', CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID: 'bad/endpoint' }, { reason: 'invalid', variable: 'CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID' }]]) {
    const input = { ...env, ...patch }, config = validateCloudConfig(input), web = childSpecifications(config, input).web.env;
    assert.equal(config.streaming, true); assert.equal(config.speechUnavailable, undefined);
    assert.equal(config.speechProvider, null, JSON.stringify(patch));
    assert.deepEqual(config.stillSpeechWarning, warning, JSON.stringify(patch));
    for (const value of Object.values(patch)) assert.equal(JSON.stringify(config.stillSpeechWarning).includes(value), false);
    assert.equal(web.CROUPIER_SPEECH_STARTUP_DISABLED, '0');
    assert.equal(web.CROUPIER_GENERATED_SPEECH_STREAMING, '1'); assert.equal(web.CROUPIER_DEALER_SPEECH_PROFILES, '1');
    assert.equal(web.CARTESIA_API_KEY, 'fixture-cartesia');
    for (const key of ['RUNPOD_API_KEY', 'CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID']) assert.equal(web[key], undefined, key);
  }
  // A full pair with Cartesia keeps the (paused) still path configured as before.
  const full = { ...env, RUNPOD_API_KEY: 'fixture-runpod', CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID: 'fixture-endpoint' };
  const fullConfig = validateCloudConfig(full), fullWeb = childSpecifications(fullConfig, full).web.env;
  assert.deepEqual(fullConfig.speechProvider, { runpodKey: 'fixture-runpod', runpodEndpointId: 'fixture-endpoint' });
  assert.equal(fullConfig.stillSpeechWarning, null);
  assert.deepEqual([fullWeb.CARTESIA_API_KEY, fullWeb.RUNPOD_API_KEY, fullWeb.CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID],
    ['fixture-cartesia', 'fixture-runpod', 'fixture-endpoint']);
  // The pair without Cartesia cannot run the still stream: still off, the pair is not forwarded.
  const { CARTESIA_API_KEY: _cartesia, ...noCartesia } = full;
  const noCartesiaConfig = validateCloudConfig(noCartesia), noCartesiaWeb = childSpecifications(noCartesiaConfig, noCartesia).web.env;
  assert.deepEqual(noCartesiaConfig.stillSpeechWarning, { reason: 'missing', variable: 'CARTESIA_API_KEY' });
  for (const key of ['CARTESIA_API_KEY', 'RUNPOD_API_KEY', 'CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID']) assert.equal(noCartesiaWeb[key], undefined, key);
  // Cartesia reaches Web only for a reader: own voices (profiles) or the still stream, like ElevenLabs.
  const noProfiles = { ...env, CROUPIER_DEALER_SPEECH_PROFILES: '0' };
  assert.equal(childSpecifications(validateCloudConfig(noProfiles), noProfiles).web.env.CARTESIA_API_KEY, undefined);
  const stillOnly = { ...full, CROUPIER_DEALER_SPEECH_PROFILES: '0' };
  assert.equal(childSpecifications(validateCloudConfig(stillOnly), stillOnly).web.env.CARTESIA_API_KEY, 'fixture-cartesia');
  // A malformed Cartesia key is still an optional-speech error, and its message names no value;
  // control characters are refused like dealer-speech-runtime refuses them, not only whitespace.
  for (const value of ['fixture cartesia', 'fixture\u0001cartesia', 'fixture\u007fcartesia', 'x'.repeat(2049)]) {
    assert.throws(() => validateCloudConfig({ ...env, CARTESIA_API_KEY: value }),
      error => error.message === 'Invalid or missing CARTESIA_API_KEY.', JSON.stringify(value));
  }
});

test('generated speech without streaming needs the product speech relay but no removed full-file budget', () => {
  const env={...fixture(),CROUPIER_GENERATED_SPEECH:'1',CROUPIER_CLOUD_GENERATED_SPEECH:'1'};
  const config=validateCloudConfig(env),specs=childSpecifications(config,env);
  assert.equal(config.fullfileBudget,undefined); assert.equal(config.speechProvider,null);
  assert.throws(() => validateCloudConfig({ ...env, OPENCLAW_PRODUCT_SPEECH_URL: '', OPENCLAW_PRODUCT_SPEECH_TOKEN: '' }),
    /OPENCLAW_PRODUCT_SPEECH_URL/);
  assert.equal(specs.web.env.CROUPIER_SPEECH_FULLFILE_RESERVE_USD,undefined);
  assert.equal(specs.web.env.CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD,undefined);
});

test('read-only bootstrap preflight requires credentials until CRAIG has an account', async () => {
  // A fake PostgreSQL store: the preflight only checks the installed schema and counts CRAIG users.
  const calls = [];
  let users = 0, installed = true;
  const openStore = options => {
    calls.push(['open', options]);
    return {
      db: { assertInstalled: async () => { calls.push(['assert']); if (!installed) throw Error('schema_missing'); } },
      boDb: { prepare: sql => ({ get: async () => { calls.push(['query', sql]); return { n: users }; } }) },
      close: async () => { calls.push(['close']); },
    };
  };
  const steps = () => calls.map(([name]) => name);
  const config = validateCloudConfig(fixture());
  await assert.rejects(inspectCloudBootstrap(config, { openStore }), /CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER/);
  assert.deepEqual(steps(), ['open', 'assert', 'query', 'close']);
  assert.deepEqual(calls[0][1], { connectionString: config.gameDatabaseUrl, zonesConnectionString: config.zonesDatabaseUrl });
  assert.match(calls[2][1], /^SELECT COUNT\(\*\) AS n FROM users$/);
  users = 1; calls.length = 0;
  assert.equal(await inspectCloudBootstrap(config, { openStore }), undefined);
  assert.deepEqual(steps(), ['open', 'assert', 'query', 'close']);
  installed = false; calls.length = 0;
  await assert.rejects(inspectCloudBootstrap(config, { openStore }), /schema_missing/);
  assert.deepEqual(steps(), ['open', 'assert', 'close']);
  // Explicit credentials let the Web child create the first account; the preflight opens nothing.
  calls.length = 0;
  assert.equal(await inspectCloudBootstrap(validateCloudConfig({ ...fixture(),
    CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER: 'cloudadmin',
    CROUPIER_CLOUD_BOOTSTRAP_ADMIN_PASSWORD: 'fixture-private-passphrase-2026',
  }), { openStore }), undefined);
  assert.deepEqual(calls, []);
});

test('proxy keeps the exact public Host and Origin but drops spoofed forwarding and Lab auth', () => {
  const incoming = { host: 'bo.example.test', origin: 'https://evil.example.test',
    forwarded: 'host=evil.example.test;proto=http',
    'x-forwarded-host': 'evil.example.test', 'x-forwarded-proto': 'http',
    'x-forwarded-for': '203.0.113.10', 'x-forwarded-uri': '/api/bo/me',
    'x-croupier-lab-authorized': 'fake-authorization',
    cookie: 'bo_jwt=browser-cookie', connection: 'keep-alive' };
  const headers = proxyHeaders(incoming, incoming.host);
  assert.equal(headers.host, 'bo.example.test');
  assert.equal(headers.origin, 'https://evil.example.test');
  assert.equal(headers.cookie, 'bo_jwt=browser-cookie');
  assert.equal(headers['x-forwarded-host'], 'bo.example.test');
  assert.equal(headers['x-forwarded-proto'], 'https');
  assert.equal(headers['x-forwarded-port'], '443');
  for (const name of ['forwarded', 'x-forwarded-for', 'x-forwarded-uri',
    'x-croupier-lab-authorized', 'connection']) assert.equal(headers[name], undefined, name);
  const config = validateCloudConfig(fixture());
  assert.equal(upstreamForRequest({ headers: { ...incoming, host: 'evil.example.test' },
    method: 'GET', url: '/bo/' }, config), null,
    'neither Origin nor X-Forwarded-Host can substitute for an allowed Host');
});

test('public gateway rejects misdirected and unsigned requests before contacting a child', async () => {
  const gateway = createCloudGateway(validateCloudConfig(fixture()));
  await new Promise((resolve, reject) => {
    gateway.once('error', reject);
    gateway.listen(0, '127.0.0.1', resolve);
  });
  try {
    const status = (host, path, origin = 'https://bo.example.test') => new Promise((resolve, reject) => {
      const request = httpRequest({ hostname: '127.0.0.1', port: gateway.address().port,
        method: 'GET', path, headers: { Host: host, Origin: origin,
          'X-Forwarded-Host': 'bo.example.test' } }, response => {
        response.resume();
        response.on('end', () => resolve(response.statusCode));
      });
      request.on('error', reject);
      request.end();
    });
    assert.equal(await status('evil.example.test', '/bo/'), 421);
    assert.equal(await status('game.example.test', '/bo/'), 421);
    assert.equal(await status('game.example.test', '/api/table'), 421, 'no unsigned direct mode on the public host');
    assert.equal(await status('game.example.test', '/__cloud/health'), 421);
    assert.equal(await status('bo.example.test', '/__cloud/health'), 421);
    assert.equal(await status('lab.example.test', '/api/auth/lab/check'), 421);
    assert.equal(await status('evil.example.test', '/__cloud/health'), 421);
    assert.equal(await status(transportHost, '/api/table'), 421, 'the transport host still requires the signature');
    assert.equal(await status(transportHost, '/__cloud/health'), 200);
  } finally {
    await new Promise((resolve, reject) => gateway.close(error => error ? reject(error) : resolve()));
  }
});

test('gateway correlates only exact health/version probes across its real listener lifecycle',
  { timeout:5000 }, async t => {
  const origin = 'https://preview.example.test', transportOrigin = 'https://isolated.onrender.com';
  const ingress = { publicOrigin:origin, transportOrigin, secret:'fixture-private-ingress-'.repeat(3) };
  const config = { ...validateCloudConfig(fixture()), gameOrigin:origin, publicPort:0, vercelIngress:ingress };
  const events = [], instanceId = 'srv-fixture-instance', sha = 'a'.repeat(40);
  let observerFails = false;
  const options = { renderInstanceId:instanceId, renderGitCommit:sha,
    onGatewayDiagnostic:event => {
      events.push(structuredClone(event));
      if (observerFails) throw Error('fixture-observer-failed');
    } };
  const gateway = createCloudGateway(config, options);
  t.after(() => closeGateway(gateway, 100));
  options.renderInstanceId = 'must-not-replace-snapshot';
  options.renderGitCommit = 'b'.repeat(40);
  const get = ({ path='/__cloud/health', method='GET', headers={} }={}) => new Promise((resolve, reject) => {
    const request = httpRequest({ hostname:'127.0.0.1', port:gateway.address().port, path, method, agent:false,
      headers:{ host:new URL(transportOrigin).host, ...headers } }, response => {
      response.resume(); response.on('error', reject);
      response.on('end', () => resolve({status:response.statusCode, headers:response.headers}));
    });
    request.on('error', reject); request.end();
  });
  const preflightId = '714d2a35-5552-45b1', publicId = '8a74dfd0-6154-4ab8-9c12-0123456789ab';
  await openCheckedGateway(gateway, config, { checkAccess:async () => {
    assert.equal((await get({headers:{'rndr-id':preflightId}})).status, 200);
  } });
  assert.deepEqual(events.filter(e => e.event === 'cloud_gateway_lifecycle').map(e => [e.phase, e.listenerId]),
    [['listening',1], ['draining',1], ['closed',1], ['listening',2]]);
  assert.deepEqual(events.filter(e => e.phase === 'listening').map(e => e.binding.address), ['127.0.0.1','0.0.0.0']);
  assert.ok(events.filter(e => e.phase === 'listening').every(e => e.binding.port > 0));
  const privateHeaders = { cookie:'fixture-private-cookie', authorization:'Bearer fixture-private-token',
    'x-render-instance-id':'fixture-private-spoof', 'x-croupier-vercel-secret':'fixture-private-secret' };
  const version = await get({path:'/__cloud/version', method:'HEAD', headers:{...privateHeaders, 'rndr-id':publicId}});
  assert.equal(version.status, 200);
  assert.equal(version.headers['cache-control'], 'no-store');
  assert.equal(version.headers['rndr-id'], undefined, 'diagnostics do not reflect input into responses');
  assert.equal((await get({headers:{host:'evil.example.test', 'rndr-id':'360af8ff-80b9-4df9'}})).status, 421);
  for (const rawId of ['fixture-private-id', `${preflightId}, ${preflightId}`, 'f'.repeat(500)]) {
    assert.equal((await get({headers:{...privateHeaders, 'rndr-id':rawId}})).status, 200);
  }
  const beforeExcluded = events.length;
  assert.equal((await get({path:'/__cloud/health?token=fixture-private-query', headers:privateHeaders})).status, 421);
  assert.equal((await get({path:'/api/table?token=fixture-private-query', headers:privateHeaders})).status, 421);
  assert.equal(events.length, beforeExcluded, 'no arbitrary API, query or credential logging');
  observerFails = true;
  assert.equal((await get()).status, 200, 'a failed log sink cannot fail health');
  observerFails = false;
  // Fault-inject a peer closing before the response is handed to the OS.
  const abortedId = '9f003b7e-de24-4e22';
  gateway.prependOnceListener('request', (_incoming, outgoing) => outgoing.destroy());
  await assert.rejects(get({headers:{'rndr-id':abortedId}}), {code:'ECONNRESET'});
  await closeGateway(gateway, 100);
  const requests = events.filter(e => e.event === 'cloud_gateway_request');
  const received = requests.filter(e => e.phase === 'received');
  assert.equal(received.length, 8);
  for (const start of received) {
    const terminal = requests.filter(e => e.requestNumber === start.requestNumber && e.phase !== 'received');
    assert.equal(terminal.length, 1, 'finish followed by close must not duplicate completion');
    assert.equal(terminal[0].requestId, start.requestId);
    assert.equal(terminal[0].listenerId, start.listenerId);
    assert.ok(Number.isFinite(terminal[0].durationMs) && terminal[0].durationMs >= 0);
  }
  assert.equal(requests.find(e => e.requestId === preflightId).listenerId, 1);
  assert.equal(requests.find(e => e.requestId === publicId).listenerId, 2);
  assert.equal(requests.find(e => e.requestId === abortedId && e.phase !== 'received').phase, 'closed');
  assert.equal(requests.find(e => e.requestId === '360af8ff-80b9-4df9' && e.phase !== 'received').status, 421);
  assert.equal(received.filter(e => e.requestId === null).length, 4, 'unknown or duplicate IDs are omitted');
  assert.ok(events.every(e => e.instanceId === instanceId && e.commitSha === sha));
  assert.equal(new Set(events.map(e => e.runtimeId)).size, 1);
  assert.match(events[0].runtimeId, /^[a-f0-9-]{36}$/);
  assert.ok(events.every(e => Number.isFinite(Date.parse(e.at))));
  assert.equal(JSON.stringify(events).includes('fixture-private'), false);
  assert.deepEqual(events.slice(-2).map(e => e.phase), ['draining','closed']);
});

test('gateway diagnostics omit malformed deployment metadata and record version unavailability', async t => {
  const events = [];
  const gateway = createCloudGateway(validateCloudConfig(fixture()), {
    renderInstanceId:'private=invalid\ninstance', renderGitCommit:'private-invalid-sha',
    onGatewayDiagnostic:event => events.push(event),
  });
  t.after(() => closeGateway(gateway, 100));
  gateway.listen(0, '127.0.0.1'); await once(gateway, 'listening');
  const status = await new Promise((resolve, reject) => {
    const request = httpRequest({ hostname:'127.0.0.1', port:gateway.address().port,
      path:'/__cloud/version', headers:{host:transportHost}, agent:false }, response => {
      response.resume(); response.on('end', () => resolve(response.statusCode));
    });
    request.on('error', reject); request.end();
  });
  assert.equal(status, 503);
  assert.equal(events.find(e => e.phase === 'finished').status, 503);
  assert.ok(events.every(e => e.instanceId === null && e.commitSha === null));
  assert.equal(JSON.stringify(events).includes('private'), false);
});

test('checked gateway reopens authorized room sockets and still drains them on shutdown',
  { timeout: 5000 }, async t => {
  const {WebSocket, WebSocketServer} = createRequire(new URL('../../../services/game/package.json', import.meta.url))('ws');
  const origin = 'https://preview.example.test', transportOrigin = 'https://isolated.onrender.com';
  const ingress = { publicOrigin:origin, transportOrigin, secret:'fixture-private-ingress-'.repeat(3) };
  const config = { ...validateCloudConfig(fixture()), gameOrigin:origin, publicPort:0, vercelIngress:ingress };
  const web = createServer((request, response) => {
    response.writeHead(401); response.end();
  });
  const room = new WebSocketServer({ noServer:true }), clients = [];
  let gateway, admitted = 0;
  web.on('upgrade', (request, socket, head) => {
    if (request.url !== '/shared-room/fixture-room' || request.headers.cookie !== 'player=owner') {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); return;
    }
    assert.equal(request.headers.host, new URL(origin).host);
    assert.equal(request.headers.origin, origin);
    assert.equal(request.headers['x-croupier-vercel-secret'], undefined);
    room.handleUpgrade(request, socket, head, ws => {
      admitted++; ws.on('message', data => ws.send(data));
    });
  });
  t.after(async () => {
    clients.forEach(ws => ws.terminate()); room.clients.forEach(ws => ws.terminate()); room.close();
    await closeGateway(gateway, 100);
    web.closeAllConnections(); await new Promise(resolve => web.close(resolve));
  });
  web.listen(0, '127.0.0.1'); await once(web, 'listening');
  gateway = createCloudGateway(config, { webPort:web.address().port,
    sessionCheck:async () => ({ authorized:false, available:true }) });
  const addresses = [];
  gateway.on('listening', () => addresses.push(gateway.address().address));
  // Exercise the real startup sequence, including all actual access probes,
  // the loopback close, and reopening the same server on the public listener.
  await openCheckedGateway(gateway, config);
  assert.deepEqual(addresses, ['127.0.0.1', '0.0.0.0']);
  const connect = (changes={}) => {
    const ws = new WebSocket(`ws://127.0.0.1:${gateway.address().port}/shared-room/fixture-room`, {
      headers:{ host:new URL(transportOrigin).host, origin, cookie:'player=owner',
        'x-croupier-vercel-secret':ingress.secret, 'x-croupier-public-origin':origin,
        'x-forwarded-host':new URL(origin).host, 'x-forwarded-proto':'https', ...changes } });
    clients.push(ws); ws.on('error', () => {}); return ws;
  };
  const client = connect(); await once(client, 'open');
  const echoed = once(client, 'message'); client.send('authorized-after-preflight');
  assert.equal((await echoed)[0].toString(), 'authorized-after-preflight');
  const rejected = ws => new Promise(resolve => ws.once('error', error => resolve(error.message)));
  assert.match(await rejected(connect({'x-croupier-vercel-secret':'incorrect'})), /421/);
  assert.match(await rejected(connect({origin:'https://evil.example.test'})), /421/);
  assert.match(await rejected(connect({cookie:'player=other'})), /401/);
  assert.equal(admitted, 1, 'reopening must not bypass transport or child session checks');
  const clientClosed = once(client, 'close');
  await closeGateway(gateway, 200); await clientClosed;
  assert.equal(gateway.listening, false);
  assert.equal(client.readyState, WebSocket.CLOSED);
});

test('gateway preserves an idle proxy connection beyond the Node default without widening ingress',
  { timeout: 15000 }, async t => {
  const origin = 'https://preview.example.test', transportOrigin = 'https://isolated.onrender.com';
  const ingress = { publicOrigin:origin, transportOrigin, secret:'fixture-private-ingress-'.repeat(3) };
  const config = { ...validateCloudConfig(fixture()), gameOrigin:origin, vercelIngress:ingress };
  const gateway = createCloudGateway(config);
  // Model a proxy whose own idle lifetime outlasts Node's former 5s + 1s buffer.
  // Otherwise the client's Keep-Alive hint handling could hide a server close.
  const agent = new class extends Agent {
    keepSocketAlive(socket) {
      const keep = super.keepSocketAlive(socket);
      socket.setTimeout(0);
      return keep;
    }
  }({ keepAlive:true, maxSockets:1 });
  t.after(async () => {
    agent.destroy(); gateway.closeAllConnections();
    await new Promise((resolve, reject) => gateway.close(error => error ? reject(error) : resolve()));
  });
  gateway.listen(0, '127.0.0.1'); await once(gateway, 'listening');
  const get = (path='/__cloud/health', host=new URL(transportOrigin).host) => new Promise((resolve, reject) => {
    const request = httpRequest({ hostname:'127.0.0.1', port:gateway.address().port, path,
      agent, headers:{ host } }, response => {
      let body = '';
      response.on('data', chunk => { body += chunk; });
      response.on('error', reject);
      response.on('end', () => resolve({ status:response.statusCode, body, socket:request.socket,
        reused:request.reusedSocket, keepAlive:response.headers['keep-alive'] }));
    });
    request.on('error', reject);
    request.setTimeout(2000, () => request.destroy(Error('gateway request timed out')));
    request.end();
  });
  const first = await get();
  assert.equal(first.status, 200); assert.equal(first.body, 'ok');
  await new Promise(resolve => setTimeout(resolve, 6500));
  assert.equal(first.socket.destroyed, false, 'gateway must retain the idle proxy connection');
  const second = await get();
  assert.equal(second.status, 200); assert.equal(second.body, 'ok');
  assert.equal(second.reused, true); assert.equal(second.socket, first.socket);
  assert.match(first.keepAlive, /(?:^|,\s*)timeout=120(?:,|$)/);
  assert.equal((await get('/__cloud/health', 'evil.example.test')).status, 421);
  assert.equal((await get('/api/table')).status, 421, 'persistent transport still requires signed ingress');
  assert.equal(gateway.headersTimeout, 120000, 'header parsing retains a finite deadline');
  assert.equal(gateway.requestTimeout, 0, 'existing streaming request policy is unchanged');
});

test('retired provider and playback routes cannot bypass authenticated Vercel ingress', async t => {
  let forwarded = 0;
  const child = createServer((req, res) => { forwarded++; res.end('unexpected upstream'); });
  child.listen(0, '127.0.0.1'); await once(child, 'listening');
  t.after(() => { child.closeAllConnections(); child.close(); });
  const origin = 'https://preview.example.test', transportOrigin = 'https://isolated.onrender.com';
  const ingress = { publicOrigin:origin, transportOrigin, secret:'fixture-private-ingress-'.repeat(3) };
  const config = { ...validateCloudConfig(fixture()), gameOrigin:origin, vercelIngress:ingress };
  const gateway = createCloudGateway(config, { webPort:child.address().port,
    sessionCheck:() => assert.fail('retired route cannot acquire Lab access') });
  gateway.listen(0, '127.0.0.1'); await once(gateway, 'listening');
  t.after(() => { gateway.closeAllConnections(); gateway.close(); });
  const status = (path, headers, method) => new Promise((resolve, reject) => {
    const request = httpRequest({ hostname:'127.0.0.1', port:gateway.address().port, method, path,
      headers:{ host:new URL(transportOrigin).host, ...headers } }, response => {
      response.resume(); response.on('end', () => resolve(response.statusCode));
    }); request.on('error', reject); request.end();
  });
  const authenticated = { origin, 'x-croupier-vercel-secret':ingress.secret, 'x-croupier-public-origin':origin,
    'x-forwarded-host':new URL(origin).host, 'x-forwarded-proto':'https' };
  for (const path of ['/api/product/speech', '/api/studio/advice', '/internal/p6/qa-routing', '/api/presentation/native-p6-playback-context']) {
    for (const method of ['GET', 'POST']) {
      assert.equal(await status(path, { authorization:'Bearer unused-fixture-token' }, method), 421, path);
      assert.equal(await status(path, authenticated, method), 421, path);
    }
  }
  assert.equal(await status('/__cloud/health', {}, 'GET'), 200);
  assert.equal(forwarded, 0);
});

test('retired Studio credentials stay outside the game and active relay credentials remain validated', () => {
  const env = { ...fixture(), LAB_REMOTE_URL: 'https://director.example.test',
    LAB_REMOTE_TOKEN: 'private-director-token',
    OPENCLAW_PRODUCT_SPEECH_URL: 'https://speech.example.test',
    OPENCLAW_PRODUCT_SPEECH_TOKEN: 'private-speech-token' };
  const specs = childSpecifications(validateCloudConfig(env), env);
  assert.equal(specs.web.env.LAB_REMOTE_TOKEN, undefined);
  assert.equal(specs.web.env.OPENCLAW_PRODUCT_SPEECH_TOKEN, 'private-speech-token');
  assert.throws(() => validateCloudConfig({ ...env, OPENCLAW_PRODUCT_SPEECH_URL: 'https://private-speech-token@speech.example.test' }),
    error => !error.message.includes('private-speech-token'));
  assert.throws(() => validateCloudConfig({ ...env, OPENCLAW_PRODUCT_SPEECH_TOKEN: '' }),
    error => !error.message.includes('private-speech-token'));
});

test('cloud game without AI does not require a relay, but partial or active AI configuration fails closed', () => {
  const env = fixture();
  delete env.OPENCLAW_PRODUCT_SPEECH_URL;
  delete env.OPENCLAW_PRODUCT_SPEECH_TOKEN;
  const config = validateCloudConfig(env);
  assert.deepEqual(config.productSpeech, { url: '', token: '' });
  const specs = childSpecifications(config, env);
  assert.deepEqual(Object.keys(specs), ['web']);
  assert.equal(specs.web.env.OPENCLAW_PRODUCT_SPEECH_URL, '');
  assert.equal(specs.web.env.OPENCLAW_PRODUCT_SPEECH_TOKEN, '');
  assert.equal(specs.web.env.OPENCLAW_BASE_URL, undefined);
  assert.equal(specs.web.env.OPENCLAW_API_KEY, undefined);
  for (const change of [
    { OPENCLAW_PRODUCT_SPEECH_URL: 'https://speech.example.test' },
    { OPENCLAW_PRODUCT_SPEECH_TOKEN: 'unused-fixture-token' },
  ]) assert.throws(() => validateCloudConfig({ ...env, ...change }), /OPENCLAW_PRODUCT_SPEECH_URL/);
});

test('cloud launch requires an explicit pilot selection, not an auth-ready assertion', () => {
  for (const env of [{}, { CROUPIER_CLOUD_AUTH_READY: '1' },
    { CROUPIER_CLOUD_LAUNCH: 'production' }, { CROUPIER_CLOUD_LAUNCH: '1' }]) {
    assert.throws(() => assertCloudAccessReady(env), /CROUPIER_CLOUD_LAUNCH=pilot/);
  }
  assert.doesNotThrow(() => assertCloudAccessReady({ CROUPIER_CLOUD_LAUNCH: 'pilot' }));
});

test('child shutdown sends TERM once and waits for close', async () => {
  class FakeChild extends EventEmitter {
    pid = 123;
    exitCode = null;
    signalCode = null;
    signals = [];
    kill(signal) {
      this.signals.push(signal);
      queueMicrotask(() => { this.signalCode = signal; this.emit('close', 0, signal); });
      return true;
    }
  }
  const child = new FakeChild();
  await terminateChild(child, 50);
  await terminateChild(child, 50);
  assert.deepEqual(child.signals, ['SIGTERM']);
});

test('explicit child stdout observer handles chunks and drops oversized incomplete lines', () => {
  const stream = new PassThrough(), lines = [];
  observeChildStdout(stream, line => lines.push(line));
  stream.write('first'); stream.write(' line\nsecond\n');
  stream.write('x'.repeat(8193)); stream.write('discarded\nthird\n');
  assert.deepEqual(lines, ['first line', 'second', 'third']);
  const throwing = new PassThrough();
  observeChildStdout(throwing, () => {throw Error('Unavailable diagnostic destination');});
  assert.doesNotThrow(() => throwing.write('ignored\n'));
  assert.doesNotThrow(() => throwing.emit('error', Error('Diagnostic pipe closed')));
  stream.end(); throwing.end();
});

test('Cloud always starts one game child and no Next build is needed', async () => {
  const gameOnly = { ...fixture(), CROUPIER_CLOUD_LAB_CHILD: '1',
    CROUPIER_CLOUD_BOOTSTRAP_ADMIN_USER: 'fixture-admin', CROUPIER_CLOUD_BOOTSTRAP_ADMIN_PASSWORD: 'fixture-bootstrap-password' };
  const config = validateCloudConfig(gameOnly);
  const specs = childSpecifications(config, gameOnly);
  assert.deepEqual(Object.keys(specs), ['web']);
  assert.equal(specs.web.env.CROUPIER_CLOUD_RUNTIME, '1');
  assert.equal(specs.web.env.CROUPIER_CLOUD_LAYOUT, undefined, 'the retired layout is read by nothing and never forwarded');
  assert.equal(specs.web.env.CROUPIER_LAB_INTERNAL_SECRET, undefined);
  assert.equal(specs.web.env.CROUPIER_CLOUD_LAB_CHILD, undefined, 'the retired switch is read by nothing and never forwarded');
  const activity = [];
  const group = await startChildren(specs, {
    spawnProcess: (_command, _args, options) => {
      activity.push(`start:${options.cwd.endsWith('studio') ? 'lab' : 'web'}`);
      const child = Object.assign(new EventEmitter(), { pid: 321, exitCode: null, signalCode: null,
        kill(signal) { activity.push(`stop:${signal}`); queueMicrotask(() => { child.signalCode = signal; child.emit('exit', null, signal); child.emit('close', null, signal); }); return true; } });
      return child;
    },
    wait: async (_child, url) => { activity.push(`wait:${new URL(url).port}`); },
    portCheck: async ports => { activity.push(`ports:${ports.join(',')}`); },
  });
  assert.equal(Object.hasOwn(group, 'lab'), false);
  await Promise.all([group.stop(), group.stop()]);
  assert.deepEqual(activity, ['ports:4173', 'start:web', 'wait:4173', 'stop:SIGTERM']);
  assert.equal(await group.ended, 'web-exit');
  // Read-only --check succeeds without apps/admin/.next: no disk, database or Lab build is read.
  assert.equal(await main(['--check'], gameOnly), 0);
});

test('single-child startup rejects extra processes and cleans up failed readiness or cancellation', async () => {
  for (const failure of ['extra-child', 'already-aborted', 'aborted-during-port', 'readiness', 'aborted-after-wait', 'exited']) {
    const activity = [], controller = new AbortController();
    const specs = childSpecifications(validateCloudConfig(fixture()), fixture());
    if (failure === 'extra-child') specs.lab = { command:'must-not-start' };
    if (failure === 'already-aborted') controller.abort();
    let child;
    await assert.rejects(startChildren(specs, { signal:controller.signal,
      portCheck:async () => { activity.push('port'); if (failure === 'aborted-during-port') controller.abort(); },
      spawnProcess:() => {
        activity.push('spawn'); child = Object.assign(new EventEmitter(), { pid:321, exitCode:null, signalCode:null,
          kill(signal) { activity.push(signal); queueMicrotask(() => { child.signalCode=signal; child.emit('close', null, signal); }); return true; } });
        return child;
      },
      wait:async () => {
        if (failure === 'readiness') throw new Error('readiness rejected');
        if (failure === 'aborted-after-wait') controller.abort();
        if (failure === 'exited') { child.exitCode=1; child.emit('exit', 1); child.emit('close', 1); }
      },
    }), /only the game child|interrupted|readiness/);
    assert.deepEqual(activity, ['extra-child','already-aborted'].includes(failure) ? []
      : failure === 'aborted-during-port' ? ['port'] : failure === 'exited' ? ['port','spawn'] : ['port','spawn','SIGTERM'], failure);
  }
});
