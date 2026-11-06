import test from 'node:test';
import assert from 'node:assert/strict';
import { addDealer, createEmptyProject, defaultPresentationLane, validateProject } from '../../../packages/presentation/contracts/studio-model.mjs';
import { createRegisteredIdlePolicy, registeredIdleInventory, registeredIdlePolicy } from '../../../packages/presentation/runtime/registered-idle-policy.mjs';
import { selectRegisteredIdleRule } from '../../../services/game/presentation/presentation-selection.mjs';
import { createLiveIdleController } from '../../../packages/presentation/runtime/live-idle.mjs';
import { captureFrozenPresentation } from '../../../packages/presentation/server/frozen-presentation-capture.mjs';
import { frozenPlaybackProject } from '../../../packages/presentation/contracts/frozen-dealer-playback.mjs';

const uuid = n => '20000000-0000-4000-8000-' + String(n).padStart(12, '0');
function fixture() {
  const project = addDealer(createEmptyProject(), 'linnea', 'Linnea');
  const line = project.lines.find(row => row.dealerId === 'linnea' && row.eventId === 'idle.ready');
  line.variants[0].videoGenerationId = uuid(1);
  const policy = createRegisteredIdlePolicy({ dealerId: 'linnea', baselineVideoId: uuid(1), durationMs: 1000 });
  policy.variants = [{ videoId: uuid(2), durationMs: 1000, use: 'rules', automatic: null }];
  project.dealerIdlePolicies = [{ dealerId: 'linnea', policy }];
  project.triggers.push({ id: 'idle.box3', label: 'Publicerad plats', category: 'deterministic', path: 'event.box', op: 'eq', value: 3 });
  line.variants.push({ ...structuredClone(line.variants[0]), id: 'linnea.idle.ready.rule1', label: 'Egen reaktion',
    priority: 50, triggerIds: ['idle.box3'], videoGenerationId: uuid(2), selection: { rules: true, random: false, model: false } });
  const records = [1, 2].map(n => ({ id: uuid(n), sha256: String(n).repeat(64), size: 1024, contentType: 'video/mp4',
    pathname: 'croupier/media/dealers/linnea/review/uploads/' + uuid(n) + '/' + String(n).repeat(64) + '.mp4',
    classification: { dealerId: 'linnea', eventId: 'idle.ready', kind: 'idle', role: n === 1 ? 'standard' : 'alternative',
      situation: '', label: 'Egen grundloop', notes: '', compositing: { mode: 'green-screen', threshold: .2, softness: .1, despill: 0 } } }));
  const inventory = { families: [], videos: records.map(row => ({ id: row.id, sha256: row.sha256, bytes: row.size,
    dealer: 'linnea', classification: row.classification, available: true, integrity: 'verified' })) };
  const sourceEvent = { ...structuredClone(project.events.find(row => row.id === 'deal.player.centre').exampleEvent), box: 3 };
  const select = (patch = {}) => selectRegisteredIdleRule({ project, dealerId: 'linnea', sourceEvent, mode: 'rules', ...patch }, { inventory });
  return { project, line, policy, records, inventory, sourceEvent, select };
}
function controllerFixture() {
  const f = fixture();
  let clock = 0;
  const controller = createLiveIdleController({ policy: f.policy, inventory: registeredIdleInventory(f.inventory, { dealerId: 'linnea', policy: f.policy }),
    dealerId: 'linnea', now: () => clock, initialScene: { active: true } });
  return { ...f, controller, at: value => { clock = value; },
    offer: (id = 'rule-1', expiresAt = clock + 10000, options = { use: 'rules' }) => controller.offerVariant({ videoId: uuid(2), requestId: id, expiresAt }, options),
    complete: () => { const clip = controller.snapshot().clip; controller.presented(clip.playId); clock += 1000; return controller.completed(clip.playId).clip; } };
}

test('saved explicit idle rule matches only the received public game event and leaves project untouched', () => {
  const f = fixture(), before = JSON.stringify(f.project);
  assert.deepEqual(f.select(), { videoId: uuid(2), variantId: 'linnea.idle.ready.rule1', reason: 'deterministic_rules' });
  assert.equal(f.select({ sourceEvent: { ...f.sourceEvent, box: 4 } }), null);
  assert.equal(JSON.stringify(f.project), before);
  for (const mode of ['off', 'random', 'shadow']) assert.equal(f.select({ mode }), null);
  // OpenClaw (active) is a superset of Regler: the same saved rule runs there too.
  assert.deepEqual(f.select({ mode: 'active' }), f.select());
  for (const sourceEvent of [{ type: 'idle' }, { type: 'speak', line: 'goodluck' }]) assert.equal(f.select({ sourceEvent }), null);
  assert.equal(f.select({sourceEvent:{type:'turn',box:3,handIndex:0,legalActions:['stand']}}).videoId,uuid(2));
});

