// The line's speed, measured before the table opens (Emil 19 Nov 2026: "if the internet is too poor to see the animations
// and the lip sync, one should not get into the game": a prospect on a poor line saw cards laid with no dealer motion and
// judged the game by it). The loading screen (gpu-grind.js) asks for it once the table's first clips are down, before the
// rest are fetched, so nothing else is on the line while it is measured.
//   - GET /api/speed?bytes=N answers N bytes that do not compress, never cached (server.mjs).
//   - The clock starts at the first bytes (the request's own start-up is not the line's speed) and stops at the last, or
//     after maxMs: a slow line is not made to finish the file, the bytes that came are the measure.
//   - A file that came faster than it can be timed is a fast line (mbit 999).
// MIN_MBIT: below it the table does not open. Measured on staging 19 Nov with Astrid (croupier-consult/tempo-prov,
// kor-natgrans.sh): at 2 Mbit/s 3 of 20 cards were laid with no dealer motion and 37 % of her lines came with voice and
// mouth; at 3 Mbit/s every card had its take, 84 % of the lines; at 4 Mbit/s 90 %. 5: the first speed above those.
export const MIN_MBIT = 5;

export async function measureMbit({ bytes = 2_000_000, maxMs = 3000, fetchImpl = (u, o) => fetch(u, o), now = () => performance.now() } = {}) {
  const ctl = new AbortController();
  // a line that stands still gives no chunk to time: the whole measure ends 3 s after maxMs at the latest
  const hard = setTimeout(() => ctl.abort(), maxMs + 3000);
  let got = 0, first = 0, t0 = null, t1 = 0;
  try {
    const r = await fetchImpl(`/api/speed?bytes=${bytes}&r=${Math.random().toString(36).slice(2)}`, { cache: 'no-store', signal: ctl.signal });
    if (!r.ok || !r.body?.getReader) throw Object.assign(new Error('no speed probe on this server'), { noProbe: true });
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const t = now();
      if (t0 === null) { t0 = t; first = value.byteLength; }
      got += value.byteLength; t1 = t;
      if (t - t0 > maxMs) { ctl.abort(); break; }
    }
  } catch (e) {
    if (e?.noProbe || !ctl.signal.aborted) throw e;   // the server has no probe, or the request failed: the caller opens as before
    if (t0 !== null) t1 = now();                                // the line stood still: the standstill counts
  } finally { clearTimeout(hard); }
  const ms = t1 - (t0 ?? t1), counted = got - first;
  if (!got) return { mbit: 0, bytes: 0, ms: maxMs };   // not a byte in maxMs + 3 s
  if (ms < 40 || counted < 20_000) return { mbit: got >= bytes ? 999 : 0, bytes: got, ms: Math.round(ms) };
  return { mbit: Math.round(counted * 8 / ms) / 1000, bytes: got, ms: Math.round(ms) };
}

/** The best of up to `tries` measures: one stumble of the line does not close the table (stops at the first good one). */
export async function lineMbit({ min = MIN_MBIT, tries = 2, measure = measureMbit } = {}) {
  let best = null;
  for (let i = 0; i < tries; i++) {
    const m = await measure();
    if (!best || m.mbit > best.mbit) best = m;
    if (best.mbit >= min) break;
  }
  return best;
}
