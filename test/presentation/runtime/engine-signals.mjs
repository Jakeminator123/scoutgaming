import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { ENGINE_SIGNALS, assertEngineSignalsContract, engineSlotFor, engineSignalFields } from '../../../packages/presentation/contracts/engine-signals.mjs';
import { presentationEvents } from '../../../services/game/partner-presentation.mjs';
import { catalogueEventId, presentationForRow } from '../../../services/game/games/blackjack/presentation/outbox-presentation.mjs';
import { PRESENTATION_CONTRACT } from '../../../services/game/games/blackjack/table/coordinator.mjs';
import { mediaSituationForEvent } from '../../../packages/presentation/runtime/media-family-resolver.mjs';
import { SPEECH_SLOT_IDS, speechSlotEventId, speechSlotVariantId } from '../../../packages/presentation/contracts/speech-slot-bindings.mjs';
import { NATIVE_ROOM_SPEECH_SLOTS, NATIVE_ROOM_PRESENTATION_CONTRACT } from '../../../packages/presentation/contracts/native-room-game-budget.mjs';
import { clipNamingGuide, CLIP_POSE_VARIANTS, clipPoseVariant } from '../../../packages/presentation/contracts/clip-naming.mjs';
import { filmedDealTarget } from '../../../packages/presentation/contracts/filmed-profile.mjs';
import { registeredFilmedProfile } from '../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import { planFilmedDealSequence } from '../../../packages/presentation/runtime/filmed-deal-sequence.mjs';
import { IDLE_OFFER_TTL_MS, createIdleOffers } from '../../../packages/presentation/runtime/idle-rotation.mjs';
import { IDLE_GAME_EVENTS, idleGameEvent, IDLE_ADVICE_LIMITS } from '../../../packages/presentation/server/idle-advice.mjs';
import { SOURCE_TYPES, MODES, CONDITION_PATHS, normalizeInput } from '../../../packages/director/engine.mjs';
import { OPENCLAW_MODES, OPENCLAW_PHASES } from '../../../packages/presentation/contracts/studio-model.mjs';
import { publishedSelectionMode } from '../../../services/game/shared-room-presentation-selection.mjs';
import { PRESENTATION_CAPABILITY_VERSION_HEADER, PRESENTATION_CAPABILITY_DEFAULT_VERSION } from '../../../packages/presentation/capability-contract.mjs';
import { loadRuntimeBundle } from '../../../services/openclaw/lab/deploy/runtime-bundle.mjs';
import { presentationInput } from '../../../services/game/presentation-api.mjs';
import { SPEECH_LINES } from '../../../packages/presentation/contracts/speech-lines.mjs';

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