test('no explicit trigger, selection, policy role, baseline or compatible own media means no idle rule', () => {
  const changes = [
    f => f.line.variants[1].triggerIds = [],
    f => f.line.variants[1].selection.rules = false,
    f => f.policy.variants[0].use = 'manual',
    f => f.policy.variants[0].use = 'openclaw',
    f => f.policy.variants = [],
    f => f.line.variants[0].videoGenerationId = null,
    f => f.inventory.videos[0].available = false,
    f => f.inventory.videos[1].available = false,
    f => f.inventory.videos[1].dealer = 'astrid',
    f => f.inventory.videos[1].classification.eventId = 'speak.goodluck',
  ];
  for (const change of changes) { const f = fixture(); change(f); assert.equal(f.select(), null); }
});

test('rule selection keeps common priority ordering including the unconditional baseline', () => {
  const f = fixture();
  f.line.variants[1].priority = -1;
  assert.equal(f.select(), null);
  f.line.variants[1].priority = 50;
  f.line.variants.push({ ...structuredClone(f.line.variants[1]), id: 'linnea.idle.ready.aaa', priority: 60 });
  assert.equal(f.select().variantId, 'linnea.idle.ready.aaa');
});

test('simulated context never becomes a production rule and hidden cards stay projected out', () => {
  const f = fixture(), trigger = f.project.triggers.find(row => row.id === 'idle.box3');
  Object.assign(trigger, { path: 'context.chat.signal', category: 'social', value: 'none' });
  assert.equal(f.select(), null, 'even the default no-chat signal is not observed evidence');
  Object.assign(trigger, { path: 'event.card.r', category: 'deterministic', value: 'A' });
  const sourceEvent = structuredClone(f.project.events.find(row => row.id === 'deal.dealer').exampleEvent);
  sourceEvent.faceDown = true; sourceEvent.card = { r: 'A', s: '♠' };
  assert.equal(f.select({ sourceEvent }), null);
  sourceEvent.faceDown = false;
  assert.equal(f.select({ sourceEvent }).videoId, uuid(2));
  const reveal = structuredClone(f.project.events.find(row => row.id === 'reveal.dealer').exampleEvent);
  reveal.card = { r: 'A', s: '♠' };
  assert.equal(f.select({ sourceEvent: reveal }).videoId, uuid(2));
});

test('published rule, trigger and idle media stay frozen after draft changes', () => {
  const f = fixture(), lane = defaultPresentationLane('linnea');
  f.project.lanes=[lane];
  lane.id = 'johns-linnea'; lane.dealers = ['linnea'];
  lane.layers.dealer = { enabled: true, default: 'linnea', allowed: ['linnea'] };
  validateProject(f.project);
  const captured = captureFrozenPresentation({ snapshot: {
    projectDocument: { kind: 'project', revision: f.project.revision, value: f.project },
    administrationDocument: { kind: 'administration', revision: 'admin-1', value: { rooms: [] } },
    mediaRows: f.records.map(row => ({ ...row, revision: 'media-1' })),
  }, inventory: f.inventory, selectedLaneIds: [lane.id], requiredIdleDealerIds: ['linnea'] });
  const project = frozenPlaybackProject(captured.presentation.playback, {
    registeredDealers: captured.presentation.registeredDealers, projectRevision: captured.presentation.projectRevision });
  f.policy.variants[0].use = 'manual'; f.project.triggers.find(row => row.id === 'idle.box3').value = 4;
  assert.equal(selectRegisteredIdleRule({ project, dealerId: 'linnea', sourceEvent: f.sourceEvent, mode: 'rules' }, { inventory: f.inventory }).videoId, uuid(2));
});

test('a matching rule waits for action completion and a complete base boundary then resumes the same own base', () => {
  const h = controllerFixture(), c = h.controller;
  const result = h.select();
  assert.equal(result.videoId, uuid(2));
  assert.equal(c.updateScene({ actionBusy: true }).state, 'blocked');
  assert.equal(h.offer('while-busy'), false);
  assert.equal(c.updateScene({ actionBusy: false }).clip.videoId, uuid(1));
  assert.equal(h.offer('after-action'), true);
  assert.equal(c.snapshot().clip.videoId, uuid(1), 'offer cannot interrupt the current base');
  const variation = h.complete();
  assert.equal(variation.videoId, uuid(2)); assert.equal(variation.reason, 'rules');
  assert.equal(h.complete().videoId, uuid(1));
  assert.equal(h.offer('quota'), false, 'same rolling quota applies to rule and OpenClaw reactions');
});

