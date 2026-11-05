import { createHash } from 'node:crypto';
import { dealerPersonaRevision } from '../../../../packages/director/engine.mjs';
import { CHAT_CLIP_PATHS, CHAT_CLIP_LIMITS, dealerChatClipTriggers, matchChatClipConditions, validDealerPlaybackCondition } from '../../../../packages/presentation/contracts/chat-clip-conditions.mjs';

// An optional adapter from one server-owned transcript to the existing room
// transaction port. No history, store, client route, or direct clip playback.
export function createDealerPlaybackCondition({ context, playbackScope, project, exactText, eventId, issuedAt,
  onPlayed, assertCurrent, now = Date.now } = {}) {
  if (typeof onPlayed !== 'function' || typeof assertCurrent !== 'function') return null;
  const dealer = project?.dealers?.find(row => row.id === context?.dealerId);
  if (!dealer?.personaProfile || !playbackScope) return null;
  let personaRevision;
  try { personaRevision = dealerPersonaRevision(dealer.label, dealer.personaProfile); } catch { return null; }
  if (playbackScope.personaRevision !== personaRevision) return null;
  const { triggerIds } = matchChatClipConditions(dealerChatClipTriggers(project, dealer.id), exactText, CHAT_CLIP_PATHS.playedDealer);
  if (!triggerIds.length) return null;
  const base = { schemaVersion: 1, source: 'dealer-playback-ack', eventId,
    scope: { operatorId: playbackScope.operatorId, operatorSlug: context.operatorSlug, roomId: context.roomId,
      dealerId: dealer.id, packageRevision: context.packageRevision, configVersion: playbackScope.configVersion, personaRevision },
    textSha256: createHash('sha256').update(exactText).digest('hex'), triggerIds, issuedAt, expiresAt: issuedAt + CHAT_CLIP_LIMITS.lifetimeMs };
  if (!validDealerPlaybackCondition({ ...base, acknowledgedAt: issuedAt }, { now: issuedAt })) return null;
  let evidence;
  return async () => {
    // Retries and further listeners retain the original acknowledgment timestamp.
    evidence ??= { ...base, acknowledgedAt: now() };
    if (!validDealerPlaybackCondition(evidence, { now: now() })) return { accepted: false, reason: 'stale' };
    await assertCurrent();
    // The room service independently reauthenticates and checks scope in its tx.
    return onPlayed(structuredClone(evidence));
  };
}
