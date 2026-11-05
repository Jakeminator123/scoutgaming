import { validDealerPlaybackCondition, playedChatClipContext } from '../../../packages/presentation/contracts/chat-clip-conditions.mjs';

const scopeKeys = ['operatorId', 'operatorSlug', 'roomId', 'dealerId', 'packageRevision', 'configVersion', 'personaRevision'];
const sameScope = (a, b) => scopeKeys.every(key => a?.[key] === b?.[key]);
const refused = reason => ({ accepted: false, reason });

// One temporary, room-owned presentation condition. The caller supplies fresh
// authority under the room lock; evidence is never its own expected scope.
// The watermark survives consumption so a later viewer/retry cannot re-arm it.
export function recordDealerPlaybackCondition(room, evidence, { scope, triggers, now } = {}) {
  if (!room || room.roomId !== scope?.roomId || room.configVersion !== scope?.configVersion
    || !validDealerPlaybackCondition(evidence, { scope, now })) return refused('stale');
  try { playedChatClipContext(triggers, evidence.triggerIds); } catch { return refused('stale'); }
  const prior = room.presentationPlayback;
  if (prior && sameScope(prior.scope, scope)) {
    if (prior.eventId === evidence.eventId) return refused('duplicate');
    if (evidence.issuedAt < prior.issuedAt
      || evidence.issuedAt === prior.issuedAt && evidence.eventId <= prior.eventId) return refused('stale');
  }
  room.presentationPlayback = {
    scope: structuredClone(scope), eventId: evidence.eventId, issuedAt: evidence.issuedAt,
    pending: structuredClone(evidence),
  };
  return { accepted: true, reason: 'recorded' };
}

export function pendingDealerPlaybackCondition(room, { scope, triggers, now } = {}) {
  const state = room?.presentationPlayback, evidence = state?.pending;
  if (!scope || !sameScope(state?.scope, scope) || room.roomId !== scope.roomId || room.configVersion !== scope.configVersion
    || state.eventId !== evidence?.eventId || state.issuedAt !== evidence?.issuedAt
    || !validDealerPlaybackCondition(evidence, { scope, now })) return null;
  try { return { evidence: structuredClone(evidence), context: playedChatClipContext(triggers, evidence.triggerIds) }; }
  catch { return null; }
}

// Called only after a complete compatible plan has been prepared, inside its
// existing transaction. A subsequent plan/outbox failure rolls this back too.
export function consumeDealerPlaybackCondition(room, evidence, { now } = {}) {
  const state = room?.presentationPlayback;
  if (!state?.pending || !sameScope(state.scope, evidence?.scope)
    || state.eventId !== evidence?.eventId || state.issuedAt !== evidence?.issuedAt
    || !Number.isSafeInteger(now) || !validDealerPlaybackCondition(state.pending, { scope: state.scope, now })) return false;
  state.pending = null;
  return true;
}