test('missing explicit trigger leaves the controller on the base with no timer-created reaction', () => {
  const h = controllerFixture();
  h.line.variants[1].triggerIds = [];
  assert.equal(h.select(), null);
  for (let index = 0; index < 65; index++) assert.equal(h.complete().videoId, uuid(1));
  assert.equal(h.offer('wrong-use', 75000, { use: 'openclaw' }), false);
  assert.equal(h.offer('wrong-mode', 75000, { use: 'automatic' }), false);
});

test('rule offers expire, obey speech gates and are invalidated by scene revision or mode change', () => {
  for (const patch of [{ speechReady: true }, { speechPlaying: true }, { visible: false }, { active: false }]) {
    const h = controllerFixture(); h.controller.updateScene(patch); assert.equal(h.offer(), false);
  }
  const expired = controllerFixture();
  assert.equal(expired.offer('expire', 500), true);
  assert.equal(expired.complete().videoId, uuid(1));
  const selected = controllerFixture(); selected.offer('selected', 2000); selected.complete(); selected.at(2001);
  assert.equal(selected.controller.started(selected.controller.snapshot().clip.playId).clip.videoId, uuid(1));
  const revision = controllerFixture(); revision.offer(); revision.complete();
  assert.equal(revision.controller.updateScene({ revision: 'new' }).clip.videoId, uuid(1));
  const queued = controllerFixture(); queued.offer(); queued.controller.clearOffers();
  assert.equal(queued.complete().videoId, uuid(1));
  const chosen = controllerFixture(); chosen.offer(); chosen.complete();
  assert.equal(chosen.controller.clearOffers().clip.videoId, uuid(1));
  const playing = controllerFixture(); playing.offer(); const clip = playing.complete();
  playing.controller.presented(clip.playId);
  assert.equal(playing.controller.clearOffers().clip.videoId, uuid(2), 'mode change does not cut already started media');
  assert.equal(playing.complete().videoId, uuid(1));
});


test('only an explicit dealer policy is used, even if a legacy global policy matches its baseline',()=>{
  const f=fixture();f.project.idlePolicy={...structuredClone(f.policy),familyId:'astrid/idle.ready/ready'};
  assert.equal(registeredIdlePolicy(f.project,'astrid'),null,'no unrelated default policy without its bound base');
  f.project.lines.push({...structuredClone(f.line),dealerId:'astrid'});
  assert.equal(registeredIdlePolicy(f.project,'astrid'),null,'a matching legacy baseline cannot reactivate the retired global policy');
  assert.equal(registeredIdlePolicy(f.project,'linnea'),f.policy);
  assert.equal(registeredIdlePolicy(f.project,'nora'),null);
  const own={...structuredClone(f.project.idlePolicy),variants:[]};
  f.project.dealerIdlePolicies.push({dealerId:'astrid',policy:own});
  assert.equal(registeredIdlePolicy(f.project,'astrid'),own,'explicit dealer policy has precedence');
});

// Game events trigger OpenClaw for an idle reaction without chat (the shared table has none).
// The Director is a local stub here: no Gateway, no network.
import { createIdleAdviceService, idleGameEvent } from '../../../packages/presentation/server/idle-advice.mjs';
import { normalizeInput, prepareDecision, finalizeDecision, SOURCE_TYPES } from '../../../packages/director/engine.mjs';
import { buildRuntimeCatalog } from '../../../packages/presentation/contracts/studio-model.mjs';
import { isDealerId } from '../../../packages/presentation/contracts/dealer-identity.mjs';
import { selectSharedRoomPresentation } from '../../../services/game/shared-room/shared-room-presentation-selection.mjs';
import { createSharedRoomChatReactions } from '../../../services/game/shared-room/shared-room-chat-reactions.mjs';
import { remoteRequest } from '../../../packages/presentation/server/director-transport.mjs';
import { currentChatReaction } from '../../../packages/presentation/contracts/shared-room-chat-reaction.mjs';
import { createHash } from 'node:crypto';

