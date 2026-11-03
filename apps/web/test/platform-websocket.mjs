import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once, EventEmitter} from 'node:events';
import WebSocket, {WebSocketServer} from 'ws';
import {platformConfiguration} from '../../../packages/navigation/server/platform-routing.mjs';
import {platformSocketRequest, bridgePlatformSocket} from '@croupier/server-transport/socket-core';
import {createPlatformNativeWebSocketServer} from '@croupier/server-transport/node-server';
import {issueTicket} from '../../../services/astrid-gpu-worker/gateway/auth.mjs';
import {vercelIngressRequest} from '../../../ops/cloud/vercel-ingress.mjs';

const env = {CROUPIER_VERCEL_UI: '1', CROUPIER_PUBLIC_ORIGIN: 'https://public.example.test',
  CROUPIER_BACKEND_ORIGIN: 'https://isolated.onrender.com',
  CROUPIER_VERCEL_INGRESS_SECRET: 'isolated-private-ingress-'.repeat(3)};
const configuration = platformConfiguration(env);
const ticketSecret = 'isolated-ticket-secret-'.repeat(3), workerSecret = 'isolated-worker-secret-'.repeat(3);
const ticket = () => issueTicket(ticketSecret, {userId: 'owner', sessionId: 'session'});
function request(path = '/speech-stream', headers = {}) {
  return new Request(configuration.publicOrigin + path, {headers: {upgrade: 'websocket', origin: configuration.publicOrigin,
    cookie: 'player_session=owner', 'sec-websocket-protocol': `astrid-v2, ticket.${ticket()}`, ...headers}});
}

test('socket boundary forwards only exact credentials and independently generated handshake protocols', () => {
  const input = platformSocketRequest(request('/speech-stream', {
    host: 'spoofed.test', connection: 'spoofed', 'sec-websocket-key': 'spoofed', 'sec-websocket-version': 'spoofed',
    'x-croupier-vercel-secret': 'spoofed', 'x-forwarded-for': 'spoofed', authorization: 'Bearer spoofed',
  }), configuration);
  assert.equal(input.url, 'wss://isolated.onrender.com/speech-stream');
  assert.deepEqual(Object.keys(input.headers).sort(), ['cookie', 'origin', 'x-croupier-public-origin', 'x-croupier-vercel-secret', 'x-forwarded-host', 'x-forwarded-proto']);
  assert.equal(input.headers['x-croupier-vercel-secret'], configuration.secret);
  assert.equal(input.protocols[0], 'astrid-v2');
  assert.equal(platformSocketRequest(request('/speech-stream', {origin: 'https://foreign.test'}), configuration).status, 403);
  assert.equal(platformSocketRequest(request('/speech-stream?ticket=secret'), configuration).status, 400);
  assert.equal(platformSocketRequest(request('/speech-stream', {'sec-websocket-protocol': `ticket.${ticket()}, astrid-v2`}), configuration).status, 401);
  assert.equal(platformSocketRequest(request('/speech-stream', {upgrade: ''}), configuration).status, 426);
  const worker = new Request(configuration.publicOrigin + '/lipsync-worker', {headers: {upgrade: 'websocket',
    authorization: `Bearer ${workerSecret}`, 'x-worker-id': 'worker1', cookie: 'bo_jwt=irrelevant'}});
  const workerInput = platformSocketRequest(worker, configuration);
  assert.deepEqual(Object.keys(workerInput.headers).sort(), ['authorization', 'x-croupier-public-origin', 'x-croupier-vercel-secret', 'x-forwarded-host', 'x-forwarded-proto', 'x-worker-id']);
  assert.deepEqual(workerInput.protocols, []);
  const ingressConfiguration = {transportOrigin: configuration.backendOrigin, publicOrigin: configuration.publicOrigin, secret: configuration.secret};
  for (const candidate of [input, workerInput]) {
    const actualIngress = vercelIngressRequest({method: 'GET', url: new URL(candidate.url).pathname,
      headers: {host: new URL(configuration.backendOrigin).host, ...candidate.headers}}, ingressConfiguration);
    assert.equal(actualIngress.accepted, true);
    assert.equal(actualIngress.transported, true);
    assert.equal(actualIngress.headers.host, new URL(configuration.publicOrigin).host);
    assert.equal(actualIngress.headers['x-croupier-vercel-secret'], undefined);
    assert.equal(vercelIngressRequest({method: 'GET', url: new URL(candidate.url).pathname,
      headers: {host: new URL(configuration.backendOrigin).host, ...candidate.headers, 'x-forwarded-host': 'spoofed.test'}}, ingressConfiguration).accepted, false);
  }
  assert.equal(platformSocketRequest(new Request(configuration.publicOrigin + '/lipsync-worker', {headers: {upgrade: 'websocket'}}), configuration).status, 403);
});

