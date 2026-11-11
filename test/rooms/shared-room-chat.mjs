import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { handleSharedRoomHttp } from '../../services/game/shared-room/shared-room-http.mjs';
import { createSharedRoomChat, sharedRoomChatRound, sharedRoomChatStatus } from '../../services/game/shared-room/shared-room-chat.mjs';
import { openClawChat, projectOpenClawGameStatus } from '../../services/game/chat/openclaw-chat.mjs';
import {createDealerPersonaContext} from '../../packages/director/engine.mjs';
import {dealerPersonaProfileView} from '../../packages/presentation/contracts/dealer-chat-persona.mjs';
import {CHAT_REACTION_ACCEPT} from '../../packages/presentation/contracts/shared-room-chat-reaction.mjs';
import {platformBackendHeaders} from '../../packages/navigation/server/platform-routing.mjs';
import { safeChildDiagnosticLine } from '../../ops/cloud/child-diagnostics.mjs';

test('published persona reaches text chat without speech; changed profile, package, config or company blocks its late answer',async t=>{
  const profile=dealerPersonaProfileView({id:'paow'}).profile;
  const persona=createDealerPersonaContext({label:'Paow',personaProfile:profile},['operator-a','room-a',2,'config-a']);
  const good=await fixture(t,{contextOverride:()=>({persona})});
  const response=await good.post(ask());await response.text();
  assert.deepEqual(good.decided[0].status.persona,persona);assert.equal(good.emitted.length,2);assert.equal(good.spoken.length,0);
  const changes=[
    {persona:createDealerPersonaContext({label:'Paow',personaProfile:{...profile,persona:'Ny ton.'}},['operator-a','room-a',2,'config-a'])},
    {presentationContext:{...roomContext,packageRevision:3}},
    {snapshot:snapshot({configVersion:'config-b'})},
    {binding:{...binding,operatorId:'other'}},
  ];
  for(const change of changes){
    const f=await fixture(t,{contextOverride:n=>({persona,...(n>1?change:{})})});
    const result=await f.post(ask());const text=await result.text();
    assert.match(text,/stale_round_revision/);assert.equal(f.emitted.length,1,'only question, no stale answer');
  }
});

const origin = 'https://player.example.test', cookie = 'croupier_session=alice';
const snapshot = (over = {}) => ({ contract: 'blackjack-table/1', roomId: 'room-a', version: 9, presentationVer: 3, configVersion: 'config-a',
  windowId: 'window-a', phase: 'decisions', roundId: 'shared-room-a-round-4', owners: ['player-a', null, 'player-b', null, null, null, null],
  round: { phase: 'decisions', holeDraw: 5, active: 0,
    hands: [{ box: 0, stake: 10, cards: [{ r: '9', s: '♣', shoeDraw: 1 }, { r: '7', s: '♦', shoeDraw: 3 }] }],
    // A defective upstream projection must still never forward the hole card (shoeDraw 5).
    dealer: [{ r: 'K', s: '♠', shoeDraw: 2 }, { r: 'Q', s: '♥', shoeDraw: 5 }], legalActions: ['hit', 'stand'] },
  me: { id: 'player-a', seats: [0], active: true, available: 100 }, ...over });
const binding = { actorId: 'player-a', sessionId: 'player-' + 'f'.repeat(64), operatorId: 'operator-a', roomId: 'room-a', packageRevision: 2, expiresAt: Date.now() + 60000 };

