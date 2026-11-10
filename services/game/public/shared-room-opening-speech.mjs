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
