// Machine-readable contract for the signals the game engine emits to the
// presentation and to OpenClaw/Director. The JSON is the single source; this
// module validates its shape and lets a reader resolve a slot through the
// contract instead of through the engine's own code. The engine never imports
// this module: test/presentation/runtime/engine-signals.mjs proves that the
// contract and the engine agree, in both directions.
import contract from './engine-signals.json' with { type: 'json' };

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const strings = value => Array.isArray(value) && value.length > 0 && value.every(item => typeof item === 'string' && item.length > 0);
const unique = values => new Set(values).size === values.length;
const sameSet = (a, b) => [...a].sort().join(',') === [...b].sort().join(',');
const fail = detail => { throw Object.assign(new Error(`engine_signals_contract_invalid: ${detail}`), { code: 'engine_signals_contract_invalid' }); };
function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.freeze(value); for (const item of Object.values(value)) deepFreeze(item); }
  return value;
}

export const ENGINE_SIGNALS_ID = 'scoutgaming-engine-signals';

export function assertEngineSignalsContract(value = contract) {
  if (!record(value) || value.schemaVersion !== 1 || value.id !== ENGINE_SIGNALS_ID || !Number.isSafeInteger(value.revision) || value.revision < 1) fail('header');
  if (!record(value.emitter) || !record(value.emitter.sharedTable) || !record(value.emitter.singlePlayer)) fail('emitter');
  const generator = value.emitter.generator, client = value.emitter.singlePlayerClient;
  if (!record(generator) || typeof generator.path !== 'string' || !strings(generator.speakLines) || !unique(generator.speakLines)) fail('emitter.generator');
  if (!record(client) || typeof client.path !== 'string' || !strings(client.callers) || !client.callers.includes(client.path) || !strings(client.speakLines) || !unique(client.speakLines)
    || !record(client.rehearsal) || typeof client.rehearsal.path !== 'string' || typeof client.rehearsal.query !== 'string'
    || typeof client.rehearsal.linesFrom?.path !== 'string' || typeof client.rehearsal.linesFrom.symbol !== 'string') fail('emitter.singlePlayerClient');
  const shared = value.emitter.sharedTable;
  if (typeof shared.outboxContract !== 'string' || !strings(shared.payloadKeys) || !strings(shared.kinds) || !strings(shared.presentationKeys)
    || !strings(shared.optionalPresentationKeys) || !strings(shared.statuses) || !strings(shared.lineKeys) || !strings(shared.enrichment?.adds)) fail('sharedTable');
  if (!strings(value.emitter.singlePlayer.columns) || !strings(value.emitter.singlePlayer.select?.committedTypes)) fail('singlePlayer');
  if (!record(value.capability) || typeof value.capability.header !== 'string' || !Number.isSafeInteger(value.capability.defaultVersion)) fail('capability');
  if (!record(value.fieldShapes) || !Object.values(value.fieldShapes).every(strings)) fail('fieldShapes');
  if (!record(value.eventTypes) || !Object.keys(value.eventTypes).length) fail('eventTypes');
  for (const [type, shape] of Object.entries(value.eventTypes)) {
    if (!record(shape) || !strings(shape.publicFields) || !unique(shape.publicFields) || shape.publicFields[0] !== 'type' || typeof shape.mediaSlot !== 'boolean') fail(`eventTypes.${type}`);
    if (shape.mediaSlot ? typeof shape.slotRule !== 'string' : !strings(shape.catalogNodes) || !strings(shape.idleReactions)) fail(`eventTypes.${type}.slot`);
  }
  // Clip choices are validated before the slots that refer to them.
  if (!record(value.clipChoices)) fail('clipChoices');
  const filmed = value.clipChoices['filmed-profile'];
  // Played take variants are the four pose variants plus the appended returns (u, iu),
  // each of which names the separately filmed variant played instead when the profile has it.
  const poses = record(filmed?.poseVariants) ? Object.keys(filmed.poseVariants) : [];
  const appended = record(filmed?.appendedReturns) ? Object.entries(filmed.appendedReturns) : null;
  if (!record(filmed) || typeof filmed.takeKeyPattern !== 'string' || !strings(filmed.targets) || !poses.length || !strings(filmed.playedVariants)
    || !unique(filmed.playedVariants) || !appended?.length
    || !appended.every(([variant, preferred]) => !poses.includes(variant) && poses.includes(preferred))
    || !sameSet(filmed.playedVariants, [...poses, ...appended.map(([variant]) => variant)])
    || !record(filmed.fileSuffixAliases) || !Object.values(filmed.fileSuffixAliases).every(variant => poses.includes(variant))
    || !record(filmed.variants) || !Number.isSafeInteger(filmed.variants.filmSchemaVersion) || !Number.isSafeInteger(filmed.variants.max)
    || !strings(filmed.variants.eventIds) || !strings(filmed.variants.choiceKeys)) fail('clipChoices.filmed-profile');
  const speech = value.clipChoices['speech-slot-standard'];
  if (!record(speech) || !strings(speech.allLines) || !unique(speech.allLines) || !strings(speech.emittedLines) || !speech.emittedLines.every(line => speech.allLines.includes(line))
    || !strings(speech.languages)) fail('clipChoices.speech-slot-standard');
  // A line is emitted when the engine or the single-player client speaks it in a game step.
  if (!sameSet(speech.emittedLines, new Set([...generator.speakLines, ...client.speakLines]))) fail('clipChoices.speech-slot-standard.emittedLines');
  const idle = value.clipChoices['idle-policy'];
  if (!record(idle) || !strings(idle.uses) || !strings(idle.offerUses) || !idle.offerUses.every(use => idle.uses.includes(use))
    || !Number.isSafeInteger(idle.offerTtlMs) || !strings(idle.offerKeys)) fail('clipChoices.idle-policy');
  for (const name of ['shoe-transition', 'scene-transition']) if (!record(value.clipChoices[name]) || typeof value.clipChoices[name].field !== 'string' || !value.clipChoices[name].field) fail(`clipChoices.${name}`);
  for (const [name, choice] of Object.entries(value.clipChoices)) if (!record(choice) || !strings(choice.sources)) fail(`clipChoices.${name}.sources`);
  if (!Array.isArray(value.slots) || !value.slots.length || !unique(value.slots.map(slot => slot?.eventId))) fail('slots');
  for (const slot of value.slots) {
    if (!record(slot) || typeof slot.eventId !== 'string' || !/^[a-z]+\.[a-z.]+$/.test(slot.eventId) || typeof slot.sourceType !== 'string'
      || !strings(slot.situations) || !unique(slot.situations) || typeof slot.emitted !== 'boolean' || !record(value.clipChoices[slot.clipChoice])) fail(`slots.${slot?.eventId}`);
    if (slot.emittedSituations !== undefined && (!strings(slot.emittedSituations) || !slot.emittedSituations.every(item => slot.situations.includes(item)))) fail(`slots.${slot.eventId}.emittedSituations`);
    if (slot.takeTargets !== undefined && (!strings(slot.takeTargets) || !slot.takeTargets.every(target => filmed.targets.includes(target)))) fail(`slots.${slot.eventId}.takeTargets`);
    if (slot.emitted && !value.eventTypes[slot.sourceType]?.mediaSlot) fail(`slots.${slot.eventId}.sourceType`);
    if (!slot.emitted && (typeof slot.carriedAs !== 'string' || !slot.carriedAs)) fail(`slots.${slot.eventId}.carriedAs`);
    if (slot.pending !== undefined && (slot.emitted || typeof slot.pending !== 'string' || !slot.pending)) fail(`slots.${slot.eventId}.pending`);
  }
  const speakSituations = value.slots.filter(slot => slot.sourceType === 'speak').flatMap(slot => slot.situations);
  if (!unique(speakSituations) || !sameSet(speakSituations, speech.allLines)) fail('slots.speak');
  const speakEmitted = value.slots.filter(slot => slot.sourceType === 'speak').flatMap(slot => slot.emitted ? slot.emittedSituations ?? slot.situations : []);
  if (!sameSet(speakEmitted, speech.emittedLines)) fail('slots.speak.emittedSituations');
  if (!filmed.variants.eventIds.every(eventId => value.slots.some(slot => slot.eventId === eventId && slot.filmedVariants === true))) fail('clipChoices.filmed-profile.variants.eventIds');
  if (!record(value.selection) || !strings(value.selection.modes) || !strings(value.selection.phases) || !record(value.selection.phaseOf)
    || !sameSet(Object.keys(value.selection.phaseOf), Object.keys(value.eventTypes))
    || !Object.values(value.selection.phaseOf).every(phase => value.selection.phases.includes(phase))
    || !strings(value.selection.variantSelectionKeys) || !record(value.selection.directorModeFor)
    || !sameSet(Object.keys(value.selection.directorModeFor), value.selection.modes)) fail('selection');
  if (!record(value.idleReactions) || !strings(value.idleReactions.events) || typeof value.idleReactions.sourceRefKind !== 'string'
    || !strings(value.idleReactions.sourceRefKeys) || !strings(value.idleReactions.requestKeys) || !strings(value.idleReactions.modes)
    || !value.idleReactions.modes.every(mode => value.selection.modes.includes(mode)) || !Number.isSafeInteger(value.idleReactions.ttlMs)) fail('idleReactions');
  const reactions = Object.values(value.eventTypes).flatMap(shape => shape.idleReactions ?? []);
  if (!sameSet(reactions, value.idleReactions.events)) fail('idleReactions.events');
  const director = value.director;
  if (!record(director) || !strings(director.sourceTypes) || !strings(director.modes) || !strings(director.eventPaths) || !strings(director.settleHandKeys)
    || !strings(director.requestKeys) || !strings(director.candidateKeys) || !strings(director.responseKeys) || !strings(director.service?.routes)
    || !strings(director.service.adviceBodyKeys) || !strings(director.runtimeBundle?.roles)) fail('director');
  if (!sameSet(director.sourceTypes, Object.keys(value.eventTypes))) fail('director.sourceTypes');
  if (!Object.values(value.selection.directorModeFor).every(mode => director.modes.includes(mode))) fail('selection.directorModeFor');
  const fields = new Set(Object.values(value.eventTypes).flatMap(shape => shape.publicFields));
  for (const path of director.eventPaths) if (!fields.has(path.split('.')[0])) fail(`director.eventPaths.${path}`);
  if (!director.settleHandKeys.every(key => value.fieldShapes.hand.includes(key))) fail('director.settleHandKeys');
  if (!Array.isArray(value.readers) || !value.readers.every(reader => record(reader) && typeof reader.path === 'string' && typeof reader.role === 'string')) fail('readers');
  return value;
}