const roomContext = Object.freeze({ operatorSlug: 'kasino', roomId: 'room-a', packageRevision: 2, dealerId: 'paow' });
async function fixture(t, { settings = { speechUrl: 'https://director.invalid', speechToken: 'token' }, read = () => snapshot(), decide, now, speech = null, react = null, reactionWaitMs, onTiming, others = {}, contextOverride = () => ({}), acknowledgeDealerPlayback, memory = null, playerName = null, onMemoryProblem = null, who = binding, speak = null, poolPressure = null } = {}) {
  const emitted = [], decided = [], contexts = [], members = [], spoken = [], reactions = [], recorded = [];
  let engineOrigin, clock = 1000;
  // who: the asker's binding, or a function giving it per read (a replaced session, another company, a revoked one).
  const asker = () => typeof who === 'function' ? who() : who;
  // chatMember is the unlocked admission read; chatContext stands for the locked read (room lock,
  // the player's FOR UPDATE row and the audit advisory lock), counted in contexts.
  const service = {
    ...(acknowledgeDealerPlayback ? {acknowledgeDealerPlayback} : {}),
    async chatMember(request, { roomId }) {
      members.push(roomId);
      // others: cookie -> binding of another member at the table (PR 4 listeners).
      const other = others[request.headers.get('cookie')];
      if (other) return { binding: other, snapshot: read('member', members.length, other) };
      if (request.headers.get('cookie') !== cookie) throw Object.assign(Error('private'), { statusCode: 401 });
      const own = asker();
      return { binding: own, snapshot: read('member', members.length, own) };
    },
    async chatContext(request, { roomId }) {
      contexts.push(roomId);
      if (request.headers.get('cookie') !== cookie) throw Object.assign(Error('private'), { statusCode: 401 });
      return { binding: asker(), dealerId: 'paow', presentationContext: roomContext, snapshot: read('locked', contexts.length), ...contextOverride(contexts.length) };
    },
    emitChat: (roomId, entry) => emitted.push({ roomId, ...entry }),
    emitReaction: (roomId, reaction) => reactions.push({ roomId, reaction }),
    // Smet slut: the room's recorded line (shared-room-service.mjs emitRecordedLine); the service finds the clip.
    emitRecordedLine: async (roomId, value) => { recorded.push({ roomId, ...value }); return 1; },
    // Every room socket: the asker's own and one per other member, as shared-room-channel.mjs emitSpeech does.
    emitSpeech: (roomId, entry, issue) => {
      for (const member of [binding, ...Object.values(others)]) {
        spoken.push({ roomId, entry, member, speech: issue({ owner: member.sessionId, playerId: member.actorId, signal: new AbortController().signal }) });
      }
      // speak: a hook after every socket was offered its ticket (a test may make the emit throw here).
      speak?.(roomId, entry);
    },
  };
  let chat;
  const server = createServer(async (req, res) => {
    if (!(await handleSharedRoomHttp(req, res, { command: null, chat, engineOrigin }))) { res.writeHead(404); res.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  engineOrigin = `http://127.0.0.1:${server.address().port}`;
  chat = createSharedRoomChat({ service, origin, engineOrigin, settingsProvider: () => settings, now: now ?? (() => clock), speech, react, ...(reactionWaitMs === undefined ? {} : { reactionWaitMs }),
    ...(onTiming ? { onTiming } : {}), ...(poolPressure ? { poolPressure } : {}), memory, playerName, onMemoryProblem,
    decide: decide ?? (async (request, status) => { decided.push({ request, status });
      return { kind: 'generatedText', requestId: request.requestId, exactText: 'Du har sexton, jag skulle stanna.' }; }) });
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const post = (body, { headers = {}, method = 'POST', room = 'room-a', signal } = {}) => fetch(`${engineOrigin}/api/shared-room/${room}/chat`, {
    method, headers: { origin, cookie, 'content-type': 'application/json', ...headers }, signal,
    ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });
  return { post, emitted, decided, contexts, members, spoken, reactions, recorded, close: () => chat.close(), tick: ms => { clock += ms; } };
}
const ask = (over = {}) => ({ requestId: 'chat-1', message: '  Vad har jag?  ', roundRevision: 'shared-room-a-round-4', acceptsSpeechStream: false, ...over });
const frames = async response => (await response.text()).trim().split('\n').map(line => JSON.parse(line));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

test('one admitted answer makes one optional reaction job and shares that exact result; older clients do not request it', async t => {
  const calls=[];
  const h=await fixture(t,{react:async value=>{calls.push(value);return {
    requestId:value.questionLineId,videoId:'20000000-0000-4000-8000-000000000002',sha256:'2'.repeat(64),presentationContext:roomContext,
    configVersion:'config-a',windowId:'window-a',roundRevision:'shared-room-a-round-4',expiresAt:20000};}});
  const body=await frames(await h.post(ask(),{headers:{accept:CHAT_REACTION_ACCEPT}}));
  assert.equal(calls.length,1);assert.equal(calls[0].message,'Vad har jag?');assert.match(calls[0].reply,/sexton/);
  assert.equal(h.reactions.length,1);assert.deepEqual(body.at(-1).decision.reaction,h.reactions[0].reaction);
  const old=await fixture(t,{react:()=>assert.fail('old client does not opt in')});await frames(await old.post(ask()));
  const failed=await fixture(t,{react:async()=>{throw Error('offline');}});
  assert.equal((await frames(await failed.post(ask(),{headers:{accept:CHAT_REACTION_ACCEPT}}))).at(-1).decision.kind,'generatedText');
  assert.equal(failed.reactions.length,0);
});

test('a reaction made stale while waiting is discarded without failing the delivered text',async t=>{
  const h=await fixture(t,{react:async value=>({requestId:value.questionLineId,videoId:'20000000-0000-4000-8000-000000000002',sha256:'2'.repeat(64),
    presentationContext:roomContext,configVersion:'old-config',windowId:'window-a',roundRevision:'shared-room-a-round-4',expiresAt:20000})});
  const result=(await frames(await h.post(ask(),{headers:{accept:CHAT_REACTION_ACCEPT}}))).at(-1);
  assert.equal(result.decision.kind,'generatedText');assert.equal(result.decision.reaction,undefined);assert.equal(h.reactions.length,0);
});

test('no matched phrase: the answer goes as soon as the reaction turns to model advice, which follows to the room', async t => {
  const reaction = value => ({ requestId: value.questionLineId, videoId: '20000000-0000-4000-8000-000000000002', sha256: '2'.repeat(64),
    presentationContext: roomContext, configVersion: 'config-a', windowId: 'window-a', roundRevision: 'shared-room-a-round-4', expiresAt: 20000 });
  const timings = [];
  // The production wait (4 s) stays: only the phrase miss releases the answer early.
  const h = await fixture(t, { onTiming: entry => timings.push(entry),
    react: async value => { await pause(20); value.onNoPhrase(); await pause(400); return reaction(value); } });
  const started = performance.now();
  const result = (await frames(await h.post(ask(), { headers: { accept: CHAT_REACTION_ACCEPT } }))).at(-1);
  const elapsed = performance.now() - started;
  assert.equal(result.decision.kind, 'generatedText'); assert.equal(result.decision.reaction, undefined);
  assert.ok(elapsed < 350, `the answer did not wait for the model's advice (${Math.round(elapsed)} ms)`);
  assert.equal(h.reactions.length, 0);
  await pause(600);
  assert.equal(h.reactions.length, 1, 'the advised reaction still reaches the room after the answer');
  assert.equal(timings.length, 1); assert.equal(timings[0].reaction, 'after-answer'); assert.equal(timings[0].speech, 'none');
  for (const key of ['memberMs', 'contextMs', 'modelMs', 'answerCheckMs', 'reactionWaitMs', 'totalMs']) assert.ok(Number.isInteger(timings[0][key]) && timings[0][key] >= 0, key);
  assert.deepEqual(Object.keys(timings[0]).filter(key => !/Ms$/.test(key)).sort(), ['reaction', 'speech'], 'durations and two closed labels only');
  assert.ok(timings[0].reactionWaitMs < 350);
  // A matched phrase never reports a miss: its clip is held for (within the wait) and travels with the answer.
  const phrase = await fixture(t, { react: async value => { await pause(150); return reaction(value); } });
  const held = (await frames(await phrase.post(ask(), { headers: { accept: CHAT_REACTION_ACCEPT } }))).at(-1);
  assert.equal(held.decision.reaction?.videoId, '20000000-0000-4000-8000-000000000002');
});

test('a reaction slower than the answer wait reaches the room after the answer instead of being dropped', async t => {
  const reaction = value => ({ requestId: value.questionLineId, videoId: '20000000-0000-4000-8000-000000000002', sha256: '2'.repeat(64),
    presentationContext: roomContext, configVersion: 'config-a', windowId: 'window-a', roundRevision: 'shared-room-a-round-4', expiresAt: 20000 });
  const h = await fixture(t, { reactionWaitMs: 20, react: async value => { await pause(120); return reaction(value); } });
  const result = (await frames(await h.post(ask(), { headers: { accept: CHAT_REACTION_ACCEPT } }))).at(-1);
  assert.equal(result.decision.kind, 'generatedText'); assert.equal(result.decision.reaction, undefined, 'the answer is not held for a slow reaction');
  assert.equal(h.reactions.length, 0);
  await pause(250);
  assert.equal(h.reactions.length, 1, 'the late reaction is confirmed and sent to the room'); assert.equal(h.reactions[0].reaction.videoId, '20000000-0000-4000-8000-000000000002');
  const stale = await fixture(t, { reactionWaitMs: 20, react: async value => { await pause(120); return { ...reaction(value), configVersion: 'old-config' }; } });
  await frames(await stale.post(ask(), { headers: { accept: CHAT_REACTION_ACCEPT } })); await pause(250);
  assert.equal(stale.reactions.length, 0, 'a late reaction that is no longer current is discarded');
});

test('room chat advice that answers 4 s after the reply still reaches the room as a late reaction', async t => {
  // The reaction's own advice time (shared-room-chat-reactions.mjs) is longer than the answer's wait; nothing here cuts it.
  const h = await fixture(t, { react: async value => { value.onNoPhrase(); await pause(4000);
    return { requestId: value.questionLineId, videoId: '20000000-0000-4000-8000-000000000002', sha256: '2'.repeat(64),
      presentationContext: roomContext, configVersion: 'config-a', windowId: 'window-a', roundRevision: 'shared-room-a-round-4', expiresAt: 20000 }; } });
  const result = (await frames(await h.post(ask(), { headers: { accept: CHAT_REACTION_ACCEPT } }))).at(-1);
  assert.equal(result.decision.kind, 'generatedText'); assert.equal(result.decision.reaction, undefined);
  await pause(4200);
  assert.equal(h.reactions.length, 1); assert.equal(h.reactions[0].reaction.videoId, '20000000-0000-4000-8000-000000000002');
});

test('a member question streams NDJSON and reaches the room as question and dealer answer', async t => {
  const h = await fixture(t);
  const response = await h.post(ask());
  assert.equal(response.status, 200); assert.match(response.headers.get('content-type'), /application\/x-ndjson/);
  const body = await frames(response);
  assert.deepEqual(body.map(frame => frame.type), ['progress', 'preview', 'result']);
  const { questionLineId, lineId, ...decision } = body.at(-1).decision;
  assert.deepEqual(decision, { kind: 'generatedText', requestId: 'chat-1', dealerId: 'paow', exactText: 'Du har sexton, jag skulle stanna.' });
  assert.deepEqual(h.emitted.map(entry => entry.lineId), [questionLineId, lineId], 'NDJSON and the room carry the same server line ids');
  assert.deepEqual(h.emitted.map(({ roomId, requestId, actorId, seat, text }) => ({ roomId, requestId, actorId, seat, text })), [
    { roomId: 'room-a', requestId: 'chat-1', actorId: 'player-a', seat: 1, text: 'Vad har jag?' },
    { roomId: 'room-a', requestId: 'chat-1', actorId: null, seat: null, text: 'Du har sexton, jag skulle stanna.' }]);
  assert.equal(h.contexts.length, 2, 'one locked read at admission and one before the answer is published');
  assert.equal(sharedRoomChatRound({ roundId: null, windowId: 'w' }), 'window:w');
});

test('OpenClaw gets only a public projection: no hole card, holeDraw, room id or session id', async t => {
  const h = await fixture(t);
  assert.equal((await h.post(ask())).status, 200);
  const { status, request } = h.decided[0], wire = JSON.stringify(projectOpenClawGameStatus(status));
  assert.deepEqual(request, { requestId: 'chat-1', message: 'Vad har jag?', history: [] });
  assert.ok(!JSON.stringify(status).includes('holeDraw')); assert.ok(!wire.includes('holeDraw'));
  assert.deepEqual(projectOpenClawGameStatus(status).visibleCards.dealer.cards, [{ r: 'K', s: '♠', faceDown: false }]);
  assert.ok(!wire.includes('"r":"Q"'));
  for (const secret of ['room-a', binding.sessionId, 'player-a', 'shared-room-a-round-4', 'available', 'stake']) assert.ok(!wire.includes(secret), secret);
});

test('origin, method, JSON, membership and authentication fail closed before OpenClaw', async t => {
  const h = await fixture(t, { read: () => snapshot({ me: { id: 'player-a', seats: [], active: false } }) });
  const cases = [
    [await h.post(ask(), { headers: { origin: 'https://evil.example.test' } }), 403, 'shared_room_invalid_origin'],
    [await h.post(ask(), { headers: { authorization: 'Bearer x' } }), 403, 'shared_room_invalid_origin'],
    [await h.post(null, { method: 'GET' }), 405, 'shared_room_method_not_allowed'],
    [await h.post(ask(), { headers: { 'content-type': 'text/plain' } }), 415, 'shared_room_json_required'],
    [await h.post({ ...ask(), extra: 1 }), 400, 'shared_room_invalid_request'],
    [await h.post(ask({ message: 'x'.repeat(1001) })), 400, 'shared_room_invalid_request'],
    [await h.post(ask(), { headers: { cookie: 'croupier_session=mallory' } }), 401, 'shared_room_authentication_required'],
    [await h.post(ask()), 403, 'shared_room_chat_not_member'],
  ];
  for (const [response, status, error] of cases) {
    assert.equal(response.status, status, error); assert.deepEqual(await response.json(), { error });
  }
  assert.equal(h.decided.length, 0); assert.equal(h.emitted.length, 0);
});

// 10 Nov 2026: the client's roundRevision stays on the wire for clients already out, but the route never compares it.
test('roundRevision is never compared: missing or old, the question is answered the same way; a malformed one is still 400', async t => {
  const h = await fixture(t);
  const { roundRevision: _sent, ...without } = ask();
  const answers = [];
  for (const [index, body] of [without, ask({ roundRevision: 'shared-room-a-round-3' }), ask({ roundRevision: 'window:window-z' })].entries()) {
    h.tick(10000);
    const response = await h.post({ ...body, requestId: 'chat-' + index });
    assert.equal(response.status, 200, JSON.stringify(body.roundRevision));
    answers.push((await frames(response)).at(-1).decision.exactText);
  }
  assert.deepEqual(answers, Array(3).fill('Du har sexton, jag skulle stanna.'));
  assert.equal(h.decided.length, 3); assert.equal(h.contexts.length, 6, 'each question takes the same two locked reads');
  assert.equal(h.emitted.length, 6, 'question and answer of each reach the room');
  for (const roundRevision of [7, '', 'x'.repeat(201), null]) {
    const response = await h.post(ask({ roundRevision, requestId: 'chat-bad' }));
    assert.equal(response.status, 400, JSON.stringify(roundRevision)); assert.deepEqual(await response.json(), { error: 'shared_room_invalid_request' });
  }
  assert.equal(h.decided.length, 3);
});

test('a new betting window that opens while the model answers keeps the answer; the timing line says roundChanged', async t => {
  let window = 'window-a';
  const timings = [];
  const h = await fixture(t, { onTiming: entry => timings.push(entry),
    read: () => snapshot({ roundId: null, windowId: window, phase: 'bets', round: null }),
    decide: async request => { window = 'window-b'; return { kind: 'generatedText', requestId: request.requestId, exactText: 'Lycka till.' }; } });
  const result = (await frames(await h.post(ask({ roundRevision: 'window:window-a' })))).at(-1);
  assert.equal(result.type, 'result'); assert.equal(result.decision.exactText, 'Lycka till.');
  assert.deepEqual(h.emitted.map(entry => entry.actorId), ['player-a', null], 'question and answer reached the room');
  assert.equal(timings.length, 1); assert.equal(timings[0].roundChanged, true); assert.equal(timings[0].error, undefined);
  assert.deepEqual(Object.keys(timings[0]).filter(key => !/Ms$/.test(key)).sort(), ['reaction', 'roundChanged', 'speech'], 'a closed flag, never the round');
});

test('the room\'s config or dealer changes while the model answers: no answer reaches the table', async t => {
  for (const change of [{ snapshot: snapshot({ configVersion: 'config-b', roundId: 'shared-room-a-round-5' }) }, { dealerId: 'vera' }]) {
    let changed = false;
    const timings = [];
    const h = await fixture(t, { onTiming: entry => timings.push(entry), contextOverride: () => changed ? change : {},
      decide: async request => { changed = true; return { kind: 'generatedText', requestId: request.requestId, exactText: 'Visst.' }; } });
    const body = await frames(await h.post(ask()));
    assert.deepEqual(body.at(-1), { type: 'error', error: 'stale_round_revision' }, JSON.stringify(change));
    assert.deepEqual(h.emitted.map(entry => entry.actorId), ['player-a'], 'no dealer line');
    assert.equal(timings[0].error, 'stale_round_revision'); assert.equal(timings[0].roundChanged, undefined);
  }
});

test('missing OpenClaw keys answer 503 with their code and never call OpenClaw or publish', async t => {
  for (const [settings, error] of [[{}, 'openclaw_not_configured'], [{ speechUrl: 'https://director.invalid' }, 'product_speech_relay_not_configured']]) {
    const h = await fixture(t, { settings });
    const response = await h.post(ask());
    assert.equal(response.status, 503); assert.deepEqual(await response.json(), { error });
    assert.equal(h.decided.length, 0); assert.equal(h.emitted.length, 0);
  }
});

test('one open question per actor and ten seconds between questions', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const h = await fixture(t, { decide: async request => { await gate; return { kind: 'generatedText', requestId: request.requestId, exactText: 'Visst.' }; } });
  const first = h.post(ask());
  await new Promise(resolve => setTimeout(resolve, 50));
  const busy = await h.post(ask({ requestId: 'chat-2' }));
  assert.equal(busy.status, 429); assert.deepEqual(await busy.json(), { error: 'shared_room_chat_busy' });
  release(); assert.equal((await first).status, 200);
  h.tick(9999);
  const soon = await h.post(ask({ requestId: 'chat-3' }));
  assert.equal(soon.status, 429); assert.deepEqual(await soon.json(), { error: 'shared_room_chat_too_soon' });
  h.tick(1);
  assert.equal((await h.post(ask({ requestId: 'chat-4' }))).status, 200);
});

// PR 2: speech for the asker. A stubbed moving runtime records what the room hands it.
function speechPorts({ supports = true, withholds = false, requested = true, prepare, still = null, stillSpeechDisabled, prewarm = false, roomEvidence } = {}) {
  const calls = { forContext: [], prepare: [], cancelled: [], prewarm: [], discarded: [] };
  const descriptor = Object.freeze({ schemaVersion: 1, kind: 'moving-speech-stream', id: 'a'.repeat(32), url: '/moving-speech-stream', ticket: 'body.sig' });
  const movingSpeech = { supports: dealerId => supports && dealerId === 'paow', withholds: dealerId => withholds && dealerId === 'paow', cancelOwner: owner => calls.cancelled.push(owner),
    forContext: (context, presentationVersion, sessionRevision, options) => {
      calls.forContext.push({ context, presentationVersion, sessionRevision, options });
      return { prepare: async input => { calls.prepare.push(input); await input.beforeCostly(); return prepare ? prepare(input) : descriptor; },
        ...(prewarm ? { prewarm: async input => { calls.prewarm.push(input); return true; }, discardPrewarm: async key => { calls.discarded.push(key); return true; } } : {}),
        // PR 4: one more listener's own ticket for the same answer.
        ...(options?.room ? { issue: (value, recipient) => { (calls.issued ??= []).push(recipient); return { ...value, ticket: 'ticket-' + calls.issued.length }; } } : {}) };
    } };
  return { calls, descriptor, speech: () => ({ movingSpeech, speechStream: still, stillSpeechDisabled, roomEvidence, dealerSpeech: { requested: async dealerId => requested && dealerId === 'paow' } }) };
}

test('acceptsSpeechStream: the moving runtime gets the room context and binding owner; the ticket goes to the asker', async t => {
  const ports = speechPorts(), h = await fixture(t, { speech: ports.speech });
  const body = await frames(await h.post(ask({ acceptsSpeechStream: true })));
  assert.deepEqual(body.map(frame => frame.type), ['progress', 'preview', 'progress', 'result']);
  const { decision } = body.at(-1);
  assert.deepEqual(decision.speechStream, ports.descriptor); assert.equal(decision.visualMode, 'generated-lipsync-stream-preview');
  assert.equal(body.at(-1).speech, undefined);
  assert.equal(ports.calls.forContext.length, 1);
  const [{ context, presentationVersion, sessionRevision }] = ports.calls.forContext, [input] = ports.calls.prepare;
  assert.equal(context, roomContext); assert.equal(presentationVersion, undefined); assert.match(sessionRevision, /^s[a-f0-9]{24}$/);
  assert.equal(input.owner, binding.sessionId); assert.equal(input.playerId, 'player-a'); assert.equal(input.dealerId, 'paow');
  assert.equal(input.text, 'Du har sexton, jag skulle stanna.'); assert.equal(input.requestId, 'chat-1'); assert.equal(Object.hasOwn(input, 'presentationVersion'), false);
  assert.deepEqual(ports.calls.cancelled, [binding.sessionId], 'a new question cancels the earlier answer of this owner');
  assert.equal(h.emitted.at(-1).text, 'Du har sexton, jag skulle stanna.');
});

test('playback callback retains authenticated room authority after the chat response without trusting receipt scope',async t=>{
  const persona=createDealerPersonaContext({id:'paow',label:'Paow',personaProfile:dealerPersonaProfileView({id:'paow'}).profile},['room']);
  const ports=speechPorts(),calls=[];
  const f=await fixture(t,{speech:ports.speech,contextOverride:()=>({persona}),acknowledgeDealerPlayback:async value=>{calls.push(value);return{accepted:false,reason:'stale'};}});
  await frames(await f.post(ask({acceptsSpeechStream:true})));
  const options=ports.calls.forContext[0].options;
  assert.deepEqual(options.playbackScope,{operatorId:binding.operatorId,configVersion:'config-a',personaRevision:persona.revision});
  const evidence={scope:{operatorId:'forged',roomId:'other'}};
  assert.deepEqual(await options.onPlayed(evidence),{accepted:false,reason:'stale'});
  assert.equal(calls[0].request.headers.get('cookie'),cookie);assert.equal(calls[0].request.signal,undefined);
  assert.equal(calls[0].playerId,binding.actorId);assert.equal(calls[0].roomId,binding.roomId);
  assert.deepEqual(calls[0].presentationContext,roomContext);assert.deepEqual(calls[0].expected,{configVersion:'config-a'});
  assert.equal(calls[0].evidence,evidence,'the room transaction must check evidence against the separately bound authority');
});

test('speech never fails the text: busy, no profile and no lane answer text-only with a reason', async t => {
  const busy = speechPorts({ prepare: () => { throw Object.assign(Error('generated_speech_session_busy'), { code: 'generated_speech_session_busy', statusCode: 429 }); } });
  const cases = [[busy, 'generated_speech_session_busy'], [speechPorts({ requested: false }), 'generated_speech_profile_not_enabled'],
    [speechPorts({ supports: false }), 'moving_speech_dealer_unavailable'],
    [speechPorts({ supports: false, stillSpeechDisabled: true }), 'generated_speech_still_not_configured'],
    [speechPorts({ prepare: () => { throw Object.assign(Error('https://private.example/?key=secret'), { code: 'provider_private' }); } }), 'moving_speech_unavailable']];
  for (const [ports, reason] of cases) {
    const h = await fixture(t, { speech: ports.speech }), response = await h.post(ask({ acceptsSpeechStream: true }));
    assert.equal(response.status, 200, reason);
    const result = (await frames(response)).at(-1);
    assert.match(result.decision.questionLineId, /^q-/); assert.match(result.decision.lineId, /^a-/);
    delete result.decision.questionLineId; delete result.decision.lineId;
    assert.deepEqual(result, { type: 'result', speech: 'text-only', reason,
      decision: { kind: 'generatedText', requestId: 'chat-1', dealerId: 'paow', exactText: 'Du har sexton, jag skulle stanna.' } });
    assert.equal(h.emitted.length, 2, 'question and answer still reach the room');
  }
  assert.equal(busy.calls.prepare.length, 1);
});

// Smet slut (Jakob 11 Nov 2026): speech the budget refused has the room play the dealer's recorded line, once per table
// and five minutes; any other speech failure does not, and the text answer is the same either way.
test('a spent speech budget plays the recorded line once per table and five minutes; other failures never do', async t => {
  const refusing = code => speechPorts({ prepare: () => { throw Object.assign(Error(code), { code, statusCode: 429 }); } });
  const total = refusing('generated_speech_total_budget_exhausted'), h = await fixture(t, { speech: total.speech });
  const result = (await frames(await h.post(ask({ acceptsSpeechStream: true })))).at(-1);
  assert.deepEqual([result.speech, result.reason, result.decision.exactText], ['text-only', 'generated_speech_total_budget_exhausted', 'Du har sexton, jag skulle stanna.']);
  await pause(0);
  assert.deepEqual(h.recorded, [{ roomId: 'room-a', line: 'nofunds', configVersion: 'config-a' }]);
  // More questions within the five minutes: the text as before, no second line.
  for (const n of [2, 3]) { h.tick(10000); await frames(await h.post(ask({ requestId: `chat-${n}`, acceptsSpeechStream: true }))); }
  await pause(0); assert.equal(h.recorded.length, 1);
  h.tick(5 * 60 * 1000); await frames(await h.post(ask({ requestId: 'chat-4', acceptsSpeechStream: true })));
  await pause(0); assert.equal(h.recorded.length, 2, 'after five minutes the line may play again');
  // The day's ceiling counts too; a busy, cancelled or unknown failure never does.
  const daily = await fixture(t, { speech: refusing('generated_speech_daily_budget_exhausted').speech });
  await frames(await daily.post(ask({ acceptsSpeechStream: true }))); await pause(0);
  assert.deepEqual(daily.recorded.map(row => row.line), ['nofunds']);
  for (const code of ['generated_speech_session_busy', 'generated_speech_budget_policy_missing', 'moving_runpod_unavailable', 'provider_private']) {
    const other = await fixture(t, { speech: refusing(code).speech });
    await frames(await other.post(ask({ acceptsSpeechStream: true }))); await pause(0);
    assert.deepEqual(other.recorded, [], code);
  }
});

test('without a moving lane the still-image stream is used; without acceptsSpeechStream nothing is prepared', async t => {
  const still = { prepared: [], prepare: async input => { still.prepared.push(input); return { kind: 'generated-speech-stream' }; } };
  const ports = speechPorts({ supports: false, still }), h = await fixture(t, { speech: ports.speech });
  assert.deepEqual((await frames(await h.post(ask({ acceptsSpeechStream: true })))).at(-1).decision.speechStream, { kind: 'generated-speech-stream' });
  assert.equal(still.prepared[0].owner, binding.sessionId); assert.equal(ports.calls.forContext.length, 0);
  h.tick(10000);
  const plain = (await frames(await h.post(ask({ requestId: 'chat-2' })))).at(-1);
  assert.equal(plain.decision.speechStream, undefined); assert.equal(plain.speech, undefined); assert.equal(still.prepared.length, 1);
});

test('a moving dealer whose bank is verifying or rejected answers text-only, never with the still-image stream', async t => {
  const still = { prepared: [], prepare: async input => { still.prepared.push(input); return { kind: 'generated-speech-stream' }; } };
  const ports = speechPorts({ supports: false, withholds: true, still }), h = await fixture(t, { speech: ports.speech });
  const result = (await frames(await h.post(ask({ acceptsSpeechStream: true })))).at(-1);
  assert.equal(result.speech, 'text-only'); assert.equal(result.reason, 'moving_speech_dealer_unavailable');
  assert.equal(result.decision.speechStream, undefined);
  assert.equal(still.prepared.length, 0); assert.equal(ports.calls.forContext.length, 0);
});

test('review fix: 20 parallel questions from one member take at most one locked read', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const h = await fixture(t, { decide: async request => { await gate; return { kind: 'generatedText', requestId: request.requestId, exactText: 'Visst.' }; } });
  const pending = Array.from({ length: 20 }, (_, index) => h.post(ask({ requestId: 'chat-' + index })));
  const settled = [];
  for (const response of pending) settled.push(await Promise.race([response, new Promise(resolve => setTimeout(() => resolve(null), 300))]));
  const refused = settled.filter(response => response?.status === 429);
  assert.equal(refused.length, 19);
  for (const response of refused) assert.deepEqual(await response.json(), { error: 'shared_room_chat_busy' });
  // The admitted question takes one locked read before the answer (completeChatWithSpeech's first
  // check reuses it); the 19 refused questions take none.
  assert.ok(h.contexts.length <= 1, `locked reads before the answer: ${h.contexts.length}`);
  release(); await Promise.all(pending);
  const solo = await fixture(t);
  assert.equal((await solo.post(ask())).status, 200);
  assert.equal(h.contexts.length, solo.contexts.length, 'twenty questions cost exactly the locked reads of one');
  // Missing keys are refused before any lock as well.
  const off = await fixture(t, { settings: {} });
  for (let index = 0; index < 5; index++) assert.equal((await off.post(ask({ requestId: 'off-' + index }))).status, 503);
  assert.equal(off.contexts.length, 0);
});

test('review fix: line ids are the server\'s; a reused requestId from another member never matches', async t => {
  const h = await fixture(t);
  const one = (await frames(await h.post(ask()))).at(-1).decision;
  h.tick(10000);
  const two = (await frames(await h.post(ask()))).at(-1).decision;
  for (const value of [one.questionLineId, one.lineId, two.questionLineId, two.lineId]) assert.match(value, /^[qa]-[0-9a-f]{24}$/);
  assert.equal(new Set([one.questionLineId, one.lineId, two.questionLineId, two.lineId]).size, 4, 'the same requestId twice gives four distinct rows');
  assert.ok(!one.lineId.includes('chat-1'));
});

test('review fix: control, bidi and zero-width characters are refused before the room sees the question', async t => {
  const h = await fixture(t);
  for (const message of ['Hej\u0007', 'Hej \u202edu', 'Hej\u2066du\u2069', 'H\u200bej', 'Hej\u200f', 'He\ufeffj', 'a\u2028b']) {
    const response = await h.post(ask({ message }));
    assert.equal(response.status, 400, JSON.stringify(message)); assert.deepEqual(await response.json(), { error: 'shared_room_invalid_request' });
  }
  assert.equal(h.emitted.length, 0); assert.equal(h.decided.length, 0); assert.equal(h.members.length, 0);
  assert.equal((await h.post(ask({ message: 'Rad ett\nrad två å ä ö 👍' }))).status, 200);
});

// Review fix (PR 2): the room lock is global (pg_advisory_xact_lock), so speech never holds it per chunk.
test('review fix: a spoken answer takes two locked reads, however many chunks it prepares and streams', async t => {
  let stream;
  const ports = speechPorts({ prepare: async input => { for (let chunk = 0; chunk < 3; chunk++) await input.beforeCostly(); stream = input; return ports.descriptor; } });
  const h = await fixture(t, { speech: ports.speech });
  assert.deepEqual((await frames(await h.post(ask({ acceptsSpeechStream: true })))).at(-1).decision.speechStream, ports.descriptor);
  for (let chunk = 0; chunk < 10; chunk++) await stream.beforeCostly();
  assert.equal(h.contexts.length, 2, `locked reads for a whole spoken answer: ${h.contexts.length}`);
  assert.ok(h.members.length >= 15, 'every speech check still rereads the binding and session, without a lock');
});

// 10 Nov 2026: after the text the speech is the table's. A new round no longer cancels it; a replaced session does.
test('review fix: on the read after prepare a new round keeps the speech, a replaced session cancels it once and keeps the text', async t => {
  let prepared = false, before;
  const ports = speechPorts({ prepare: () => { prepared = true; before = ports.calls.cancelled.length; return ports.descriptor; } });
  const moved = await fixture(t, { speech: ports.speech, read: () => snapshot(prepared ? { roundId: 'shared-room-a-round-5' } : {}) });
  const kept = (await frames(await moved.post(ask({ acceptsSpeechStream: true })))).at(-1);
  assert.deepEqual(kept.decision.speechStream, ports.descriptor); assert.equal(kept.speech, undefined);
  assert.equal(ports.calls.cancelled.length - before, 0, 'a new round does not cancel the table\'s speech');
  prepared = false;
  const replaced = { ...binding, sessionId: 'player-' + 'e'.repeat(64) };
  const h = await fixture(t, { speech: ports.speech, who: () => prepared ? replaced : binding });
  const result = (await frames(await h.post(ask({ acceptsSpeechStream: true })))).at(-1);
  assert.equal(result.speech, 'text-only'); assert.equal(result.decision.speechStream, undefined);
  assert.equal(result.decision.exactText, 'Du har sexton, jag skulle stanna.');
  assert.equal(ports.calls.cancelled.length - before, 1, 'the prepared speech is cancelled at once');
});

test('review fix: after the text a released seat or a new round passes the asker\'s speech check; another session, company or a revoked login fails it', async t => {
  let stream, state = 'seated';
  const ports = speechPorts({ prepare: input => { stream = input; return ports.descriptor; } });
  const h = await fixture(t, { speech: ports.speech,
    read: () => snapshot(state === 'left' ? { me: { id: 'player-a', seats: [], active: false } } : state === 'next' ? { roundId: null, windowId: 'window-b' } : {}),
    who: () => { if (state === 'revoked') throw Object.assign(Error('private'), { statusCode: 401 });
      return state === 'session' ? { ...binding, sessionId: 'player-' + 'e'.repeat(64) } : state === 'company' ? { ...binding, operatorId: 'operator-b' } : binding; } });
  assert.ok((await frames(await h.post(ask({ acceptsSpeechStream: true })))).at(-1).decision.speechStream);
  await stream.beforeCostly();
  state = 'left'; await stream.beforeCostly();
  state = 'next'; await stream.beforeCostly();
  state = 'company'; await assert.rejects(stream.beforeCostly(), /shared_room_chat_member_changed/);
  state = 'revoked'; await assert.rejects(stream.beforeCostly(), error => error.statusCode === 401 && error.message === 'private');
  state = 'session'; await assert.rejects(stream.beforeCostly(), /shared_room_chat_member_changed/);
});

test('review fix: a client that disconnects during prepare cancels the speech it started', async t => {
  let reached, release, before;
  const hit = new Promise(resolve => { reached = resolve; }), gate = new Promise(resolve => { release = resolve; });
  const ports = speechPorts({ prepare: async () => { before = ports.calls.cancelled.length; reached(); await gate; return ports.descriptor; } });
  const h = await fixture(t, { speech: ports.speech });
  const controller = new AbortController();
  const response = await h.post(ask({ acceptsSpeechStream: true }), { signal: controller.signal });
  assert.equal(response.status, 200);
  await hit; controller.abort(); await pause(50); release();
  for (let wait = 0; wait < 50 && ports.calls.cancelled.length === before; wait++) await pause(10);
  assert.equal(ports.calls.cancelled.length - before, 1, 'no speech is left running for a disconnected asker');
});

test('review fix: closing the chat route aborts open questions', async t => {
  let reached;
  const hit = new Promise(resolve => { reached = resolve; });
  const ports = speechPorts({ prepare: input => new Promise((_, reject) => {
    reached(); input.signal.addEventListener('abort', () => reject(input.signal.reason), { once: true });
  }) });
  const h = await fixture(t, { speech: ports.speech });
  const pending = h.post(ask({ acceptsSpeechStream: true })).then(frames);
  await hit; h.close();
  const body = await Promise.race([pending, pause(1000).then(() => null)]);
  assert.deepEqual(body?.at(-1), { type: 'error', error: 'shared_room_chat_cancelled' });
});

// Fake DOM for the 1b chat panel: only what createSharedRoomChatPanel touches.
function fakeDocument() {
  const node = tag => {
    const element = { tagName: tag, className: '', textContent: '', hidden: false, id: '', value: '', children: [], attributes: {}, listeners: {},
      style: { setProperty() {} }, classList: { toggle() {} }, scrollTop: 0, scrollHeight: 0,
      setAttribute(name, value) { this.attributes[name] = value; }, removeAttribute(name) { delete this.attributes[name]; }, focus() {},
      addEventListener(type, listener) { this.listeners[type] = listener; }, removeEventListener(type) { delete this.listeners[type]; },
      append(...nodes) { for (const child of nodes) { child.parent = this; this.children.push(child); } },
      remove() { const list = this.parent?.children; if (list) list.splice(list.indexOf(this), 1); },
      get firstElementChild() { return this.children[0] ?? null; }, get lastElementChild() { return this.children.at(-1) ?? null; } };
    return element;
  };
  return { createElement: node, body: node('body') };
}

test('reaction-capable panel retains the older motor body and proxy forwards optional Accept capability without retries', async () => {
  const {createSharedRoomChatPanel} = await import('../../services/game/public/shared-room-chat.mjs');
  for (const outcome of ['old-motor',400,401,403,'timeout']) {
    const document=fakeDocument();let requests=0,decisions=0,reactions=0;
    const panel=createSharedRoomChatPanel({document,roomId:'room-a',state:()=>({snapshot:snapshot()}),randomId:()=> 'compat',react:()=>reactions++,
      fetchImpl:async(_url,options)=>{
        requests++;
        const forwarded=platformBackendHeaders(new Headers(options.headers),{secret:'fixture-only',publicOrigin:'https://table.example.test'});
        assert.equal(forwarded.get('accept'),CHAT_REACTION_ACCEPT);
        assert.equal(options.credentials,'same-origin');assert.equal(options.redirect,'error');
        const body=JSON.parse(options.body);
        // The old motor rejects any extra JSON field before model admission.
        assert.deepEqual(Object.keys(body).sort(),['acceptsSpeechStream','message','requestId','roundRevision']);
        assert.equal(body.requestId,'chat-compat');
        if(outcome==='timeout')throw new DOMException('Timed out','TimeoutError');
        if(typeof outcome==='number')return new Response(JSON.stringify({error:'shared_room_invalid_request'}),{status:outcome,headers:{'content-type':'application/json'}});
        decisions++;
        return new Response(JSON.stringify({type:'result',decision:{kind:'generatedText',requestId:body.requestId,dealerId:'paow',
          questionLineId:'q-'+ 'e'.repeat(24),lineId:'a-'+ 'e'.repeat(24),exactText:'Ett svar'}})+'\n',
          {headers:{'content-type':'application/x-ndjson'}});
      }});
    const body=document.body.children[0].children[1],form=body.children[2],input=form.children[0];
    input.value='Hej';await form.listeners.submit({preventDefault(){}});
    assert.equal(requests,1,String(outcome));assert.equal(decisions,outcome==='old-motor'?1:0);assert.equal(reactions,0);
    assert.equal(input.value,outcome==='old-motor'?'':'Hej');panel.close();
  }
});

test('review fix (1b): the panel deduplicates on server line ids, so a reused requestId never replaces the asker\'s answer', async () => {
  const { createSharedRoomChatPanel } = await import('../../services/game/public/shared-room-chat.mjs');
  const document = fakeDocument(), ids = { bobQ: 'q-' + 'b'.repeat(24), bobA: 'a-' + 'b'.repeat(24), aliceQ: 'q-' + 'a'.repeat(24), aliceA: 'a-' + 'a'.repeat(24) };
  let panel;
  const fetchImpl = async (url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.requestId, 'chat-x');
    // Bob reused Alice's requestId; his lines and Alice's own question echo arrive over the socket first.
    panel.receive({ lineId: ids.bobQ, requestId: 'chat-x', who: 'player', seat: 3, text: 'Bobs fråga', at: 1 });
    panel.receive({ lineId: ids.bobA, requestId: 'chat-x', who: 'dealer', seat: null, text: 'Svar till Bob', at: 2 });
    panel.receive({ lineId: ids.aliceQ, requestId: 'chat-x', who: 'you', seat: 1, text: 'Alices fråga', at: 3 });
    const frames = [{ type: 'progress', stage: 'text', elapsedMs: 0 }, { type: 'preview', exactText: 'Svar till Alice' },
      { type: 'result', decision: { kind: 'generatedText', requestId: 'chat-x', dealerId: 'paow', questionLineId: ids.aliceQ, exactText: 'Svar till Alice', lineId: ids.aliceA } }];
    return new Response(frames.map(frame => JSON.stringify(frame) + '\n').join(''), { headers: { 'content-type': 'application/x-ndjson' } });
  };
  panel = createSharedRoomChatPanel({ document, roomId: 'room-a', state: () => ({ snapshot: snapshot() }), fetchImpl, randomId: () => 'x' });
  const root = document.body.children[0], body = root.children[1], log = body.children[0], form = body.children[2], input = form.children[0];
  input.value = 'Alices fråga';
  await form.listeners.submit({ preventDefault() {} });
  panel.receive({ lineId: ids.aliceA, requestId: 'chat-x', who: 'dealer', seat: null, text: 'Svar till Alice', at: 4 });
  const lines = log.children.map(item => item.children.map(part => part.textContent));
  assert.deepEqual(lines, [['plats 3', 'Bobs fråga'], ['dealern', 'Svar till Bob'], ['du', 'Alices fråga'], ['dealern', 'Svar till Alice']]);
  panel.close();
});

