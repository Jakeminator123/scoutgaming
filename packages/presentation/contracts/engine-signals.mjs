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
const fail = detail => { throw Object.assign(new Error(`engine_signals_contract_invalid: ${detail}`), { code: 'engine_signals_contract_invalid' }); };

export const ENGINE_SIGNALS_ID = 'scoutgaming-engine-signals';
export const DEDICATED_SPEECH_LINES = Object.freeze(['goodluck', 'insurance', 'double']);

export function assertEngineSignalsContract(value = contract) {
  if (!record(value) || value.schemaVersion !== 1 || value.id !== ENGINE_SIGNALS_ID || !Number.isSafeInteger(value.revision) || value.revision < 1) fail('header');
  if (!record(value.emitter) || !record(value.emitter.sharedTable) || !record(value.emitter.singlePlayer)) fail('emitter');
  const shared = value.emitter.sharedTable;
  if (typeof shared.outboxContract !== 'string' || !strings(shared.payloadKeys) || !strings(shared.kinds) || !strings(shared.presentationKeys) || !strings(shared.lineKeys)) fail('sharedTable');
  if (!strings(value.emitter.singlePlayer.columns) || !strings(value.emitter.singlePlayer.select?.committedTypes)) fail('singlePlayer');
  if (!record(value.capability) || typeof value.capability.header !== 'string' || !Number.isSafeInteger(value.capability.defaultVersion)) fail('capability');
  if (!record(value.fieldShapes) || !Object.values(value.fieldShapes).every(strings)) fail('fieldShapes');
  if (!record(value.eventTypes) || !Object.keys(value.eventTypes).length) fail('eventTypes');
  for (const [type, shape] of Object.entries(value.eventTypes)) {
    if (!record(shape) || !strings(shape.publicFields) || !unique(shape.publicFields) || shape.publicFields[0] !== 'type' || typeof shape.mediaSlot !== 'boolean') fail(`eventTypes.${type}`);
    if (shape.mediaSlot ? typeof shape.slotRule !== 'string' : !strings(shape.catalogNodes) || !strings(shape.idleReactions)) fail(`eventTypes.${type}.slot`);
  }
  if (!Array.isArray(value.slots) || !value.slots.length || !unique(value.slots.map(slot => slot?.eventId))) fail('slots');
  for (const slot of value.slots) {
    if (!record(slot) || typeof slot.eventId !== 'string' || !/^[a-z]+\.[a-z.]+$/.test(slot.eventId) || typeof slot.sourceType !== 'string'
      || !strings(slot.situations) || !unique(slot.situations) || typeof slot.emitted !== 'boolean' || !record(value.clipChoices?.[slot.clipChoice])) fail(`slots.${slot?.eventId}`);
    if (slot.emittedSituations !== undefined && (!strings(slot.emittedSituations) || !slot.emittedSituations.every(item => slot.situations.includes(item)))) fail(`slots.${slot.eventId}.emittedSituations`);
    if (slot.takeTargets !== undefined && (!strings(slot.takeTargets) || !slot.takeTargets.every(target => value.clipChoices['filmed-profile'].targets.includes(target)))) fail(`slots.${slot.eventId}.takeTargets`);
    if (slot.emitted && !value.eventTypes[slot.sourceType]?.mediaSlot) fail(`slots.${slot.eventId}.sourceType`);
  }
  const filmed = value.clipChoices['filmed-profile'];
  if (typeof filmed?.takeKeyPattern !== 'string' || !strings(filmed.targets) || !record(filmed.poseVariants) || !strings(filmed.playedVariants)
    || !record(filmed.authoringAliases) || !record(filmed.variants) || !Number.isSafeInteger(filmed.variants.max) || !strings(filmed.variants.choiceKeys)) fail('clipChoices.filmed-profile');
  const speech = value.clipChoices['speech-slot-standard'];
  if (!strings(speech?.allLines) || !strings(speech.emittedLines) || !speech.emittedLines.every(line => speech.allLines.includes(line))) fail('clipChoices.speech-slot-standard');
  const idle = value.clipChoices['idle-policy'];
  if (!strings(idle?.uses) || !strings(idle.offerUses) || !idle.offerUses.every(use => idle.uses.includes(use)) || !Number.isSafeInteger(idle.offerTtlMs)) fail('clipChoices.idle-policy');
  if (!record(value.selection) || !strings(value.selection.modes) || !strings(value.selection.phases) || !record(value.selection.phaseOf)
    || Object.keys(value.selection.phaseOf).sort().join(',') !== Object.keys(value.eventTypes).sort().join(',')
    || !Object.values(value.selection.phaseOf).every(phase => value.selection.phases.includes(phase))) fail('selection');
  if (!record(value.idleReactions) || !strings(value.idleReactions.events) || typeof value.idleReactions.sourceRefKind !== 'string'
    || !strings(value.idleReactions.sourceRefKeys) || !strings(value.idleReactions.requestKeys) || !Number.isSafeInteger(value.idleReactions.ttlMs)) fail('idleReactions');
  const reactions = Object.values(value.eventTypes).flatMap(shape => shape.idleReactions ?? []);
  if (reactions.sort().join(',') !== [...value.idleReactions.events].sort().join(',')) fail('idleReactions.events');
  if (!record(value.director) || !strings(value.director.sourceTypes) || !strings(value.director.modes) || !strings(value.director.eventPaths)
    || !strings(value.director.requestKeys) || !strings(value.director.responseKeys) || !strings(value.director.service?.routes) || !strings(value.director.runtimeBundle?.roles)) fail('director');
  if (value.director.sourceTypes.slice().sort().join(',') !== Object.keys(value.eventTypes).sort().join(',')) fail('director.sourceTypes');
  const fields = new Set(Object.values(value.eventTypes).flatMap(shape => shape.publicFields));
  for (const path of value.director.eventPaths) if (!fields.has(path.split('.')[0])) fail(`director.eventPaths.${path}`);
  if (!Array.isArray(value.readers) || !value.readers.every(reader => record(reader) && typeof reader.path === 'string' && typeof reader.role === 'string')) fail('readers');
  return value;
}