const settle = (hands, dealerTotal = 19) => ({ type: 'settle', dealerTotal, dealerBlackjack: false, hands });
const hand = (outcome, stake = 10, returned = { win: 20, blackjack: 25, push: 10, lose: 0 }[outcome]) => ({ box: 3, stake, returned, outcome });
// remoteAfterMs: a remote Director that answers after this long, through the engine's real transport and its
// production settings (2.2 s advice time); its fetch honours the abort signal as a network request does.
function delayedDirectorFetch(delayMs, answer) {
  return async (url, options) => {
    const body = JSON.parse(options.body);
    const prepared = prepareDecision(body.catalog, { ...body.input, mode: 'active' });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, delayMs);
      options.signal?.addEventListener('abort', () => { clearTimeout(timer); reject(options.signal.reason); }, { once: true });
    });
    return Response.json({ advice: { requestId: prepared.requestId, catalogRevision: prepared.catalogRevision, variantId: answer(prepared) },
      provider: { status: 'responded', contextContractVersion: 2, observedChatMessages: prepared.context.observedChat?.messages.length ?? 0 } });
  };
}
function adviceFixture({ answer = prepared => prepared.eligible.find(row => row.priority === 10)?.id ?? null, prepare = () => {}, remoteAfterMs = null } = {}) {
  const f = fixture();
  f.policy.variants[0].use = 'openclaw'; f.policy.variants[0].description = 'jublar kort med händerna';
  prepare(f);
  validateProject(f.project);
  for (const video of f.inventory.videos) video.fileName = video.id + '.mp4';
  const idleInventory = registeredIdleInventory(f.inventory, { dealerId: 'linnea', policy: f.policy });
  const asked = [];
  const director = { normalizeInput, prepareDecision, finalizeDecision, SOURCE_TYPES, remoteRequest: remoteAfterMs === null ? () => assert.fail('no remote Director') : remoteRequest,
    askDirector: async prepared => { asked.push(prepared);
      return { advice: { requestId: prepared.requestId, catalogRevision: prepared.catalogRevision, variantId: answer(prepared) },
        provider: { status: 'responded', contextContractVersion: 2, observedChatMessages: prepared.context.observedChat?.messages.length ?? 0 } }; } };
  const service = createIdleAdviceService({ director, projectModel: { buildRuntimeCatalog, validateProject, registeredIdlePolicy, isDealerId },
    settings: remoteAfterMs === null ? {} : { remoteUrl: 'https://director.invalid', remoteToken: 'fixture-token', adviceTimeoutMs: 2200 },
    videoRegistry: idleInventory, ...(remoteAfterMs === null ? {} : { fetchImpl: delayedDirectorFetch(remoteAfterMs, answer) }) });
  // As the shared-table selection calls it; an HTTP body never carries committedEvent.
  const advise = (body, options = {}) => service(body, { committedEvent: true, ...options });
  return { ...f, idleInventory, asked, service, advise };
}
const gameBody = (f, event, patch = {}) => ({ requestId: 'game-1', project: structuredClone(f.project), dealerId: 'linnea', mode: 'active',
  sourceRef: { kind: 'game-event', channel: 'room:a', revision: 4, messageId: 'event:1', at: new Date().toISOString(), event: idleGameEvent(event) },
  gameEvent: event, ...patch });

function chatReactionFixture({ mode = 'active', change = () => {}, fresh = value => value, answer, capture = { configVersion: 'config-a', windowId: 'window-a' }, remoteAfterMs = null, log = null } = {}) {
  const f = adviceFixture({ answer, remoteAfterMs });
  change(f);
  const context = { binding: { operatorId: 'company-a', roomId: 'room-a', actorId: 'alice', sessionId: 'session-a', packageRevision: 7 }, dealerId: 'linnea',
    presentationContext: { operatorSlug: 'north', roomId: 'room-a', packageRevision: 7, dealerId: 'linnea' },
    snapshot: { roomId: 'room-a', configVersion: 'config-a', windowId: 'window-a', roundId: 'round-a', presentationVer: 4, me: { active: true } } };
  const frozen = { project: f.project, projectRevision: 'frozen-7', idlePolicy: f.policy, idleInventory: f.idleInventory, lane: { openclaw: { idle: mode } } };
  const reads = [], released = [];
  const service = {
    withActiveRoomPresentation: async (request, select) => {
      reads.push(request);
      // The session's grant answers without SQL when it has one; the config and window are checked in the selector.
      assert.equal(request.reuseGrant, true); assert.equal(request.expected, undefined);
      assert.deepEqual(request.presentationContext, context.presentationContext);
      return select(capture, { signal: request.signal, frozenDealerContext: { resolve: async () => frozen } });
    }, chatMember: async () => fresh(structuredClone(context)),
  };
  const react = createSharedRoomChatReactions({ service, adviseIdle: f.service, log });
  return { ...f, context, react, reads, released, run: () => react({ request: {}, context, questionLineId: 'q-' + 'a'.repeat(24),
    message: 'Hej Linnea!', reply: 'Hej, välkommen!', signal: new AbortController().signal, onNoPhrase: () => released.push(f.asked.length) }) };
}

test('a room chat reaction reads from the session grant, refuses another config or window, and reports a phrase miss before the model', async () => {
  const f = chatReactionFixture();
  assert.equal((await f.run()).videoId, uuid(2));
  assert.equal(f.reads.length, 1); assert.deepEqual(f.released, [0], 'no phrase matched: released once, before the model was asked');
  for (const capture of [{ configVersion: 'config-b', windowId: 'window-a' }, { configVersion: 'config-a', windowId: 'window-b' }]) {
    const stale = chatReactionFixture({ capture });
    assert.equal(await stale.run(), null); assert.equal(stale.asked.length, 0, 'a grant for another config or window asks nobody');
    assert.deepEqual(stale.released, [0]);
  }
  const off = chatReactionFixture({ mode: 'off' }); assert.equal(await off.run(), null); assert.deepEqual(off.released, [0]);
});