// Mauds bord 03:14Z: utan plats nekar servern chatten (403 shared_room_chat_not_member), så fältet väntar och säger varför.
const seatless = 'Ta plats för att prata med dealern';
function seatPanel(createSharedRoomChatPanel, { fetchImpl = async () => assert.fail('a waiting field sends nothing') } = {}) {
  let current = snapshot({ me: { id: 'player-a', seats: [], active: false, available: 100 } });
  const document = fakeDocument();
  const panel = createSharedRoomChatPanel({ document, roomId: 'room-a', state: () => ({ snapshot: current }), fetchImpl, randomId: () => 'seat' });
  const root = document.body.children[0], body = root.children[1], form = body.children[2];
  const take = () => { current = snapshot(); panel.update(); }, leave = () => { current = snapshot({ me: { id: 'player-a', seats: [], active: false, available: 100 } }); panel.update(); };
  return { panel, take, leave, log: body.children[0], status: body.children[1], form, input: form.children[0], send: form.children[1], hint: body.children.find(node => node.className === 'room-chat-hint') };
}
const waits = ({ input, send, hint }) => input.placeholder === seatless && input.readOnly === true && input.attributes['aria-disabled'] === 'true'
  && input.attributes['aria-describedby'] === hint?.id && hint.textContent === seatless && send.disabled === true;