export const ENGINE_SIGNALS = deepFreeze(assertEngineSignalsContract(structuredClone(contract)));

const SLOTS = new Map(ENGINE_SIGNALS.slots.map(slot => [slot.eventId, slot]));
// Situation → slot for the slots whose situation is a listed value (speech lines, player boxes).
const SPEAK_SLOT_BY_LINE = new Map(ENGINE_SIGNALS.slots.filter(slot => slot.sourceType === 'speak').flatMap(slot => slot.situations.map(line => [line, slot])));
const DEAL_SLOT_BY_BOX = new Map(ENGINE_SIGNALS.slots.filter(slot => slot.sourceType === 'deal' && slot.eventId.startsWith('deal.player.')).flatMap(slot => slot.situations.map(box => [box, slot])));

/** The speech lines with a dedicated slot (speak.<line>); every other line is speak.other. */
export const DEDICATED_SPEECH_LINES = Object.freeze([...SPEAK_SLOT_BY_LINE].filter(([, slot]) => slot.eventId !== 'speak.other').map(([line]) => line));

/** The catalogue slot (eventId/situation) an emitted engine event belongs to. Lines and
 * boxes resolve through the contract's tables; the dealer, reveal and idle situations
 * follow the field rules the contract states for those types. turn and settle are game
 * facts: null. The engine-signals test binds this reader to the engine's own routing. */
