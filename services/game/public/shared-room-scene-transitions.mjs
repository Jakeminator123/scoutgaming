// Dealer kommer in / går ut at a shared table (transition.scene, capability v46). The room's snapshots say who sits
// at the table (snapshot.players, the server's members). The dealer leaves once the table has stood empty for
// EMPTY_TABLE_EXIT_MS and comes back when an empty table gets its first player. The clips themselves, and what an
// empty slot means, belong to local-presentation.mjs playSceneTransition: without the room's frozen clips it plays
// nothing and the dealer stays at the table as before. Every viewer's own page keeps this clock; nothing is sent.
export const EMPTY_TABLE_EXIT_MS = 30000;

// The default clock never holds a Node process open (unref); a browser's timer id is a number.
const later = (fn, ms) => { const id = setTimeout(fn, ms); id?.unref?.(); return id; };
/** play(direction) resolves true when the whole clip played. observe(snapshot) after each server snapshot. */
export function createSceneTransitionDirector({ play, emptyMs = EMPTY_TABLE_EXIT_MS, setTimer = later, clearTimer = clearTimeout }) {
  let seated = null, away = false, timer = null, closed = false, queue = Promise.resolve();
  // One clip at a time: a player who sits down while the exit plays gets the entry right after it.
  const run = direction => (queue = queue.then(async () => {
    if (closed) return false;
    try { return await play(direction) === true; } catch { return false; }
  }));
  function leave() {
    timer = null;
    if (closed || seated) return;
    void run('exit').then(played => {
      if (!played || closed) return;
      away = true;
      if (seated) enter();
    });
  }
  function enter() { away = false; void run('enter'); }
  return Object.freeze({
    observe(snapshot) {
      if (closed || !Array.isArray(snapshot?.players)) return;
      const now = snapshot.players.length > 0;
      if (now === seated) return;
      seated = now;
      if (now) { if (timer !== null) { clearTimer(timer); timer = null; } if (away) enter(); return; }
      // An empty table, also the first snapshot of one: the dealer stays a while before leaving.
      timer = setTimer(leave, emptyMs);
    },
    close() { closed = true; if (timer !== null) clearTimer(timer); timer = null; },
  });
}