test('chatten utan plats: fältet väntar, Skicka och Enter gör ingenting och den skrivna texten finns kvar', async () => {
  const { createSharedRoomChatPanel } = await import('../../services/game/public/shared-room-chat.mjs');
  const view = seatPanel(createSharedRoomChatPanel);
  assert.ok(view.hint?.id, 'the field is described by a hint element');
  assert.equal(waits(view), true, 'without a seat the field waits with the seat sentence');
  view.input.value = 'Vad har jag?';
  await view.form.listeners.submit({ preventDefault() {} });
  assert.equal(view.input.value, 'Vad har jag?'); assert.equal(view.log.children.length, 0); assert.equal(view.status.textContent, '');
  view.panel.close();
});

test('chatten: att ta plats öppnar fältet direkt och att lämna platsen ger väntläget tillbaka', async () => {
  const { createSharedRoomChatPanel } = await import('../../services/game/public/shared-room-chat.mjs');
  let requests = 0;
  const view = seatPanel(createSharedRoomChatPanel, { fetchImpl: async (_url, options) => { requests++; const body = JSON.parse(options.body);
    return new Response(JSON.stringify({ type: 'result', decision: { kind: 'generatedText', requestId: body.requestId, dealerId: 'paow',
      questionLineId: 'q-' + 'f'.repeat(24), lineId: 'a-' + 'f'.repeat(24), exactText: 'Du har sexton.' } }) + '\n', { headers: { 'content-type': 'application/x-ndjson' } }); } });
  view.take();
  assert.equal(view.input.placeholder, 'Fråga dealern…'); assert.equal(view.input.readOnly, false); assert.equal(view.send.disabled, false);
  assert.equal(view.input.attributes['aria-disabled'], undefined); assert.equal(view.input.attributes['aria-describedby'], undefined);
  view.input.value = 'Vad har jag?';
  await view.form.listeners.submit({ preventDefault() {} });
  assert.equal(requests, 1, 'a seated player asks the dealer'); assert.equal(view.input.value, '');
  view.leave();
  assert.equal(waits(view), true, 'leaving the seat returns the field to waiting');
  view.input.value = 'En till';
  await view.form.listeners.submit({ preventDefault() {} });
  assert.equal(requests, 1); assert.equal(view.input.value, 'En till');
  view.panel.close();
});

