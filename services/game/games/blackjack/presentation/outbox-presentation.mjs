// K04: a committed outbox row of the shared table -> main's existing presentation instructions.
// The coordinator writes sanitized publicView before/after and explicit public fields with the row
// (payload.presentation, contract blackjack-presentation/1). This module only reads that row; it
// never reads table state, the shoe, the audit or a clock, and it has no write port into the game.
import { createHash } from 'node:crypto';
import { presentationEvents } from '../../../presentation/partner-presentation.mjs';
import { mediaSituationForEvent } from '../../../../../packages/presentation/runtime/media-family-resolver.mjs';
import { PRESENTATION_CONTRACT } from '../table/coordinator.mjs';

const DEDICATED_SPEECH = new Set(['goodluck', 'insurance', 'double']);
// Main's catalogue event id for an instruction (clip-naming.mjs / studio-contract events).
export function catalogueEventId(event) {
  if (event.type === 'speak') return `speak.${DEDICATED_SPEECH.has(event.line) ? event.line : 'other'}`;
  if (event.type === 'reveal') return 'reveal.dealer';
  if (event.type === 'idle') return 'idle.ready';
  if (event.type === 'deal') return event.to === 'dealer' ? 'deal.dealer' : `deal.player.${event.box < 2 ? 'left' : event.box < 5 ? 'centre' : 'right'}`;
  return null; // settle and turn are game facts, not media slots
}

// Stable line id: the same committed row (talkId, ver are kept on replay) gives the same id; it
// stays tied to the committed line when the presentation is delivered again.
export const lineIdOf = (roomId, talkId, index, line) =>
  createHash('sha256').update(JSON.stringify([roomId, talkId, index, line])).digest('hex').slice(0, 32);

const withFamily = event => {
  const eventId = catalogueEventId(event), situation = eventId ? mediaSituationForEvent(eventId, event) : null;
  return eventId && situation ? { ...event, family: `${eventId}/${situation}` } : { ...event };
};

// -> { roomId, ver, talkId, kind, status, events, lines }. status 'legacy' = a row written before
// K04 (no public views): it is still accepted by the receiver, but has nothing to present.
export function presentationForRow(row) {
  const base = { roomId: row.roomId, ver: row.ver, talkId: row.talkId, auditSeq: row.auditSeq };
  const p = row.payload?.presentation;
  if (!p || p.contract !== PRESENTATION_CONTRACT) return { ...base, kind: null, status: 'legacy', events: [], lines: [] };
  let events;
  if (p.kind === 'plan') events = presentationEvents(p.before, p.after, p.op, { action: p.action });
  // Collect is committed so the table clears, but placebets follows the opened window (decision 1).
  else if (p.kind === 'collect') events = [];
  // A newly opened betting window: main's generator emits placebets + idle for its own `collect`
  // op because in main collect opens the next window; here the window row is that moment.
  else if (p.kind === 'window') events = presentationEvents(null, null, 'collect');
  else throw new Error(`Unknown presentation kind ${p.kind}`);
  // The plan's budget gave these lines no time (coordinator, nativeRoomSilentLines): the client skips their film.
  const silent = new Set(p.kind === 'plan' ? p.silentLines ?? [] : []);
  events = events.map(withFamily).map(event => event.type === 'speak' && silent.has(event.line) ? { ...event, silent: true } : event);
  const lines = events.flatMap((e, index) => e.type === 'speak' ? [{ index, line: e.line, lineId: lineIdOf(row.roomId, row.talkId, index, e.line) }] : []);
  return { ...base, kind: p.kind, status: 'ready', windowId: p.windowId, configVersion: p.configVersion,
    language: row.payload.language, startAt: row.payload.startAt, endAt: row.payload.endAt, events, lines,
    ...(p.kind === 'plan' && Object.hasOwn(p, 'filmedChoices') ? { filmedChoices: structuredClone(p.filmedChoices) } : {}) };
}

export { reconnectPresentation } from '../../../../../packages/presentation/contracts/shared-room-replay.mjs';