async function connect(url, protocols, options = {}) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, protocols, {...options, handshakeTimeout: 3000});
    socket.once('open', () => resolve(socket)); socket.once('error', reject);
  });
}

test('registered worker binding crosses only the worker route, complete and well formed',()=>{
  const binding={'x-dealer-id':'paow','x-speech-profile-revision':'a'.repeat(64),'x-speech-image-sha256':'b'.repeat(64),'x-speech-protocol':'3'};
  const worker=extra=>new Request(configuration.publicOrigin+'/lipsync-worker',{headers:{upgrade:'websocket',authorization:`Bearer ${workerSecret}`,'x-worker-id':'own-worker',...extra}});
  const result=platformSocketRequest(worker(binding),configuration);
  for(const [key,value] of Object.entries(binding))assert.equal(result.headers[key],value);
  for(const key of Object.keys(binding)){
    const missing={...binding};delete missing[key];assert.equal(platformSocketRequest(worker(missing),configuration).status,403);
    assert.equal(platformSocketRequest(worker({...binding,[key]:'INVALID!'}),configuration).status,403);
    assert.equal(platformSocketRequest(request('/speech-stream',binding),configuration).headers[key],undefined);
  }
});
async function rejected(url, protocols, options = {}) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url, protocols, {...options, handshakeTimeout: 3000});
    socket.once('open', () => {socket.terminate(); reject(Error('Unexpected upgrade'));});
    socket.on('error', () => {});
    socket.once('unexpected-response', (_request, reply) => {reply.resume(); resolve(reply.statusCode); socket.terminate();});
  });
}

class FakeSocket extends EventEmitter {
  readyState = WebSocket.OPEN; bufferedAmount = 0; sent = []; codes = []; reasons = [];
  send(data, options, callback) {this.sent.push({data, binary: options.binary}); callback?.();}
  close(code, reason = '') {this.codes.push(code); this.reasons.push(reason); this.readyState = WebSocket.CLOSED; this.emit('close', code, reason);}
  terminate() {this.close(1006);}
}

test('bridge keeps a native socket cork it does not own and delivers exact frames after the owner uncorks', {timeout: 5000}, async () => {
  const server = createServer(), websocketServer = new WebSocketServer({noServer: true, perMessageDeflate: false});
  const events = new EventEmitter(), frames = [];
  const attached = once(events, 'attached');
  let bridge, upstream, frontendSocket, client;
  try {
    upstream = new FakeSocket();
    server.on('upgrade', (req, socket, head) => websocketServer.handleUpgrade(req, socket, head, ws => {
      frontendSocket = ws;
      bridge = bridgePlatformSocket(upstream, {closeTimeoutMs: 25});
      bridge.attach(ws); events.emit('attached');
    }));
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    client = await connect(`ws://127.0.0.1:${server.address().port}/lipsync-worker`, [],
      {headers: {authorization: `Bearer ${workerSecret}`, 'x-worker-id': 'fixture-worker'}});
    client.on('message', (data, binary) => {frames.push({data: Buffer.from(data), binary}); events.emit('frame');});
    await attached;
    const receivedReady = once(events, 'frame'); upstream.emit('message', Buffer.from('ready'), false); await receivedReady;
    assert.equal(frontendSocket._socket.writableCorked, 0);
    // The test owns this cork. The bridge must queue behind it without releasing it.
    frontendSocket._socket.cork();
    upstream.emit('message', Buffer.from('later'), false);
    upstream.emit('message', Buffer.from([1, 2, 3, 4]), true);
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(frontendSocket._socket.writableCorked, 1);
    assert.ok(frontendSocket.bufferedAmount > 0);
    assert.deepEqual(frames.map(frame => frame.data.toString()), ['ready']);
    frontendSocket._socket.uncork();
    while (frames.length < 3) await once(events, 'frame');
    assert.deepEqual(frames, [{data: Buffer.from('ready'), binary: false}, {data: Buffer.from('later'), binary: false}, {data: Buffer.from([1, 2, 3, 4]), binary: true}]);
    const closed = once(client, 'close'); upstream.close(1000); assert.equal((await closed)[0], 1000);
    await bridge.done;
  } finally {
    frontendSocket?.terminate(); client?.terminate(); upstream?.terminate();
    websocketServer.close();
    await new Promise(resolve => server.close(resolve));
  }
});

