import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { ENGINE_SIGNALS, assertEngineSignalsContract, engineSlotFor, engineSignalFields } from '../../../packages/presentation/contracts/engine-signals.mjs';
import { presentationEvents } from '../../../services/game/presentation/partner-presentation.mjs';
import { catalogueEventId, presentationForRow } from '../../../services/game/games/blackjack/presentation/outbox-presentation.mjs';
import { PRESENTATION_CONTRACT, createTableCoordinator } from '../../../services/game/games/blackjack/table/coordinator.mjs';
import { mediaSituationForEvent } from '../../../packages/presentation/runtime/media-family-resolver.mjs';
import { SPEECH_SLOT_IDS, speechSlotEventId, speechSlotVariantId } from '../../../packages/presentation/contracts/speech-slot-bindings.mjs';
import { NATIVE_ROOM_SPEECH_SLOTS, NATIVE_ROOM_PRESENTATION_CONTRACT } from '../../../packages/presentation/contracts/native-room-game-budget.mjs';
import { BUDGET_LINE_ID } from '../../../packages/presentation/contracts/budget-line.mjs';
import { clipNamingGuide, CLIP_POSE_VARIANTS, clipPoseVariant } from '../../../packages/presentation/contracts/clip-naming.mjs';
import { filmedDealTarget, validateFilmedDealProfile } from '../../../packages/presentation/contracts/filmed-profile.mjs';
import { INHERITED_FILM_BANK_ID, STANDARD_FILM_BANK_ID, registeredFilmedProfile, registeredFilmedProfileById } from '../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import { expandStudioFilmedProfile } from '../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import { planFilmedDealSequence } from '../../../packages/presentation/runtime/filmed-deal-sequence.mjs';
import { CHAT_CLIP_INTERVAL_MS, IDLE_OFFER_TTL_MS, PROPOSED_CLIP_INTERVAL_MS, SAME_CLIP_INTERVAL_MS, createIdleOffers } from '../../../packages/presentation/runtime/idle-rotation.mjs';
import { IDLE_GAME_EVENTS, idleGameEvent, IDLE_ADVICE_LIMITS } from '../../../packages/presentation/server/idle-advice.mjs';
import { SOURCE_TYPES, MODES, CONDITION_PATHS, normalizeInput } from '../../../packages/director/engine.mjs';
import { OPENCLAW_MODES, OPENCLAW_PHASES, addDealer, addVariant, createEmptyProject, validateProject } from '../../../packages/presentation/contracts/studio-model.mjs';
import { validateRoomGameConfig, validateRoomGameMaterial } from '../../../packages/presentation/contracts/room-game-config.mjs';
import { nativeRoomFilmedPlanning } from '../../../packages/presentation/contracts/native-room-filmed-planning.mjs';
import { applyFilmedChoices } from '../../../packages/presentation/contracts/native-room-filmed-choices.mjs';
import { nativeRoomSpeechClips } from '../../../packages/presentation/server/native-room-speech-clips.mjs';
import { resolveNativeRoomGameMaterial } from '../../../packages/presentation/server/native-room-game-material.mjs';
import { readPackagePresentation } from '../../../packages/presentation/server/presentation-package.mjs';
import { canonicalStudioJson } from '../../../packages/studio-registry/server/document-contract.mjs';
import { publishedSelectionMode } from '../../../services/game/shared-room/shared-room-presentation-selection.mjs';
import { createSharedRoomChannel } from '../../../services/game/shared-room/shared-room-channel.mjs';
import { createFilmedStepReader } from '../../../services/game/shared-room/shared-room-filmed-steps.mjs';
import { selectPresentation, createIdleAdviceServer } from '../../../services/game/presentation/presentation-selection.mjs';
import { selectPendingFilmedVariant } from '../../../services/game/presentation/filmed-deal-variant.mjs';
import { mountDealerRehearsal } from '../../../services/game/public/dealer-rehearsal.mjs';
import { PRESENTATION_CAPABILITY_VERSION_HEADER, PRESENTATION_CAPABILITY_DEFAULT_VERSION } from '../../../packages/presentation/capability-contract.mjs';
import { loadRuntimeBundle } from '../../../services/openclaw/lab/deploy/runtime-bundle.mjs';
import { createLabServer } from '../../../services/openclaw/lab/src/server.mjs';
import { presentationInput } from '../../../services/game/presentation/presentation-api.mjs';
import { SPEECH_LINES } from '../../../packages/presentation/contracts/speech-lines.mjs';
import { loadPGlite, GAME_MIGRATIONS } from '../../fixtures/pglite-pool.mjs';
import { createMemoryTableStore } from '../../fixtures/blackjack/table-memory-store.mjs';
import { deterministicRandom } from '../../fixtures/blackjack/deterministic-random.mjs';
import { nativeRoomMaterialFixture } from '../../fixtures/native-room-game-material.mjs';
import { nativeRoomFilmedVariantsFixture } from '../../fixtures/native-room-filmed-variants.mjs';

// The contract (packages/presentation/contracts/engine-signals.json) must agree with the
// engine in both directions: every signal the engine emits is listed, every listed slot is
// reachable, and OpenClaw/Director read nothing outside it. The engine never imports the
// contract; this file is the binding between them.
const root = new URL('../../../', import.meta.url);
const source = path => readFileSync(new URL(path, root), 'utf8');
const sorted = values => [...values].sort();
const same = (actual, expected, message) => assert.deepEqual(sorted(actual), sorted(expected), message);
const slot = eventId => ENGINE_SIGNALS.slots.find(row => row.eventId === eventId);
const families = new Set(ENGINE_SIGNALS.slots.flatMap(row => row.situations.map(situation => `${row.eventId}/${situation}`)));
const accepts = run => { try { run(); return true; } catch { return false; } };
const studioProject = addDealer(createEmptyProject(), 'test-dealer', 'Synthetic dealer'); // nativeRoomFilmedVariantsFixture's dealer

// Delivery of slots and clip choices. A slot marked pending is listed before the PR that
// delivers it: it must be absent from the studio registry and at least one source of its clip
// choice must be missing. Once either lands, pending must be removed; without pending, the slot
// must be in the registry and every source of its clip choice must exist.
function deliveryProblems(contract, registry, exists) {
  const problems = [];
  for (const row of contract.slots) {
    if (row.pending && registry.includes(row.eventId)) problems.push(`${row.eventId} finns i studioregistret: ta bort "pending" (${row.pending})`);
    if (!row.pending && !registry.includes(row.eventId)) problems.push(`${row.eventId} saknas i studioregistret`);
  }
  for (const [name, choice] of Object.entries(contract.clipChoices)) {
    const users = contract.slots.filter(row => row.clipChoice === name), missing = (choice.sources ?? []).filter(path => !exists(path));
    if (users.length && users.every(row => row.pending)) { if (!missing.length) problems.push(`${name}: alla källfiler finns: ta bort "pending" ur ${users.map(row => row.eventId).join(', ')}`); }
    else for (const path of missing) problems.push(`${name} source ${path} saknas`);
  }
  return problems;
}
const fileExists = path => existsSync(new URL(path, root));
const studioRegistry = () => JSON.parse(source('packages/presentation/contracts/policies/studio-contract.json')).events.map(event => event.id);