test('room chat advice has its own time: a 4 s answer becomes a reaction, a 9 s one a logged timeout; turn and result advice keep theirs', async () => {
  const logs = { slow: [], late: [] };
  const slow = chatReactionFixture({ remoteAfterMs: 4000, log: entry => logs.slow.push(entry) });
  const late = chatReactionFixture({ remoteAfterMs: 9000, log: entry => logs.late.push(entry) });
  const game = adviceFixture({ remoteAfterMs: 4000 });
  const timed = async work => { const started = performance.now(); const value = await work; return { value, ms: performance.now() - started }; };
  const [received, missed, turn] = await Promise.all([timed(slow.run()), timed(late.run()),
    timed(game.advise(gameBody(game, settle([hand('win')]))))]);
  // 4 s: received; the chat confirms it against a fresh read and sends it to the room (shared-room-chat.mjs).
  assert.equal(received.value?.videoId, uuid(2));
  assert.ok(currentChatReaction(received.value, slow.context.snapshot, slow.context.presentationContext, Date.now()), 'still current for the room');
  assert.deepEqual(logs.slow.map(({ outcome, provider, mode }) => ({ outcome, provider, mode })), [{ outcome: 'candidate', provider: 'responded', mode: 'active' }]);
  assert.ok(logs.slow[0].adviceMs >= 3900 && logs.slow[0].adviceMs < 5000, String(logs.slow[0].adviceMs));
  // 9 s: the engine's request stops at 6.5 s, inside the reaction's 8 s; one closed timeout line, no text or IDs.
  assert.equal(missed.value, null);
  assert.ok(missed.ms >= 6400 && missed.ms < 8000, String(Math.round(missed.ms)));
  assert.deepEqual(logs.late.map(({ outcome, provider }) => ({ outcome, provider })), [{ outcome: 'timeout', provider: 'remote_unavailable_baseline' }]);
  assert.deepEqual(Object.keys(logs.late[0]).sort(), ['adviceMs', 'mode', 'outcome', 'provider', 'totalMs']);
  assert.doesNotMatch(JSON.stringify([logs.slow, logs.late]), /Hej|välkommen|q-a|room-a|alice|linnea|2000000/);
  // Turn and result advice keep the configured 2.2 s (3.7 s request): a 4 s answer is cut off.
  assert.equal(turn.value.provider, 'remote_unavailable_baseline'); assert.equal(turn.value.videoId, null);
  assert.ok(turn.ms >= 3600 && turn.ms < 3990, String(Math.round(turn.ms)));
});

test('admitted room chat selects exact frozen media by description, never by a versioned filename; game events share its budget', async () => {
  const f = chatReactionFixture();
  f.idleInventory.videos[1].fileName = 'v99-arg.mp4';
  const result = await f.run();
  assert.equal(result.videoId, uuid(2)); assert.equal(result.sha256, '2'.repeat(64));
  assert.deepEqual(result.presentationContext, f.context.presentationContext);
  assert.equal(f.asked.length, 1); assert.equal(f.asked[0].node.id, 'room-chat.linnea');
  assert.equal(f.asked[0].eligible.find(row => row.priority === 10).label, 'jublar kort med händerna');
  assert.deepEqual(f.asked[0].context.observedChat.messages.map(row => row.text), ['Hej Linnea!', 'Hej, välkommen!']);
  const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const body = gameBody(f, settle([hand('win')]));
  body.sourceRef.channel = 'room:' + digest('room-a').slice(0,32);
  const limited = await f.service(body, { committedEvent: true, ledgerScope: digest(['company-a','room-a']) });
  assert.equal(limited.provider, 'idle_advice_rate_limited_baseline'); assert.equal(f.asked.length, 1);
});