test('frontend write errors close both sides with 1011 without retrying', async () => {
  for (const code of ['EPIPE', 'private-ticket-error']) {
    const upstream = new FakeSocket(), frontend = new FakeSocket();
    frontend.send = (_data, _options, callback) => callback(Object.assign(Error('private-payload'), {code}));
    const bridge = bridgePlatformSocket(upstream, {closeTimeoutMs: 5}); bridge.attach(frontend);
    upstream.emit('message', Buffer.from('private-input'), false); await bridge.done;
    assert.deepEqual(frontend.codes, [1011]); assert.deepEqual(upstream.codes, [1011]);
  }
});

// K04 F10: an engine that disappears without a close frame (a Render restart) reached the player as 1011.
test('an upstream gone without a close frame reaches the client as service restart 1012; other codes keep their mapping', async () => {
  for (const [upstreamCode, clientCode] of [[1006, 1012], [1005, 1012], [1011, 1011], [1001, 1001], [1000, 1000], [4001, 4001], [1004, 1011]]) {
    const upstream = new FakeSocket(), frontend = new FakeSocket();
    const bridge = bridgePlatformSocket(upstream, {closeTimeoutMs: 5}); bridge.attach(frontend);
    upstream.close(upstreamCode); await bridge.done;
    assert.deepEqual(frontend.codes, [clientCode], `upstream ${upstreamCode}`);
  }
  // Before the client attached, the restart is held and sent when it does.
  const upstream = new FakeSocket(), frontend = new FakeSocket();
  const bridge = bridgePlatformSocket(upstream, {closeTimeoutMs: 5}); upstream.close(1006);
  await bridge.attach(frontend); assert.deepEqual(frontend.codes, [1012]);
});

test('bridge relays only valid close codes and UTF-8 reasons within the 123-byte control-frame limit', async () => {
  const valid = [1000, 1001, 1002, 1003, 1007, 1008, 1009, 1010, 1011, 1012, 1013, 1014, 3000, 4001, 4999];
  const invalid = [999, 1004, 1015, 2999, 5000, 1008.5, '1008', null, undefined, NaN];
  const bounded = 'å'.repeat(59) + '😀!';
  assert.equal(Buffer.byteLength(bounded), 123);
  const cases = [
    ...valid.map(code => [code, Buffer.from('partner_operator_mismatch'), code, 'partner_operator_mismatch']),
    ...invalid.map(code => [code, 'untrusted', 1011, 'Transport closed']),
    [1005, 'untrusted', 1012, 'Transport closed'], [1006, 'untrusted', 1012, 'Transport closed'],
    [1008, bounded, 1008, bounded], [1012, Buffer.from(bounded), 1012, bounded],
    [1000, Buffer.alloc(0), 1000, ''], [1008, 'a'.repeat(124), 1008, 'Transport closed'],
    [1008, '😀'.repeat(31), 1008, 'Transport closed'], [1008, '\ud800', 1008, 'Transport closed'],
    [1008, Buffer.from([0xc3, 0x28]), 1008, 'Transport closed'], [1008, {}, 1008, 'Transport closed'],
  ];
  for (const [code, reason, expectedCode, expectedReason] of cases) {
    const upstream = new FakeSocket(), frontend = new FakeSocket();
    const bridge = bridgePlatformSocket(upstream, {closeTimeoutMs: 5}); bridge.attach(frontend);
    upstream.close(code, reason); await bridge.done;
    assert.deepEqual(frontend.codes, [expectedCode], `code ${String(code)}`);
    assert.deepEqual(frontend.reasons, [expectedReason], `reason for ${String(code)}`);
  }
});

