// Mouth patches for a ready dealer who speaks his lines over his moving clips (server/rorlig-lipsync.mjs, Emil 12 Oct).
// The server sends each 0.5 s piece as raw H.264 (Annex B, an access unit delimiter before every frame); WebCodecs
// decodes it to one bitmap per frame: colour in the top 256x256, the mask as grey in the bottom half.
// dealer-layer.js asks for the patch of the frame on screen: patch k belongs to time kartaStart + k/24 on the server
// clock, and it is only drawn when its take and frame ARE what the dealer shows (or he rests and the patch says so), so a
// late, early or replanned patch never lands on the wrong body frame.
// A patch is chosen by the body frame on screen (its take and frame), anywhere in the talk within REACH frames of where
// the clock says the talk is: a clip that runs late (a slow phone, a decoder catching up) still gets the mouth made for
// exactly that frame, only a little later against the sound.
// BORROW: how many body frames away in the same take a patch may be borrowed when the frame on screen has none.
const FPS = 24, REACH = 48, BORROW = 48, SAME_SOUND = 3, NUDGE = 3;

/** Splits an Annex B stream into access units at each delimiter (NAL type 9): [{data, key}] in order. */
export function splitAccessUnits(buf) {
  const starts = [];
  for (let i = 0; i + 3 < buf.length; i++) {
    if (buf[i] === 0 && buf[i + 1] === 0 && (buf[i + 2] === 1 || (buf[i + 2] === 0 && buf[i + 3] === 1))) {
      const head = buf[i + 2] === 1 ? i + 3 : i + 4;
      starts.push({ at: i, type: buf[head] & 31 });
      i = head;
    }
  }
  const units = [];
  for (let n = 0; n < starts.length; n++) {
    if (starts[n].type !== 9) continue;
    let end = n + 1;
    while (end < starts.length && starts[end].type !== 9) end++;
    const from = starts[n].at, to = end < starts.length ? starts[end].at : buf.length;
    units.push({ data: buf.subarray(from, to), key: starts.slice(n, end).some(s => s.type === 5) });
    n = end - 1;
  }
  return units;
}

export const lipsSupported = () => typeof VideoDecoder === 'function' && typeof EncodedVideoChunk === 'function' && typeof createImageBitmap === 'function';

async function decode(buf) {
  const units = splitAccessUnits(buf), frames = [];
  let failed = null;
  const dec = new VideoDecoder({ output: f => frames.push(createImageBitmap(f).finally(() => f.close())), error: e => { failed = e; } });
  dec.configure({ codec: 'avc1.42E01F', optimizeForLatency: true });
  units.forEach((u, i) => dec.decode(new EncodedVideoChunk({ type: u.key ? 'key' : 'delta', timestamp: Math.round(i * 1e6 / FPS), data: u.data })));
  await dec.flush();
  dec.close();
  if (failed) throw failed;
  return Promise.all(frames);
}

/**
 * The patch keys to look for, for what is on screen: the take's frame; on a held last frame (the clip ended, the frame
 * index may run one past the end, or the player holds the last frame of a take while the next one loads) the take's
 * last known frames; at rest also the still ('vila'). last: take -> the highest frame index any patch of it carries.
 */
export function patchKeys(take, frame, rest, last = new Map()) {
  const keys = [`${take}:${frame}`];
  const top = last.get(take);
  if (top !== undefined && frame >= top) { for (let f = top; f >= top - 2 && f >= 0; f--) if (f !== frame) keys.push(`${take}:${f}`); }
  else if (rest) keys.push(`${take}:${frame - 1}`);
  if (rest) keys.push('vila');
  return keys;
}