// Slot names an OpenClaw runtime bundle file mentions that are neither a contract slot nor a game-fact node.
function unknownBundleSlots(files) {
  const known = new Set([...[...families].map(family => family.split('/')[0]), ...Object.values(ENGINE_SIGNALS.eventTypes).flatMap(shape => shape.catalogNodes ?? [])]);
  const unknown = [];
  for (const [name, text] of Object.entries(files)) {
    for (const token of text.match(/\b(?:speak|deal|reveal|idle|turn|settle|transition)\.[a-z][a-zA-Z.-]*[a-zA-Z]/g) ?? []) if (!known.has(token)) unknown.push(`${name}: ${token}`);
  }
  return unknown;
}

// Synthetic public views in the exact shape presentationEvents reads (services/game/presentation/partner-presentation.mjs).
const card = (r, s, shoeDraw) => ({ r, s, shoeDraw });
const EMPTY = { round: { phase: 'betting', hands: [], dealer: [] } };
function opening({ boxes = [0, 1, 2, 3, 4, 5, 6], dealerRank = '9' } = {}) {
  let draw = 0;
  const hands = boxes.map(box => ({ box, stake: 10, cards: [card('8', '♠', ++draw)] }));
  const dealer = [card(dealerRank, '♣', ++draw)];
  for (const hand of hands) hand.cards.push(card('6', '♥', ++draw));
  return { phase: 'decisions', hands, dealer, holeDraw: ++draw, active: 0, legalActions: ['hit', 'stand', 'double', 'split'] };
}
const view = round => ({ round });
function settled(prev, { hole, extraDealer = null, hand }) {
  const round = structuredClone(prev);
  round.phase = 'settled';
  round.dealer = [...round.dealer, card(hole[0], hole[1], round.holeDraw), ...(extraDealer ? [card(extraDealer[0], extraDealer[1], round.holeDraw + 1)] : [])];
  round.hands = round.hands.map(row => ({ ...row, ...hand(row) }));
  return round;
}
function generated() {
  const one = opening({ boxes: [3] }), seven = opening();
  const doubled = structuredClone(seven);
  doubled.hands[0].cards.push(card('5', '♦', 99));
  const scenarios = {
    opening: presentationEvents(EMPTY, view(seven), 'start'),
    insurance: presentationEvents(EMPTY, view({ ...opening({ dealerRank: 'A' }), phase: 'insurance' }), 'start'),
    double: presentationEvents(view(seven), view(doubled), 'act', { action: 'double' }),
    dealerblackjack: presentationEvents(view(opening({ boxes: [3], dealerRank: 'A' })), view(settled(opening({ boxes: [3], dealerRank: 'A' }), { hole: ['K', '♦'], hand: () => ({ result: 0 }) })), 'act'),
    blackjack: presentationEvents(view(one), view(settled(one, { hole: ['8', '♦'], hand: row => ({ cards: [card('A', '♠', row.cards[0].shoeDraw), card('K', '♥', row.cards[1].shoeDraw)], result: 25, splitFrom: null }) })), 'act'),
    dealerbust: presentationEvents(view(one), view(settled(one, { hole: ['8', '♦'], extraDealer: ['7', '♠'], hand: () => ({ result: 20 }) })), 'act'),
    winBig: presentationEvents(view(one), view(settled(one, { hole: ['8', '♦'], hand: row => ({ cards: [...row.cards, card('7', '♦', 98)], result: 25 }) })), 'act'),
    win: presentationEvents(view(one), view(settled(one, { hole: ['8', '♦'], hand: () => ({ result: 20 }) })), 'act'),
    push: presentationEvents(view(one), view(settled(one, { hole: ['8', '♦'], hand: () => ({ result: 10 }) })), 'act'),
    lose: presentationEvents(view(one), view(settled(one, { hole: ['8', '♦'], hand: () => ({ result: 0, busted: true }) })), 'act'),
    collect: presentationEvents(null, null, 'collect'),
  };
  return { scenarios, events: Object.values(scenarios).flat() };
}

test('the contract validates and names the engine, the outbox and the capability header exactly', () => {
  assert.deepEqual(assertEngineSignalsContract(), ENGINE_SIGNALS);
  assert.ok(Object.isFrozen(ENGINE_SIGNALS) && Object.isFrozen(ENGINE_SIGNALS.slots) && Object.isFrozen(ENGINE_SIGNALS.slots[0].situations) && Object.isFrozen(ENGINE_SIGNALS.eventTypes.deal.publicFields), 'the shared contract is frozen at every level');
  assert.throws(() => assertEngineSignalsContract({ ...structuredClone(ENGINE_SIGNALS), clipChoices: {} }), { code: 'engine_signals_contract_invalid' }, 'a contract without clip choices fails with the contract code, not a TypeError');
  assert.throws(() => assertEngineSignalsContract({ ...structuredClone(ENGINE_SIGNALS), idleReactions: { ...ENGINE_SIGNALS.idleReactions, modes: undefined } }), { code: 'engine_signals_contract_invalid' });
  assert.equal(PRESENTATION_CONTRACT, ENGINE_SIGNALS.emitter.sharedTable.outboxContract);
  assert.equal(NATIVE_ROOM_PRESENTATION_CONTRACT, ENGINE_SIGNALS.emitter.sharedTable.outboxContract);
  assert.equal(PRESENTATION_CAPABILITY_VERSION_HEADER, ENGINE_SIGNALS.capability.header);
  assert.equal(PRESENTATION_CAPABILITY_DEFAULT_VERSION, ENGINE_SIGNALS.capability.defaultVersion);
  for (const reader of ENGINE_SIGNALS.readers) assert.ok(fileExists(reader.path), reader.path);
});

test('the signal lives in existing storage: the product schema and the named migration create its tables in PostgreSQL', async t => {
  const { sharedTable, singlePlayer } = ENGINE_SIGNALS.emitter;
  const db = await (await loadPGlite()).create(); t.after(() => db.close());
  const columns = async table => (await db.query(`SELECT column_name FROM information_schema.columns
    WHERE table_schema = split_part($1, '.', 1) AND table_name = split_part($1, '.', 2)`, [table])).rows.map(row => row.column_name);
  await db.exec(source(singlePlayer.schema));
  const native = await columns(singlePlayer.table);
  for (const column of singlePlayer.columns) assert.ok(native.includes(column), `${singlePlayer.schema} gives ${singlePlayer.table} the column ${column}`);
  // The game migrations in order: the shared table's outbox appears with the named migration, not before.
  const index = GAME_MIGRATIONS.findIndex(file => `ops/neon-game/${file}` === sharedTable.migration);
  assert.ok(index >= 0, `${sharedTable.migration} is a game migration`);
  for (const file of GAME_MIGRATIONS.slice(0, index)) await db.exec(source(`ops/neon-game/${file}`));
  assert.deepEqual(await columns(sharedTable.table), [], 'no earlier migration creates the outbox');
  await db.exec(source(sharedTable.migration));
  assert.ok((await columns(sharedTable.table)).length, `${sharedTable.migration} creates ${sharedTable.table}`);
});