test('room chat excludes undescribed/manual/unavailable clips and modes, and suppresses shadow, abstention and stale recipients', async () => {
  for (const long of ['message','reply']) {
    const f=chatReactionFixture();
    assert.equal(await f.react({request:{},context:f.context,questionLineId:'q-'+'a'.repeat(24),message:'Hej!',reply:'Välkommen!',
      [long]:'x'.repeat(601)}),null,'incomplete observations abstain instead of truncating a sentence');
    assert.equal(f.asked.length,0);
  }
  for (const change of [f => delete f.policy.variants[0].description, f => f.policy.variants[0].description = f.idleInventory.videos[1].fileName,
    f => { f.idleInventory.videos[1].label = 'nick-v4'; f.policy.variants[0].description = 'nick-v4'; },
    f => f.policy.variants[0].use = 'manual', f => f.idleInventory.videos[1].available = false]) {
    const f = chatReactionFixture({ change }); assert.equal(await f.run(), null); assert.equal(f.asked.length, 0);
  }
  for (const mode of ['off','rules','random']) { const f = chatReactionFixture({ mode }); assert.equal(await f.run(), null); assert.equal(f.asked.length, 0); }
  for (const options of [{ mode: 'shadow' }, { answer: () => null },
    { fresh: c => ({ ...c, snapshot: { ...c.snapshot, roundId: 'new-round' } }) },
    { fresh: c => ({ ...c, snapshot: { ...c.snapshot, configVersion: 'new-config' } }) },
    { fresh: c => ({ ...c, binding: { ...c.binding, sessionId: 'other' } }) },
    { fresh: c => ({ ...c, binding: { ...c.binding, operatorId: 'other' } }) },
    { fresh: c => ({ ...c, binding: { ...c.binding, packageRevision: 8 } }) }]) {
    const f = chatReactionFixture(options); assert.equal(await f.run(), null); assert.equal(f.asked.length, 1);
  }
  const f = chatReactionFixture(); await f.run();
  const prepared = f.asked[0];
  const body = { requestId: 'forged', project: f.project, dealerId: 'linnea', mode: 'active', sourceRef: {
    kind: 'room-chat', channel: 'room:a', revision: 4, messageId: 'm', at: prepared.context.observedChat.before }, observedChat: prepared.context.observedChat };
  await assert.rejects(f.service(body), /idle_advice_invalid_source/, 'HTTP cannot assert committedChat');
});

test('a committed turn or settlement is named for its idle reaction; stakes size the win only', () => {
  assert.equal(idleGameEvent({ type: 'turn', box: 3, handIndex: 0, legalActions: ['stand'] }), 'turn');
  assert.equal(idleGameEvent(settle([hand('blackjack'), hand('lose')])), 'blackjack');
  assert.equal(idleGameEvent(settle([hand('win')], 24)), 'dealer-bust');
  // returned includes the stake: even money is small, 3:2 or better on the whole stake is big.
  assert.equal(idleGameEvent(settle([hand('win', 10, 20)])), 'win-small');
  assert.equal(idleGameEvent(settle([hand('win', 10, 25)])), 'win-big');
  assert.equal(idleGameEvent(settle([hand('win'), hand('win', 20, 40)])), 'win-small');
  assert.equal(idleGameEvent(settle([hand('win', 10, 60), hand('lose')])), 'win-big');
  assert.equal(idleGameEvent(settle([hand('win'), hand('lose')])), 'win-small');
  assert.equal(idleGameEvent(settle([hand('push'), hand('push')])), 'push');
  assert.equal(idleGameEvent(settle([hand('lose'), hand('push')])), 'lose');
  for (const event of [{ type: 'deal' }, { type: 'idle' }, settle([]), null]) assert.equal(idleGameEvent(event), null);
});

test('OpenClaw answers a game event without chat: active returns the clip, shadow only the would-be choice', async () => {
  const event = settle([hand('win', 10, 25), hand('win', 20, 50)]);
  for (const mode of ['active', 'shadow']) {
    const f = adviceFixture(), result = await f.advise(gameBody(f, event, { mode }));
    assert.equal(result.provider, 'responded');
    assert.deepEqual([result.videoId, result.wouldChooseId], [mode === 'active' ? uuid(2) : null, uuid(2)]);
    assert.deepEqual(result.contextReceipt, { contractVersion: 2, observedChatMessages: 0 });
    const sent = f.asked[0];
    assert.equal(sent.node.id, 'idle-reaction.win-big.linnea');
    assert.deepEqual(sent.event, { type: 'settle', dealerTotal: 19, dealerBlackjack: false, hands: [{ box: 3, outcome: 'win' }, { box: 3, outcome: 'win' }] },
      'the Director sees the public result, never stakes or returns');
    assert.equal(sent.context.observedChat, undefined);
    assert.match(sent.eligible.find(row => row.priority === 10).label, /jublar kort med händerna/);
  }
  const abstains = adviceFixture({ answer: () => null });
  assert.equal((await abstains.advise(gameBody(abstains, event))).videoId, null);
});

test('a game event must be a committed turn or settlement whose name matches; nothing reaches the Director otherwise', async () => {
  const f = adviceFixture(), event = settle([hand('win')]);
  const refused = [
    gameBody(f, event, { gameEvent: settle([hand('lose')]) }),
    gameBody(f, { type: 'deal', to: 'dealer', box: null, faceDown: true, clip: { action: 'deal-dealer' }, card: null }),
    { ...gameBody(f, event), sourceRef: { ...gameBody(f, event).sourceRef, event: 'player-joined' } },
    (({ gameEvent, ...rest }) => rest)(gameBody(f, event)),
    gameBody(f, event, { observedChat: { source: 'native-observation', before: new Date().toISOString(), messages: [] } }),
    gameBody(f, event, { mode: 'rules' }),
  ];
  for (const body of refused) await assert.rejects(f.advise(body), /idle_advice_invalid/);
  // The idle-advice HTTP routes pass client bodies without committedEvent: a claimed game event is refused.
  await assert.rejects(f.service(gameBody(f, event)), /idle_advice_invalid_request/);
  await assert.rejects(f.advise({ ...gameBody(f, event), sourceRef: { ...gameBody(f, event).sourceRef, kind: 'renderer-idle' } }), /idle_advice_invalid_source/);
  assert.equal(f.asked.length, 0);
});

