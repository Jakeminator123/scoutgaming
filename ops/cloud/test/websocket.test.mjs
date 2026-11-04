import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { validateCloudConfig } from '../config.mjs';
import { createCloudGateway } from '../gateway.mjs';
import { attachSpeechRelay } from '../../../services/astrid-gpu-worker/gateway/relay.mjs';
import { issueTicket, ticketAuthenticator } from '../../../services/astrid-gpu-worker/gateway/auth.mjs';
import { fixtureDatabaseUrl } from '../../../test/fixtures/database-url.mjs';

// Inert, per-run fixture credentials (test/fixtures/database-url.mjs), never a static password in Git.
const gameDatabaseUrl = fixtureDatabaseUrl('postgresql://game.neon.tech/game?sslmode=require', 'game');

const requireWorker = createRequire(new URL('../../../services/astrid-gpu-worker/gateway/package.json', import.meta.url));
const WebSocket = requireWorker('ws');
const workerSecret = 'fixture-worker-secret-longer-than-32-characters';
const ticketSecret = 'fixture-ticket-secret-longer-than-32-characters';
const origin = 'https://game.example.test', transport = 'https://engine.example.test';
const ingressSecret = 'fixture-websocket-ingress-'.repeat(2);
const configuration = () => validateCloudConfig({
  NODE_ENV: 'production', PORT: '10000',
  CROUPIER_GAME_DATABASE_URL:gameDatabaseUrl,
  CROUPIER_STUDIO_ENVIRONMENT_ID:'test',CROUPIER_STUDIO_WORKSPACE_ID:'websocket-fixture',
  BLOB_READ_WRITE_TOKEN:'fixture-private-blob-token',
  PUBLIC_URL: origin, CROUPIER_PUBLIC_ORIGIN: origin, CROUPIER_VERCEL_TRANSPORT_ORIGIN: transport,
  CROUPIER_VERCEL_INGRESS_SECRET: ingressSecret, BETTALOTTO_PARTNER_BASE_URL: origin,
  OPENCLAW_PRODUCT_SPEECH_URL: 'https://speech.example.test',
  OPENCLAW_PRODUCT_SPEECH_TOKEN: 'fixture-token', CROUPIER_GENERATED_SPEECH: '1',
  CROUPIER_CLOUD_GENERATED_SPEECH: '1', CROUPIER_GENERATED_SPEECH_STREAMING: '1',
  CARTESIA_API_KEY: 'fixture-key', RUNPOD_API_KEY: 'fixture-key',
  CROUPIER_SPEECH_RUNPOD_ENDPOINT_ID: 'fixture-endpoint',
  CROUPIER_SPEECH_RUNPOD_SESSION_RESERVE_USD: '0.50',
  CROUPIER_SPEECH_RUNPOD_DAILY_BUDGET_USD: '9.94',
  CROUPIER_SPEECH_STREAM_WORKER_SECRET: workerSecret,
  CROUPIER_SPEECH_STREAM_TICKET_SECRET: ticketSecret,
});

// Every socket arrives through signed Vercel ingress on the transport host unless a test removes it.
function connect(url, path, { host = new URL(transport).host, signed = true, clientOrigin, authorization, workerId, ticket, cookie } = {}) {
  const headers = { Host: host, ...(signed ? { 'X-Croupier-Vercel-Secret': ingressSecret, 'X-Croupier-Public-Origin': origin,
    'X-Forwarded-Host': new URL(origin).host, 'X-Forwarded-Proto': 'https' } : {}), ...(clientOrigin ? { Origin: clientOrigin } : {}),
    ...(authorization ? { Authorization: authorization } : {}),
    ...(workerId ? { 'X-Worker-Id': workerId } : {}), ...(cookie ? { Cookie: cookie } : {}) };
  return new WebSocket(`${url}${path}`, ticket ? ['astrid-v2', `ticket.${ticket}`] : undefined,
    { headers });
}

