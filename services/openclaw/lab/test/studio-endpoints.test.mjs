import { chatWithDirector } from '../../../../packages/director/openclaw.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createLabServer } from '../src/server.mjs';
import { LAB_ROOT, readSettings } from '../src/settings.mjs';
import {createDealerPersonaContext,dealerPersonaReceipt} from '../../../../packages/director/engine.mjs';
import {dealerPersonaProfileView} from '../../../../packages/presentation/contracts/dealer-chat-persona.mjs';

test('new Director echoes its persona receipt; legacy requests retain their existing response shape',async t=>{
  const calls=[],{base}=await running(t,stubGateway(calls)),body=studioBody();
  body.input.context.persona=createDealerPersonaContext({label:'Paow',personaProfile:dealerPersonaProfileView({id:'paow'}).profile},['company','room','package']);
  const result=await (await post(base,'/api/studio/advice',body)).json();
  assert.equal(result.provider.personaReceipt,dealerPersonaReceipt(body.input.context.persona));
  assert.deepEqual(JSON.parse(calls[0].payload.messages[1].content).context.persona,body.input.context.persona);
  const old=studioBody();const legacy=await (await post(base,'/api/studio/advice',old)).json();assert.equal(legacy.provider.personaReceipt,undefined);
});

const seed = JSON.parse(await readFile(join(LAB_ROOT, 'config/catalog.json'), 'utf8'));
const auth = { Authorization: 'Bearer fixture-studio-api-token' };
const paths = ['/api/studio/advice', '/api/studio/chat'];
const completion = content => Response.json({ choices: [{ message: { content } }] });

function studioBody() {
  const catalog = structuredClone(seed);
  catalog.revision = 'draft-fixture-studio';
  catalog.events[0].label = 'Enbart tillfälligt studionamn';
  return {
    catalog,
    input: { requestId: 'studio-endpoint-fixture', event: catalog.events[0].exampleEvent, context: { playerHistory: { returning: true, preferredLanguage: 'de' } }, mode: 'active' },
    message: 'Förklara mitt tillfälliga eventträd.',
    conversationId: 'studio-fixture-chat',
  };
}

function stubGateway(captured = []) {
  return async (url, options) => {
    const payload = JSON.parse(options.body);
    captured.push({ url: String(url), options, payload });
    if (payload.model === 'openclaw/croupier-chat') return completion('Studion använder ett tillfälligt, validerat eventträd.');
    const opportunity = JSON.parse(payload.messages.at(-1).content);
    return completion(JSON.stringify({ requestId: opportunity.requestId, catalogRevision: opportunity.catalogRevision, variantId: opportunity.candidates[0].variantId }));
  };
}

async function running(t, fetchImpl, overrides = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'croupier-studio-endpoints-'));
  const config = {
    ...readSettings({ envFiles: [], env: {
      HOST: '0.0.0.0', PORT: '0', LAB_API_TOKEN: 'fixture-studio-api-token',
      LAB_DATA_DIR: directory, OPENCLAW_BASE_URL: 'http://127.0.0.1:18789',
      OPENCLAWAPI_KEY: 'fixture-gateway-key',
    } }),
    ...overrides,
  };
  // Exercise public-listener authorization policy, but bind the test only to loopback.
  const { server, store } = await createLabServer({ settings: () => config, fetchImpl });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  return { base: `http://127.0.0.1:${server.address().port}`, directory, store };
}

const post = (base, path, body, headers = auth) => fetch(base + path, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
});

test('room chat advice gets its own model time whatever OPENCLAW_TIMEOUT_MS says; other advice keeps it', async t => {
  // 300 ms model against a 50 ms setting: only the room-chat opportunity (node id room-chat.*) waits for it.
  const gateway = stubGateway();
  const slow = (url, options) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(gateway(url, options)), 300);
    options.signal?.addEventListener('abort', () => { clearTimeout(timer); reject(options.signal.reason); }, { once: true });
  });
  const { base } = await running(t, slow, { adviceTimeoutMs: 50 });
  const plain = await (await post(base, '/api/studio/advice', studioBody())).json();
  assert.equal(plain.provider.status, 'openclaw_timeout');
  const chat = studioBody();
  chat.catalog.events[0].id = 'room-chat.linnea';
  chat.input.requestId = 'studio-endpoint-room-chat';
  const answered = await (await post(base, '/api/studio/advice', chat)).json();
  assert.equal(answered.provider.status, 'responded');
  assert.equal(answered.advice.requestId, 'studio-endpoint-room-chat');
});