test('chatten: ett 403 shared_room_chat_not_member blir ett kort meddelande i chatten och frågan står kvar i fältet', async () => {
  const { createSharedRoomChatPanel } = await import('../../services/game/public/shared-room-chat.mjs');
  let requests = 0;
  const view = seatPanel(createSharedRoomChatPanel, { fetchImpl: async () => { requests++;
    return new Response(JSON.stringify({ error: 'shared_room_chat_not_member' }), { status: 403, headers: { 'content-type': 'application/json' } }); } });
  // The client still shows the seat (the player just left it on another device): the server has the last word.
  view.take(); view.input.value = 'Vad har jag?';
  await view.form.listeners.submit({ preventDefault() {} });
  assert.equal(requests, 1); assert.equal(view.input.value, 'Vad har jag?', 'the written question is kept');
  assert.deepEqual(view.log.children.map(line => [line.className, line.textContent]), [['room-chat-line room-chat-system', seatless]]);
  assert.equal(view.status.textContent, '', 'not a silent or separate failure line');
  // Review of #1225 (finding 5): the refused field waits until the next table render, so the same question is not
  // sent again and again while the client still shows the seat.
  assert.equal(waits(view), true, 'the refused field waits');
  await view.form.listeners.submit({ preventDefault() {} });
  assert.equal(requests, 1, 'a refused question is not sent again');
  assert.equal(view.log.children.length, 1, 'the same sentence is not repeated line after line');
  view.panel.update();
  assert.equal(view.send.disabled, false, 'the next table render, still seated on the client, lets the player try again');
  await view.form.listeners.submit({ preventDefault() {} });
  assert.equal(requests, 2); assert.equal(view.log.children.length, 1, 'the same sentence is not repeated line after line');
  view.panel.close();
});

// Review of #1225 (finding 6): before the first table state the field waits, as for a viewer.
test('chatten före första ögonblicksbilden: fältet väntar och skickar ingenting', async () => {
  const { createSharedRoomChatPanel } = await import('../../services/game/public/shared-room-chat.mjs');
  const document = fakeDocument();
  const panel = createSharedRoomChatPanel({ document, roomId: 'room-a', state: () => ({ snapshot: null }), fetchImpl: async () => assert.fail('nothing is sent'), randomId: () => 'early' });
  const body = document.body.children[0].children[1], form = body.children[2];
  const view = { input: form.children[0], send: form.children[1], hint: body.children.find(node => node.className === 'room-chat-hint') };
  assert.equal(waits(view), true);
  view.input.value = 'Hej';
  await form.listeners.submit({ preventDefault() {} });
  assert.equal(view.input.value, 'Hej');
  panel.close();
});

// PR 4: everyone at the table hears the answer, and listeners never take the global room lock.
test('a spoken answer reaches every room socket with its own ticket; three listeners keep it at two locked reads', async t => {
  const other = name => ({ ...binding, actorId: 'player-' + name, sessionId: 'player-' + name.repeat(64).slice(0, 64) });
  const others = { 'croupier_session=bob': other('b'), 'croupier_session=carol': other('c') };
  const ports = speechPorts(), h = await fixture(t, { speech: ports.speech, others });
  const result = (await frames(await h.post(ask({ acceptsSpeechStream: true })))).at(-1);
  assert.deepEqual(ports.calls.forContext[0].options, { room: true });
  assert.equal(h.spoken.length, 3, 'one personal frame per room socket');
  assert.deepEqual(h.spoken.map(row => row.speech.ticket), ['ticket-1', 'ticket-2', 'ticket-3']);
  assert.ok(h.spoken.every(row => row.speech.id === result.decision.speechStream.id && row.entry.lineId === result.decision.lineId && row.entry.text === result.decision.exactText));
  assert.deepEqual(ports.calls.issued.map(recipient => recipient.owner), [binding.sessionId, others['croupier_session=bob'].sessionId, others['croupier_session=carol'].sessionId]);
  // Redemption: each listener's freshness is its own unlocked read; a cookie of another member fails.
  const cookies = { [binding.sessionId]: cookie, ...Object.fromEntries(Object.entries(others).map(([value, member]) => [member.sessionId, value])) };
  const before = h.members.length;
  for (const recipient of ports.calls.issued) await recipient.check({ headers: { cookie: cookies[recipient.owner] } });
  await assert.rejects(ports.calls.issued[1].check({ headers: { cookie: 'croupier_session=carol' } }), /shared_room_chat_member_changed/);
  assert.equal(h.members.length - before, 4);
  assert.equal(h.contexts.length, 2, `locked reads for an answer heard by three listeners: ${h.contexts.length}`);
});

test('PR 4 panel: every member plays the dealer answer once per line; a muted member gets text and Slå på ljud', async () => {
  const { createSharedRoomChatPanel } = await import('../../services/game/public/shared-room-chat.mjs');
  const document = fakeDocument(), played = [], answer = 'a-' + 'c'.repeat(24), descriptor = { kind: 'moving-speech-stream', ticket: 'mine' };
  let enabled = 0, sent;
  const fetchImpl = async (url, options) => {
    sent = JSON.parse(options.body);
    const frames = [{ type: 'result', decision: { kind: 'generatedText', requestId: sent.requestId, dealerId: 'paow', questionLineId: 'q-' + 'c'.repeat(24),
      exactText: 'Svar', lineId: answer, speechStream: { ...descriptor, ticket: 'asker' } } }];
    return new Response(frames.map(frame => JSON.stringify(frame) + '\n').join(''), { headers: { 'content-type': 'application/x-ndjson' } });
  };
  const panel = createSharedRoomChatPanel({ document, roomId: 'room-a', state: () => ({ snapshot: snapshot() }), fetchImpl, randomId: () => 'y',
    speak: async value => { played.push(value.ticket); return { speech: 'text-only', reason: 'muted', action: 'Slå på ljud' }; }, enableSound: () => enabled++ });
  const root = document.body.children[0], body = root.children[1], form = body.children[2], sound = body.children[3];
  // Another member's answer arrives over this socket with this socket's own ticket, after its text line.
  panel.receive({ lineId: 'a-' + 'd'.repeat(24), requestId: 'chat-z', who: 'dealer', seat: null, text: 'Till Bob', at: 1 });
  panel.receive({ lineId: 'a-' + 'd'.repeat(24), requestId: 'chat-z', who: 'dealer', seat: null, text: 'Till Bob', at: 1, speech: descriptor });
  panel.receive({ lineId: 'a-' + 'd'.repeat(24), requestId: 'chat-z', who: 'dealer', seat: null, text: 'Till Bob', at: 1, speech: descriptor });
  await pause(0);
  assert.deepEqual(played, ['mine'], 'one playback per answer line');
  assert.equal(body.children[0].children.length, 1, 'the text line is shown once');
  assert.equal(sound.hidden, false); assert.equal(sound.textContent, 'Slå på ljud');
  sound.listeners.click(); assert.equal(enabled, 1); assert.equal(sound.hidden, true);
  // The asker: NDJSON result asks for speech, and the socket's own frame for the same line does not play again.
  body.children[2].children[0].value = 'Fråga';
  await form.listeners.submit({ preventDefault() {} });
  assert.equal(sent.acceptsSpeechStream, true);
  panel.receive({ lineId: answer, requestId: sent.requestId, who: 'dealer', seat: null, text: 'Svar', at: 2, speech: descriptor });
  await pause(0);
  assert.deepEqual(played, ['mine', 'asker']);
  panel.close();
});

// Rättelser efter oberoende granskning (PR 4b): a listener's ticket needs a seat at the table now (an active member with
// the same session, company and room). 10 Nov 2026: the round is no longer compared, the speech is the table's.
test('a listener who left the table or changed session cannot redeem the spoken answer; a new round or window does not stop them', async t => {
  let state = 'seated';
  const other = () => ({ ...binding, actorId: 'player-b', sessionId: 'player-' + (state === 'session' ? 'c' : 'b').repeat(64),
    ...(state === 'company' ? { operatorId: 'operator-b' } : {}) });
  const read = () => state === 'left' ? snapshot({ me: { id: 'player-b', seats: [], active: false } })
    : state === 'next' ? snapshot({ roundId: 'shared-room-a-round-5' }) : state === 'window' ? snapshot({ roundId: null, windowId: 'window-b', phase: 'bets' }) : snapshot();
  const bobBinding = other();
  const ports = speechPorts(), h = await fixture(t, { speech: ports.speech, read, others: { get 'croupier_session=bob'() { return other(); } } });
  await frames(await h.post(ask({ acceptsSpeechStream: true })));
  const bob = ports.calls.issued.find(recipient => recipient.owner === bobBinding.sessionId), req = { headers: { cookie: 'croupier_session=bob' } };
  await bob.check(req);
  state = 'left'; await assert.rejects(bob.check(req), /shared_room_chat_not_member/, 'left the table with the socket still open');
  state = 'session'; await assert.rejects(bob.check(req), /shared_room_chat_member_changed/, 'another session');
  state = 'company'; await assert.rejects(bob.check(req), /shared_room_chat_member_changed/, 'another company');
  state = 'next'; await bob.check(req);
  state = 'window'; await bob.check(req);
  state = 'seated'; await bob.check(req);
});

// 10 Nov 2026 (production): an answer takes 10-60 s from question to speech; a betting window or a round is shorter.
// The question and its text stay bound to the question's round; from the text on, the speech is the table's.
const bobAt = { ...binding, actorId: 'player-b', sessionId: 'player-' + 'b'.repeat(64) };
test('the round moves once the text reached the room: speech preparation goes on and every listener redeems in the new round', async t => {
  // Asked in the betting window (no round id yet); the window becomes a round while the GPU prepares.
  let round = 'window', checks = 0, before;
  const read = () => snapshot(round === 'window' ? { roundId: null, phase: 'bets' } : { roundId: 'shared-room-a-round-5' });
  const ports = speechPorts({ prepare: async input => {
    // The question's own admission cancelled this member's earlier answer; count from here.
    round = 'round'; before = ports.calls.cancelled.length;
    // guard, worker-ready, current, voice, plan: every paid step of the runtime runs the asker's check.
    for (let step = 0; step < 5; step++) { await input.beforeCostly(); checks++; }
    return ports.descriptor;
  } });
  const h = await fixture(t, { speech: ports.speech, read, others: { 'croupier_session=bob': bobAt } });
  const result = (await frames(await h.post(ask({ roundRevision: 'window:window-a', acceptsSpeechStream: true })))).at(-1);
  assert.equal(checks, 5); assert.deepEqual(result.decision.speechStream, ports.descriptor); assert.equal(result.speech, undefined);
  assert.equal(ports.calls.cancelled.length, before, 'nothing cancels the table\'s speech');
  assert.deepEqual(h.emitted.map(entry => entry.actorId), ['player-a', null], 'question and answer reached the room');
  assert.equal(h.spoken.length, 2, 'the asker\'s socket and Bob\'s got a ticket');
  for (const [recipient, value] of [[ports.calls.issued[0], cookie], [ports.calls.issued[1], 'croupier_session=bob']])
    await recipient.check({ headers: { cookie: value } });
  round = 'next'; await ports.calls.prepare[0].beforeCostly();
});