test('(a) every signal the engine emits resolves to a contract slot, and every contract slot is reachable', () => {
  const { scenarios, events } = generated();
  same(new Set(events.map(event => event.type)), Object.keys(ENGINE_SIGNALS.eventTypes), 'emitted event types are exactly the contract types');
  const speech = ENGINE_SIGNALS.clipChoices['speech-slot-standard'], { generator, singlePlayerClient: client } = ENGINE_SIGNALS.emitter;
  const lines = new Set(events.filter(event => event.type === 'speak').map(event => event.line));
  same(lines, generator.speakLines, 'the engine speaks exactly the generator lines');
  same(lines, NATIVE_ROOM_SPEECH_SLOTS, 'the generator lines are the native room speech slots');
  // The single-player client speaks its own lines in a game step (greeting, bust, sidebet): the contract lists them.
  const spoken = client.speakLines;
  same(speech.emittedLines, new Set([...lines, ...spoken]), 'emitted lines are the engine lines plus the client lines');
  same(slot('speak.other').emittedSituations, speech.emittedLines.filter(line => speechSlotEventId(line) === 'speak.other'));
  // A client line without a committed instruction still reaches select as {type, line}.
  for (const line of spoken.filter(line => !lines.has(line))) assert.deepEqual(presentationInput({ type: 'speak', line }, []), { type: 'speak', line }, `${line} passes select`);
  // The rehearsal panel plays any line, but mounts only behind its exact query.
  const panel = { addEventListener() {}, querySelector: () => ({ add() {} }), querySelectorAll: () => [] };
  const rehearsal = search => mountDealerRehearsal({ location: { search }, document: { createElement: tag => tag === 'details' ? panel : {} }, $: () => ({ appendChild() {} }),
    entrySelection: { choices: { dealers: [] } }, DEALERS: {}, DEALER: {}, VOICE_LINES: [], LINES: {}, state: {}, tableReady: Promise.resolve() });
  for (const search of ['', '?rehearsal=0', '?rehearsal=true']) assert.equal(rehearsal(search), null, `${client.rehearsal.rule} (${search})`);
  assert.ok(rehearsal(`?${client.rehearsal.query}`), client.rehearsal.rule);
  // The line for a spent speech budget plays outside every plan and never in the rehearsal (budget-line.mjs).
  same(speech.outsidePlans, [BUDGET_LINE_ID]);
  same(Object.keys(SPEECH_LINES), speech.allLines.filter(line => !speech.outsidePlans.includes(line)), 'the rehearsal panel offers every speech line');
  const rehearsalOnly = speech.allLines.filter(line => !speech.emittedLines.includes(line) && !speech.outsidePlans.includes(line));
  same(rehearsalOnly, ['peek', 'chatter1', 'chatter2', 'farewell'], 'only the rehearsal panel plays these lines');
  // Every rehearsal line, chatter1/chatter2 with their digit included, reaches select as {type, line}.
  for (const line of rehearsalOnly) assert.deepEqual(presentationInput({ type: 'speak', line }, []), { type: 'speak', line }, `${line} passes select`);
  assert.ok(scenarios.collect.some(event => event.type === 'idle') && scenarios.opening.some(event => event.type === 'turn'));
  assert.ok(Object.values(scenarios).flat().some(event => event.type === 'reveal'), 'the hole card reveal is emitted at settlement');
  const reached = new Set(spoken.map(line => engineSlotFor({ type: 'speak', line }).family));
  for (const event of events) {
    const eventId = catalogueEventId(event), situation = eventId ? mediaSituationForEvent(eventId, event) : null;
    const resolved = engineSlotFor(event);
    if (ENGINE_SIGNALS.eventTypes[event.type].mediaSlot) {
      assert.ok(eventId && situation, `${event.type} resolves to a slot in the engine`);
      assert.deepEqual({ eventId: resolved.eventId, situation: resolved.situation }, { eventId, situation }, 'the contract reader agrees with the engine');
      assert.ok(families.has(resolved.family), `${resolved.family} is a contract slot`);
      reached.add(resolved.family);
    } else {
      assert.equal(eventId, null, `${event.type} is a game fact, not a media slot`);
      assert.equal(resolved, null);
    }
  }
  // Engine → slot: only real presentationEvents and the client's listed lines count. Every
  // situation the contract marks as emitted is reached (a dropped hole-card or box event fails
  // here) and nothing else is.
  const emittedFamilies = ENGINE_SIGNALS.slots.filter(row => row.emitted).flatMap(row => (row.emittedSituations ?? row.situations).map(situation => `${row.eventId}/${situation}`));
  same(reached, emittedFamilies, 'the engine reaches every emitted slot situation and nothing else');
  // Probes only prove that every situation of a slot the engine feeds resolves through the
  // contract reader and the engine's own routing alike; they never count as reached.
  const probes = [
    ...[0, 1, 2, 3, 4, 5, 6].map(box => ({ type: 'deal', to: 'box', box, handIndex: 0, faceDown: false, card: { r: '8', s: '♠' }, shoeDraw: box + 1, clip: { action: box <= 1 ? 'deal-left' : box >= 5 ? 'deal-right' : 'deal-centre', fallback: 'slide' } })),
    { type: 'deal', to: 'dealer', box: null, handIndex: null, faceDown: false, card: { r: '9', s: '♣' }, shoeDraw: 8, clip: { action: 'deal-dealer', fallback: 'slide' } },
    { type: 'deal', to: 'dealer', box: null, handIndex: null, faceDown: true, card: null, shoeDraw: 9, clip: { action: 'deal-dealer', fallback: 'slide' } },
    { type: 'reveal', to: 'dealer', card: { r: 'K', s: '♦' }, shoeDraw: 9 },
    { type: 'idle' },
    ...SPEECH_SLOT_IDS.map(line => ({ type: 'speak', line })),
  ];
  const resolvable = new Set();
  for (const probe of probes) {
    const resolved = engineSlotFor(probe);
    assert.ok(resolved, `${probe.type} ${probe.line ?? probe.box ?? probe.to} resolves`);
    assert.equal(resolved.eventId, catalogueEventId(probe));
    assert.equal(resolved.situation, mediaSituationForEvent(resolved.eventId, probe));
    resolvable.add(resolved.family);
  }
  const silent = ENGINE_SIGNALS.slots.filter(row => !row.emitted);
  same(resolvable, [...families].filter(family => !silent.some(row => family.startsWith(`${row.eventId}/`))), 'every situation of an emitted slot resolves');
  // Slots the engine never emits (emitted: false) are read from the contract, not named here.
  for (const row of silent) {
    assert.ok(row.carriedAs, `${row.eventId} says how it is carried instead`);
    if (row.clipChoice === 'shoe-transition') for (const pose of row.situations) assert.equal(mediaSituationForEvent(row.eventId, { pose }), pose, 'shoe transitions keep their resolver situations');
  }
});

test('(a) the shared table forwards exactly the public fields the contract lists, per event type', () => {
  const channel = source(ENGINE_SIGNALS.emitter.sharedTable.channel.path);
  // Evaluate the channel's own shape declarations (fields, list, card, clipRef, filmed,
  // eventShapes) so every spread and every added field is counted, not a parsed guess.
  const start = channel.indexOf('const fields = '), end = channel.indexOf('\n};', channel.indexOf('const eventShapes = {'));
  assert.ok(start >= 0 && end > start, 'the channel declares fields() and eventShapes');
  const eventShapes = runInNewContext(`${channel.slice(start, end + 3)}\neventShapes;`);
  const keys = shape => Object.keys(shape.each ?? shape);
  same(Object.keys(eventShapes), Object.keys(ENGINE_SIGNALS.eventTypes), 'the channel shapes exactly the contract types');
  for (const [type, shape] of Object.entries(ENGINE_SIGNALS.eventTypes)) {
    same(keys(eventShapes[type]), shape.publicFields, `public fields of ${type}`);
    same(engineSignalFields(type), shape.publicFields);
  }
  for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) assert.equal(engineSignalFields(name), null, `${name} is not an event type`);
  const shapes = ENGINE_SIGNALS.fieldShapes;
  for (const type of ['deal', 'reveal']) {
    same(keys(eventShapes[type].card), shapes.card, `${type}.card`);
    same(keys(eventShapes[type].filmedTake), shapes.filmedTake, `${type}.filmedTake`);
    same(keys(eventShapes[type].filmedTransitions), shapes.filmedTransitions, `${type}.filmedTransitions`);
    for (const key of shapes.filmedTransitions) same(keys(eventShapes[type].filmedTransitions[key]), shapes.clipRef, `${type}.filmedTransitions.${key}`);
  }
  same(keys(eventShapes.deal.clip), shapes.clip);
  same(keys(eventShapes.speak.speechTake), shapes.clipRef);
  same(keys(eventShapes.settle.hands), shapes.hand);
});