test('both studio endpoints require the distinct lab Bearer token before issuing model requests', async t => {
  const calls = [];
  const { base } = await running(t, stubGateway(calls));
  for (const path of paths) {
    assert.equal((await post(base, path, studioBody(), {})).status, 401);
    assert.equal((await post(base, path, studioBody(), { Authorization: 'Bearer wrong-token' })).status, 401);
    assert.equal((await post(base, path, studioBody(), { Authorization: 'Bearer fixture-gateway-key' })).status, 401);
  }
  assert.equal(calls.length, 0);
  for (const path of paths) assert.equal((await post(base, path, studioBody())).status, 200);
  assert.equal(calls.length, 2);
});

test('authorized status reports studio capabilities without exposing either credential', async t => {
  const { base } = await running(t, () => assert.fail('Status never calls a model.'));
  assert.equal((await fetch(base + '/api/status')).status, 401);
  const response = await fetch(base + '/api/status', { headers: auth });
  assert.equal(response.status, 200);
  const status = await response.json();
  assert.ok(status.capabilities.includes('studio-advice-v1'));
  assert.ok(status.capabilities.includes('studio-chat-v1'));
  assert.ok(!JSON.stringify(status).includes('fixture-studio-api-token'));
  assert.ok(!JSON.stringify(status).includes('fixture-gateway-key'));
});

test('ephemeral advice catalog is accepted, projected and never saved to the deployed catalog', async t => {
  const calls = [];
  const { base, directory, store } = await running(t, stubGateway(calls));
  const before = await store.load();
  const input = studioBody();
  input.input.event = { ...input.input.event, privateShoe: ['PRIVATE_FUTURE_CARD'] };
  input.input.context.playerHistory.playerId = 'PRIVATE_PLAYER';
  input.input.context.chat = { signal: 'praise', text: 'PRIVATE_CHAT' };
  input.input.context.wallet = 'PRIVATE_BALANCE';
  const response = await post(base, '/api/studio/advice', input);
  assert.equal(response.status, 200);
  const answer = await response.json();
  assert.equal(answer.advice.catalogRevision, input.catalog.revision);
  assert.equal(answer.advice.requestId, input.input.requestId);
  const opportunity = JSON.parse(calls[0].payload.messages[1].content);
  assert.equal(opportunity.catalogRevision, input.catalog.revision);
  assert.equal(opportunity.event.type, input.input.event.type);
  assert.equal(opportunity.context.playerHistory.returning, true);
  assert.ok(opportunity.candidates.some(item => item.variantId === answer.advice.variantId));
  assert.equal(calls[0].payload.tool_choice, 'none');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer fixture-gateway-key');
  assert.ok(!JSON.stringify(calls[0].payload).includes('PRIVATE_'));
  assert.ok(!JSON.stringify(answer).includes('fixture-gateway-key'));
  assert.deepEqual(await store.load(), before);
  assert.deepEqual(await readdir(directory), [], 'Advice must not create catalog.json or history.');
});

test('ephemeral chat explains supplied catalog without writing it or inheriting decision authority', async t => {
  const calls = [];
  const { base, directory, store } = await running(t, stubGateway(calls));
  const before = await store.load();
  const input = studioBody();
  const response = await post(base, '/api/studio/chat', input);
  assert.equal(response.status, 200);
  const answer = await response.json();
  assert.equal(answer.conversationId, input.conversationId);
  assert.equal(typeof answer.reply, 'string');
  const payload = calls[0].payload;
  const question = JSON.parse(payload.messages[1].content);
  assert.equal(question.catalog.revision, input.catalog.revision);
  assert.equal(question.catalog.events[0].label, input.catalog.events[0].label);
  assert.equal(payload.model, 'openclaw/croupier-chat');
  assert.equal(payload.tool_choice, 'none');
  assert.equal(payload.user, 'croupier-lab-chat:studio-fixture-chat');
  assert.ok(payload.messages[0].content.includes('Chat cannot modify the catalog'));
  assert.deepEqual(await store.load(), before);
  assert.deepEqual(await readdir(directory), []);
});