test('the asker\'s seat released after the text: the asker\'s checks pass and another listener still redeems', async t => {
  let released = false, stream;
  // The asker's own reads see the released seat (me.active false, as after ~90 s without a bet); Bob is still seated.
  const read = (_kind, _n, who) => snapshot(released && who?.actorId === 'player-a' ? { me: { id: 'player-a', seats: [], active: false } } : {});
  const ports = speechPorts({ prepare: async input => { stream = input; released = true; await input.beforeCostly(); return ports.descriptor; } });
  const h = await fixture(t, { speech: ports.speech, read, others: { 'croupier_session=bob': bobAt } });
  const result = (await frames(await h.post(ask({ acceptsSpeechStream: true })))).at(-1);
  assert.deepEqual(result.decision.speechStream, ports.descriptor); assert.equal(result.speech, undefined);
  await stream.beforeCostly();
  const bob = ports.calls.issued.find(recipient => recipient.owner === bobAt.sessionId);
  await bob.check({ headers: { cookie: 'croupier_session=bob' } });
  // The asker's own socket ticket follows the asker's rule: the released seat does not silence the answer the asker paid for.
  const own = ports.calls.issued.find(recipient => recipient.owner === binding.sessionId);
  await own.check({ headers: { cookie } });
});

// 10 Nov 2026 (production, Vera's table 21:17Z): a question 5.6 s before the deal lost its answer to stale_round_revision;
// the model takes 2-5 s and a betting window is 20 s. A round that starts before the text no longer drops the answer.
test('the deal starts while the model answers: text and speech reach the table from the question\'s state, and the line says roundChanged', async t => {
  let dealt = false, prewarmCheck, seen;
  const timings = [];
  const ports = speechPorts({ prewarm: true, prepare: input => { input.onTiming('speech_end_ms', 0); return ports.descriptor; } });
  // Asked in the betting window (no round id yet); the deal starts with other cards while the model answers.
  const read = () => dealt ? snapshot({ roundId: 'shared-room-a-round-5', round: { ...snapshot().round, hands: [{ box: 0, stake: 10, cards: [{ r: '2', s: '♣', shoeDraw: 7 }] }] } })
    : snapshot({ roundId: null, phase: 'bets' });
  const h = await fixture(t, { speech: ports.speech, read, onTiming: entry => timings.push(entry), others: { 'croupier_session=bob': bobAt },
    decide: async (request, status) => {
      for (let wait = 0; wait < 50 && !ports.calls.prewarm.length; wait++) await pause(10);
      dealt = true; seen = status;
      prewarmCheck = await ports.calls.prewarm[0].beforeCostly().then(() => 'passed', error => error.message);
      return { kind: 'generatedText', requestId: request.requestId, exactText: 'Visst.' };
    } });
  const result = (await frames(await h.post(ask({ roundRevision: 'window:window-a', acceptsSpeechStream: true })))).at(-1);
  assert.equal(prewarmCheck, 'passed', 'the prewarm is not bound to the question\'s round');
  assert.equal(result.type, 'result'); assert.equal(result.decision.exactText, 'Visst.');
  assert.deepEqual(result.decision.speechStream, ports.descriptor); assert.equal(result.speech, undefined);
  assert.deepEqual(h.emitted.map(entry => entry.actorId), ['player-a', null], 'question and answer reached the room');
  assert.equal(h.spoken.length, 2, 'the asker\'s socket and Bob\'s got a ticket');
  assert.equal(ports.calls.prepare.length, 1); assert.deepEqual(ports.calls.discarded, [], 'the prewarmed job was handed over');
  // The model answered from the state the question was asked in (one model call, no second pass).
  assert.equal(seen.roundRevision, sharedRoomChatStatus({ dealerId: 'paow', binding, snapshot: snapshot({ roundId: null, phase: 'bets' }) }).roundRevision);
  assert.deepEqual(seen.round.hands[0].cards, [{ r: '9', s: '♣' }, { r: '7', s: '♦' }]);
  for (let i = 0; i < 100 && !timings.length; i++) await pause(5);
  const [line] = timings;
  assert.equal(line.roundChanged, true); assert.equal(line.speech, 'stream'); assert.equal(line.error, undefined);
  assert.equal(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'shared_room_chat_timing', ...line }))).roundChanged, true,
    'the flag passes the platform log allowlist');
});

test('the asker leaves the table while the model answers: no answer, no speech, and the prewarm stops', async t => {
  let left = false, prewarmCheck;
  const timings = [], ports = speechPorts({ prewarm: true });
  const h = await fixture(t, { speech: ports.speech, onTiming: entry => timings.push(entry),
    read: () => snapshot(left ? { me: { id: 'player-a', seats: [], active: false } } : {}),
    decide: async request => {
      for (let wait = 0; wait < 50 && !ports.calls.prewarm.length; wait++) await pause(10);
      left = true;
      prewarmCheck = await ports.calls.prewarm[0].beforeCostly().then(() => 'passed', error => error.message);
      return { kind: 'generatedText', requestId: request.requestId, exactText: 'Visst.' };
    } });
  const body = await frames(await h.post(ask({ acceptsSpeechStream: true })));
  assert.equal(prewarmCheck, 'stale_round_revision', 'before the text the prewarm needs the asker at the table');
  assert.deepEqual(body.at(-1), { type: 'error', error: 'stale_round_revision' });
  assert.deepEqual(h.emitted.map(entry => entry.actorId), ['player-a'], 'no dealer line');
  assert.equal(ports.calls.prepare.length, 0); assert.equal(h.spoken.length, 0);
  assert.equal(ports.calls.discarded.length > 0, true, 'the prewarmed job is discarded');
  assert.equal(timings[0].error, 'stale_round_revision');
});

test('a speech preparation failure with an internal code reaches the browser only as a public reason, never as its cause', async t => {
  const ports = speechPorts({ prepare: () => { throw Object.assign(Error('private spoken text'), { code: 'shared_room_chat_member_changed' }); } });
  const h = await fixture(t, { speech: ports.speech });
  const text = await (await h.post(ask({ acceptsSpeechStream: true }))).text();
  const result = JSON.parse(text.trim().split('\n').at(-1));
  assert.equal(result.speech, 'text-only'); assert.equal(result.reason, 'moving_speech_unavailable');
  assert.equal(result.decision.exactText, 'Du har sexton, jag skulle stanna.');
  for (const hidden of ['cause', 'member_changed', 'private']) assert.equal(text.includes(hidden), false, hidden);
});

// Chat memory at the company's table (6 Nov 2026): the solo table's Postgres history and fact memory,
// keyed by company, player and dealer. Real storage on PGlite; a new chat instance stands in for a deploy.
async function memoryStorage(t) {
  const [{ createPglitePool }, { createPostgresStore }, { createPlayerChatMemory }, { createPlayerProbeStore }, { createDefaultProbePolicy }] = await Promise.all([
    import('../fixtures/pglite-pool.mjs'), import('../../services/game/storage/postgres-store.mjs'),
    import('../../services/game/storage/async-player-chat-memory.mjs'), import('../../services/game/storage/async-player-probe-store.mjs'),
    import('../../packages/presentation/contracts/probe-policy.mjs')]);
  const pool = await createPglitePool(); t.after(() => pool.end());
  const db = createPostgresStore({ pool }).db, chatMemory = await createPlayerChatMemory(db), probeStore = await createPlayerProbeStore(db, chatMemory);
  const policy = createDefaultProbePolicy(), remembered = [];
  const port = { begin: (scope, turn) => chatMemory.begin({ ...scope, ...turn }),
    conversation: scope => probeStore.conversation(scope, policy), current: (scope, value) => probeStore.conversationCurrent(scope, value),
    remember: async (scope, requestId, message) => { remembered.push({ scope, requestId, message }); } };
  // One saved fact for a scope, through the store's own extraction commit.
  const fact = async (scope, quote) => {
    const source = { id: 'src-' + scope.playerId, text: quote, createdAt: Date.now() };
    await probeStore.message(scope, source.id, source.text);
    await probeStore.saveExtraction(scope, { generation: await probeStore.generation(scope), epoch: 0, sources: [source] },
      [{ sourceId: source.id, topicId: 'name', quote, content: quote }], policy);
  };
  return { port, remembered, chatMemory, fact, settle: () => pause(150) };
}
const otherPlayer = { ...binding, actorId: 'player-b', sessionId: 'player-' + 'b'.repeat(64) };
const otherCompany = { ...binding, operatorId: 'operator-b' };
const answered = 'Du har sexton, jag skulle stanna.';

test('memory: history survives a new instance and a publication; another player or company never sees it', async t => {
  const storage = await memoryStorage(t);
  const first = await fixture(t, { memory: storage.port });
  await frames(await first.post(ask({ message: 'Jag heter Jakob.' }))); await storage.settle();
  // Deploy (new chat instance, no process memory) and a publication (new configVersion).
  const later = await fixture(t, { memory: storage.port, read: () => snapshot({ configVersion: 'config-b' }) });
  await frames(await later.post(ask({ requestId: 'chat-2', message: 'Vem är jag?' }))); await storage.settle();
  assert.deepEqual(later.decided[0].request.history, [{ role: 'user', text: 'Jag heter Jakob.' }, { role: 'assistant', text: answered }]);
  // Negative: another player at the same company's table, and the same player at another company's table.
  for (const who of [otherPlayer, otherCompany]) {
    const other = await fixture(t, { memory: storage.port, who });
    await frames(await other.post(ask({ requestId: 'chat-3', message: 'Vad heter jag?' })));
    assert.deepEqual(other.decided[0].request.history, [], who.actorId + '@' + who.operatorId);
    assert.equal(JSON.stringify(other.decided[0]).includes('Jakob'), false);
  }
  await storage.settle();
  // Each scope kept only its own rows.
  const rows = async scope => (await storage.chatMemory.profile({ dealerId: 'paow', ...scope })).history.length;
  assert.equal(await rows({ playerId: 'player-a', operatorId: 'operator-a' }), 4);
  assert.equal(await rows({ playerId: 'player-a', operatorId: 'operator-b' }), 2);
  assert.equal(await rows({ playerId: 'player-b', operatorId: 'operator-a' }), 2);
  assert.equal(await rows({ playerId: 'player-a' }), 0, 'the solo table is separate');
});

test('memory: a dealer with a persona gets its own facts and extraction; no persona, no facts; nothing leaks', async t => {
  const storage = await memoryStorage(t);
  const persona = createDealerPersonaContext({ label: 'Orbit', personaProfile: dealerPersonaProfileView({ id: 'paow' }).profile }, ['operator-a', 'room-a', 2, 'config-a']);
  await storage.fact({ playerId: 'player-a', dealerId: 'paow', operatorId: 'operator-a' }, 'Jag heter Jakob');
  const own = await fixture(t, { memory: storage.port, contextOverride: () => ({ persona }) });
  await frames(await own.post(ask())); await storage.settle();
  const status = own.decided[0].status;
  assert.deepEqual(status.conversationMemory.facts.map(row => row.quote), ['Jag heter Jakob']);
  assert.deepEqual(projectOpenClawGameStatus(status).conversationMemory.facts.map(row => row.quote), ['Jag heter Jakob'], 'the projection forwards it for a persona');
  assert.deepEqual(storage.remembered.map(row => row.scope), [{ playerId: 'player-a', dealerId: 'paow', operatorId: 'operator-a' }]);
  assert.match(storage.remembered[0].requestId, /^room-[a-f0-9]{24}$/, 'the server thread, not the client requestId');
  for (const who of [otherPlayer, otherCompany]) {
    const other = await fixture(t, { memory: storage.port, who, contextOverride: () => ({ persona }) });
    await frames(await other.post(ask()));
    assert.deepEqual(other.decided[0].status.conversationMemory.facts, [], who.actorId + '@' + who.operatorId);
  }
  const plain = await fixture(t, { memory: storage.port, who: { ...binding, operatorId: 'operator-c' } });
  await frames(await plain.post(ask())); await storage.settle();
  assert.equal(plain.decided[0].status.conversationMemory, undefined, 'no persona: no fact memory');
  assert.equal(storage.remembered.filter(row => row.scope.operatorId === 'operator-c').length, 0, 'and no extraction');
});