test('(a) an outbox row translates to the contract presentation keys with families and stable line ids', () => {
  const before = view(opening({ boxes: [3] })), after = structuredClone(before);
  after.round.hands[0].cards.push(card('5', '♦', 50));
  const row = kind => ({ roomId: 'room-a', ver: 7, talkId: 'talk-1', auditSeq: 3, payload: { language: 'sv', startAt: 1000, endAt: 5000,
    presentation: { contract: PRESENTATION_CONTRACT, kind, op: 'act', action: 'hit', windowId: 'window-1', configVersion: 2, before: kind === 'plan' ? before : null, after: kind === 'window' ? null : after } } });
  const plan = presentationForRow(row('plan')), window = presentationForRow(row('window'));
  const { presentationKeys, optionalPresentationKeys, lineKeys, kinds, statuses } = ENGINE_SIGNALS.emitter.sharedTable;
  same(Object.keys(plan), presentationKeys);
  same(Object.keys(presentationForRow({ ...row('plan'), payload: { ...row('plan').payload, presentation: { ...row('plan').payload.presentation, filmedChoices: [] } } })), [...presentationKeys, ...optionalPresentationKeys]);
  assert.ok(kinds.includes(plan.kind) && kinds.includes(window.kind) && statuses.includes(plan.status));
  assert.equal(presentationForRow({ roomId: 'room-a', ver: 1, talkId: 't', auditSeq: 1, payload: {} }).status, 'legacy');
  for (const event of [...plan.events, ...window.events]) {
    if (ENGINE_SIGNALS.eventTypes[event.type].mediaSlot) assert.equal(event.family, engineSlotFor(event).family);
    else assert.equal(event.family, undefined);
  }
  assert.deepEqual(window.events.map(event => event.family), ['speak.other/placebets', 'idle.ready/ready']);
  for (const line of window.lines) same(Object.keys(line), lineKeys);
  assert.deepEqual(presentationForRow(row('window')).lines, window.lines, 'the same committed row gives the same line ids');
});

// A committed round as shared-room-service.mjs wires it: the coordinator writes the outbox (memory store),
// Smet slut (Jakob 11 Nov 2026): the line for a spent speech budget is the room's own standard take in its frozen package,
// read like a plan's lines; a dealer without it has none, and nothing new happens at that table.
test('the room names its standard take of the line for a spent budget only when the dealer has one', async () => {
  const clipFor = async fixture => {
    const pack = fixture.input.package;
    const config = { operatorId: pack.operatorId, packageRevision: pack.revision, language: 'sv', material: resolveNativeRoomGameMaterial(fixture.input, { version: 2 }),
      presentationHash: createHash('sha256').update(canonicalStudioJson(readPackagePresentation(pack))).digest('hex') };
    const reader = createFilmedStepReader({ readConfig: async (roomId, configVersion) => ({ ...config, roomId, configVersion }), readPackage: async () => pack });
    return { clips: nativeRoomSpeechClips({ package: pack, config }), take: await reader.lineClip('party', 'config-a', BUDGET_LINE_ID), fixture };
  };
  const full = await clipFor(nativeRoomMaterialFixture({ dealerId: 'jakob-2', copyOf: 'standard', allSpeechSlots: true }));
  const record = full.fixture.records.find(row => row.classification.situation === BUDGET_LINE_ID);
  assert.deepEqual(full.take, { id: record.id, sha256: record.sha256 }); assert.deepEqual(full.clips[BUDGET_LINE_ID], full.take);
  const core = await clipFor(nativeRoomMaterialFixture({ dealerId: 'jakob-2', copyOf: 'standard' }));
  assert.equal(core.take, null); assert.equal(Object.hasOwn(core.clips, BUDGET_LINE_ID), false);
  same(Object.keys(core.clips), NATIVE_ROOM_SPEECH_SLOTS, 'a plan still finds exactly its own lines');
});

// presentationForRow translates a row, createFilmedStepReader adds a native room's clip choices and the
// channel sends the client its frame. Every key is read back from what the code produced.
test('(a) a committed round reaches a client through the outbox, the filmed step reader and the channel with the contract keys', async t => {
  const { payloadKeys, kinds, presentationKeys, lineKeys, enrichment } = ENGINE_SIGNALS.emitter.sharedTable;
  const store = createMemoryTableStore(); store.test.fund('kevin', 1000);
  let time = 100000;
  const table = createTableCoordinator({ store, clock: { now: () => time }, random: deterministicRandom('engine-signals') });
  const send = (op, extra) => table.command({ actorId: 'kevin' }, { roomId: 'party', op, commandId: `${op}-${time}`, ...extra });
  const snapshot = () => table.snapshot('party', 'kevin', { client: true });
  await send('join', { seats: [3], seatGens: { 3: 0 }, memberGen: 0 });
  const { windowId } = await snapshot();
  await send('bet', { seat: 3, field: 'main', chip: 10, windowId });
  // Box 3 draws 10 and 9 against a dealer 10 with the ace in the hole: the round settles at once.
  store.test.mutateRoom('party', r => r.game.shoe.cards.splice(-4, 4, ...['10', '10', '9', 'A'].map((rank, i) => ({ r: rank, s: '♠♦♥♣'[i], serial: 900 + i })).reverse()));
  await send('ready', { windowId });
  // A native room for a dealer with a copy of the standard bank: its frozen filmed material and its package's speech standards.
  const f = nativeRoomMaterialFixture({ dealerId: 'jakob-2', copyOf: 'standard' }), pack = f.input.package;
  const config = { operatorId: pack.operatorId, packageRevision: pack.revision, language: 'sv', material: resolveNativeRoomGameMaterial(f.input, { version: 2 }),
    presentationHash: createHash('sha256').update(canonicalStudioJson(readPackagePresentation(pack))).digest('hex') };
  const speechClips = nativeRoomSpeechClips({ package: pack, config });
  same(Object.keys(speechClips), ENGINE_SIGNALS.emitter.generator.speakLines, 'the room has a standard speech clip for every engine line');
  for (const clip of Object.values(speechClips)) same(Object.keys(clip), ENGINE_SIGNALS.fieldShapes.clipRef, 'the speech take is a clip reference');
  const enrich = createFilmedStepReader({ readConfig: async (roomId, configVersion) => ({ ...config, roomId, configVersion }), readPackage: async () => pack });
  const plan = presentationForRow(store.test.outbox().at(-1)), enriched = await enrich('party', plan);
  same(new Set(enriched.events.flatMap((event, i) => Object.keys(event).filter(key => !Object.hasOwn(plan.events[i], key)))), enrichment.adds, 'the reader adds exactly the listed fields');
  const origin = 'https://game.invalid', binding = { actorId: 'kevin', sessionId: 'session-a', operatorId: pack.operatorId, roomId: 'party', packageRevision: 7, expiresAt: Date.now() + 60000 }, frames = [];
  const channel = createSharedRoomChannel({ origin, authorize: async () => binding, revalidate: async () => binding, readSnapshot: snapshot,
    readPresentation: async () => ({ ...enriched, private: true, lines: enriched.lines.map(line => ({ ...line, private: true })) }) });
  t.after(() => channel.close());
  (await channel.prepare(new Request(`${origin}/shared-room/party`, { headers: { origin } }))).attach({ readyState: 1, bufferedAmount: 0, on() {}, off() {}, close() {}, send(text, done) { frames.push(JSON.parse(text)); done?.(); } });
  for (let n = 0; n < 50 && !frames.length; n++) await new Promise(setImmediate);
  const received = frames[0]?.presentation ?? {};
  same(Object.keys(received), presentationKeys, 'the client gets exactly the presentation keys');
  assert.ok(received.lines.length); for (const line of received.lines) same(Object.keys(line), lineKeys);
  assert.deepEqual(received.events, enriched.events, 'every added field reaches the client');
  // Collect at the plan's end, then the next betting window: the round writes every listed kind with the payload keys.
  time = (await snapshot()).plan.endAt;
  for (const due of await table.dueTicks()) await table.tick(due);
  await send('next', { roundId: (await snapshot()).roundId });
  const rows = store.test.outbox();
  same(new Set(rows.map(row => row.payload.presentation.kind)), kinds, 'a round writes every listed kind');
  for (const row of rows) same(Object.keys(row.payload.presentation), payloadKeys, `the ${row.payload.presentation.kind} payload keys`);
});