function sharedRoomFixture(idleMode, adviseIdle, { publishedAt = Date.now(), prepare } = {}) {
  const f = adviceFixture({ prepare }), context = { operatorSlug: 'north', roomId: 'room-a', packageRevision: 7, dealerId: 'linnea' };
  const frozen = { context, dealer: { id: 'linnea' }, project: f.project, inventory: { videos: structuredClone(f.inventory.videos), families: [] },
    idleInventory: f.idleInventory, projectRevision: 'frozen-7', configurationSource: 'operator-package-v3', lane: { openclaw: { idle: idleMode } } };
  const material = { revision: 'casual-' + 'a'.repeat(16), dealerId: 'linnea', language: 'sv', leadMs: 1000, cardMs: 1000,
    media: f.records.map(row => ({ id: row.id, sha256: row.sha256 })) };
  const logged = [];
  const run = async (sourceEvent, playerId = 'alice') => selectSharedRoomPresentation({
    capture: { sourceEvent, published: [sourceEvent], material, version: 4, roomId: 'room-a', talkId: 'talk-4', language: 'sv', presentationContext: context, packageRevision: 7, publishedAt },
    body: { dealerId: 'linnea', mode: idleMode, version: 4, event: sourceEvent, presentationContext: context, sharedRoom: { roomId: 'room-a', ver: 4, talkId: 'talk-4' } },
    frozenDealerContext: { resolve: async () => frozen, publicVideo: () => null }, select: async () => assert.fail('no media for a game event'),
    request: null, playerId, signal: new AbortController().signal, adviseIdle: adviseIdle ?? ((body, options) => f.service(body, options)), log: entry => logged.push(entry) });
  return { f, run, logged };
}

test('the shared table asks OpenClaw at turn and settlement when idle is active or shadow, and never otherwise', async () => {
  const turn = { type: 'turn', box: 3, handIndex: 0, legalActions: ['hit', 'stand'] }, won = settle([hand('blackjack')]);
  for (const mode of ['active', 'shadow']) for (const event of [turn, won]) {
    const s = sharedRoomFixture(mode), answer = await s.run(event);
    assert.equal(answer.video, null);
    assert.deepEqual({ ...answer.idleAdvice, expiresAt: typeof answer.idleAdvice.expiresAt },
      { requestId: answer.decision.requestId, mode, event: idleGameEvent(event), videoId: mode === 'active' ? uuid(2) : null, wouldChooseId: uuid(2),
        provider: 'responded', expiresAt: 'string', version: 4, presentationContext: { operatorSlug: 'north', roomId: 'room-a', packageRevision: 7, dealerId: 'linnea' } });
    assert.equal(s.f.asked[0].node.id, `idle-reaction.${idleGameEvent(event)}.linnea`);
    assert.deepEqual(s.logged.map(row => [row.event, row.mode, row.reaction, row.videoId, row.wouldChooseId]),
      [['idle_game_event_advice', mode, idleGameEvent(event), mode === 'active' ? uuid(2) : null, uuid(2)]]);
    assert.equal(JSON.stringify(s.logged).includes('alice'), false, 'the log names no player');
  }
  for (const mode of ['off', 'rules', 'random']) {
    const s = sharedRoomFixture(mode, () => assert.fail('no OpenClaw call in mode ' + mode)), answer = await s.run(won);
    assert.equal(Object.hasOwn(answer, 'idleAdvice'), false);assert.equal(s.logged.length, 0);
  }
  // Optional advice: a provider failure leaves the committed event's answer intact.
  const failing = sharedRoomFixture('active', async () => { throw new Error('gateway down'); }), answer = await failing.run(won);
  assert.equal(Object.hasOwn(answer, 'idleAdvice'), false);assert.deepEqual(answer.decision.sourceEvent, won);
});

test('one Director call per room and event: four players at the table share its answer', async () => {
  const won = settle([hand('win', 10, 25)]), s = sharedRoomFixture('active');
  const answers = await Promise.all(['alice', 'bob', 'cleo', 'dana'].map(player => s.run(won, player)));
  assert.equal(s.f.asked.length, 1, 'the players share one Director call');
  for (const answer of answers) {
    assert.equal(answer.idleAdvice.videoId, uuid(2));assert.equal(answer.idleAdvice.provider, 'responded');
    assert.equal(answer.idleAdvice.requestId, answer.decision.requestId, 'each player binds the answer to its own request');
  }
  assert.equal(new Set(answers.map(answer => answer.decision.requestId)).size, 4);
});