// Every voice.say call in the single-player client (services/game/public, vendor excluded)
// names its line as a literal, so the set of lines a game step can speak is read from source.
// A literal speak event ({ type: 'speak', line: '<id>' }) must name an already listed line.
function clientSpeech() {
  const lines = new Set(), callers = new Set(), events = new Set();
  const walk = dir => {
    for (const entry of readdirSync(new URL(dir, root), { withFileTypes: true })) {
      const path = `${dir}${entry.name}`;
      if (entry.isDirectory()) { if (entry.name !== 'vendor') walk(`${path}/`); continue; }
      if (!/\.(?:mjs|js|html)$/.test(entry.name)) continue;
      const text = source(path);
      const calls = text.match(/\bvoice\.say\(/g) ?? [], literal = [...text.matchAll(/\bvoice\.say\('([a-z0-9]+)'/g)].map(match => match[1]);
      assert.equal(literal.length, calls.length, `${path}: every voice.say names its line as a literal`);
      if (literal.length) callers.add(path);
      for (const line of literal) lines.add(line);
      for (const match of text.matchAll(/type:\s*'speak',\s*line:\s*'([a-z0-9]+)'/g)) events.add(match[1]);
    }
  };
  walk('services/game/public/');
  for (const line of events) assert.ok(lines.has(line), `the client's literal speak event ${line} is also a voice.say line`);
  return { lines: [...lines], callers: [...callers] };
}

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

// Synthetic public views in the exact shape presentationEvents reads (services/game/partner-presentation.mjs).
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
  // The signal lives in existing storage: the shared table's outbox row and the single player's row.
  const outbox = source(ENGINE_SIGNALS.emitter.sharedTable.migration);
  assert.ok(outbox.includes(`CREATE TABLE ${ENGINE_SIGNALS.emitter.sharedTable.table} (`), 'outbox table is defined by the named migration');
  const native = source(ENGINE_SIGNALS.emitter.singlePlayer.schema);
  const start = native.indexOf(`CREATE TABLE ${ENGINE_SIGNALS.emitter.singlePlayer.table} (`);
  assert.ok(start >= 0, 'native presentation table is defined by the product schema');
  const definition = native.slice(start, native.indexOf(');', start));
  // A column is the name followed by its type; a name inside REFERENCES (...) does not count.
  for (const column of ENGINE_SIGNALS.emitter.singlePlayer.columns) assert.match(definition, new RegExp(`(?:\\(|,)\\s*${column}\\s+[A-Z]+`), `column ${column}`);
  const coordinator = source(ENGINE_SIGNALS.emitter.sharedTable.writer.path);
  const payload = coordinator.match(/const publicPresentation = [^\n]*\n[^\n]*\n[^\n]*/)[0];
  for (const key of ENGINE_SIGNALS.emitter.sharedTable.payloadKeys) assert.match(payload, new RegExp(`\\b${key}\\b`), `outbox payload carries ${key}`);
  for (const kind of ENGINE_SIGNALS.emitter.sharedTable.kinds) assert.ok(coordinator.includes(`'${kind}'`) || coordinator.includes(`"${kind}"`), `coordinator writes kind ${kind}`);
  for (const reader of ENGINE_SIGNALS.readers) assert.ok(source(reader.path).length > 0, reader.path);
});

