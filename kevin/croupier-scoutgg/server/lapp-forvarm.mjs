// The mouths of Astrid's calls made ahead (Emil 6 Nov: "make them recorded, not lip-synced live"; ~1 USD of GPU agreed):
// every call she says after a hit ("Too many" bust_1-7, "21" twentyone_1-3) over the hit's take at every seat, in every
// language she has, at every tempo, laid exactly as the table lays it (readyTimeline, scheduleTalks, alignCall, kartaFor),
// so the table's own calls find their mouth in the cache (lapp-lager.mjs) and never wait for a worker. One call at a time,
// only while no table of hers is playing (a live line never waits behind one), until every one is kept. A call over
// anything else (the opening's blackjack, a hit that ends the round) is kept the first time it is said.
import { readyTimeline, waitTakesFor, callWaitSeed, callOverWait } from './shared-table.mjs';
import { scheduleTalks, alignCall, kartaFor, takeOf } from './rorlig-lipsync.mjs';
import { RETIRED_LINES } from '../public/dealer-language.js';

export const TEMPOS = [1, 1.5, 2, 2.5];
const CALLS = ['bust', 'twentyone'];

/** Every call after a hit, as the table would lay it: [{talk, karta}] (line(clipUrl, lang) -> {url, lang, dur} or null). */
// announced: the idle takes the worker can map (rorlig.idleTakes): a call said into the wait for the next player runs over
// the wait's clips (Emil 7 Nov, shared-table.mjs callWaitSeed), laid here exactly as the table lays it.
export function callPlans(ready, { line, langs, tempos = TEMPOS, seats = ['1', '2', '3', '4', '5', '6', '7'], announced = null }) {
  const out = [];
  for (const tempo of tempos) for (const seat of seats) {
    if (!ready.frames?.[seat]) continue;
    for (const event of CALLS) for (let k = 1; k <= (ready.variants?.[event] ?? 0); k++) {
      if (RETIRED_LINES.has(`${event}_${k}`)) continue;
      for (const lang of langs) {
        const l = line(`/media/repliker/${event}_${k}.mp4`, lang);
        if (!l) continue;
        // a hit: one card to the seat from rest (the table's 'iv' take, ending at rest), the call after it
        const steps = [{ kind: 'deal', seat: +seat, track: seat, clip: { id: `deal_pos${seat}`, url: `/media/deal/pos${seat}.mp4`, dur: 1 }, startAt: 1_000_000, endAt: 1_001_000 }];
        const at = readyTimeline(steps, ready, tempo);
        const [s] = scheduleTalks([{ after: 1, event, clip: { id: `${event}_${k}`, url: `/media/repliker/${event}_${k}.mp4` }, line: l.url, lang: l.lang, dur: l.dur }], steps, { end: at });
        const t = { id: `forvarm-${tempo}-${seat}-${event}_${k}-${lang}`, kind: 'line', ...alignCall(s, steps[0]) };
        const n = Math.ceil((t.endAt - t.kartaStart) * 24 / 1000) + 20;
        out.push({ talk: t, karta: kartaFor(steps, t.kartaStart, n, { restEnd: ready.restEnd ?? [], idle: [] }) });
        // the same call when another hand waits after it: over the wait's clips from the card's end
        const takes = ready.calmTalk && announced?.length ? waitTakesFor(ready, announced, tempo) : [];
        if (takes.length && t.endAt + 300 > at) {
          const { talk: w } = callOverWait(t, { from: at, until: null, seed: callWaitSeed(tempo, takeOf(steps[0]) ?? '', t.line), takes }, announced, ready);
          if (w.idle) out.push({ talk: { ...w, id: `${t.id}-vanta` }, karta: kartaFor(steps, t.kartaStart, n, { restEnd: ready.restEnd ?? [], idle: w.idle }) });
        }
      }
    }
  }
  return out;
}

/**
 * rorlig: RorligLipsync with the cache; lager: lapp-lager.mjs; quiet(dealer): no table of hers has played for a while.
 * Runs on its own (a check every few seconds) until every call is kept; status() for /api/lipsync-status.
 */
export function createForvarm({ rorlig, lager, dealer, ready, langs, tempos = TEMPOS, quiet, log = console.log, every = 1000 }) {   // (11 Nov: 4 s between calls left the GPU idle most of the time)
  let plans = null, at = 0, done = 0, running = false, stopped = false, last = 0;
  const step = async () => {
    if (running || stopped || !ready?.frames) return;
    if (!rorlig.ready(dealer) || rorlig.busy(dealer) || !quiet(dealer)) return;
    plans ??= callPlans(ready, { line: (u, l) => rorlig.line(dealer, u, l), langs, tempos, announced: rorlig.idleTakes?.(dealer) ?? null });
    while (at < plans.length && lager.has(rorlig.cacheKey(dealer, plans[at].talk, plans[at].karta) ?? '')) { at++; done++; }
    if (at >= plans.length) { stopped = true; log(`läppsynk förvärmning [${dealer}]: klar, ${plans.length} utrop i lagret`); return; }
    const { talk, karta } = plans[at++];
    if (!rorlig.cacheKey(dealer, talk, karta)) return;
    running = true;
    try {
      rorlig.activity(dealer);   // keeps a worker while it warms (the pod's, or the serverless reserve)
      await rorlig.speak(dealer, '__forvarm', { ...talk, startAt: Date.now() + 1000, kartaStart: Date.now(), endAt: Date.now() + 1000 + talk.dur * 1000 }, karta);
      done++;
      if (done - last >= 50) { last = done; log(`läppsynk förvärmning [${dealer}]: ${done}/${plans.length}`); }
    } catch (e) { log(`läppsynk förvärmning [${dealer}]: ${e.message}`); }
    finally { running = false; }
  };
  const timer = setInterval(() => { step().catch(() => {}); }, every);
  timer.unref?.();
  return { status: () => ({ klara: done, av: plans?.length ?? null, pagar: running, slut: stopped }), stop() { stopped = true; clearInterval(timer); } };
}