export const ENGINE_SIGNALS = Object.freeze(assertEngineSignalsContract(contract));

const SLOTS = new Map(ENGINE_SIGNALS.slots.map(slot => [slot.eventId, slot]));

/** The catalogue slot (eventId/situation) an emitted engine event belongs to, read
 * through the contract's tables only. turn and settle are game facts: null. */
export function engineSlotFor(event) {
  if (!record(event) || typeof event.type !== 'string') return null;
  let eventId = null, situation = null;
  if (event.type === 'speak' && typeof event.line === 'string') {
    eventId = DEDICATED_SPEECH_LINES.includes(event.line) ? `speak.${event.line}` : 'speak.other';
    situation = event.line;
  } else if (event.type === 'reveal' && event.to === 'dealer') {
    eventId = 'reveal.dealer'; situation = 'dealer-hole';
  } else if (event.type === 'idle') {
    eventId = 'idle.ready'; situation = 'ready';
  } else if (event.type === 'deal' && event.to === 'dealer') {
    eventId = 'deal.dealer'; situation = event.faceDown === true ? 'dealer-hole' : event.faceDown === false ? 'dealer-up' : null;
  } else if (event.type === 'deal' && event.to === 'box' && Number.isInteger(event.box)) {
    situation = `box${event.box}`;
    eventId = ENGINE_SIGNALS.slots.find(slot => slot.sourceType === 'deal' && slot.situations.includes(situation))?.eventId ?? null;
  }
  const slot = eventId ? SLOTS.get(eventId) : null;
  if (!slot || !situation || !slot.situations.includes(situation)) return null;
  return Object.freeze({ eventId, situation, family: `${eventId}/${situation}`, clipChoice: slot.clipChoice });
}

/** The public field names the shared table's channel may forward for a type. */
export function engineSignalFields(type) {
  const shape = ENGINE_SIGNALS.eventTypes[type];
  return shape ? [...shape.publicFields] : null;
}