test('messages to closing peers wait for their close cause without sending or replacing it with backpressure', async t => {
  for (const [code, reason] of [[1008, 'partner_operator_mismatch'], [1012, 'shared_room_restart']]) {
    for (const state of [WebSocket.CLOSING, WebSocket.CLOSED]) {
      const upstream = new FakeSocket(), frontend = new FakeSocket();
      const bridge = bridgePlatformSocket(upstream, {maxBufferedBytes: 1, closeTimeoutMs: 5}); bridge.attach(frontend);
      t.after(() => bridge.cancel());
      upstream.readyState = state;
      for (let i = 0; i < 1000; i++) frontend.emit('message', Buffer.from('{"t":"sync"}'), false);
      assert.deepEqual(upstream.sent, []); assert.deepEqual(frontend.codes, []);
      upstream.close(code, reason); await bridge.done;
      assert.deepEqual(frontend.codes, [code]); assert.deepEqual(frontend.reasons, [reason]);
    }
  }
});

test('waiting for an upstream close still obeys the lifetime and shutdown deadlines', {timeout: 1000}, async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const upstream = new FakeSocket(), frontend = new FakeSocket();
  const bridge = bridgePlatformSocket(upstream, {lifetimeMs: 10, closeTimeoutMs: 5}); bridge.attach(frontend);
  t.after(() => bridge.cancel());
  upstream.readyState = WebSocket.CLOSING;
  frontend.emit('message', Buffer.from('{"t":"sync"}'), false);
  assert.deepEqual(frontend.codes, []);
  t.mock.timers.tick(10);
  assert.deepEqual(frontend.codes, [1001]); assert.deepEqual(upstream.codes, []);
  t.mock.timers.tick(5); await bridge.done;
  assert.deepEqual(upstream.codes, [1006]);
  assert.deepEqual(upstream.sent, []);
});

test('first close survives delayed attachment and repeated closes without forwarding more frames or closing twice', async () => {
  const upstream = new FakeSocket(), frontend = new FakeSocket();
  const bridge = bridgePlatformSocket(upstream, {closeTimeoutMs: 5});
  let completions = 0; bridge.done.then(() => completions++);
  upstream.emit('message', Buffer.from('ready'), false);
  upstream.close(1008, Buffer.from('room_config_missing'));
  for (let i = 0; i < 1000; i++) upstream.emit('close', 1012, Buffer.from('later'));
  upstream.emit('message', Buffer.from('after-close'), false);
  await bridge.attach(frontend);
  for (let i = 0; i < 1000; i++) {upstream.emit('close', 1012, 'later'); frontend.emit('close', 1000, 'later');}
  upstream.emit('message', Buffer.from('after-finish'), false); frontend.emit('message', Buffer.from('after-finish'), false);
  assert.deepEqual(frontend.codes, [1008]); assert.deepEqual(frontend.reasons, ['room_config_missing']);
  assert.deepEqual(frontend.sent.map(item => item.data.toString()), ['ready']); assert.deepEqual(upstream.sent, []);
  assert.equal(completions, 1);
  const client = new FakeSocket(), backend = new FakeSocket(), reverse = bridgePlatformSocket(backend, {closeTimeoutMs: 5});
  reverse.attach(client); client.close(4001, 'client_finished'); await reverse.done;
  assert.deepEqual(backend.codes, [4001]); assert.deepEqual(backend.reasons, ['client_finished']);
});

