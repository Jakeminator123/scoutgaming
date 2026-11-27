// Voice-overs for a ready dealer's lines and answers (app.js speak, yieldAnswer), Kevin 20 Oct: no sound on his phone
// when the dealer spoke. Every line was a new Audio() started by a timer, outside the player's gesture, and Safari on
// iPhone/iPad refuses play() on such an element (NotAllowedError, caught silently). A small pool of Audio elements is
// started once in the gesture (unlock), muted on a silent source, and reused for every voice-over: an element started
// in a gesture stays allowed when its src changes. The next line's sound is loaded into a free element as soon as the
// table knows the line (warm), so it starts on its first frame instead of seeking past its opening once its metadata
// arrives (measured on staging: the first ~0.9 s of a line never heard, the mouth ahead of the voice).
// A silent 50 ms WAV (8 kHz mono, public/media/silent.wav) for the unlock: served like the clips, since the page's
// Content-Security-Policy does not allow data: URIs for media.
export const SILENT_WAV = '/media/silent.wav';

// Emil 26 Nov (4G, croupier-consult/natsim): a line warmed for a talk that never played (it became text, or the table
// dropped it) kept its warm mark for good, and warm() never took such an element again: after five of them no voice could
// be loaded for the rest of the visit, and every answer and line after it was text (measured: from 104 s on in one run).
// A warmed element whose sound is older than STALE_MS is free to warm again: a talk is warmed at most ~10 s ahead
// (the server's longest lead), and a voice still wanted is asked for again by voiceReady (app.js) if it was let go.
export const STALE_MS = 20_000;

/** busy(a): true while a pool element is speaking (the caller's set of voice-overs). create(): a new Audio. */
export function createVoicePool({ busy = () => false, create = () => new Audio(), size = 3, now = () => Date.now() } = {}) {
  const pool = Array.from({ length: size }, () => { const a = create(); a.preload = 'auto'; a.dataset.voiceOver = '1'; a.dataset.pool = '1'; return a; });
  let unlocked = false;
  const free = () => pool.filter(a => !busy(a));
  return {
    pool,
    /** In the player's gesture: every element not yet holding a line plays the silent source once, muted. */
    unlock() {
      if (unlocked) return;
      unlocked = true;
      for (const a of pool) { if (a.dataset.src) continue; a.muted = true; a.src = SILENT_WAV; Promise.resolve(a.play()).then(() => a.pause()).catch(() => {}); }
    },
    /**
     * Loads a line's sound into a free element ahead of time (nothing when it is loaded already or all are taken).
     * until: the moment (ms, Date.now()) after which this line can no longer be said: its element is then free for the
     * next line to warm.
     * Kevin 23 Nov ("she's stopped talking now"): a warmed element was only ever given back by take(), when its line was
     * spoken. A line that became words only (its mouth not here in time: the worker away for a minute, a hidden pane) or
     * that left the table before its time kept its element for the rest of the visit. The fifth such line took the last
     * one: no later line's sound could be loaded, so no line was "ready", and every one of them was shown as words, no
     * voice and no mouth, until the page was reloaded (ks-paow 16:23-16:33, three whole rounds).
     */
    warm(url, { until = Infinity, now: at } = {}) {
      if (!url || pool.some(a => a.dataset.src === url)) return null;
      const f = free(), t = at ?? now();
      // a free element holding a line no longer to be said: its time passed (Kevin 23 Nov) or its sound went stale (Emil 26 Nov); the one free first goes
      const freeAt = x => Math.min(Number(x.dataset.until ?? Infinity), Number(x.dataset.warmAt || 0) + STALE_MS);
      const a = f.find(x => !x.dataset.warm) ?? f.filter(x => freeAt(x) <= t).sort((p, q) => freeAt(p) - freeAt(q))[0];
      if (!a) return null;
      a.dataset.src = url; a.dataset.warm = '1'; a.dataset.until = String(until); a.dataset.warmAt = String(t); a.src = url; a.load();
      return a;
    },
    /** A warmed line that is not going to be spoken (shown as words only): its element is free for the next line. */
    release(url) {
      const a = pool.find(x => x.dataset.src === url && x.dataset.warm && !busy(x)) ?? null;
      if (a) { delete a.dataset.warm; delete a.dataset.until; delete a.dataset.warmAt; }
      return a;
    },
    /** The element to speak this sound with: the one warmed with it, else a free one not holding another warmed line, else any free one, else a fresh Audio (all three speaking). */
    take(url) {
      const f = free();
      let a = f.find(x => x.dataset.src === url) ?? f.find(x => !x.dataset.warm) ?? f[0];
      if (!a) { a = create(); a.preload = 'auto'; a.dataset.voiceOver = '1'; }
      delete a.dataset.warm; delete a.dataset.until; delete a.dataset.warmAt;
      if (a.dataset.src !== url) { a.dataset.src = url; a.src = url; a.load(); }
      return a;
    },
    /** Starts the sound offsetAt() seconds in: now when its metadata is here, else the moment it arrives (a reused element rewinds). */
    seek(a, offsetAt) {
      const go = () => { const o = offsetAt(); if (o > .15) a.currentTime = Math.min(o, a.duration || o); else if (a.currentTime > .05) a.currentTime = 0; };
      if (a.readyState >= 1) go(); else a.addEventListener('loadedmetadata', go, { once: true });
    },
  };
}