test('memory: the chosen display name reaches the dealer; failures answer without history; a forgotten fact blocks the answer', async t => {
  const problems = [];
  const failing = { begin: async () => { throw Object.assign(Error('x'), { code: 'player_memory_registry_unavailable' }); },
    conversation: async () => assert.fail('no conversation without a turn'), current: async () => true, remember: async () => {} };
  const named = await fixture(t, { memory: failing, playerName: async value => value.actorId === 'player-a' ? 'Jakob' : null, onMemoryProblem: code => problems.push(code) });
  const result = (await frames(await named.post(ask()))).at(-1);
  assert.equal(result.decision.exactText, answered);
  assert.equal(named.decided[0].status.displayName, 'Jakob'); assert.deepEqual(named.decided[0].request.history, []);
  assert.deepEqual(problems, ['player_memory_registry_unavailable']);
  const unnamed = await fixture(t, { playerName: async () => { throw Error('db'); } });
  await frames(await unnamed.post(ask()));
  assert.equal(unnamed.decided[0].status.displayName, 'spelaren');
  // Forget during the question: the stale facts are never published, and the reservation fails.
  const persona = createDealerPersonaContext({ label: 'Orbit', personaProfile: dealerPersonaProfileView({ id: 'paow' }).profile }, ['operator-a']);
  const settled = [];
  const turn = { history: [], commit: async value => settled.push(['commit', value]), fail: async () => settled.push(['fail']), cancel: async () => settled.push(['cancel']) };
  const forgotten = await fixture(t, { contextOverride: () => ({ persona }), memory: { begin: async () => turn,
    conversation: async () => ({ context: { asOf: Date.now(), facts: [] } }), current: async () => false, remember: async () => assert.fail('no extraction') } });
  const body = await frames(await forgotten.post(ask()));
  assert.deepEqual(body.at(-1), { type: 'error', error: 'shared_room_chat_memory_changed' });
  assert.equal(forgotten.emitted.length, 1, 'only the question reached the room');
  await pause(20); assert.deepEqual(settled, [['fail']]);
});

// Parallel speech (7 Nov 2026).
test('parallel speech: the asker may ask again once the answer is published; the new question stops the earlier speech, which keeps its text', async t => {
  let first = true, reached; const hit = new Promise(resolve => { reached = resolve; });
  const ports = speechPorts({ prepare: input => {
    if (!first) return ports.descriptor;
    first = false; reached();
    return new Promise((_, reject) => input.signal.addEventListener('abort', () => reject(input.signal.reason), { once: true }));
  } });
  const h = await fixture(t, { speech: ports.speech });
  const one = h.post(ask({ acceptsSpeechStream: true })).then(frames);
  await hit; h.tick(10000);
  const two = await h.post(ask({ requestId: 'chat-2', acceptsSpeechStream: true }));
  assert.equal(two.status, 200, 'not shared_room_chat_busy while the first answer is still being voiced');
  const second = (await frames(two)).at(-1), earlier = (await one).at(-1);
  assert.deepEqual(second.decision.speechStream, ports.descriptor);
  assert.equal(earlier.speech, 'text-only'); assert.equal(earlier.decision.exactText, 'Du har sexton, jag skulle stanna.');
  assert.deepEqual(ports.calls.cancelled, [binding.sessionId, binding.sessionId], 'the earlier question\'s late failure never cancels the newer speech');
  // Still one open question at a time before the text, and the cooldown counts from the question.
  const soon = await h.post(ask({ requestId: 'chat-3' })); assert.equal(soon.status, 429); assert.deepEqual(await soon.json(), { error: 'shared_room_chat_too_soon' });
});

test('parallel speech: the table gets its speech tickets as soon as the descriptor exists, before the reaction wait and the asker\'s result', async t => {
  let release; const hold = new Promise(resolve => { release = resolve; });
  const ports = speechPorts(), h = await fixture(t, { speech: ports.speech, react: async () => { await hold; return null; } });
  let done = false;
  const pending = h.post(ask({ acceptsSpeechStream: true }), { headers: { accept: CHAT_REACTION_ACCEPT } }).then(frames).then(body => { done = true; return body; });
  for (let i = 0; i < 200 && !h.spoken.length; i++) await pause(5);
  assert.equal(h.spoken.length, 1, 'every room socket has its own ticket'); assert.ok(h.spoken[0].speech.ticket);
  assert.equal(done, false, 'while the asker\'s result still waits for the reaction');
  release(); assert.deepEqual((await pending).at(-1).decision.speechStream, ports.descriptor);
});

// The asker closes the tab during the reaction wait; returns how many cancelOwner calls that close made.
async function closeDuringReactionWait(t, options) {
  let release; const hold = new Promise(resolve => { release = resolve; });
  const ports = speechPorts(), h = await fixture(t, { speech: ports.speech, reactionWaitMs: 40, react: async () => { await hold; return null; }, ...options });
  t.after(() => release());
  const controller = new AbortController();
  const response = await h.post(ask({ acceptsSpeechStream: true }), { headers: { accept: CHAT_REACTION_ACCEPT }, signal: controller.signal });
  assert.equal(response.status, 200);
  for (let i = 0; i < 200 && !h.spoken.length; i++) await pause(5);
  assert.equal(h.spoken.length, 1 + Object.keys(options.others ?? {}).length, 'every room socket was offered its ticket');
  const before = ports.calls.cancelled.length;
  controller.abort(); await pause(200);
  return ports.calls.cancelled.length - before;
}
const listener = { 'croupier_session=bob': { ...binding, actorId: 'player-b', sessionId: 'player-' + 'b'.repeat(64) } };

test('review fix: the asker closing the tab during the reaction wait never cuts the table\'s started speech', async t => {
  assert.equal(await closeDuringReactionWait(t, { others: listener }), 0, 'the shared speech belongs to the table once another session has its ticket');
});

test('review fix (#1193): a lone asker closing the tab still stops their paid speech; their own socket is not the table', async t => {
  assert.equal(await closeDuringReactionWait(t, {}), 1, 'nobody else got a ticket: the asker\'s cleanup cancels the GPU session');
});

test('review fix (#1193): a throwing emitSpeech never marks the speech shared, even after another ticket was issued', async t => {
  const cancelled = await closeDuringReactionWait(t, { others: listener, speak: () => { throw Error('socket send failed'); } });
  assert.equal(cancelled, 1, 'the emit did not return: the asker\'s cleanup still owns the GPU session');
});

test('parallel speech: the room question prewarms its dealer job before the model answers; silence discards it', async t => {
  const ports = speechPorts({ prewarm: true }); let modelSawPrewarm = null;
  const h = await fixture(t, { speech: ports.speech, decide: async request => { await pause(5); modelSawPrewarm = ports.calls.prewarm.length; return { kind: 'silence', requestId: request.requestId }; } });
  await frames(await h.post(ask({ acceptsSpeechStream: true }))); await pause(20);
  assert.equal(modelSawPrewarm, 1, 'the prewarm started while the model was answering');
  const [warm] = ports.calls.prewarm;
  assert.equal(warm.owner, binding.sessionId); assert.equal(warm.playerId, 'player-a'); assert.equal(warm.requestId, 'chat-1'); assert.equal(Object.hasOwn(warm, 'text'), false);
  assert.equal(ports.calls.prepare.length, 0);
  assert.deepEqual(ports.calls.discarded[0], { dealerId: 'paow', owner: binding.sessionId, requestId: 'chat-1' });
});

test('parallel speech: the timing line carries prewarm, worker-ready, first PCM byte, first frame and warm hit', async t => {
  const timings = [];
  const ports = speechPorts({ prepare: input => {
    input.onTiming('prewarm_ms', 120); input.onTiming('warm_hit', 1); input.onTiming('tts_first_byte_ms', 5); input.onTiming('worker_ready_ms', 9);
    setTimeout(() => input.onTiming('first_frame_ms', 40), 40); return ports.descriptor;
  } });
  const h = await fixture(t, { speech: ports.speech, onTiming: entry => timings.push(entry) });
  await frames(await h.post(ask({ acceptsSpeechStream: true })));
  assert.equal(timings.length, 0, 'a moving answer\'s line waits for its first frame');
  for (let i = 0; i < 100 && !timings.length; i++) await pause(5);
  const [line] = timings;
  assert.equal(line.prewarmMs, 120); assert.equal(line.warmHit, true); assert.equal(line.speech, 'stream');
  for (const key of ['workerReadyMs', 'ttsFirstByteMs', 'firstFrameMs', 'totalMs']) assert.ok(Number.isInteger(line[key]) && line[key] >= 0, key);
  assert.ok(line.firstFrameMs >= line.ttsFirstByteMs);
  assert.deepEqual(Object.keys(line).filter(key => !/Ms$/.test(key)).sort(), ['reaction', 'speech', 'warmHit'], 'durations and closed labels only');
});

// F (10 Nov 2026): the most queries waiting for a pool connection during the answer, one window per question.
test('the timing line names the most queries waiting for the pool; the window closes once, also without a line', async t => {
  const opened = [], pressure = { open: () => { const entry = { closes: 0 }; opened.push(entry); return () => { entry.closes++; return 3; }; } };
  const timings = [];
  const text = await fixture(t, { poolPressure: pressure, onTiming: entry => timings.push(entry) });
  await frames(await text.post(ask()));
  assert.equal(timings[0].poolWaitingMax, 3); assert.deepEqual(opened.map(entry => entry.closes), [1]);
  // A moving answer's line comes at its first frame; the window stays open until then and closes with it.
  const ports = speechPorts({ prepare: input => { setTimeout(() => input.onTiming('first_frame_ms', 30), 30); return ports.descriptor; } });
  const moving = await fixture(t, { speech: ports.speech, poolPressure: pressure, onTiming: entry => timings.push(entry) });
  await frames(await moving.post(ask({ acceptsSpeechStream: true })));
  assert.equal(opened[1].closes, 0, 'open until the line');
  for (let i = 0; i < 100 && timings.length < 2; i++) await pause(5);
  assert.equal(timings[1].poolWaitingMax, 3); assert.equal(opened[1].closes, 1);
  // A question refused before admission writes no line, and its window still closes.
  const refused = await fixture(t, { poolPressure: pressure, onTiming: entry => timings.push(entry) });
  await (await refused.post(ask(), { headers: { cookie: 'croupier_session=mallory' } })).text();
  assert.equal(timings.length, 2); assert.equal(opened[2].closes, 1);
  // Without a sampler the field is absent.
  const plain = [], none = await fixture(t, { onTiming: entry => plain.push(entry) });
  await frames(await none.post(ask())); assert.equal(Object.hasOwn(plain[0], 'poolWaitingMax'), false);
});

test('parallel speech: a question that cannot get speech (no acceptsSpeechStream) never prewarms a GPU job', async t => {
  const ports = speechPorts({ prewarm: true }), h = await fixture(t, { speech: ports.speech });
  await frames(await h.post(ask())); await pause(10);
  assert.equal(ports.calls.forContext.length, 0); assert.deepEqual(ports.calls.prewarm, []);
});

test('a room answer hands the moving runtime its own publication reader for the room context and the binding company', async t => {
  const made = [], reader = async () => ({});
  const ports = speechPorts({ roomEvidence: value => { made.push(value); return reader; } }), h = await fixture(t, { speech: ports.speech });
  await frames(await h.post(ask({ acceptsSpeechStream: true })));
  assert.deepEqual(made, [{ presentationContext: roomContext, operatorId: binding.operatorId }]);
  assert.equal(ports.calls.forContext[0].options.evidence, reader); assert.equal(ports.calls.forContext[0].options.room, true);
});