test('invalid catalogs and unknown runtime inputs are rejected before either model endpoint', async t => {
  let called = false;
  const { base, directory } = await running(t, () => { called = true; assert.fail('Invalid studio request reached a model.'); });
  const invalidCatalog = studioBody();
  invalidCatalog.catalog.events[0].variants[0].when.all.push({ path: 'event.futureCard', op: 'eq', value: 'PRIVATE_FUTURE_CARD' });
  const invalidInput = studioBody(); invalidInput.input.event = { type: 'rng.choose' };
  for (const path of paths) {
    for (const body of [invalidCatalog, invalidInput, { ...studioBody(), catalog: null }]) {
      const response = await post(base, path, body);
      assert.equal(response.status, 400);
      const text = await response.text();
      assert.ok(!text.includes('PRIVATE_FUTURE_CARD'));
      assert.ok(!text.includes(directory));
    }
  }
  assert.equal(called, false);
  assert.deepEqual(await readdir(directory), []);
});

test('face-down card content is projected away before studio advice', async t => {
  const calls = [];
  const { base } = await running(t, stubGateway(calls));
  const input = studioBody();
  input.input.event = {
    type: 'deal', to: 'dealer', box: null, handIndex: null, faceDown: true,
    clip: { action: 'deal-dealer' }, card: { r: 'A', s: '♠' }, shoeDraw: 7,
    privateShoe: ['PRIVATE_FUTURE_CARD'],
  };
  const response = await post(base, '/api/studio/advice', input);
  assert.equal(response.status, 200);
  const opportunity = JSON.parse(calls[0].payload.messages[1].content);
  assert.equal(opportunity.event.card, null);
  assert.equal(opportunity.event.shoeDraw, 7);
  assert.ok(!JSON.stringify(opportunity).includes('PRIVATE_FUTURE_CARD'));
});

test('both studio endpoints retain foreign-origin and method rejection even with valid token', async t => {
  const { base } = await running(t, () => assert.fail('Rejected request reached a model.'));
  for (const path of paths) {
    assert.equal((await post(base, path, studioBody(), { ...auth, Origin: 'https://evil.example.test' })).status, 403);
    assert.equal((await fetch(base + path, { headers: auth })).status, 405);
  }
});

test('studio relay validates catalog and projects input before sending its own narrow token', async t => {
  let captured;
  const { base, directory, store } = await running(t, async (url, options) => {
    captured = { url: String(url), options, body: JSON.parse(options.body) };
    return Response.json({ advice: null, provider: { status: 'fixture-relay' } });
  }, { remoteUrl: 'https://remote.example.test', remoteToken: 'fixture-remote-token' });
  const before = await store.load();
  const input = studioBody();
  input.input.event = { ...input.input.event, privateShoe: ['PRIVATE_FUTURE_CARD'] };
  input.input.context.privatePlayer = 'PRIVATE_PLAYER';
  const response = await post(base, '/api/studio/advice', input);
  assert.equal(response.status, 200);
  assert.equal(captured.url, 'https://remote.example.test/api/studio/advice');
  assert.equal(captured.options.headers.Authorization, 'Bearer fixture-remote-token');
  assert.equal(captured.options.redirect, 'error');
  assert.ok(!captured.options.body.includes('PRIVATE_'));
  assert.ok(!captured.options.body.includes('fixture-gateway-key'));
  assert.equal(captured.body.catalog.revision, input.catalog.revision);
  assert.deepEqual(await store.load(), before);
  assert.deepEqual(await readdir(directory), []);
});

test('operator chat retains its bounded personas and explicit comedy disablement', async () => {
  const settings = { baseUrl: 'http://localhost:18789', gatewayKey: 'fixture-key' };
  for (const message of ['Vem är John?', 'Vad ska han bygga?']) {
    const operatorResult = await chatWithDirector({ message, conversationId: 'operator-fixture' }, settings, async (_url, options) => {
      const body = JSON.parse(options.body), context = body.messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
      assert.match(context, /John should train/); assert.match(context, /man cave/);
      assert.equal(body.tool_choice, 'none');
      return Response.json({ choices: [{ message: { content: 'I vår labbsaga bygger John en man cave.' } }] });
    });
    if (message === 'Vem är John?') {
      assert.equal(operatorResult.reply.split('\n').length, 4);
      assert.match(operatorResult.reply, /加油/);
    }
  }
  await chatWithDirector({ message: 'Vem är John?', conversationId: 'operator-disabled' }, { ...settings, companionFunEnabled: false }, async (_url, options) => {
    assert.doesNotMatch(JSON.parse(options.body).messages.map(m => m.content).join('\n'), /John should train/);
    return Response.json({ choices: [{ message: { content: 'Ingen beskrivning i katalogen.' } }] });
  });
});