test('(b) every speech slot a dealer version can hold is listed with its standard variant id and emitted subset', () => {
  const speech = ENGINE_SIGNALS.clipChoices['speech-slot-standard'];
  same(SPEECH_SLOT_IDS, speech.allLines);
  same(ENGINE_SIGNALS.slots.filter(row => row.sourceType === 'speak').flatMap(row => row.situations), speech.allLines, 'speech slots cover every line once');
  for (const line of SPEECH_SLOT_IDS) {
    const eventId = speechSlotEventId(line);
    assert.ok(slot(eventId).situations.includes(line), `${line} belongs to ${eventId}`);
    const variantId = speechSlotVariantId('jakob-2', eventId, line);
    assert.equal(variantId, eventId === 'speak.other' ? `jakob-2.speak.other.slot-${line}` : `jakob-2.${eventId}.standard`, speech.variantId);
  }
  same(ENGINE_SIGNALS.emitter.generator.speakLines, NATIVE_ROOM_SPEECH_SLOTS, 'the committed package binds the engine lines');
  // A take is chosen for the room's language, and a room is configured in exactly these languages.
  // The native room's clip per line is read back in the round test above; the client's direct playback
  // (speech.directPlayback) is played in test/presentation/runtime/local-presentation.mjs.
  for (const language of [...speech.languages, 'de']) assert.equal(accepts(() => validateRoomGameConfig({ language, limitPreset: 'casual' })), speech.languages.includes(language), language);
});

