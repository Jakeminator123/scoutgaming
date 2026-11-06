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
// adviceTimeoutMs: the room chat's own advice time (6 Nov 2026). Turn and result advice and the solo table keep the
// configured 2.2 s; here the answer has already gone and the clip waits for the next loop seam anyway, so a slower
// model still counts. The engine's remote request gets this plus 1.5 s transport (idle-advice.mjs): 6.5 s, inside
// budgetMs. Measured at Vera's table: 1.4–2.0 s answers, and two cut off at the old 3.7 s request limit.
export const ROOM_CHAT_ADVICE_TIMEOUT_MS = 5000;
// log: one closed outcome per reaction, without text or IDs, so a live test can be read in the engine log.
//   incomplete      clipped message or reply, or cancelled before start; nothing asked
//   stale-config    the grant's config or window is not this question's; nothing asked
//   off             no frozen project, or the idle lane is not active/shadow; nothing asked
//   timeout         advice did not arrive in time (provider says where it stopped)
//   baseline        no clip: the model chose no reaction, or another provider code below
//   shadow          shadow lane: advice asked, never played
//   not-permitted   the advised clip is not an available, described OpenClaw clip in the frozen policy
//   stale-recipient the asker is no longer current, or the suggestion expired
//   candidate       a clip goes to the room (with the answer or after it; shared_room_chat_timing says which)
//   unavailable     the room presentation could not be read for this question
//   error           unexpected failure; the answer is unaffected
const PROVIDER_CODE = /^[a-z][a-z0-9_]{0,63}$/;
const TIMED_OUT = new Set(['openclaw_timeout', 'remote_unavailable_baseline', 'provider_error_baseline', 'idle_advice_cancelled_baseline']);
export function createSharedRoomChatReactions({ service, adviseIdle, now = Date.now, budgetMs = 8000, adviceTimeoutMs = ROOM_CHAT_ADVICE_TIMEOUT_MS, log = null } = {}) {
  if (typeof service?.withActiveRoomPresentation !== 'function' || typeof service?.chatMember !== 'function'
    || typeof adviseIdle !== 'function' || !Number.isSafeInteger(budgetMs) || budgetMs < 1 || budgetMs > 30000
    || !Number.isSafeInteger(adviceTimeoutMs) || adviceTimeoutMs < 1 || adviceTimeoutMs > 30000) throw new TypeError('Shared room reaction ports required');
  return async function react({ request, context, questionLineId, message, reply, signal, onNoPhrase = null }) {
    let released = false;
    const noPhrase = () => { if (released) return; released = true; if (typeof onNoPhrase === 'function') try { onNoPhrase(); } catch {} };
    const started = performance.now();
    let outcome = null, provider = null, adviceMs = null, mode = null;
    const done = (value, code) => { outcome = code; return value; };
    try {
      // Never choose from a clipped sentence: a missing negation can reverse meaning.
      if (signal?.aborted || typeof message !== 'string' || typeof reply !== 'string' || message.length > 600 || reply.length > 600) return done(null, 'incomplete');
      signal = AbortSignal.any([...(signal ? [signal] : []), AbortSignal.timeout(budgetMs)]);
      const { binding, snapshot, presentationContext } = context;
      const at = now(), scope = digest([binding.operatorId, binding.roomId]);
      const reaction = await service.withActiveRoomPresentation({ request, playerId: binding.actorId, roomId: binding.roomId,
        presentationContext, reuseGrant: true, signal },
      async (capture, { frozenDealerContext, signal: active }) => {
        // The granted (or freshly read) config and window must be this question's.
        if (capture.configVersion !== snapshot.configVersion || capture.windowId !== snapshot.windowId) { noPhrase(); return done(null, 'stale-config'); }
        const frozen = await frozenDealerContext.resolve(presentationContext);
        mode = publishedSelectionMode(frozen.lane, { type: 'idle' });
        if (!frozen.project || !['active','shadow'].includes(mode)) { noPhrase(); return done(null, 'off'); }
        const asked = performance.now();
        const result = await adviseIdle({ requestId: questionLineId, project: frozen.project, dealerId: context.dealerId, mode,
          sourceRef: { kind: 'room-chat', channel: 'room:' + digest(binding.roomId).slice(0,32), revision: snapshot.presentationVer, messageId: questionLineId, at: new Date(at).toISOString() },
          observedChat: { source: 'native-observation', before: new Date(at).toISOString(), messages: [
            { role: 'user', text: message, at: new Date(at).toISOString() },
            { role: 'assistant', text: reply, at: new Date(at).toISOString() },
          ] } }, { signal: active, committedChat: true, videoRegistry: frozen.idleInventory, ledgerScope: scope,
          cacheScope: digest([presentationContext, capture.configVersion, frozen.projectRevision]), onModelAdvice: noPhrase, adviceTimeoutMs });
        adviceMs = Math.round(performance.now() - asked);
        provider = typeof result?.provider === 'string' && PROVIDER_CODE.test(result.provider) ? result.provider : 'other';
        if (result.provider !== 'phrase_match') noPhrase();
        // A failure that took the whole advice time is the time limit, not an unreachable Director.
        if (active.aborted || provider === 'openclaw_timeout' || (TIMED_OUT.has(provider) && adviceMs >= adviceTimeoutMs)) return done(null, 'timeout');
        if (mode !== 'active') return done(null, 'shadow');
        if (!result.videoId) return done(null, 'baseline');
        const permitted = frozen.idlePolicy?.variants.find(row => row.videoId === result.videoId && row.use === 'openclaw' && row.description?.trim());
        const video = permitted && frozen.idleInventory?.videos.find(row => row.id === permitted.videoId && row.available && row.role === 'variant');
        if (!video || !/^[a-f0-9]{64}$/.test(video.sha256)) return done(null, 'not-permitted');
        return { requestId: questionLineId, videoId: video.id, sha256: video.sha256, presentationContext,
          configVersion: capture.configVersion, windowId: capture.windowId, roundRevision: chatReactionRound(snapshot),
          expiresAt: Math.min(at + 30000, Date.parse(result.expiresAt)) };
      });
      if (!reaction) return done(null, outcome ?? 'unavailable');
      if (signal?.aborted) return done(null, 'timeout');
      const fresh = await service.chatMember(request, { roomId: binding.roomId, signal });
      return fresh.binding.actorId === binding.actorId && fresh.binding.sessionId === binding.sessionId
        && fresh.binding.operatorId === binding.operatorId && fresh.binding.roomId === binding.roomId
        && fresh.binding.packageRevision === binding.packageRevision
        && fresh.snapshot.me?.active === true && currentChatReaction(reaction, fresh.snapshot, presentationContext, now()) ? done(reaction, 'candidate') : done(null, 'stale-recipient');
    } catch { return done(null, signal?.aborted ? 'timeout' : 'error'); } // Optional advice never fails the answer or changes the game.
    finally {
      if (typeof log === 'function') try {
        log({ outcome: outcome ?? 'error', provider, mode, adviceMs, totalMs: Math.round(performance.now() - started) });
      } catch {}
    }
  };
}