test('the 30 s limit counts from the event\'s publication, not from the request', async () => {
  const won = settle([hand('win', 10, 25)]);
  const old = sharedRoomFixture('active', undefined, { publishedAt: Date.now() - 31000 }), answer = await old.run(won);
  assert.equal(Object.hasOwn(answer, 'idleAdvice'), false);assert.equal(old.f.asked.length, 0, 'an old event never reaches the Director');
  const unknown = sharedRoomFixture('active', undefined, { publishedAt: null });
  assert.equal(Object.hasOwn(await unknown.run(won), 'idleAdvice'), false, 'no publication time, no advice');
  assert.equal(unknown.f.asked.length, 0);
  const fresh = sharedRoomFixture('active', undefined, { publishedAt: Date.now() - 1000 });
  assert.equal((await fresh.run(won)).idleAdvice.videoId, uuid(2));
});

// One environment with all three idle clip choices: uuid(2) OpenClaw (adviceFixture), uuid(3) Vid spelhändelse
// (the saved rule for box 3) and uuid(4) Ibland · intervall.
function threeClips(f) {
  for (const n of [3, 4]) {
    const record = { ...structuredClone(f.records[1]), id: uuid(n), sha256: String(n).repeat(64),
      pathname: 'croupier/media/dealers/linnea/review/uploads/' + uuid(n) + '/' + String(n).repeat(64) + '.mp4' };
    f.records.push(record);
    f.inventory.videos.push({ id: record.id, sha256: record.sha256, bytes: record.size, dealer: 'linnea',
      classification: record.classification, available: true, integrity: 'verified' });
  }
  f.policy.variants.push({ videoId: uuid(3), durationMs: 1000, use: 'rules', automatic: null },
    { videoId: uuid(4), durationMs: 1000, use: 'automatic', automatic: { averageEveryMs: 5000, jitterMs: 0, cooldownMs: 0, maxPerMinute: 12 } });
  f.line.variants.find(row => row.id === 'linnea.idle.ready.rule1').videoGenerationId = uuid(3);
}

test('OpenClaw (active) keeps each clip\'s own choice: event rules first, OpenClaw only among its own clips, interval clips by themselves', async () => {
  const turn = { type: 'turn', box: 3, handIndex: 0, legalActions: ['hit', 'stand'] }, won = settle([hand('win', 10, 25)]);
  // Vid spelhändelse: the matching rule plays, and OpenClaw is neither asked nor logged.
  const ruled = sharedRoomFixture('active', undefined, { prepare: threeClips }), first = await ruled.run(turn);
  assert.deepEqual([first.idleRule.videoId, first.idleRule.mode], [uuid(3), 'active']);
  assert.equal(Object.hasOwn(first, 'idleAdvice'), false);
  assert.equal(ruled.f.asked.length, 0);assert.equal(ruled.logged.length, 0);
  // No rule matches a settlement: OpenClaw chooses, and only among the clips marked OpenClaw.
  const asked = sharedRoomFixture('active', undefined, { prepare: threeClips }), second = await asked.run(won);
  assert.equal(second.idleRule, null);assert.equal(second.idleAdvice.videoId, uuid(2));
  assert.deepEqual(asked.f.asked[0].node.variants.map(row => row.id).sort(),
    ['linnea.idle.ready.file-' + uuid(2), 'linnea.idle.ready.standard'], 'neither the rule nor the interval clip is an OpenClaw candidate');
  // Regler keeps its rule; shadow never plays one.
  assert.equal((await sharedRoomFixture('rules', undefined, { prepare: threeClips }).run(turn)).idleRule.videoId, uuid(3));
  assert.equal((await sharedRoomFixture('shadow', undefined, { prepare: threeClips }).run(turn)).idleRule, null);
  // Ibland · intervall: the live idle plays the interval clip on its own schedule; it has no mode.
  const f = adviceFixture({ prepare: threeClips });
  let clock = 0;
  const controller = createLiveIdleController({ policy: f.policy, inventory: registeredIdleInventory(f.inventory, { dealerId: 'linnea', policy: f.policy }),
    dealerId: 'linnea', now: () => clock, initialScene: { active: true } });
  const played = new Set();
  for (let step = 0; step < 60; step++) {
    const clip = controller.snapshot().clip;played.add(clip.videoId);
    controller.presented(clip.playId);clock += 1000;controller.completed(clip.playId);
  }
  assert.ok(played.has(uuid(4)), 'the interval clip plays by itself');
  assert.equal(played.has(uuid(2)) || played.has(uuid(3)), false, 'rule and OpenClaw clips play only when offered');
});
