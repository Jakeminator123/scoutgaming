// Rouletten (Emil 2 nov): blackjackens public/lip-layer.js (kevin-staging) med tre tillägg: bas-adressen (rouletten har
// /api/roulette/lip), onIndex (serverns kedja följer med indexet, ny när rundans beslut ändrar den) och has/drop (sidan
// visar svaret med röst och mun bara när bitarna kommit, annars bara texten). Allt annat ordagrant.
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
const FPS = 24, REACH = 48, BORROW = 48, SAME_SOUND = 3;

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

export async function decode(buf) {   // (även js/utrop.mjs)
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

export function createLipTracks({ base = '/api/lip', onIndex = () => {} } = {}) {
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

  // rouletten (Emil 3 nov, segt internet): hur lång tid en bit (12 rutor = 0,5 s tal) tar att hämta och avkoda här, räknat
  // som bitar efter varandra (en bit som hämtas medan en annan pågår räknas från när den förra blev klar: samma ledning),
  // glidande medel och spridning. Servern ger den här spelaren ett försprång efter replikens längd ur det (styck()).
  // Emil 3 nov (spelare under 1 Mbit/s): bitarna finns i tre kvaliteter (servern kodar om, roulette-lipsync.mjs NIVAER):
  // 0 arbetarens egna (~25 kB per bit), 1 samma storlek hårdare komprimerad (~9 kB, knappt synligt), 2 halva storleken
  // (~3,3 kB, lite mjukare). Sidan tar den bästa nivå där en bit hämtas och avkodas på högst ~300 ms (bitens tal räcker
  // 500 ms): sjunker ett steg när den inte hinner, stiger när nivån över bevisligen skulle hinna. Varje nivå mäts för sig.
  const BYTES = [25000, 9000, 3300];
  const lat = [null, null, null], dev = [0, 0, 0], latVid = [0, 0, 0];
  let niva = 1, sistKlar = 0, bytt = 0, startKbps = null, senastNed = -1e9, langsamma = 0;
  // Emil 3 nov (munnen i lägsta kvalitet fast nätet var bra): nätets fart (kbit/s) mäts för sig, ur bitarnas
  // överföringstid (Resource Timing: första till sista byten), skild från serverns svarstid, omkodningen och avkodningen,
  // som inte växer med storleken. Förut räknades hela tiden per bit (~0,2 s, mest fast) som om den vore bytes, och sidan
  // kom aldrig upp från lägsta nivån efter en enda långsam bit.
  let bwBits = 0, bwMs = 0;
  const bw = () => (bwMs > 0 && bwBits > 40_000 ? bwBits / bwMs : null);   // kbit/s, när minst ~5 kB mätts
  const natet = (bytes, transfer) => { if (!(transfer >= 0)) return; bwBits = 0.85 * bwBits + bytes * 8; bwMs = 0.85 * bwMs + Math.max(1, transfer); };
  try { performance.setResourceTimingBufferSize?.(3000); } catch {}
  function valjNiva(ms, q) {
    const nu = performance.now();
    // för långsamt: ned direkt efter en bit över 1 s, eller två i rad över 0,45 s (en enstaka spik är inget nät)
    if (q === niva) langsamma = ms > 450 ? langsamma + 1 : 0;
    if (q === niva && niva < BYTES.length - 1 && (ms > 1000 || langsamma >= 2)) { niva = Math.min(BYTES.length - 1, niva + (ms > 1000 ? 2 : 1)); bytt = senastNed = nu; langsamma = 0; return; }
    const l = lat[niva];
    if (l === null || nu - bytt < 1500) return;                     // efter ett byte: nya bitar mäts först
    if (l + dev[niva] > 300 && niva < BYTES.length - 1) { niva++; bytt = senastNed = nu; return; }
    // upp: samma fasta tid per bit, och de fler bytena på nätets uppmätta fart, ryms med marginal (inte strax efter ett steg ned)
    const k = bw();
    if (niva > 0 && k && nu - senastNed > 30_000 && l + dev[niva] + ((BYTES[niva - 1] - BYTES[niva]) * 8) / k < 250) { niva--; bytt = nu; }
  }
  const matt = (start, q) => {
    const nu = performance.now(), ms = nu - Math.max(start, sistKlar); sistKlar = nu;
    if (lat[q] === null) lat[q] = ms;
    else { dev[q] = 0.8 * dev[q] + 0.2 * Math.abs(ms - lat[q]); lat[q] = 0.8 * lat[q] + 0.2 * ms; }
    latVid[q] = nu;
    valjNiva(ms, q);
  };
  // A new map for a talk (the plan changed under it) is a new version: its patches replace older ones, never the reverse.
  async function piece(t, meta, bytes = null) {
    const ver = meta.ver ?? 1, seen = `${ver}:${meta.del}`;
    if (t.seen.has(seen) || !supported || ver < t.ver) return;
    t.seen.add(seen); t.ver = Math.max(t.ver, ver);
    const start = performance.now();
    let q = 0;
    try {
      if (!bytes) {   // catching up (joined mid-line, missed a push): fetch it, in this page's quality level
        q = niva;
        const r = await fetch(`${base}/${t.id}/${meta.del}?v=${ver}${q ? `&q=${q}` : ''}`);
        if (!r.ok) throw new Error(r.status);
        bytes = new Uint8Array(await r.arrayBuffer());
        try {
          const e = performance.getEntriesByName(r.url).at(-1);
          if (e?.responseEnd > 0) natet(bytes.length, e.responseEnd - e.responseStart);
          if (performance.getEntriesByType('resource').length > 2500) performance.clearResourceTimings();
        } catch {}
        q = Number(r.headers.get('X-Lapp-Q') ?? q) || 0;              // the server could not make it: the original
      }
      const bitmaps = await decode(bytes);
      matt(start, q);
      t.nivaer[q] = (t.nivaer[q] ?? 0) + 1;
      t.ankomst.push([performance.now(), meta.fran + bitmaps.length]);   // takten under repliken (rate())
      trace?.push(`${Math.round(time() - t.kartaStart)} bit ${meta.del} v${ver} klar`);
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

  // Emil 3 nov (segt internet): bitarna hämtas i ordning, högst två åt gången, och var och en i den kvalitetsnivå som gäller
  // när den hämtas. Förut hämtades alla som fanns på en gång: ett svar vars bitar redan var klara korkade igen ett segt nät
  // i högsta kvalitet innan nivån hann sänkas, och den första biten kom sist.
  function koa(t, meta) {
    const k = `${meta.ver ?? 1}:${meta.del}`;
    if (t.seen.has(k) || t.koade.has(k)) return;
    t.koade.add(k); t.ko.push(meta); pumpa(t);
  }
  function pumpa(t) {
    while (t.igang < 2 && t.ko.length) {
      const meta = t.ko.shift(); t.koade.delete(`${meta.ver ?? 1}:${meta.del}`);
      if ((meta.ver ?? 1) < t.ver) continue;                         // en äldre karta: ersatt
      t.igang++;
      piece(t, meta).finally(() => { t.igang--; pumpa(t); });
    }
  }

  // A viewer who joins mid-line, or misses a push, catches up from the index until the line is done.
  async function catchUp(t) {
    if (t.polling || !supported) return;
    t.polling = true;
    try {
      // rouletten (Emil 2 nov): ?efter=n väntar på servern tills bit n+1 finns, så att bitarna kommer i samma stund som de görs
      let antal = -1, ver = 0;
      while (talks.has(t.id) && time() < t.endAt + 1000) {
        const r = await fetch(`${base}/${t.id}${antal >= 0 ? `?efter=${antal}` : ''}`).catch(() => null);
        const ix = r?.ok ? await r.json() : null;
        if (ix) { onIndex(t.id, ix); if (ix.ver !== ver) { ver = ix.ver; antal = -1; } }
        for (const meta of ix?.delar ?? []) koa(t, { ...meta, ver: meta.ver ?? ix.ver });
        if (ix) { t.antalDelar = ix.delar.length; t.klar = Boolean(ix.klar); t.fel = Boolean(ix.fel); }
        if (ix?.klar || ix?.fel) break;
        if (!ix) { await new Promise(res => setTimeout(res, 400)); continue; }
        antal = ix.delar.length;
      }
    } finally { t.polling = false; }
  }

  return {
    supported,
    setClock(fn) { time = fn; },
    /**
     * A talk of the table (state.talk[i]). lips: false when this viewer hears another language than the mouth was synced to,
     * or a flexible answer has not started here yet. shift: ms this viewer started it after its time (flexible answers).
     */
    talk(t, lips = true, shift = 0) {
      let x = talks.get(t.id);
      if (!x) {
        x = { ...t, frames: [], index: new Map(), last: new Map(), silent: new Set(), seen: new Set(), polling: false, ver: 0, lips, shift, ankomst: [], klar: false, nivaer: [], ko: [], koade: new Set(), igang: 0 }; talks.set(t.id, x);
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
        const hit = (j, rect, extra = {}) => { const e = t.frames[j]; return { bitmap: e.bitmap, rect: rect ?? e.tag.rect, key: `${t.id}:${j}${rect ? ':' + frame : ''}`, ruta: e.tag.ruta, dk: j - k, ...extra }; };
        // this very frame's patch, when it was made for this moment of the sound. Rouletten (Emil 3 Nov: "the first second
        // of a line has no lip sync, then it is perfect"): a clip that runs behind the chain at the start of a line (the cut
        // over to it, a slow decoder) used to get the patch made for its frame from up to 2 s earlier in the talk, a mouth
        // saying what was said a second ago, until the clip caught up. The mouth now follows the voice: else the patch of
        // this moment from the nearest frame of the same take, drawn at this frame's place (below)
        let best = nearest(`${take}:${frame}`, SAME_SOUND);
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
          return hit(use, own ?? between ?? t.frames[use].tag.rect, { lant: true, avstand: use === lo ? dl : dh });
        }
        // at rest: his still's patch
        if (rest && (best = nearest('vila')) >= 0) return hit(best);
      }
      return null;
    },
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
    /** Rouletten: how many patches of a talk are here (decoded), and dropping a talk (its text was shown without voice). */
    has(id) { const t = talks.get(id); return t ? t.frames.filter(Boolean).length : 0; },
    /** ms this viewer needs to fetch and decode one piece (12 frames, 0.5 s of talk), measured with margin; 0 = not known. */
    styck() {
      const l = lat[niva] ?? lat.map((x, i) => (x === null ? null : (x * BYTES[niva]) / BYTES[i])).find((x) => x !== null)
        ?? (startKbps ? 80 + (BYTES[niva] * 8) / startKbps : null);
      return l === null ? 0 : Math.max(0, Math.min(3000, Math.round(l + 2 * dev[niva])));
    },
    /** The quality level the next pieces are fetched in (0 best, 2 lightest). */
    niva() { return niva; },
    /** The connection's measured speed (kbit/s) from the pieces' transfer, or null. */
    bw() { const k = bw(); return k === null ? null : Math.round(k); },
    /** The levels a talk's pieces came in so far ([count per level]). */
    nivaer(id) { return talks.get(id)?.nivaer ?? []; },
    /** A first estimate of the connection (kbit/s, from the game's own downloads): the starting level before any piece. */
    setBandbredd(kbps) {
      if (!(kbps > 0) || lat.some((x) => x !== null)) return;
      startKbps = kbps; niva = 0; while (niva < BYTES.length - 1 && 80 + (BYTES[niva] * 8) / kbps > 250) niva++;
    },
    /** How far from the talk's start the mouth is ready without a gap (map frames, silent frames count as ready). */
    ready(id) { const t = talks.get(id); if (!t) return 0; let k = 0; while (t.frames[k] || t.silent.has(k)) k++; return k; },
    /** The talk's pieces as the server knows them: all made (klar), failed (fel), how many. */
    state(id) { const t = talks.get(id); return t ? { klar: t.klar, fel: Boolean(t.fel), delar: t.antalDelar ?? 0 } : null; },
    /** Map frames per second the mouth has arrived here over the last ~1.5 s of this talk (null: too few pieces to say). */
    rate(id) {
      const a = talks.get(id)?.ankomst; if (!a || a.length < 2) return null;
      const nu = performance.now(), i = Math.max(0, a.findIndex(([t]) => nu - t < 1500) - 1), [t0, f0] = a[i], [t1, f1] = a[a.length - 1];
      return t1 - t0 < 150 ? null : ((f1 - f0) * 1000) / (t1 - t0);
    },
    drop(id) { const t = talks.get(id); if (t) { t.frames.forEach(e => e?.bitmap.close()); talks.delete(id); } },
    /** Lines of finished plans: their bitmaps go. */
    prune() {
      const n = time();
      for (const [id, t] of talks) if (n - t.shift > t.endAt + 5000) { t.frames.forEach(e => e?.bitmap.close()); talks.delete(id); }
    },
  };
}
