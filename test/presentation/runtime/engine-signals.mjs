import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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
import { IDLE_OFFER_TTL_MS, createIdleOffers } from '../../../packages/presentation/runtime/idle-rotation.mjs';
import { IDLE_GAME_EVENTS, idleGameEvent, IDLE_ADVICE_LIMITS } from '../../../packages/presentation/server/idle-advice.mjs';
import { SOURCE_TYPES, MODES, CONDITION_PATHS, normalizeInput } from '../../../packages/director/engine.mjs';
import { OPENCLAW_MODES, OPENCLAW_PHASES } from '../../../packages/presentation/contracts/studio-model.mjs';
import { publishedSelectionMode } from '../../../services/game/shared-room-presentation-selection.mjs';
import { PRESENTATION_CAPABILITY_VERSION_HEADER, PRESENTATION_CAPABILITY_DEFAULT_VERSION } from '../../../packages/presentation/capability-contract.mjs';
import { loadRuntimeBundle } from '../../../services/openclaw/lab/deploy/runtime-bundle.mjs';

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
  const lines = new Set(events.filter(event => event.type === 'speak').map(event => event.line));
  same(lines, ENGINE_SIGNALS.clipChoices['speech-slot-standard'].emittedLines, 'the engine speaks exactly the listed lines');
  same(lines, NATIVE_ROOM_SPEECH_SLOTS, 'the listed lines are the native room speech slots');
  same(slot('speak.other').emittedSituations, [...lines].filter(line => speechSlotEventId(line) === 'speak.other'));
  assert.ok(scenarios.collect.some(event => event.type === 'idle') && scenarios.opening.some(event => event.type === 'turn'));
  assert.ok(Object.values(scenarios).flat().some(event => event.type === 'reveal'), 'the hole card reveal is emitted at settlement');
  const reached = new Set();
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
  // Reachability in the other direction: each listed slot situation has an engine event that lands in it.
  const probes = [
    ...[0, 1, 2, 3, 4, 5, 6].map(box => ({ type: 'deal', to: 'box', box, handIndex: 0, faceDown: false, card: { r: '8', s: '♠' }, shoeDraw: box + 1, clip: { action: box <= 1 ? 'deal-left' : box >= 5 ? 'deal-right' : 'deal-centre', fallback: 'slide' } })),
    { type: 'deal', to: 'dealer', box: null, handIndex: null, faceDown: false, card: { r: '9', s: '♣' }, shoeDraw: 8, clip: { action: 'deal-dealer', fallback: 'slide' } },
    { type: 'deal', to: 'dealer', box: null, handIndex: null, faceDown: true, card: null, shoeDraw: 9, clip: { action: 'deal-dealer', fallback: 'slide' } },
    { type: 'reveal', to: 'dealer', card: { r: 'K', s: '♦' }, shoeDraw: 9 },
    { type: 'idle' },
    ...SPEECH_SLOT_IDS.map(line => ({ type: 'speak', line })),
  ];
  for (const probe of probes) {
    const resolved = engineSlotFor(probe);
    assert.ok(resolved, `${probe.type} ${probe.line ?? probe.box ?? probe.to} resolves`);
    assert.equal(resolved.eventId, catalogueEventId(probe));
    assert.equal(resolved.situation, mediaSituationForEvent(resolved.eventId, probe));
    reached.add(resolved.family);
  }
  const transitions = slot('transition.shoe');
  assert.equal(transitions.emitted, false);
  for (const pose of transitions.situations) assert.equal(mediaSituationForEvent('transition.shoe', { pose }), pose, 'shoe transitions keep their resolver situations');
  same(reached, [...families].filter(family => !family.startsWith('transition.shoe/')), 'every emitted slot situation is reachable and nothing else is listed');
  for (const row of ENGINE_SIGNALS.slots) assert.equal(row.emitted, row.eventId !== 'transition.shoe');
});

test('(a) the shared table forwards exactly the public fields the contract lists, per event type', () => {
  const channel = source(ENGINE_SIGNALS.emitter.sharedTable.channel.path);
  const start = channel.indexOf('const eventShapes = {');
  const block = channel.slice(start, channel.indexOf('\n};', start));
  const split = text => { const out = []; let depth = 0, current = ''; for (const ch of text) { if ('({['.includes(ch)) depth++; if (')}]'.includes(ch)) depth--; if (ch === ',' && depth === 0) { out.push(current); current = ''; } else current += ch; } if (current.trim()) out.push(current); return out.map(part => part.trim()).filter(Boolean); };
  for (const [type, shape] of Object.entries(ENGINE_SIGNALS.eventTypes)) {
    const match = block.match(new RegExp(`\\b${type}:(\\{[\\s\\S]*?\\}|fields\\('[^']*'\\))(?=,\\s*\\n?\\s*\\w+:|\\s*$)`));
    assert.ok(match, `channel shapes ${type}`);
    const names = [];
    for (const part of split(match[1].replace(/^\{|\}$/g, ''))) {
      const fields = part.match(/^\.\.\.fields\('([^']+)'\)$|^fields\('([^']+)'\)$/);
      if (fields) names.push(...(fields[1] ?? fields[2]).split(' '));
      else if (part === '...filmed') names.push(...['filmedTake', 'filmedTransitions']);
      else names.push(part.split(':')[0].trim());
    }
    same(names, shape.publicFields, `public fields of ${type}`);
    same(engineSignalFields(type), shape.publicFields);
  }
  const shapes = ENGINE_SIGNALS.fieldShapes;
  assert.ok(channel.includes(`const card = fields('${shapes.card.join(' ')}');`));
  assert.ok(channel.includes(`const clipRef = fields('${shapes.clipRef.join(' ')}');`));
  assert.ok(channel.includes(`filmedTake:fields('${shapes.filmedTake.join(' ')}')`));
  assert.ok(channel.includes(`clip:fields('${shapes.clip.join(' ')}')`));
  assert.ok(channel.includes(`hands:list(fields('${shapes.hand.join(' ')}')`));
  assert.ok(channel.includes(`filmedTransitions:{${shapes.filmedTransitions.map(key => `${key}:clipRef`).join(',')}}`));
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
  same(speech.emittedLines, NATIVE_ROOM_SPEECH_SLOTS);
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
  same(variants, filmed.playedVariants, 'the registered profiles use every played pose variant and nothing else');
  same(Object.keys(CLIP_POSE_VARIANTS), Object.keys(filmed.poseVariants));
  for (const [key, row] of Object.entries(CLIP_POSE_VARIANTS)) assert.equal(`${row.start} → ${row.end}`, filmed.poseVariants[key]);
  for (const [alias, target] of Object.entries(filmed.authoringAliases)) assert.equal(clipPoseVariant(alias), target);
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
  same(studioContract.events.map(event => event.id), [...ENGINE_SIGNALS.slots.map(row => row.eventId), ...nodes], 'the studio registry lists the same slots and game-fact nodes');
  for (const row of ENGINE_SIGNALS.slots) {
    const event = studioContract.events.find(item => item.id === row.eventId);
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
  const known = new Set([...families].map(family => family.split('/')[0]), ...Object.values(ENGINE_SIGNALS.eventTypes).flatMap(shape => shape.catalogNodes ?? []));
  for (const [name, text] of Object.entries(bundle.files)) {
    for (const token of text.match(/\b(?:speak|deal|reveal|idle|turn|settle|transition)\.[a-z][a-zA-Z.-]*[a-zA-Z]/g) ?? []) assert.ok(known.has(token), `${name} names ${token}, which is not a contract slot`);
  }
});
