import { createHash } from 'node:crypto';
import { publishedSelectionMode } from './shared-room-presentation-selection.mjs';
import { currentChatReaction, chatReactionRound } from '../../../packages/presentation/contracts/shared-room-chat-reaction.mjs';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
// Called only after an authenticated chat question has produced a validated reply.
// The caller's server context is checked again around advice; no SQL lock spans AI.
// budgetMs bounds the whole reaction: the room read and package resolution (about 1.5 s in production) plus
// the Director's advice (1.5–3.2 s measured 2026-11-06; the remote request itself is capped by the advice
// timeout). 4 s cut half of the advice calls off mid-answer. The chat no longer holds the answer for this.
// Chat latency (6 Nov 2026, 7–14 s per answer): the frozen dealer context comes from the session's grant when it has
// one (reuseGrant, no SQL; shared-room-presentation-access.mjs), as the player's own config read does; otherwise the
// full two-capture read runs and grants. The grant names its config and window, checked against this question's;
// the result is confirmed below and by the chat against a fresh read, exactly as before.
// onNoPhrase: called once as soon as the reaction cannot be a matched phrase's clip (the model's advice or nothing
// follows), so the chat answer stops waiting for it.
export function createSharedRoomChatReactions({ service, adviseIdle, now = Date.now, budgetMs = 8000 } = {}) {
  if (typeof service?.withActiveRoomPresentation !== 'function' || typeof service?.chatMember !== 'function'
    || typeof adviseIdle !== 'function' || !Number.isSafeInteger(budgetMs) || budgetMs < 1 || budgetMs > 30000) throw new TypeError('Shared room reaction ports required');
  return async function react({ request, context, questionLineId, message, reply, signal, onNoPhrase = null }) {
    let released = false;
    const noPhrase = () => { if (released) return; released = true; if (typeof onNoPhrase === 'function') try { onNoPhrase(); } catch {} };
    // Never choose from a clipped sentence: a missing negation can reverse meaning.
    if (signal?.aborted || typeof message !== 'string' || typeof reply !== 'string' || message.length > 600 || reply.length > 600) return null;
    signal = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(budgetMs)]);
    const { binding, snapshot, presentationContext } = context;
    const at = now(), scope = digest([binding.operatorId, binding.roomId]);
    try {
      const reaction = await service.withActiveRoomPresentation({ request, playerId: binding.actorId, roomId: binding.roomId,
        presentationContext, reuseGrant: true, signal },
      async (capture, { frozenDealerContext, signal: active }) => {
        // The granted (or freshly read) config and window must be this question's.
        if (capture.configVersion !== snapshot.configVersion || capture.windowId !== snapshot.windowId) { noPhrase(); return null; }
        const frozen = await frozenDealerContext.resolve(presentationContext);
        const mode = publishedSelectionMode(frozen.lane, { type: 'idle' });
        if (!frozen.project || !['active','shadow'].includes(mode)) { noPhrase(); return null; }
        const result = await adviseIdle({ requestId: questionLineId, project: frozen.project, dealerId: context.dealerId, mode,
          sourceRef: { kind: 'room-chat', channel: 'room:' + digest(binding.roomId).slice(0,32), revision: snapshot.presentationVer, messageId: questionLineId, at: new Date(at).toISOString() },
          observedChat: { source: 'native-observation', before: new Date(at).toISOString(), messages: [
            { role: 'user', text: message, at: new Date(at).toISOString() },
            { role: 'assistant', text: reply, at: new Date(at).toISOString() },
          ] } }, { signal: active, committedChat: true, videoRegistry: frozen.idleInventory, ledgerScope: scope,
          cacheScope: digest([presentationContext, capture.configVersion, frozen.projectRevision]), onModelAdvice: noPhrase });
        if (result.provider !== 'phrase_match') noPhrase();
        if (active.aborted || mode !== 'active' || !result.videoId) return null;
        const permitted = frozen.idlePolicy?.variants.find(row => row.videoId === result.videoId && row.use === 'openclaw' && row.description?.trim());
        const video = permitted && frozen.idleInventory?.videos.find(row => row.id === permitted.videoId && row.available && row.role === 'variant');
        if (!video || !/^[a-f0-9]{64}$/.test(video.sha256)) return null;
        return { requestId: questionLineId, videoId: video.id, sha256: video.sha256, presentationContext,
          configVersion: capture.configVersion, windowId: capture.windowId, roundRevision: chatReactionRound(snapshot),
          expiresAt: Math.min(at + 30000, Date.parse(result.expiresAt)) };
      });
      if (!reaction || signal?.aborted) return null;
      const fresh = await service.chatMember(request, { roomId: binding.roomId, signal });
      return fresh.binding.actorId === binding.actorId && fresh.binding.sessionId === binding.sessionId
        && fresh.binding.operatorId === binding.operatorId && fresh.binding.roomId === binding.roomId
        && fresh.binding.packageRevision === binding.packageRevision
        && fresh.snapshot.me?.active === true && currentChatReaction(reaction, fresh.snapshot, presentationContext, now()) ? reaction : null;
    } catch { return null; } // Optional advice never fails the answer or changes the game.
  };
}
