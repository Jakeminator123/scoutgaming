// The line, measured before the table opens (Emil 19 Nov 2026: "if the internet is too poor to see the animations and the
// lip sync, one should not get into the game": a prospect on a poor line saw cards laid with no dealer motion and judged
// the game by it; SV2-898). The loading screen (gpu-grind.js) asks for it once the table's first clips are down, before
// the rest are fetched, so nothing else is on the line while it is measured. Three measures:
//   - speed (measureMbit): GET /api/speed?bytes=N answers N bytes that do not compress, never cached (server.mjs). The
//     clock starts at the first bytes (the request's own start-up is not the line's speed) and stops at the last, or
//     after maxMs: a slow line is not made to finish the file, the bytes that came are the measure. A file that came
//     faster than it can be timed is a fast line (mbit 999).
//   - ping and loss (measurePing): ten small requests one after the other (1 kB, 2 s each at most). ping: the median of
//     those that came; loss: the share that failed or took over 2 s (a browser cannot count lost packets; a request
//     that stalls is what a lossy line looks like from here).
// GRANS (Kevin's yes on SV2-898, 19 Nov): the table does not open (block) below 1.5 Mbit/s, over 600 ms ping or over 8 %
// loss; it opens with a notice (warn) below 4 Mbit/s, over 250 ms or over 2 %; above that as it always did. A server
// can send other limits, and block: false (a notice only, never a closed table): /api/lip/gpu nat, NETCHECK_* (server.mjs).
// Measured on staging 19 Nov with Astrid (croupier-consult/tempo-prov, kor-natgrans*.sh): from 3 Mbit/s the game ran as
// at 8 (every card with its take, her lines with voice and mouth as often); at 2 Mbit/s it did not.
export const GRANS = { block: { mbit: 1.5, rtt: 600, loss: 8 }, warn: { mbit: 4, rtt: 250, loss: 2 } };
export const MIN_MBIT = GRANS.block.mbit;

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
    if (t0 !== null) t1 = now();                       // the line stood still: the standstill counts
  } finally { clearTimeout(hard); }
  const ms = t1 - (t0 ?? t1), counted = got - first;
  if (!got) return { mbit: 0, bytes: 0, ms: maxMs };   // not a byte in maxMs + 3 s
  if (ms < 40 || counted < 20_000) return { mbit: got >= bytes ? 999 : 0, bytes: got, ms: Math.round(ms) };
  return { mbit: Math.round(counted * 8 / ms) / 1000, bytes: got, ms: Math.round(ms) };
}

/** The best of up to `tries` measures: one stumble of the line does not close the table (stops at the first good one). */
export async function lineMbit({ min = GRANS.warn.mbit, tries = 2, measure = measureMbit } = {}) {
  let best = null;
  for (let i = 0; i < tries; i++) {
    const m = await measure();
    if (!best || m.mbit > best.mbit) best = m;
    if (best.mbit >= min) break;
  }
  return best;
}

/** Ping and loss: `n` small requests in a row. { rtt: median ms of those that came (null: none), loss: % failed or late } */
export async function measurePing({ n = 10, timeoutMs = 2000, fetchImpl = (u, o) => fetch(u, o), now = () => performance.now() } = {}) {
  const times = []; let lost = 0;
  for (let i = 0; i < n; i++) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs), t0 = now();
    try {
      const r = await fetchImpl(`/api/speed?bytes=1000&r=${Math.random().toString(36).slice(2)}`, { cache: 'no-store', signal: ctl.signal });
      if (!r.ok) throw new Error('no answer');
      await r.arrayBuffer();
      times.push(now() - t0);
    } catch { lost++; } finally { clearTimeout(timer); }
  }
  times.sort((a, b) => a - b);
  return { rtt: times.length ? Math.round(times[times.length >> 1]) : null, loss: Math.round(lost / n * 100), n };
}

/** What a measure means: 'block' (the table does not open), 'warn' (it opens with a notice) or 'ok', and which measures said so. */
export function verdict({ mbit = null, rtt = null, loss = null }, grans = GRANS) {
  const over = (g) => [mbit != null && mbit < g.mbit ? 'mbit' : null, rtt != null && rtt > g.rtt ? 'rtt' : null, loss != null && loss > g.loss ? 'loss' : null].filter(Boolean);
  const block = over(grans.block), warn = over(grans.warn);
  return block.length ? { utfall: 'block', skal: block } : warn.length ? { utfall: 'warn', skal: warn } : { utfall: 'ok', skal: [] };
}

/** The whole measure of the line: ping and loss first (a second or two), then its speed. */
export async function measureLine({ grans = GRANS, ping = measurePing, speed = lineMbit } = {}) {
  const p = await ping().catch(() => ({ rtt: null, loss: null }));
  const s = await speed({ min: grans.warn.mbit });
  // not one small request came, yet the big one did: the small ones say nothing (a server that refuses them)
  const m = { mbit: s.mbit, rtt: p.rtt, loss: p.rtt == null && s.mbit > 0 ? null : p.loss };
  return { ...m, ...verdict(m, grans) };
}