test('(b) every filmed take a dealer version can hold is a listed target and pose variant, chosen per slot', () => {
  const filmed = ENGINE_SIGNALS.clipChoices['filmed-profile'];
  const pattern = new RegExp(filmed.takeKeyPattern);
  const registered = [registeredFilmedProfileById(STANDARD_FILM_BANK_ID), registeredFilmedProfileById(INHERITED_FILM_BANK_ID), registeredFilmedProfile('dragan')];
  const targets = new Set(), variants = new Set();
  for (const profile of registered) for (const take of profile.takes) {
    assert.match(take.key, pattern, `${profile.id} ${take.key}`);
    const [target, variant] = take.key.split(':');
    assert.ok(filmed.targets.includes(target) && filmed.playedVariants.includes(variant), `${take.key} is a played take`);
    targets.add(target); variants.add(variant);
  }
  same(targets, filmed.targets, 'the registered profiles cover every target');
  for (const variant of Object.keys(filmed.poseVariants)) assert.ok(variants.has(variant), `the seed profiles carry the ${variant} pose variant`);
  same(Object.keys(CLIP_POSE_VARIANTS), Object.keys(filmed.poseVariants));
  for (const [key, row] of Object.entries(CLIP_POSE_VARIANTS)) assert.equal(`${row.start} → ${row.end}`, filmed.poseVariants[key]);
  for (const [alias, target] of Object.entries(filmed.fileSuffixAliases)) assert.equal(clipPoseVariant(alias), target, `file suffix -${alias}`);
  // The played variant list is the code's: a studio profile take (studio-profile.mjs, then
  // validateFilmedDealProfile) is accepted exactly for a listed target and played variant, which
  // is what the contract pattern matches. u/iu are played take keys, not only aliases.
  const { material, event, choice } = nativeRoomFilmedVariantsFixture(), style = material.film.variants[0].profile;
  const studioTake = key => expandStudioFilmedProfile({ ...material.film.profile, takes: { [key]: style.takes['4:iu'] } }, { dealerId: material.dealerId });
  for (const target of [...filmed.targets, '0', '8']) for (const variant of [...filmed.playedVariants, 'x', 'vi']) {
    const key = `${target}:${variant}`, listed = filmed.targets.includes(target) && filmed.playedVariants.includes(variant);
    assert.equal(pattern.test(key), listed, `the contract pattern and ${key}`);
    assert.equal(accepts(() => studioTake(key)), listed, `a studio take ${key}`);
  }
  const expanded = studioTake('4:base');
  assert.throws(() => validateFilmedDealProfile({ ...expanded, takes: [{ ...expanded.takes[0], key: '4:x', variant: 'x' }] }), 'an unlisted variant is refused');
  // u/iu keep the base/i track (appended return, played below); v/iv have their own <target>v track except in a studio copy.
  const standard = registeredFilmedProfileById(INHERITED_FILM_BANK_ID), base = standard.takes.find(take => take.key === '5:base');
  const onBaseTrack = variant => ({ ...standard, takes: [...standard.takes.filter(take => take.key !== '5:v'), { ...base, key: `5:${variant}`, variant, endPose: 'VILA', sha256: 'c'.repeat(64) }] });
  assert.ok(accepts(() => validateFilmedDealProfile(onBaseTrack('u'))) && !accepts(() => validateFilmedDealProfile(onBaseTrack('v'))), filmed.appendedReturnRule);
  // The planner: a lone deal to box 3 needs VILA → VILA (iu/iv); box 3 then
  // box 4 joins at REDO, so box 4 needs REDO → VILA (u/v). The seed plays its filmed v/iv;
  // the same profile with the appended-return take (base/i footage, endPose VILA) in place
  // of v/iv plays u/iu.
  const dealTo = (box, shoeDraw) => ({ type: 'deal', to: 'box', box, handIndex: 0, faceDown: false, shoeDraw, card: { r: '8', s: '♠' } });
  const appendedReturn = (profile, target, variant, hash) => {
    const source = profile.takes.find(take => take.key === `${target}:${variant === 'iu' ? 'i' : 'base'}`);
    const preferred = `${target}:${filmed.appendedReturns[variant]}`;
    return { ...profile, takes: [...profile.takes.filter(take => take.key !== preferred), { ...source, key: `${target}:${variant}`, variant, endPose: 'VILA', sha256: hash.repeat(64) }] };
  };
  const playedKeys = (profile, events) => {
    const videos = profile.takes.map(take => ({ id: `video-${take.key.replace(':', '-')}`, sha256: take.sha256, available: true, classification: { dealerId: 'jakob-2' } }));
    const plan = planFilmedDealSequence({ profile, events, inventory: { videos }, dealerId: 'jakob-2' });
    assert.equal(plan.complete, true, plan.reason);
    return plan.steps.map(step => step.takeKey);
  };
  assert.deepEqual(playedKeys(standard, [dealTo(3, 1)]), ['4:iv'], 'iv is played when the profile has it');
  assert.deepEqual(playedKeys(appendedReturn(standard, '4', 'iu', 'e'), [dealTo(3, 1)]), ['4:iu'], 'otherwise the iu take itself is played');
  assert.deepEqual(playedKeys(standard, [dealTo(3, 1), dealTo(4, 2)]), ['4:i', '5:v'], 'v is played when the profile has it');
  assert.deepEqual(playedKeys(appendedReturn(standard, '5', 'u', 'd'), [dealTo(3, 1), dealTo(4, 2)]), ['4:i', '5:u'], 'otherwise the u take itself is played');
  for (const row of ENGINE_SIGNALS.slots.filter(item => item.clipChoice === 'filmed-profile')) {
    const expected = row.situations.map(situation => {
      if (situation === 'dealer-up') return filmedDealTarget({ type: 'deal', to: 'dealer', faceDown: false });
      if (situation === 'dealer-hole') return filmedDealTarget(row.eventId === 'reveal.dealer' ? { type: 'reveal', to: 'dealer' } : { type: 'deal', to: 'dealer', faceDown: true });
      return filmedDealTarget({ type: 'deal', to: 'box', box: Number(situation.slice(3)) });
    });
    assert.deepEqual(row.takeTargets, expected, `${row.eventId} take targets follow filmedDealTarget`);
    assert.equal(Boolean(row.filmedVariants), filmed.variants.eventIds.includes(row.eventId));
  }
  const studioContract = JSON.parse(source('packages/presentation/contracts/policies/studio-contract.json'));
  assert.equal(studioContract.limits.filmedDealVariants, filmed.variants.max);
  // A room's frozen film (room-game-config.mjs) holds at most the listed own variants, only in the listed film schema version.
  const { max, filmSchemaVersion } = filmed.variants, styles = count => Array.from({ length: count }, (_, index) => ({ id: `style-${index}`, profile: { id: `studio-style-${index}` } }));
  const film = patch => accepts(() => validateRoomGameMaterial({ ...material, film: { ...material.film, ...patch } }, { language: material.language, dealerId: material.dealerId }));
  assert.ok(film({ variants: styles(max) }) && !film({ variants: styles(max + 1) }), `at most ${max} own variants`);
  assert.ok(film({ schemaVersion: filmSchemaVersion }) && !film({ schemaVersion: filmSchemaVersion - 1 }) && !film({ schemaVersion: filmSchemaVersion + 1 }), 'own filmed variants need the listed film schema version');
  // A dealer saves at most the listed own measured profiles, on variants whose selection has exactly the listed keys (studio-model.mjs).
  const selection = Object.fromEntries(ENGINE_SIGNALS.selection.variantSelectionKeys.map(key => [key, false]));
  const styled = (count, keys = selection) => () => {
    const project = structuredClone(studioProject);
    for (let index = 0; index < count; index++) {
      const [eventId, target] = index % 2 ? ['deal.player.left', '1'] : ['deal.player.centre', '4'], line = project.lines.find(row => row.eventId === eventId);
      line.variants.push({ id: `test-dealer.${eventId}.style${index}`, label: 'Style', priority: 10, triggerIds: [], assetId: line.variants[0].assetId, videoGenerationId: choice.id,
        selection: keys, filmedProfile: { ...style, id: `studio-test-dealer-${index.toString(16).padStart(8, '0')}`, takes: { [`${target}:iu`]: style.takes['4:iu'] } } });
    }
    return validateProject(project);
  };
  assert.ok(accepts(styled(max)), `${max} own profiles per dealer`);
  assert.throws(styled(max + 1), /\.filmedProfile:/, `never ${max + 1}`);
  assert.throws(styled(1, { ...selection, extra: false }), /\.selection:/, 'variant selection keys');
  // Only rules mode and OpenClaw (active, its superset) choose a filmed variant (filmed-deal-variant.mjs); its committed choice has exactly the listed
  // keys, which a reader applies (native-room-filmed-choices.mjs) and refuses with any other key.
  const project = addVariant(studioProject, 'test-dealer', 'deal.player.centre', 'Ulf'), alternative = project.lines.find(line => line.eventId === 'deal.player.centre').variants.at(-1);
  Object.assign(alternative, { triggerIds: ['played-ulf'], videoGenerationId: choice.id, selection: { ...selection, rules: true } });
  project.triggers.push({ id: 'played-ulf', label: 'Played Ulf', category: 'social', path: 'context.chat.playedDealerPhrases', op: 'includes', value: 'Ulf Lundell' });
  const committed = { ...material, film: { ...material.film, variants: [{ ...material.film.variants[0], id: alternative.id }] } }, planning = nativeRoomFilmedPlanning(committed);
  Object.assign(planning.inventory.videos.find(row => row.id === choice.id).classification, { eventId: 'deal.player.centre', kind: 'deal', situation: 'box3' });
  const chosen = mode => selectPendingFilmedVariant({ material: committed, events: [event], project, inventory: planning.inventory, mode,
    context: { chat: { playedDealerPhrases: ['Ulf Lundell'] } }, evidence: { eventId: 'broadcast-1', triggerIds: ['played-ulf'] } });
  same(ENGINE_SIGNALS.selection.modes.filter(mode => chosen(mode)), ['rules', 'active'], 'only rules mode and OpenClaw, its superset, choose a filmed variant');
  const [rule] = chosen('rules'), apply = value => applyFilmedChoices({ ...planning, plan: planFilmedDealSequence({ ...planning, events: [event] }), events: [event], choices: [value] }).complete;
  same(Object.keys(rule), filmed.variants.choiceKeys, 'committed filmed choice keys');
  assert.ok(apply(rule) && !apply({ ...rule, extra: true }), 'a reader applies exactly the listed keys');
  for (const row of clipNamingGuide()) {
    const [eventId, situation] = row.slotId.split('/');
    if (eventId === 'pose') continue;
    const listed = slot(eventId);
    assert.ok(listed, `${row.slotId} names a contract slot`);
    assert.ok(situation === '' ? eventId === 'idle.ready' : listed.situations.includes(situation), row.slotId);
  }
});