// settleMs: pieces that arrive this soon after the page started are not measured (app.js: 10 s). The page is then still
// fetching and decoding its clips, and her greeting's pieces took 250-600 ms there where they take 70 a moment later
// (staging 12 Nov): a busy page, not a slow line.
export function createLipTracks({ settleMs = 0 } = {}) {
  const born = globalThis.performance?.now?.() ?? 0;
  // ?lipdebug=1: when each talk became known and each piece arrived, in ms from the talk's first frame (QA only)
  const trace = /[?&]lipdebug=1/.test(globalThis.location?.search ?? '') ? (globalThis.__lipTrace = []) : null;
  const talks = new Map();
  // Pieces pushed before this viewer's next poll shows their talk (the server sends them the moment they are ready).
  const early = new Map();
  let time = () => Date.now();
  const supported = lipsSupported();
  // Emil 28 Oct: where HIS mouth is on every body frame of every take (lapprutor.json, made from his lip-sync avatar by
  // metodik lapprutor.py: the same rect the worker sends with a patch). Every patch is drawn at the place of the frame on
  // screen, so one borrowed from another frame (a table's tempo shows 2-2.5 frames per patch) sits on his mouth.
  let places = null;
  const placeOf = (take, frame) => { const ids = places?.takes[take]; const i = ids?.[Math.min(frame, ids.length - 1)]; return i == null ? null : places.pool[i]; };

  // Emil 6 Nov (slow internet, the roulette's levels: js/lappar.mjs): how long a piece takes this page, from the moment the
  // server sent it until it is decoded (styck, ms, the median of the last eight), and the quality level it asks for: 0 the
  // worker's own (~25 kB a piece), 1 the same size coded smaller (~9 kB), 2 half the size (~3 kB). A piece covers 0.5 s of
  // talk: a page needing more than that falls behind. Up a level at once, down only after a calm while.
  // Emil 12 Nov ("very low quality lip sync", on a fast line; measured on staging, prov-chatt-mun.mjs): one piece that took
  // long as the page started (445 ms, the clips still loading) put the page on level 1 for good, and a slow moment on
  // level 2. Three things now: a level is lowered only on three pieces or more (one slow piece is no line); a piece
  // still coming in a lower level than the page asks for does not count (it says nothing of this level); and a page
  // whose pieces arrive quickly at its level (under 200 ms where a piece covers 500) tries the level above after a calm
  // while, whatever a full piece is reckoned to take (the reckoning multiplies the fixed part of the trip too: 120 ms
  // of plain distance read as 324 ms on level 1). A try that fails comes back at once, and the next one waits twice
  // as long (20 s, 40 s ... 5 min), so a line that really is slow is not tried over and over.
  const samples = [];
  const CATCHUP_MS = 1000;
  let nat = { q: 0, styck: 0 }, calmSince = 0, onNat = () => {}, climbWait = 20000, climbedAt = -Infinity;
  // pq: the level the piece came in (the server's q): each is counted as what a full piece would take (the levels are ~2.7x
  // and ~7.5x smaller), so a page on a lower level does not climb back only because its smaller pieces are quick, and the
  // pieces still in the old level just after a change are not misread
  function measure(ms, pq = 0) {
    if (!(ms >= 0 && ms < 20000) || pq > nat.q) return;
    if (settleMs && (globalThis.performance?.now?.() ?? Infinity) - born < settleMs) return;
    samples.push({ ms, full: ms * ([1, 2.7, 7.5][pq] ?? 1) }); if (samples.length > 8) samples.shift();
    const mid = (k) => { const s = samples.map((x) => x[k]).sort((a, b) => a - b); return Math.round(s[Math.floor(s.length / 2)]); };
    const styck = mid('ms'), full = mid('full'), want = full > 900 ? 2 : full > 320 ? 1 : 0;
    let q = nat.q;
    const up = want < q ? want : q > 0 && styck < 200 ? q - 1 : q;   // the level to climb to: the reckoned one, or one up on trial
    if (want > q) {
      if (samples.length >= 3) {
        climbWait = time() - climbedAt < 15000 ? Math.min(climbWait * 2, 300000) : 20000;   // a climb that did not hold
        q = want; calmSince = 0;
      }
    }
    else if (up < q) { calmSince ||= time(); if (time() - calmSince > (want < q ? 20000 : climbWait)) { q = up; calmSince = 0; climbedAt = time(); samples.length = 0; } }
    else calmSince = 0;
    const changed = q !== nat.q || Math.abs(styck - nat.styck) > 100;
    nat = { q, styck };
    if (changed) onNat(nat);
  }

  // A new map for a talk (the plan changed under it) is a new version: its patches replace older ones, never the reverse.
  async function piece(t, meta, bytes = null, q = 0) {
    const ver = meta.ver ?? 1, seen = `${ver}:${meta.del}`;
    if (t.seen.has(seen) || !supported || ver < t.ver) return;
    t.seen.add(seen); t.ver = Math.max(t.ver, ver);
    try {
      if (!bytes) {   // catching up (joined mid-line, missed a push): fetch it
        const r = await fetch(`/api/lip/${t.id}/${meta.del}?v=${ver}${q ? `&q=${q}` : ''}`);
        if (!r.ok) throw new Error(r.status);
        bytes = new Uint8Array(await r.arrayBuffer());
      }
      const decodeFrom = time();
      const bitmaps = await decode(bytes);
      trace?.push(`${Math.round(time() - t.kartaStart)} bit ${meta.del} v${ver} klar`);
      // Emil 12 Nov: the line is measured where it ends, when the piece ARRIVED (push: came), plus what decoding it took, at
      // most 100 ms. It was measured when the piece was decoded: pieces that came before their talk was known (they wait
      // for it, up to a second) and the first ones of a visit (the decoder's start, ~1 s once) read as 600-1200 ms of
      // line each, six at once, and a page on a fast line went to the lowest level (staging, prov-chatt-mun.mjs).
      if (meta.sent) measure((meta.came ?? decodeFrom) - meta.sent + Math.min(100, time() - decodeFrom), meta.q ?? 0);
      (t.arr ??= []).push({ at: time(), upto: meta.fran + bitmaps.length - 1 });
      if (!talks.has(t.id)) { bitmaps.forEach(b => b.close()); return; }
      bitmaps.forEach((bitmap, i) => {
        const tag = meta.rutor?.[i], k = meta.fran + i, old = t.frames[k];
        if (old && old.ver > ver) { bitmap.close(); return; }
        old?.bitmap.close();
        if (tag) { t.frames[k] = { bitmap, tag, ver }; t.silent.delete(k); const key = tag.tagning === 'vila' ? 'vila' : `${tag.tagning}:${tag.ruta}`; (t.index.get(key) ?? t.index.set(key, new Set()).get(key)).add(k); if (tag.tagning !== 'vila' && (t.last.get(tag.tagning) ?? -1) < tag.ruta) t.last.set(tag.tagning, tag.ruta); }
        else { bitmap.close(); t.frames[k] = undefined; t.silent.add(k); }
      });
    } catch { t.seen.delete(seen); }
  }

  // A viewer who joins mid-line, or misses a push, catches up from the index until the line is done.
  // Emil 26 Nov (4G, croupier-consult/natsim): it fetched every piece the index listed at once, in full quality, while the
  // same piece was already on its way over the WebSocket in this page's level (374 kB of doubles against 557 kB pushed in
  // one run), and the pushed copy was then thrown away as seen. A piece is fetched only once it has been listed for
  // CATCHUP_MS without its push arriving, and in this page's level.
  async function catchUp(t) {
    if (t.polling || !supported) return;
    t.polling = true;
    const listed = t.listed ??= new Map(), key = (meta, ix) => `${meta.ver ?? ix.ver ?? 1}:${meta.del}`;
    try {
      while (talks.has(t.id) && time() < t.endAt + 1000) {
        const r = await fetch(`/api/lip/${t.id}`).catch(() => null);
        const ix = r?.ok ? await r.json() : null;
        for (const meta of ix?.delar ?? []) {
          const k = key(meta, ix);
          if (!listed.has(k)) listed.set(k, time());
          if (time() - listed.get(k) >= CATCHUP_MS) piece(t, { ...meta, ver: meta.ver ?? ix.ver }, null, nat.q);
        }
        if (ix?.fel || (ix?.klar && (ix.delar ?? []).every(meta => t.seen.has(key(meta, ix))))) break;
        await new Promise(res => setTimeout(res, 400));
      }
    } finally { t.polling = false; }
  }

  return {
    supported,
    setClock(fn) { time = fn; },
    /** This page's measure ({q, styck}, see measure) and a callback for when it changes (the page tells the server). */
    natet: () => nat,
    onNat(fn) { onNat = fn; },
    /**
     * Emil 6 Nov (the roulette's rule: never her voice without her mouth): may this talk's voice start now? Only with at
     * least half a second of its mouth here from this moment on (patches, or frames silent on purpose), and either all of
     * it or the pieces coming at least as fast as she speaks. False on a page that cannot draw a mouth at all.
     */
    // need: frames of mouth that must be here. A recorded call (bust, blackjack) is said on its card and cannot wait: its
    // mouth only has to have begun (staging 6 Nov: the worker sends about in real time, the second piece just after the
    // first word), else the call would mostly be silent.
    hinner(id, now = time(), need = FPS / 2) {
      const t = talks.get(id);
      if (!t || !supported) return false;
      const k = Math.max(0, Math.floor((now - t.shift - t.kartaStart) * FPS / 1000)), last = Math.ceil((t.endAt - t.kartaStart) * FPS / 1000) - 1;
      let ahead = 0;
      while (k + ahead <= last && (t.frames[k + ahead] || t.silent.has(k + ahead))) ahead++;
      if (k + ahead > last) return true;                      // the whole rest of it is here
      if (ahead < need) return false;
      if (need < FPS / 2) return true;
      const a = t.arr ?? [];
      if (a.length < 2) return ahead >= FPS;                   // one piece so far: a full second ahead will do
      const first = a[Math.max(0, a.length - 4)], newest = a[a.length - 1];
      const rate = (newest.upto - first.upto) * 1000 / Math.max(1, newest.at - first.at);   // frames a second arriving
      return rate >= FPS * 1.05 || ahead >= FPS * 2;
    },
    /**
     * A talk of the table (state.talk[i]). lips: false when this viewer hears another language than the mouth was synced to,
     * or a flexible answer has not started here yet. shift: ms this viewer started it after its time (flexible answers).
     */
    talk(t, lips = true, shift = 0) {
      let x = talks.get(t.id);
      if (!x) {
        x = { ...t, frames: [], index: new Map(), last: new Map(), silent: new Set(), seen: new Set(), polling: false, ver: 0, lips, shift }; talks.set(t.id, x);
        trace?.push(`${Math.round(time() - t.kartaStart)} replik ${t.kind}/${t.event ?? ''} känd, ${early.get(t.id)?.length ?? 0} bitar väntade`);
        for (const [m, bytes] of early.get(t.id) ?? []) piece(x, m, bytes);
        early.delete(t.id);
        catchUp(x);
      }
      x.lips = lips; x.shift = shift;
      Object.assign(x, { startAt: t.startAt, endAt: t.endAt, kartaStart: t.kartaStart });   // a line moved after an answer
    },
    /** The server pushed a piece ({t:'lip', talk, del, fran, till, rutor}) with its bytes. */
    push(m, bytes = null) {
      const t = talks.get(m.talk);
      m.came ??= time();   // when it reached this page (measure)
      trace?.push(`${t ? Math.round(time() - t.kartaStart) : '?'} push bit ${m.del}`);
      if (t) return piece(t, m, bytes);
      if (!early.has(m.talk)) { if (early.size > 20) early.delete(early.keys().next().value); early.set(m.talk, []); }
      early.get(m.talk).push([m, bytes]);
    },
    /** True while a line's mouth may be on screen: the layer then redraws for every new patch, even on a still frame. */
    active() { for (const t of talks.values()) { const n = time() - t.shift; if (t.lips && n >= t.kartaStart && n < t.endAt + 600) return true; } return false; },
    /**
     * The patch for what is on screen: take = file name of the clip shown (pos4-iv), frame = its frame index, rest = the
     * dealer rests (his still, or a take that ended at rest). → {bitmap, rect, key} or null.
     */
    at(take, frame, rest) {
      const own = rest ? null : placeOf(take, frame);
      for (const t of talks.values()) {
        const n = time() - t.shift;
        if (!t.lips || n < t.kartaStart || n >= t.endAt + 600) continue;
        const k = Math.floor((n - t.kartaStart) * FPS / 1000);
        const nearest = (key, reach = REACH) => { let b = -1; for (const j of t.index.get(key) ?? []) if (Math.abs(j - k) <= reach && (b < 0 || Math.abs(j - k) < Math.abs(b - k))) b = j; return b; };
        const hit = (j, rect, extra = {}) => { const e = t.frames[j]; return { bitmap: e.bitmap, rect: rect ?? e.tag.rect, tag: e.tag.rect, key: `${t.id}:${j}${rect ? ':' + frame : ''}`, ruta: e.tag.ruta, dk: j - k, rostMs: Math.round(j * 1000 / FPS - (t.startAt - t.kartaStart)), talk: t.id, ...extra }; };   // rostMs: where in her voice this mouth is (ms from its start), for ?lipdebug=1; tag: the worker's own box (the session log compares the two)
        // Emil 27 Nov ("the mouth and the voice must be in sync"): the mouth said at this very moment (map frame k, which her
        // voice is at) when it was made on the take on screen within NUDGE body frames of the frame shown, drawn at this
        // frame's place. A body clip a frame or two off the table clock otherwise kept the patch of its own body frame, 40-80
        // ms off her voice for the whole line (measured on 4G, croupier-consult/natsim synk-spel.cjs).
        const now = t.frames[k];
        if (own && now && now.tag.tagning === take && Math.abs(now.tag.ruta - frame) <= NUDGE) return hit(k, own);
        // this very frame's patch
        let best = nearest(`${take}:${frame}`);
        if (best >= 0) return hit(best, own);
        // Emil 28 Oct (a table's tempo): else the patch of the nearest body frame of the same take that has one (at 2x the
        // next frame, on a held last frame the take's last), at this frame's place (own); without the table, between the
        // places of the patches before and after it (his head moves smoothly). Before: a held-frame rule took the take's
        // last patch whenever the frame was past it, and drew it at its own place, beside his mouth.
        // A borrowed mouth is said at this moment (its patch within SAME_SOUND map frames of now): one from another moment of
        // the talk said another sound, or nothing (a silent frame, his own mouth). A dealer without the table borrows only
        // from the next two frames, as before (a late piece shows no mouth).
        if (t.silent.has(k)) continue;
        const far = places ? BORROW : 2;
        let lo = -1, hi = -1, dl = 0, dh = 0;
        for (let d = 1; d <= far && lo < 0; d++) { lo = nearest(`${take}:${frame - d}`, SAME_SOUND); dl = d; }
        for (let d = 1; d <= far && hi < 0; d++) { hi = nearest(`${take}:${frame + d}`, SAME_SOUND); dh = d; }
        if (lo >= 0 || hi >= 0) {
          const use = hi < 0 || (lo >= 0 && dl <= dh) ? lo : hi;
          const between = lo >= 0 && hi >= 0 ? t.frames[use].tag.rect.map((_, i) => t.frames[lo].tag.rect[i] + (t.frames[hi].tag.rect[i] - t.frames[lo].tag.rect[i]) * dl / (dl + dh)) : null;
          return hit(use, own ?? between ?? t.frames[use].tag.rect, { lant: true });
        }
        // at rest: his still's patch
        if (rest && (best = nearest('vila')) >= 0) return hit(best);
      }
      return null;
    },
    /** ?lipshow=1 (dealer-layer.js): the tracked place of his mouth on the frame on screen, also while he is silent → [x, y, w, h] or null. */
    boxAt(take, frame, rest) { return rest ? placeOf('vila', 0) : placeOf(take, frame); },
    /** The avatar's mouth places (lapprutor.json): {pool: [[x, y, w, h]], takes: {take: [pool index per frame]}}. */
    setPlaces(p) { places = p?.pool && p?.takes ? p : null; },
    /** True when the talk is silent at this moment (a pause, its ramp in or out): no mouth patch on purpose. */
    silentNow() {
      for (const t of talks.values()) {
        const n = time() - t.shift;
        if (t.lips && n >= t.kartaStart && n < t.endAt + 600) return t.silent.has(Math.floor((n - t.kartaStart) * FPS / 1000));
      }
      return false;
    },
    /** True past a talk's last patch when its voice is ending or over (its last 250 ms and the 600 ms after): no mouth is
     *  expected there. For the local session log's count of missing mouths (dealer-layer.js saknas), nothing else. */
    pastEnd() {
      for (const t of talks.values()) {
        const n = time() - t.shift;
        if (!t.lips || n < t.kartaStart || n >= t.endAt + 600) continue;
        let last = t.frames.length - 1; while (last >= 0 && !t.frames[last]) last--;   // the list has holes: its length is not its last patch
        return n >= t.endAt - 250 && Math.floor((n - t.kartaStart) * FPS / 1000) > last;
      }
      return false;
    },
    /** Why at() found nothing (QA, ?lipdebug=1): the frame index it looked at and the nearest patch it had. */
    why(take, frame) {
      for (const t of talks.values()) {
        const n = time() - t.shift;
        if (!t.lips || n < t.kartaStart || n >= t.endAt + 600) continue;
        const k = Math.floor((n - t.kartaStart) * FPS / 1000);
        let best = null;
        for (let d = 0; d <= REACH && !best; d++) for (const j of d ? [k - d, k + d] : [k]) if (t.frames[j]) { best = `${j - k}:${t.frames[j].tag.tagning}:${t.frames[j].tag.ruta}`; break; }
        return `k${k} ${best ?? (t.frames.length ? 'inga nära' : 'inga bitar än')}`;
      }
      return 'ingen replik';
    },
    /** Lines of finished plans: their bitmaps go. */
    prune() {
      const n = time();
      for (const [id, t] of talks) if (n - t.shift > t.endAt + 5000) { t.frames.forEach(e => e?.bitmap.close()); talks.delete(id); }
    },
  };
}
