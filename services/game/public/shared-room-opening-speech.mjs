import { CHAT_REACTION_QUERY } from '../../../packages/presentation/contracts/shared-room-chat-reaction.mjs';

// PR E (tal under given, 9 Nov 2026): the shared table's opening line said over the opening deal.
// The committed start's goodluck step may carry a `moving` part (partner-presentation.mjs withMovingOpening); each
// socket gets its own ticket for that line in a 'shared-room-opening-speech' frame. A socket asks for those frames
// with OPENING_SPEECH_QUERY, so a client that does not know them never receives one. Without a ticket, muted, or when
// the line fails before its first frame, the step plays goodluck exactly as before: the deal never waits for it.
export const OPENING_SPEECH_QUERY = CHAT_REACTION_QUERY + '&opening-speech=1';
const HEX32 = /^[a-f0-9]{32}$/;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

/** A server frame {type, roomId, ver, speechId, speech}; anything else is refused. */
export function readOpeningSpeech(frame, roomId) {
  if (!object(frame) || frame.type !== 'shared-room-opening-speech' || Object.keys(frame).sort().join(',') !== 'roomId,speech,speechId,type,ver'
    || frame.roomId !== roomId || !Number.isSafeInteger(frame.ver) || frame.ver < 1 || typeof frame.speechId !== 'string'
    || !HEX32.test(frame.speechId) || !object(frame.speech) || frame.speech.id !== frame.speechId) throw new Error('shared_room_invalid_state');
  return Object.freeze({ ver: frame.ver, speechId: frame.speechId, speech: frame.speech });
}

// Förbuffring (11 Nov 2026, production, the first dealer whose goodluck is a silent gesture: her plan has no time before
// the first card, so the start waited the least 1.2 s for a stream that was opened only at the start and needed 1.5-2.5 s
// to its first mouth frames; three lines of three were cancelled). A socket that asks with OPENING_BUFFER_QUERY gets its
// ticket in a 'shared-room-opening-buffer' frame as soon as the line is rendered, typically 10-15 s before the start. The
// browser redeems it at once and buffers the line; the start whose goodluck step names the same speech (speechId) plays it
// from its first frame. The start still sends its 'shared-room-opening-speech' frame to every socket, so a browser whose
// buffered stream ended, or that did not ask, plays as before. A line that gets no start is ended by the server.
// The query is spelled out because shared-room-recorded-line.mjs builds RECORDED_LINE_QUERY on this module.
export const OPENING_BUFFER_QUERY = OPENING_SPEECH_QUERY + '&recorded-lines=1&opening-buffer=1';

/** A server frame {type, roomId, speechId, speech} for a line that is rendered but not yet committed to a start. */
export function readOpeningBuffer(frame, roomId) {
  if (!object(frame) || frame.type !== 'shared-room-opening-buffer' || Object.keys(frame).sort().join(',') !== 'roomId,speech,speechId,type'
    || frame.roomId !== roomId || typeof frame.speechId !== 'string' || !HEX32.test(frame.speechId) || !object(frame.speech)
    || frame.speech.id !== frame.speechId) throw new Error('shared_room_invalid_state');
  return Object.freeze({ buffer: true, speechId: frame.speechId, speech: frame.speech });
}

/** The start's opening line: the goodluck step with its moving part and the deal steps it is said over (up to and with
 * the hole card), or null. A start that reveals or settles never carries one. */
export function openingSpeechStep(presentation) {
  if (presentation?.kind !== 'plan' || !Array.isArray(presentation.events)) return null;
  const events = presentation.events, index = events.findIndex(event => event?.type === 'speak' && event.line === 'goodluck' && object(event.moving));
  if (index < 0 || events.some(event => event?.type === 'reveal' || event?.type === 'settle')) return null;
  const covered = [];
  for (let at = index + 1; at < events.length; at++) {
    const event = events[at];
    if (event?.type !== 'deal') continue;
    covered.push(at);
    if (event.to === 'dealer' && event.faceDown === true) return Object.freeze({ index, moving: events[index].moving, covered: Object.freeze(covered) });
  }
  return null;
}

/** The sequence's deal steps. A shoe transition step (transition 'before'/'after': the reach for the shoe before a take,
 * the way back after one) has its own frames but deals no card. */
const dealSteps = sequence => Array.isArray(sequence?.steps) ? sequence.steps.filter(step => !Object.hasOwn(step ?? {}, 'transition')) : [];

/** How many cards of the sequence have landed once frame k shows: every deal step that ended at or before k. */
export function openingCardsLanded(sequence, k) {
  return dealSteps(sequence).filter(step => step.end <= k).length;
}

/** The sequence the line is rendered over must deal exactly the covered steps, in order, on the same tracks. */
export function openingSequenceMatches(sequence, events, covered) {
  const steps = dealSteps(sequence);
  if (!Array.isArray(sequence?.steps) || steps.length !== covered.length) return false;
  return steps.every((step, i) => {
    const event = events[covered[i]];
    return step?.event?.to === event?.to && (step.event.box ?? null) === (event.to === 'box' ? event.box : null)
      && (step.event.faceDown === true) === (event.faceDown === true);
  });
}

/** Per mount: the latest tickets by committed start (a few starts at most). */
export function createOpeningSpeechStore({ limit = 4 } = {}) {
  const byVer = new Map();
  return Object.freeze({
    offer(value) { byVer.set(value.ver, value); while (byVer.size > limit) byVer.delete(byVer.keys().next().value); },
    take(ver, speechId) { const value = byVer.get(ver); if (!value || value.speechId !== speechId) return null; byVer.delete(ver); return value.speech; },
    clear() { byVer.clear(); },
  });
}