const rejected = ws => new Promise(resolve => ws.once('error', error => resolve(error.message)));

test('cloud gateway admits only owned game WebSockets and preserves relay cancellation', { timeout: 10000 }, async t => {
  const web = createServer();
  const authenticate = ticketAuthenticator(ticketSecret);
  const relay = attachSpeechRelay(web, { workerSecret, allowedOrigins: [origin],
    authenticateClient: req => req.headers.cookie === 'player=owner'
      ? authenticate(req) : null, allowClientPCM: true });
  const sockets = [];
  let gateway;
  t.after(async () => {
    sockets.forEach(ws => ws.terminate()); relay.close();
    await Promise.all([gateway, web].filter(Boolean).map(server => new Promise(resolve => server.close(resolve))));
  });
  web.listen(0, '127.0.0.1'); await once(web, 'listening');
  gateway = createCloudGateway(configuration(), { webPort: web.address().port });
  gateway.listen(0, '127.0.0.1'); await once(gateway, 'listening');
  const url = `ws://127.0.0.1:${gateway.address().port}`;
  const open = (path, options) => { const ws = connect(url, path, options); sockets.push(ws); return ws; };
  assert.match(await rejected(open('/lipsync-worker', { workerId: 'bad' })), /403/);
  assert.match(await rejected(open('/lipsync-worker', { host: 'game.example.test', signed: false,
    authorization: `Bearer ${workerSecret}`, workerId: 'unsigned-direct' })), /421/);
  assert.match(await rejected(open('/lipsync-worker', { host: 'bo.example.test',
    authorization: `Bearer ${workerSecret}`, workerId: 'bad-host' })), /421/);
  const worker = open('/lipsync-worker', { authorization: `Bearer ${workerSecret}`, workerId: 'gpu-fixture' });
  await once(worker, 'open');
  assert.equal(relay.status().available, 1);
  const ticket = issueTicket(ticketSecret, { userId: 'owner', sessionId: 'turn' });
  assert.match(await rejected(open('/speech-stream', { clientOrigin: 'https://evil.example.test', ticket, cookie: 'player=owner' })), /421/);
  assert.match(await rejected(open('/speech-stream', { clientOrigin: origin, ticket, cookie: 'player=other' })), /401/);
  const client = open('/speech-stream', { clientOrigin: origin, ticket, cookie: 'player=owner' });
  const [ready] = await once(client, 'message');
  assert.equal(JSON.parse(ready.toString()).t, 'ready');
  assert.equal(relay.status().busy, 1);
  client.close(); await once(client, 'close');
  const deadline = Date.now() + 1000;
  while (relay.status().busy && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(relay.status().available, 1);
});

test('cloud gateway rejects speech upgrades when streaming is disabled', { timeout: 5000 }, async () => {
  const config = { ...configuration(), streaming: false };
  const gateway = createCloudGateway(config, {  });
  gateway.listen(0, '127.0.0.1'); await once(gateway, 'listening');
  try {
    const url = `ws://127.0.0.1:${gateway.address().port}`;
    assert.match(await rejected(connect(url, '/speech-stream', { clientOrigin: origin })), /421/);
  } finally { await new Promise(resolve => gateway.close(resolve)); }
});

test('cloud gateway rejects speech upgrades when the still-image path is off', { timeout: 5000 }, async () => {
  const config = { ...configuration(), streaming: true, speechProvider: null };
  const gateway = createCloudGateway(config, {  });
  gateway.listen(0, '127.0.0.1'); await once(gateway, 'listening');
  try {
    const url = `ws://127.0.0.1:${gateway.address().port}`;
    assert.match(await rejected(connect(url, '/speech-stream', { clientOrigin: origin })), /421/);
    assert.match(await rejected(connect(url, '/lipsync-worker', { authorization: `Bearer ${workerSecret}`, workerId: 'gpu-fixture' })), /421/);
  } finally { await new Promise(resolve => gateway.close(resolve)); }
});