// Faster text at the table (9 Nov 2026): one model pass, prewarm before memory, parallel steps, failures logged.
const gateway = { baseUrl: 'https://gateway.invalid', gatewayKey: 'fixture', speechAgent: 'openclaw/croupier-speech',
  speechRouting: 'adaptive', speechDeepModel: 'gpt-6.1-sol', adviceTimeoutMs: 8000 };
// The real openClawChat and Director package with a stubbed provider: reply(envelope, call) returns the model's JSON.
const realDecide = (calls, reply) => (value, status, options) => openClawChat(value, status, { ...options,
  completeImpl: async (_settings, body) => { calls.push(body); return JSON.stringify(reply(JSON.parse(body.messages.at(-1).content), calls.length)); } });
const echo = (envelope, extra) => ({ requestId: envelope.request.requestId, dealerId: envelope.status.dealerId,
  sessionRevision: envelope.status.sessionRevision, roundRevision: envelope.status.roundRevision, ...extra });

test('one pass at the table: adaptive Director routing never escalates a room question, and the timing line names the route', async t => {
  const calls = [], timings = [];
  const h = await fixture(t, { settings: gateway, onTiming: entry => timings.push(entry),
    decide: realDecide(calls, envelope => echo(envelope, { kind: 'generatedText', text: answered })) });
  const result = (await frames(await h.post(ask()))).at(-1);
  assert.equal(result.decision.exactText, answered);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].messages[0].content.includes('escalation control object'), false, 'the table never offers escalation');
  assert.deepEqual(calls[0].response_format, { type: 'json_object' }, 'the speech pass keeps JSON mode');
  assert.equal(JSON.parse(calls[0].messages.at(-1).content).escalate, false);
  assert.equal(timings.length, 1);
  assert.equal(timings[0].routeStage, 'complete'); assert.equal(timings[0].escalated, false); assert.equal(timings[0].requestedModel, 'gpt-6-luna');
  assert.deepEqual(Object.keys(timings[0]).filter(key => !/Ms$/.test(key)).sort(), ['escalated', 'reaction', 'requestedModel', 'routeStage', 'speech']);
  // A model that escalates anyway gets no deep model: the question fails once, and its line is still written.
  const stubborn = [], failed = [];
  const s = await fixture(t, { settings: gateway, onTiming: entry => failed.push(entry),
    decide: realDecide(stubborn, envelope => echo(envelope, { kind: 'escalate', reason: 'multi_step_reasoning' })) });
  assert.deepEqual((await frames(await s.post(ask()))).at(-1), { type: 'error', error: 'invalid_openclaw_speech_choice' });
  assert.equal(stubborn.length, 1, 'no second, deep pass');
  assert.equal(failed.length, 1); assert.equal(failed[0].error, 'invalid_openclaw_speech_choice'); assert.ok(Number.isInteger(failed[0].modelMs));
});

test('a model timeout writes the timing line with modelMs and the public code; a rejected question before admission does not', async t => {
  const timings = [];
  const h = await fixture(t, { onTiming: entry => timings.push(entry), decide: async (_value, _status, options) => {
    options.onRouting({ stage: 'start', attempt: 1, requestedModel: 'gateway-default', elapsedMs: 0 });
    await pause(40); options.onRouting({ stage: 'error', attempt: 1, requestedModel: 'gateway-default', elapsedMs: 40 });
    throw Object.assign(Error('product_speech_timeout'), { code: 'product_speech_timeout', statusCode: 503 });
  } });
  assert.deepEqual((await frames(await h.post(ask()))).at(-1), { type: 'error', error: 'product_speech_timeout' });
  assert.equal(timings.length, 1);
  const [line] = timings;
  assert.equal(line.error, 'product_speech_timeout'); assert.equal(line.routeStage, 'error'); assert.equal(line.requestedModel, 'gateway-default');
  assert.equal(line.escalated, undefined, 'unknown, not false');
  assert.ok(line.modelMs >= 35, 'the slow model is visible'); assert.ok(line.totalMs >= line.modelMs);
  for (const key of ['memberMs', 'contextMs', 'memoryMs']) assert.ok(Number.isInteger(line[key]), key);
  // Too soon: never admitted, so no line.
  assert.equal((await h.post(ask({ requestId: 'chat-2' }))).status, 429);
  assert.equal(timings.length, 1);
});

test('the GPU prewarm starts before the memory steps finish, and the model waits for memory', async t => {
  let release; const gate = new Promise(resolve => { release = resolve; });
  const order = [], ports = speechPorts({ prewarm: true }), seen = [];
  const turn = { history: [{ role: 'user', text: 'Hej igen' }, { role: 'assistant', text: 'Välkommen tillbaka.' }],
    commit: async () => order.push('commit'), fail: async () => order.push('fail'), cancel: async () => order.push('cancel') };
  const memory = { begin: async () => { order.push('begin'); await gate; order.push('begun'); return turn; },
    conversation: async () => assert.fail('no persona'), current: async () => true, remember: async () => {} };
  const h = await fixture(t, { speech: ports.speech, memory, decide: async request => {
    order.push('model'); seen.push(request); return { kind: 'generatedText', requestId: request.requestId, exactText: answered }; } });
  const pending = h.post(ask({ acceptsSpeechStream: true })).then(frames);
  for (let i = 0; i < 200 && !ports.calls.prewarm.length; i++) await pause(5);
  assert.equal(ports.calls.prewarm.length, 1, 'prewarmed while memory is still reading');
  assert.deepEqual(order, ['begin'], 'and the model has not been asked yet');
  release();
  const result = (await pending).at(-1);
  assert.deepEqual(result.decision.speechStream, ports.descriptor);
  assert.deepEqual(order.slice(0, 3), ['begin', 'begun', 'model']);
  assert.deepEqual(seen[0].history, turn.history, 'the model still gets the history');
  assert.equal(ports.calls.discarded.length, 0, 'the prewarmed job was handed over');
});

test('display name, turn reservation and fact read run side by side and give the same answer input', async t => {
  const persona = createDealerPersonaContext({ label: 'Orbit', personaProfile: dealerPersonaProfileView({ id: 'paow' }).profile }, ['operator-a', 'room-a', 2, 'config-a']);
  let release; const gate = new Promise(resolve => { release = resolve; });
  const started = [], facts = { asOf: Date.now(), facts: [] };
  const turn = { history: [{ role: 'user', text: 'Hej' }], commit: async () => {}, fail: async () => {}, cancel: async () => {} };
  const memory = { begin: async () => { started.push('begin'); await gate; return turn; },
    conversation: async () => { started.push('conversation'); await gate; return { context: facts }; }, current: async () => true, remember: async () => {} };
  const h = await fixture(t, { memory, contextOverride: () => ({ persona }), playerName: async () => { started.push('name'); await gate; return 'Jakob'; } });
  const pending = h.post(ask()).then(frames);
  for (let i = 0; i < 200 && started.length < 3; i++) await pause(5);
  assert.deepEqual([...started].sort(), ['begin', 'conversation', 'name'], 'all three started before any finished');
  release();
  assert.equal((await pending).at(-1).decision.exactText, answered);
  const [{ request, status }] = h.decided;
  assert.equal(status.displayName, 'Jakob'); assert.deepEqual(request.history, turn.history); assert.deepEqual(status.conversationMemory, facts);
  // The reservation fails: the facts read beside it are dropped and only the reservation's problem is logged.
  const problems = [];
  const failing = await fixture(t, { memory: { ...memory, begin: async () => { throw Object.assign(Error('x'), { code: 'player_memory_registry_unavailable' }); } },
    contextOverride: () => ({ persona }), onMemoryProblem: code => problems.push(code) });
  await frames(await failing.post(ask()));
  assert.equal(failing.decided[0].status.conversationMemory, undefined); assert.deepEqual(failing.decided[0].request.history, []);
  assert.deepEqual(problems, ['player_memory_registry_unavailable']);
});

test('a question cancelled while its reservation is still being made settles that reservation once it exists', async t => {
  let release; const gate = new Promise(resolve => { release = resolve; });
  let begun; const reached = new Promise(resolve => { begun = resolve; });
  const settled = [];
  const turn = { history: [], commit: async () => settled.push('commit'), fail: async () => settled.push('fail'), cancel: async () => settled.push('cancel') };
  const h = await fixture(t, { memory: { begin: async () => { begun(); await gate; return turn; }, conversation: async () => null, current: async () => true, remember: async () => {} },
    decide: async () => assert.fail('no model after the tab closed') });
  const controller = new AbortController();
  const response = h.post(ask(), { signal: controller.signal }).then(value => value.text()).catch(() => null);
  await reached; controller.abort(); await response; await pause(20);
  release(); await pause(20);
  assert.deepEqual(settled, ['cancel']);
});

// 10 Nov 2026: the line the route writes reaches the platform log whole (ops/cloud/child-diagnostics.mjs), so a warm
// answer's time can be split by step; before, the launcher's allowlist dropped it.
test('the table chat timing line the route writes passes the platform log allowlist intact', async t => {
  const timings = [];
  const ports = speechPorts({ prepare: input => {
    input.onTiming('prewarm_ms', 120); input.onTiming('warm_hit', 1); input.onTiming('reserve_warm', 1); input.onTiming('tts_started_before_ready', 1);
    input.onTiming('tts_first_byte_ms', 5); input.onTiming('worker_ready_ms', 9);
    setTimeout(() => input.onTiming('first_frame_ms', 40), 40); return ports.descriptor;
  } });
  const h = await fixture(t, { speech: ports.speech, onTiming: entry => timings.push(entry) });
  await frames(await h.post(ask({ acceptsSpeechStream: true })));
  for (let i = 0; i < 100 && !timings.length; i++) await pause(5);
  const [line] = timings;
  assert.equal(line.reserveWarm, true); assert.equal(line.ttsStartedBeforeReady, true);
  const forwarded = JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'shared_room_chat_timing', ...line })));
  assert.deepEqual(forwarded, { event: 'shared_room_chat_timing', source: 'game', ...line });
  // A failed question's line too, with its public code.
  const failed = [], g = await fixture(t, { onTiming: entry => failed.push(entry), decide: async () => { throw Object.assign(Error('x'), { code: 'product_speech_timeout', statusCode: 504 }); } });
  await (await g.post(ask())).text();
  assert.equal(failed[0].error, 'product_speech_timeout');
  assert.deepEqual(JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'shared_room_chat_timing', ...failed[0] }))),
    { event: 'shared_room_chat_timing', source: 'game', ...failed[0] });
});

// 11 Nov 2026: the timing line of an answer that became text only says why, and why the lane did not admit.
test('a spoken answer that became text only: the timing line names the failure\'s own code and the lane\'s sub-reason', async t => {
  const timings = [];
  const refusal = Object.defineProperty(Object.assign(Error('drift_not_admitting'), { code: 'drift_not_admitting', statusCode: 409 }), 'driftReason', { value: 'worker_starting' });
  const ports = speechPorts({ prepare: () => { throw refusal; } });
  const h = await fixture(t, { speech: ports.speech, onTiming: entry => timings.push(entry),
    decide: async request => ({ kind: 'generatedText', requestId: request.requestId, exactText: 'Visst.' }) });
  const result = (await frames(await h.post(ask({ acceptsSpeechStream: true })))).at(-1);
  assert.equal(result.type, 'result'); assert.equal(result.speech, 'text-only'); assert.equal(result.decision.exactText, 'Visst.');
  assert.equal(JSON.stringify(result).includes('worker_starting'), false, 'the sub-reason never reaches a browser');
  for (let i = 0; i < 100 && !timings.length; i++) await pause(5);
  const [line] = timings;
  assert.equal(line.speech, 'text-only'); assert.equal(line.speechReason, 'drift_not_admitting'); assert.equal(line.speechDetail, 'worker_starting');
  const forwarded = JSON.parse(safeChildDiagnosticLine(JSON.stringify({ event: 'shared_room_chat_timing', ...line })));
  assert.deepEqual([forwarded.speechReason, forwarded.speechDetail], ['drift_not_admitting', 'worker_starting']);
});