test('(b) idle offers and the existing studio registry agree with the contract', () => {
  const idle = ENGINE_SIGNALS.clipChoices['idle-policy'];
  assert.equal(IDLE_OFFER_TTL_MS, idle.offerTtlMs);
  assert.deepEqual([PROPOSED_CLIP_INTERVAL_MS, CHAT_CLIP_INTERVAL_MS, SAME_CLIP_INTERVAL_MS],
    [idle.offerIntervalMs, idle.chatOfferIntervalMs, idle.sameClipIntervalMs]);
  const offers = createIdleOffers(), now = 1_000_000;
  const proposal = requestId => ({ videoId: 'clip-1', requestId, expiresAt: now + 1000 });
  const offer = (requestId, use, value = proposal(requestId)) => offers.read(value, use, now);
  for (const use of idle.offerUses) assert.ok(offer(`request-${use}`, use), `${use} may offer`);
  for (const use of idle.uses.filter(use => !idle.offerUses.includes(use))) assert.equal(offer(`request-${use}`, use), null, `${use} never offers`);
  same(Object.keys(proposal('x')), idle.offerKeys, 'the proposal shape the contract lists');
  const accepted = offer('request-shape', 'openclaw');
  same(Object.keys(accepted), [...idle.offerKeys, 'use'], 'an accepted offer carries exactly the proposal keys plus its use');
  assert.equal(accepted.videoId, 'clip-1');
  for (const key of idle.offerKeys) { const partial = proposal(`request-missing-${key}`); delete partial[key]; assert.equal(offer(partial.requestId ?? 'request-missing', 'openclaw', partial), null, `an offer without ${key} is refused`); }
  assert.equal(offer('request-extra', 'openclaw', { ...proposal('request-extra'), extra: true }), null, 'an offer with an unlisted key is refused');
  const studioContract = JSON.parse(source('packages/presentation/contracts/policies/studio-contract.json'));
  const nodes = Object.values(ENGINE_SIGNALS.eventTypes).flatMap(shape => shape.catalogNodes ?? []);
  // Registry ⊆ contract, and contract ⊆ registry except slots marked pending (deliveryProblems).
  const registry = studioContract.events.map(event => event.id), listed = [...ENGINE_SIGNALS.slots.map(row => row.eventId), ...nodes];
  assert.equal(new Set(registry).size, registry.length, 'the studio registry lists each id once');
  for (const id of registry) assert.ok(listed.includes(id), `${id} in the studio registry is a contract slot or game-fact node`);
  for (const id of nodes) assert.ok(registry.includes(id), `${id} is in the studio registry`);
  assert.deepEqual(deliveryProblems(ENGINE_SIGNALS, registry, fileExists), []);
  for (const row of ENGINE_SIGNALS.slots) {
    const event = studioContract.events.find(item => item.id === row.eventId);
    if (!event) continue; // pending, checked above
    assert.equal(event.sourceType, row.sourceType);
    if (row.eventId === 'idle.ready') assert.deepEqual(event.situations, []);
    else same(event.situations, row.situations, row.eventId);
  }
  for (const node of nodes) assert.deepEqual(studioContract.events.find(item => item.id === node).situations, []);
});

test('(c) the Director accepts exactly the contract types and paths and drops everything else', async t => {
  const director = ENGINE_SIGNALS.director;
  same(SOURCE_TYPES, director.sourceTypes);
  same(SOURCE_TYPES, Object.keys(ENGINE_SIGNALS.eventTypes));
  assert.deepEqual([...MODES], director.modes);
  assert.deepEqual(CONDITION_PATHS.filter(path => path.startsWith('event.')).map(path => path.slice('event.'.length)), director.eventPaths);
  const publicFields = new Set(Object.values(ENGINE_SIGNALS.eventTypes).flatMap(shape => shape.publicFields));
  for (const path of director.eventPaths) assert.ok(publicFields.has(path.split('.')[0]), `${path} is a public field`);
  const { events } = generated();
  for (const event of events) {
    const projected = normalizeInput({ event }).event;
    assert.equal(projected.type, event.type);
    for (const key of Object.keys(projected)) assert.ok(ENGINE_SIGNALS.eventTypes[event.type].publicFields.includes(key), `${event.type}.${key} is public`);
    if (event.type === 'settle') for (const hand of projected.hands) same(Object.keys(hand), director.settleHandKeys);
    if (event.type === 'deal' && event.faceDown) assert.equal(projected.card, null, 'a hidden card never reaches the Director');
  }
  assert.throws(() => normalizeInput({ event: { type: 'transition', pose: 'to-shoe' } }), /Unknown runtime event type/);
  // The game's select over a stub OpenClaw gateway (askDirector): every listed selection mode asks the Director in
  // its listed Director mode (read from the gate), the request and its candidates carry exactly the listed keys, and
  // the answer, built from the response keys, is accepted only without another key.
  const settings = { baseUrl: 'http://127.0.0.1:18789', gatewayKey: 'fixture-gateway', agent: 'openclaw/croupier-director', adviceTimeoutMs: 5000 };
  const answer = opportunity => Object.fromEntries(director.responseKeys.map(key => [key, { ...opportunity, variantId: opportunity.candidates[0].variantId }[key]]));
  const sent = [], gateway = (reply = answer) => async (_url, options) => {
    const opportunity = JSON.parse(JSON.parse(options.body).messages.at(-1).content); sent.push(opportunity);
    return Response.json({ choices: [{ message: { content: JSON.stringify(reply(opportunity)) } }] });
  };
  // One alternative marked OpenClaw gives the Director a candidate; without one nothing is asked (below).
  const candidateProject = addVariant(studioProject, 'test-dealer', 'speak.goodluck', 'OpenClaw');
  candidateProject.lines.find(line => line.dealerId === 'test-dealer' && line.eventId === 'speak.goodluck').variants.at(-1).selection = { rules: false, model: true, random: false };
  const select = (mode, reply, project = candidateProject) => selectPresentation({ project, dealerId: 'test-dealer', eventId: 'speak.goodluck', sourceEvent: { type: 'speak', line: 'goodluck' }, mode },
    { settings, videoRegistry: { videos: [], families: [] }, fetchImpl: gateway(reply) });
  const gate = { accepted: 'active', shadow: 'shadow', fallback: 'off' };
  for (const mode of ENGINE_SIGNALS.selection.modes) assert.equal(gate[(await select(mode)).trace.find(step => step.stage === 'gate').status], ENGINE_SIGNALS.selection.directorModeFor[mode], mode);
  await assert.rejects(select('auto'), /Välj standard/, 'select refuses an unlisted mode');
  same(Object.keys(sent[0]), director.requestKeys, 'the Director request keys');
  for (const candidate of sent[0].candidates) same(Object.keys(candidate), director.candidateKeys, 'the candidate keys');
  assert.equal((await select('active', opportunity => ({ ...answer(opportunity), extra: true }))).provider, 'invalid_advice_shape', 'an unlisted answer key is refused');
  const requests = sent.length;
  for (const mode of ['shadow', 'active']) assert.equal((await select(mode, undefined, studioProject)).provider, 'only_standard_no_model', `${mode}: no candidates`);
  assert.equal(sent.length, requests, 'no candidates beyond the standard: the Director is never asked');
  // The Director service (lab server, in process), answering itself and relaying to the Render Director: every listed
  // route takes an engine event only through the contract projection, so a hidden card never reaches the model or
  // leaves the lab; studio advice takes exactly its body keys.
  const lab = async (extra, fetchImpl) => {
    const dataDir = await mkdtemp(`${tmpdir()}/engine-signals-lab-`);
    const { server } = await createLabServer({ settings: () => ({ ...settings, host: '127.0.0.1', port: 0, apiToken: '', dataDir, remoteUrl: '', ...extra }), fetchImpl });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(dataDir, { recursive: true, force: true }); });
    return `http://127.0.0.1:${server.address().port}`;
  };
  const asked = sent.length, relayed = [], local = await lab({}, gateway());
  const remote = await lab({ remoteUrl: 'http://127.0.0.1:9/', remoteToken: 'fixture-relay' }, async (_url, options) => { relayed.push(JSON.parse(options.body)); return Response.json({}); });
  const catalog = await (await fetch(`${local}/api/catalog`)).json();
  const hidden = { type: 'deal', to: 'dealer', box: null, handIndex: null, faceDown: true, shoeDraw: 4, card: { r: 'A', s: '♠' }, clip: { action: 'deal-dealer', fallback: 'slide' } };
  const bodies = { '/api/decide': { requestId: 'decide-1', event: hidden, mode: 'active' }, '/api/presentation': { requestId: 'batch-1', mode: 'active', presentation: [hidden] },
    '/api/studio/advice': Object.fromEntries(director.service.adviceBodyKeys.map(key => [key, { catalog, input: { requestId: 'advice-1', event: hidden } }[key]])) };
  same(Object.keys(bodies), director.service.routes);
  for (const base of [local, remote]) for (const [route, body] of Object.entries(bodies)) {
    assert.equal((await fetch(base + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).status, 200, `${base === local ? 'local' : 'relay'} ${route}`);
  }
  const projected = director.service.routes.map(() => normalizeInput({ event: hidden }).event);
  assert.deepEqual(sent.slice(asked).map(opportunity => opportunity.event), projected, 'the model sees each route\'s event projected, never the hidden card');
  assert.deepEqual(relayed.map(body => body.event ?? body.presentation?.[0] ?? body.input?.event), projected, 'the relay sends each route\'s event projected, never the hidden card');
});

