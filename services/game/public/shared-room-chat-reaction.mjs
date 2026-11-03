import { currentChatReaction } from '../../../packages/presentation/contracts/shared-room-chat-reaction.mjs';

// One pending proposal, shared by HTTP and WS delivery. The existing idle player
// owns timing and pose transitions; this never plays a video directly.
export function createSharedRoomReactionPlayer({ context, snapshot, connected, offer, now = Date.now }) {
  const seen = new Set();
  let pending = null;
  function flush() {
    if (!pending) return false;
    if (!connected() || !currentChatReaction(pending, snapshot(), context, now())) { pending = null; return false; }
    if (!offer(pending)) return false;
    pending = null; return true;
  }
  return Object.freeze({
    receive(value) {
      if (!connected() || !currentChatReaction(value, snapshot(), context, now()) || seen.has(value.requestId)) return false;
      seen.add(value.requestId); if (seen.size > 256) seen.delete(seen.values().next().value);
      pending = structuredClone(value); return flush();
    },
    flush,
    clear() { pending = null; },
  });
}