test('a pending transport shutdown retains its cause on attach and terminates unresponsive peers within the bound', async () => {
  class SlowSocket extends FakeSocket {
    terminations = 0;
    close(code, reason) {this.codes.push(code); this.reasons.push(reason); this.readyState = WebSocket.CLOSING;}
    terminate() {this.terminations++; this.readyState = WebSocket.CLOSED; this.emit('close', 1006);}
  }
  const upstream = new SlowSocket(), frontend = new SlowSocket();
  const bridge = bridgePlatformSocket(upstream, {maxMessages: 1, closeTimeoutMs: 10});
  upstream.emit('message', Buffer.from('one'), false); upstream.emit('message', Buffer.from('two'), false);
  bridge.attach(frontend);
  await new Promise(resolve => setTimeout(resolve, 30)); await bridge.done;
  assert.deepEqual(frontend.codes, [1013]); assert.deepEqual(upstream.codes, [1013]);
  assert.equal(frontend.terminations, 1); assert.equal(upstream.terminations, 1); assert.deepEqual(frontend.sent, []);
});

test('attachment and lifetime deadlines still close once and expired bridges cannot revive', async () => {
  for (const attached of [false, true]) {
    const upstream = new FakeSocket(), frontend = new FakeSocket();
    const bridge = bridgePlatformSocket(upstream, {attachTimeoutMs: 10, lifetimeMs: 10, closeTimeoutMs: 5});
    if (attached) bridge.attach(frontend);
    await new Promise(resolve => setTimeout(resolve, 35)); await bridge.done;
    assert.deepEqual(upstream.codes, [attached ? 1001 : 1011]);
    if (attached) assert.deepEqual(frontend.codes, [1001]);
    else {await bridge.attach(frontend); assert.deepEqual(frontend.codes, [1006]);}
    upstream.emit('message', Buffer.from('late'), false); frontend.emit('message', Buffer.from('late'), false);
    assert.deepEqual(frontend.sent, []); assert.deepEqual(upstream.sent, []);
  }
});

test('early ready is retained once, close drains it, and bounded queue/backpressure closes both sides', async () => {
  const upstream = new FakeSocket(), frontend = new FakeSocket();
  const bridge = bridgePlatformSocket(upstream, {maxBufferedBytes: 10, closeTimeoutMs: 5});
  upstream.emit('message', Buffer.from('ready'), false); upstream.close(1000);
  await bridge.attach(frontend);
  assert.deepEqual(frontend.sent.map(value => value.data.toString()), ['ready']);
  assert.deepEqual(frontend.codes, [1000]);
  const overflow = new FakeSocket(), overflowBridge = bridgePlatformSocket(overflow, {maxBufferedBytes: 3, closeTimeoutMs: 5});
  overflow.emit('message', Buffer.from('oversized'), true);
  const overflowFrontend = new FakeSocket(); overflowBridge.attach(overflowFrontend);
  await overflowBridge.done; assert.equal(overflow.codes[0], 1013);
  assert.deepEqual(overflowFrontend.codes, [1013]);
  const slowUpstream = new FakeSocket(), slowFrontend = new FakeSocket();
  const slow = bridgePlatformSocket(slowUpstream, {maxBufferedBytes: 3, closeTimeoutMs: 5});
  slow.attach(slowFrontend); slowFrontend.bufferedAmount = 3;
  slowUpstream.emit('message', Buffer.from('x'), true);
  await slow.done; assert.equal(slowFrontend.codes[0], 1013); assert.equal(slowUpstream.codes[0], 1013);
});

test('flag-off, invalid config and upstream failure cannot accept or retry a socket', async () => {
  let attempts = 0;
  class DeniedSocket extends FakeSocket {
    constructor() {super(); attempts++; queueMicrotask(() => this.emit('unexpected-response', null, {statusCode: 401, resume() {}}));}
  }
  for (const [runtime, status] of [[{}, 404], [{...env, CROUPIER_VERCEL_INGRESS_SECRET: ''}, 503], [env, 401]]) {
    const server = createPlatformNativeWebSocketServer('/speech-stream', {env: runtime, WebSocketImpl: DeniedSocket});
    try {
      server.listen(0, '127.0.0.1'); await once(server, 'listening');
      assert.equal(await rejected(`ws://127.0.0.1:${server.address().port}/speech-stream`,
        ['astrid-v2', `ticket.${ticket()}`], {headers: {origin: configuration.publicOrigin, cookie: 'player_session=owner'}}), status);
      assert.equal(attempts, status === 401 ? 1 : 0);
    } finally {await new Promise(resolve => server.close(resolve));}
  }
});