test('(a) every signal the engine emits resolves to a contract slot, and every contract slot is reachable', () => {
  const { scenarios, events } = generated();
  same(new Set(events.map(event => event.type)), Object.keys(ENGINE_SIGNALS.eventTypes), 'emitted event types are exactly the contract types');
  const speech = ENGINE_SIGNALS.clipChoices['speech-slot-standard'], { generator, singlePlayerClient: client } = ENGINE_SIGNALS.emitter;
  const lines = new Set(events.filter(event => event.type === 'speak').map(event => event.line));
  same(lines, generator.speakLines, 'the engine speaks exactly the generator lines');
  same(lines, NATIVE_ROOM_SPEECH_SLOTS, 'the generator lines are the native room speech slots');
  // The single-player client speaks its own lines in a game step (greeting, bust, sidebet).
  const spoken = clientSpeech();
  same(spoken.callers, client.callers, 'the voice.say callers are the listed client files');
  same(spoken.lines, client.speakLines, 'the client speaks exactly the listed lines');
  same(speech.emittedLines, new Set([...lines, ...spoken.lines]), 'emitted lines are the engine lines plus the client lines');
  same(slot('speak.other').emittedSituations, speech.emittedLines.filter(line => speechSlotEventId(line) === 'speak.other'));
  // A client line without a committed instruction still reaches select as {type, line}.
  for (const line of spoken.lines.filter(line => !lines.has(line))) assert.deepEqual(presentationInput({ type: 'speak', line }, []), { type: 'speak', line }, `${line} passes select`);
  const app = source(client.path);
  assert.ok(app.includes(`localPresentation?.present({ type: 'speak', line: t }`) && app.includes(`localPresentation?.present({ type: 'speak', line: id }`), client.request);
  // The rehearsal panel plays any line, but only behind ?rehearsal=1 and never from a game step.
  const rehearsal = source(client.rehearsal.path);
  const [queryKey, queryValue] = client.rehearsal.query.split('=');
  assert.ok(rehearsal.includes(`get('${queryKey}') !== '${queryValue}'`) && app.includes('playRecorded(id, signal)'), client.rehearsal.rule);
  assert.ok(app.includes('const LINES = { ...SPEECH_LINES };') && app.includes('const VOICE_LINES = Object.keys(LINES);'), 'the rehearsal panel lists SPEECH_LINES');
  same(Object.keys(SPEECH_LINES), speech.allLines, 'the rehearsal panel offers every speech line');
  const rehearsalOnly = speech.allLines.filter(line => !speech.emittedLines.includes(line));
  same(rehearsalOnly, ['peek', 'chatter1', 'chatter2', 'farewell'], 'only the rehearsal panel plays these lines');
  // select's line pattern has no digits: chatter1/chatter2 are refused (a known gap the rule names).
  for (const line of rehearsalOnly) {
    if (/^[a-z]{2,40}$/.test(line)) assert.deepEqual(presentationInput({ type: 'speak', line }, []), { type: 'speak', line });
    else assert.throws(() => presentationInput({ type: 'speak', line }, []), /Unsupported presentation request/, `${line} is refused by select`);
  }
  assert.ok(client.rehearsal.rule.includes('chatter1') && client.rehearsal.rule.includes('chatter2'), 'the rehearsal rule names the refused lines');
  assert.ok(scenarios.collect.some(event => event.type === 'idle') && scenarios.opening.some(event => event.type === 'turn'));
  assert.ok(Object.values(scenarios).flat().some(event => event.type === 'reveal'), 'the hole card reveal is emitted at settlement');
  const reached = new Set(spoken.lines.map(line => engineSlotFor({ type: 'speak', line }).family));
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
  // Engine → slot: only real presentationEvents and the client's voice.say lines count. Every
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
  const presentationFields = channel.match(/fields\('(roomId [^']+)'\),lines:list\(fields\('([^']+)'\)/);
  same(presentationFields[1].split(' '), ENGINE_SIGNALS.emitter.sharedTable.presentationKeys.filter(key => !['events', 'lines'].includes(key)));
  same(presentationFields[2].split(' '), ENGINE_SIGNALS.emitter.sharedTable.lineKeys);
  const steps = source(ENGINE_SIGNALS.emitter.sharedTable.enrichment.path);
  for (const field of ENGINE_SIGNALS.emitter.sharedTable.enrichment.adds) assert.ok(steps.includes(`${field}:`) || steps.includes(`${field} `), `filmed steps add ${field}`);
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

test('(b) every speech slot a dealer version can hold is listed with its standard variant id and emitted subset', () => {
  const speech = ENGINE_SIGNALS.clipChoices['speech-slot-standard'];
  same(SPEECH_SLOT_IDS, speech.allLines);
  same(ENGINE_SIGNALS.slots.filter(row => row.sourceType === 'speak').flatMap(row => row.situations), speech.allLines, 'speech slots cover every line once');
  for (const line of SPEECH_SLOT_IDS) {
    const eventId = speechSlotEventId(line);
    assert.ok(slot(eventId).situations.includes(line), `${line} belongs to ${eventId}`);
    const variantId = speechSlotVariantId('paow', eventId, line);
    assert.equal(variantId, eventId === 'speak.other' ? `paow.speak.other.slot-${line}` : `paow.${eventId}.standard`, speech.variantId);
  }
  same(ENGINE_SIGNALS.emitter.generator.speakLines, NATIVE_ROOM_SPEECH_SLOTS, 'the committed package binds the engine lines');
  const clips = source('packages/presentation/server/native-room-speech-clips.mjs');
  assert.ok(clips.includes('for (const lineId of NATIVE_ROOM_SPEECH_SLOTS)') && clips.includes('speechSlotStandard(project, dealerId, speechSlotEventId(lineId), lineId)'));
  assert.ok(clips.includes(`clips[lineId] = { id: record.id, sha256: record.sha256 };`), 'the speech take is {id, sha256}');
  const client = source('services/game/public/local-presentation.mjs');
  assert.ok(client.includes(`if (selectionMode('speak') !== 'off' || mode === 'rules' || typeof event.speechTake?.sha256 !== 'string') return null;`), speech.directPlayback);
  const selectionSource = source('services/game/shared-room-presentation-selection.mjs');
  assert.ok(selectionSource.includes(`if(!['${speech.languages.join("','")}'].includes(capture.language)`), 'room languages a speech take can be chosen for');
});

test('(b) every filmed take a dealer version can hold is a listed target and pose variant, chosen per slot', () => {
  const filmed = ENGINE_SIGNALS.clipChoices['filmed-profile'];
  const pattern = new RegExp(filmed.takeKeyPattern);
  const registered = ['paow', 'dragan'].map(dealerId => registeredFilmedProfile(dealerId));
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
  // The played variant list is the code's: the studio profile's take-key pattern and the
  // filmed profile validator's variant list. u/iu are played take keys, not only aliases.
  const takeKey = source('packages/presentation/contracts/filmed-profiles/studio-profile.mjs').match(/const TAKE_KEY=\/(.+?)\/,/);
  assert.ok(takeKey, 'studio-profile.mjs declares TAKE_KEY');
  assert.equal(takeKey[1], filmed.takeKeyPattern, 'the studio take key is the contract pattern');
  const [, patternTargets, patternVariants] = filmed.takeKeyPattern.match(/^\^\(\?:(.+)\):\(\?:(.+)\)\$$/);
  same(patternTargets.split('|').flatMap(part => part === '[1-7]' ? ['1', '2', '3', '4', '5', '6', '7'] : [part]), filmed.targets, 'pattern targets');
  same(patternVariants.split('|'), filmed.playedVariants, 'pattern variants are the played variants');
  const profileSource = source('packages/presentation/contracts/filmed-profile.mjs');
  const validated = profileSource.match(/!\[([^\]]*)\]\.includes\(take\.variant\)/);
  assert.ok(validated, 'filmed-profile.mjs lists the take variants it accepts');
  same(validated[1].split(',').map(item => item.trim().replace(/^'|'$/g, '') || 'base'), filmed.playedVariants, 'validateFilmedDealProfile accepts exactly the played variants');
  // u/iu keep the base/i track (appended return); v/iv have their own <target>v track except in a studio copy.
  assert.ok(profileSource.includes(`take.track===take.target+(take.variant.endsWith('v')?'v':'')`), filmed.appendedReturnRule);
  // The planner, not the text: a lone deal to box 3 needs VILA → VILA (iu/iv); box 3 then
  // box 4 joins at REDO, so box 4 needs REDO → VILA (u/v). The seed plays its filmed v/iv;
  // the same profile with the appended-return take (base/i footage, endPose VILA) in place
  // of v/iv plays u/iu.
  const paow = registeredFilmedProfile('paow');
  const dealTo = (box, shoeDraw) => ({ type: 'deal', to: 'box', box, handIndex: 0, faceDown: false, shoeDraw, card: { r: '8', s: '♠' } });
  const appendedReturn = (profile, target, variant, hash) => {
    const source = profile.takes.find(take => take.key === `${target}:${variant === 'iu' ? 'i' : 'base'}`);
    const preferred = `${target}:${filmed.appendedReturns[variant]}`;
    return { ...profile, takes: [...profile.takes.filter(take => take.key !== preferred), { ...source, key: `${target}:${variant}`, variant, endPose: 'VILA', sha256: hash.repeat(64) }] };
  };
  const playedKeys = (profile, events) => {
    const videos = profile.takes.map(take => ({ id: `video-${take.key.replace(':', '-')}`, sha256: take.sha256, available: true, classification: { dealerId: 'paow' } }));
    const plan = planFilmedDealSequence({ profile, events, inventory: { videos }, dealerId: 'paow' });
    assert.equal(plan.complete, true, plan.reason);
    return plan.steps.map(step => step.takeKey);
  };
  assert.deepEqual(playedKeys(paow, [dealTo(3, 1)]), ['4:iv'], 'iv is played when the profile has it');
  assert.deepEqual(playedKeys(appendedReturn(paow, '4', 'iu', 'e'), [dealTo(3, 1)]), ['4:iu'], 'otherwise the iu take itself is played');
  assert.deepEqual(playedKeys(paow, [dealTo(3, 1), dealTo(4, 2)]), ['4:i', '5:v'], 'v is played when the profile has it');
  assert.deepEqual(playedKeys(appendedReturn(paow, '5', 'u', 'd'), [dealTo(3, 1), dealTo(4, 2)]), ['4:i', '5:u'], 'otherwise the u take itself is played');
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
  const material = source('packages/presentation/contracts/room-game-config.mjs');
  assert.ok(material.includes(`film.variants.length>${filmed.variants.max}`) && material.includes('![1,2,3].includes(film.schemaVersion)'));
  assert.ok(material.includes(`variants=film?.schemaVersion===${filmed.variants.filmSchemaVersion};`), 'own filmed variants need the listed film schema version');
  const studioModel = source('packages/presentation/contracts/studio-model.mjs');
  assert.ok(studioModel.includes(`keys(variant.selection, [${ENGINE_SIGNALS.selection.variantSelectionKeys.map(key => `'${key}'`).join(', ')}]`), 'variant selection keys');
  assert.ok(studioModel.includes(`(filmedCounts.get(line.dealerId)??0)>=${filmed.variants.max}`), 'at most the listed variants per dealer');
  const choices = source('packages/presentation/contracts/native-room-filmed-choices.mjs');
  assert.ok(choices.includes(`const keys=[${filmed.variants.choiceKeys.map(key => `'${key}'`).join(',')}];`), 'committed filmed choice keys');
  const variant = source('services/game/filmed-deal-variant.mjs');
  assert.ok(variant.includes(`if (mode !== 'rules'`), 'a filmed variant is chosen only in rules mode');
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

test('(c) the Director accepts exactly the contract types and paths and drops everything else', () => {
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
  const openclaw = source('packages/director/openclaw.mjs');
  const opportunity = openclaw.slice(openclaw.indexOf('const opportunity = {'), openclaw.indexOf('};', openclaw.indexOf('const opportunity = {')));
  for (const key of director.requestKeys) assert.match(opportunity, new RegExp(`\\b${key}:`), `Director request carries ${key}`);
  for (const key of director.candidateKeys) assert.match(opportunity, new RegExp(`\\b${key}:`), `candidate carries ${key}`);
  assert.ok(openclaw.includes(`[${director.responseKeys.map(key => `'${key}'`).join(', ')}]`), 'Director answers with exactly the response keys');
  const service = source(director.service.path);
  for (const route of director.service.routes) assert.ok(service.includes(`'${route}'`), `service route ${route}`);
  assert.ok(service.includes('normalizeInput(body)') && service.includes('normalizeInput({ event, context: body.context'), 'the service normalises every engine event through the contract projection');
  assert.ok(service.includes(`prepareDecision(body?.catalog, { ...body?.input, mode: 'active' })`), director.service.adviceBodyKeys.join(','));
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
  const advice = source('packages/presentation/server/idle-advice.mjs');
  assert.ok(advice.includes(`exact(body, [${reactions.requestKeys.map(key => `'${key}'`).join(', ')}])`), 'game-event request keys');
  assert.ok(advice.includes(`exact(source, [${reactions.sourceRefKeys.map(key => `'${key}'`).join(', ')}])`), 'sourceRef keys');
  assert.ok(advice.includes(`'${reactions.sourceRefKind}'`) && advice.includes(`['${reactions.modes.join("', '")}'].includes(body.mode)`));
  // Selection modes and the phase each engine type is read under.
  const selection = ENGINE_SIGNALS.selection;
  same([...OPENCLAW_MODES], selection.modes);
  assert.deepEqual([...OPENCLAW_PHASES], selection.phases);
  const lane = { openclaw: { idle: 'rules', deal: 'active', reveal: 'shadow', speak: 'random', probe: 'off' } };
  for (const [type, phase] of Object.entries(selection.phaseOf)) assert.equal(publishedSelectionMode(lane, { type }), lane.openclaw[phase], `${type} is read as ${phase}`);
  assert.equal(publishedSelectionMode({}, { type: 'deal' }), 'off', 'a frozen package without a mode fails closed');
  const selectionSource = source('packages/presentation/server/selection.mjs');
  assert.ok(selectionSource.includes(`mode: ['rules', 'random'].includes(body.mode) ? 'active' : body.mode`), 'rules and random ask the Director as active');
  for (const mode of selection.modes) assert.equal(selection.directorModeFor[mode], ['rules', 'random'].includes(mode) ? 'active' : mode, `Director mode for ${mode}`);
  assert.ok(selectionSource.includes(`if (!['${selection.modes.join("', '")}'].includes(body?.mode))`), 'select accepts exactly the listed modes');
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