test('(c) idle reactions, selection modes and the OpenClaw runtime bundle stay inside the contract', async () => {
  const reactions = ENGINE_SIGNALS.idleReactions;
  assert.deepEqual([...IDLE_GAME_EVENTS], reactions.events);
  assert.equal(IDLE_ADVICE_LIMITS.ttlMs, reactions.ttlMs);
  const { scenarios } = generated();
  const settleOf = name => scenarios[name].find(event => event.type === 'settle');
  const produced = new Set([idleGameEvent(scenarios.opening.find(event => event.type === 'turn')),
    ...['dealerblackjack', 'blackjack', 'dealerbust', 'winBig', 'win', 'push', 'lose'].map(name => idleGameEvent(settleOf(name)))]);
  same(produced, reactions.events, 'every listed reaction is produced by a committed turn or settlement');
  assert.equal(idleGameEvent(settleOf('winBig')), 'win-big');
  assert.equal(idleGameEvent(settleOf('win')), 'win-small');
  for (const type of Object.keys(ENGINE_SIGNALS.eventTypes)) {
    const listed = ENGINE_SIGNALS.eventTypes[type].idleReactions ?? [];
    if (!listed.length) assert.equal(idleGameEvent({ type }), null, `${type} invites no idle reaction`);
  }
  // The game's idle advice service takes a committed game event with exactly the listed request and sourceRef
  // keys, source kind and modes; anything else is refused before any Director call.
  const service = createIdleAdviceServer({ settings: {}, videoRegistry: { videos: [], families: [] } }), advise = body => service(body, { committedEvent: true });
  const turn = scenarios.opening.find(event => event.type === 'turn'), request = (mode, id = mode) => ({ requestId: `game-${id}`, project: studioProject, dealerId: 'test-dealer', mode,
    sourceRef: { kind: reactions.sourceRefKind, channel: 'room:a', revision: 1, messageId: `event:${id}`, at: new Date().toISOString(), event: 'turn' }, gameEvent: turn });
  same(Object.keys(request('x')), reactions.requestKeys); same(Object.keys(request('x').sourceRef), reactions.sourceRefKeys);
  for (const mode of ENGINE_SIGNALS.selection.modes) {
    if (reactions.modes.includes(mode)) assert.equal((await advise(request(mode))).requestId, `game-${mode}`, `${mode} is an advice mode`);
    else await assert.rejects(advise(request(mode)), /idle_advice_invalid_request/, `${mode} is refused`);
  }
  const body = request(reactions.modes[0], 'refused');
  for (const refused of [{ ...body, extra: true }, { ...body, sourceRef: { ...body.sourceRef, extra: true } }, { ...body, sourceRef: { ...body.sourceRef, kind: 'room-chat' } }])
    await assert.rejects(advise(refused), /idle_advice_invalid/, JSON.stringify(refused.sourceRef));
  // Selection modes and the phase each engine type is read under (the Director mode per selection mode: test (c) above).
  const selection = ENGINE_SIGNALS.selection;
  same([...OPENCLAW_MODES], selection.modes);
  assert.deepEqual([...OPENCLAW_PHASES], selection.phases);
  const lane = { openclaw: { idle: 'rules', deal: 'active', reveal: 'shadow', speak: 'random', probe: 'off' } };
  for (const [type, phase] of Object.entries(selection.phaseOf)) assert.equal(publishedSelectionMode(lane, { type }), lane.openclaw[phase], `${type} is read as ${phase}`);
  assert.equal(publishedSelectionMode({}, { type: 'deal' }), 'off', 'a frozen package without a mode fails closed');
  // The runtime bundle names only the contract's public types and never a slot outside the contract.
  const bundle = await loadRuntimeBundle(fileURLToPath(new URL(`${ENGINE_SIGNALS.director.runtimeBundle.path}/`, root)));
  same(Object.keys(bundle.blocks), ENGINE_SIGNALS.director.runtimeBundle.roles);
  const directorRole = bundle.files['roles/croupier-director.md'];
  for (const type of ENGINE_SIGNALS.director.sourceTypes) assert.ok(new RegExp(`\\b${type}\\b`).test(directorRole), `director role names ${type}`);
  assert.deepEqual(unknownBundleSlots(bundle.files), [], 'the runtime bundle names only contract slots and game-fact nodes');
});

test('(c) game-fact nodes count as known bundle slots and an unknown slot is flagged', () => {
  assert.deepEqual(unknownBundleSlots({ 'roles/x.md': 'settle.blackjack, settle.dealerBust and turn.player, then speak.other.' }), []);
  assert.deepEqual(unknownBundleSlots({ 'roles/y.md': 'never speak.bogus here' }), ['roles/y.md: speak.bogus']);
});

test('a pending slot must fail once its registry entry or its clip choice sources land', () => {
  const scene = 'transition.scene', choice = ENGINE_SIGNALS.slots.find(row => row.eventId === scene).clipChoice;
  const sources = ENGINE_SIGNALS.clipChoices[choice].sources;
  const withPending = pending => { const copy = structuredClone(ENGINE_SIGNALS); copy.slots.find(row => row.eventId === scene).pending = pending ? 'PR #x' : undefined; return copy; };
  const registry = studioRegistry(), before = registry.filter(id => id !== scene);
  const sourceMissing = path => path !== sources[0] && fileExists(path);
  // Before delivery: pending, not in the registry, a source missing → green.
  assert.deepEqual(deliveryProblems(withPending(true), before, sourceMissing), []);
  // Registry delivered, pending left → fails.
  assert.ok(deliveryProblems(withPending(true), registry, sourceMissing).some(problem => problem.startsWith(scene + ' finns i studioregistret')));
  // All sources delivered, pending left → fails.
  assert.ok(deliveryProblems(withPending(true), before, fileExists).some(problem => problem.startsWith(choice + ': alla källfiler finns')));
  // Pending removed, registry without the slot → fails.
  assert.ok(deliveryProblems(withPending(false), before, fileExists).includes(scene + ' saknas i studioregistret'));
  // Pending removed, a source missing → fails.
  assert.ok(deliveryProblems(withPending(false), registry, sourceMissing).includes(choice + ' source ' + sources[0] + ' saknas'));
  // Pending removed and everything delivered → green.
  assert.deepEqual(deliveryProblems(withPending(false), registry, fileExists), []);
});