export function engineSlotFor(event) {
  if (!record(event) || typeof event.type !== 'string') return null;
  let slot = null, situation = null;
  if (event.type === 'speak' && typeof event.line === 'string') {
    slot = SPEAK_SLOT_BY_LINE.get(event.line) ?? null; situation = event.line;
  } else if (event.type === 'reveal' && event.to === 'dealer') {
    slot = SLOTS.get('reveal.dealer'); situation = 'dealer-hole';
  } else if (event.type === 'idle') {
    slot = SLOTS.get('idle.ready'); situation = 'ready';
  } else if (event.type === 'deal' && event.to === 'dealer') {
    slot = SLOTS.get('deal.dealer'); situation = event.faceDown === true ? 'dealer-hole' : event.faceDown === false ? 'dealer-up' : null;
  } else if (event.type === 'deal' && event.to === 'box' && Number.isInteger(event.box)) {
    situation = `box${event.box}`; slot = DEAL_SLOT_BY_BOX.get(situation) ?? null;
  }
  if (!slot || !situation || !slot.situations.includes(situation)) return null;
  return Object.freeze({ eventId: slot.eventId, situation, family: `${slot.eventId}/${situation}`, clipChoice: slot.clipChoice });
}

/** The public field names the shared table's channel may forward for a type. */
export function engineSignalFields(type) {
  // Own keys only: 'constructor' or '__proto__' is not an event type.
  return typeof type === 'string' && Object.hasOwn(ENGINE_SIGNALS.eventTypes, type) ? [...ENGINE_SIGNALS.eventTypes[type].publicFields] : null;
}
