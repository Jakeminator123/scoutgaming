import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { measureMbit, lineMbit, MIN_MBIT } from '../public/net-probe.js';

// Emil 19 Nov 2026: "if the internet is too poor to see the animations and the lip sync, one should not get into the game"
// (a prospect on a poor line saw cards laid with no dealer motion). The loading screen measures the line and does not
// open below MIN_MBIT.

// a response whose body comes in `chunks` of [bytes, at ms]; the clock is the test's own
function line(chunks, { ok = true } = {}) {
  let clock = 0, i = 0;
  const fetchImpl = async (url, o) => ({ ok, body: { getReader: () => ({ read: async () => {
    if (o.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    if (i >= chunks.length) return { done: true };
    const [bytes, at] = chunks[i++]; clock = at;
    return { done: false, value: { byteLength: bytes } };
  } }) } });
  return { fetchImpl, now: () => clock, asked: () => i };
}

test('the line\'s speed is the bytes after the first ones over the time they took', async () => {
  // 2 000 000 bytes in 4 s after the first 50 000: 3.9 Mbit/s
  const l = line([[50_000, 100], [450_000, 1100], [500_000, 2100], [500_000, 3100]]);
  const m = await measureMbit({ bytes: 2_000_000, maxMs: 5000, fetchImpl: l.fetchImpl, now: l.now });
  assert.equal(m.mbit, 3.867);   // 1 450 000 bytes * 8 / 3000 ms
  assert.equal(m.bytes, 1_500_000);
});

test('a slow line is not made to finish the file: the measure stops after maxMs', async () => {
  const l = line([[10_000, 0], [125_000, 1000], [125_000, 2000], [125_000, 3000], [125_000, 4000], [125_000, 5000]]);
  const m = await measureMbit({ bytes: 2_000_000, maxMs: 2500, fetchImpl: l.fetchImpl, now: l.now });
  assert.equal(l.asked(), 4, 'stopped at the first chunk past maxMs');
  assert.equal(m.mbit, 1);       // 375 000 bytes * 8 / 3000 ms
});

test('a file that came faster than it can be timed is a fast line; a server without the probe throws', async () => {
  const fast = line([[2_000_000, 5]]);
  assert.equal((await measureMbit({ bytes: 2_000_000, fetchImpl: fast.fetchImpl, now: fast.now })).mbit, 999);
  const none = line([], { ok: false });
  await assert.rejects(measureMbit({ fetchImpl: none.fetchImpl, now: none.now }), /no speed probe/);
});

test('one stumble of the line does not close the table: the best of two measures, the second only when the first is low', async () => {
  let n = 0;
  const two = await lineMbit({ min: 4, measure: async () => ({ mbit: [2.1, 6.5][n++] }) });
  assert.equal(two.mbit, 6.5); assert.equal(n, 2);
  n = 0;
  const one = await lineMbit({ min: 4, measure: async () => ({ mbit: [9, 1][n++] }) });
  assert.equal(one.mbit, 9); assert.equal(n, 1);
  n = 0;
  assert.equal((await lineMbit({ min: 4, measure: async () => ({ mbit: [1.2, 0.9][n++] }) })).mbit, 1.2);
});

test('the loading screen holds the table on the line, the rest of the clips wait for the measure, and the server answers the probe', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const grind = read('public/gpu-grind.js'), app = read('public/app.js'), server = read('server/server.mjs');
  assert.ok(MIN_MBIT >= 2 && MIN_MBIT <= 10);
  assert.match(grind, /import \{ MIN_MBIT, lineMbit \} from "\.\/net-probe\.js";/);
  assert.match(grind, /const natPa = natQ !== "0", natMin = Number\(natQ\) > 0 \? Number\(natQ\) : MIN_MBIT;/, '?net=0 skips it, ?net=<n> sets another limit');
  // measured when the first clips are down, or when they are not down in time; a probe that fails opens as before
  assert.match(grind, /if \(!nere && performance\.now\(\) - vantaFran < MEDIA_MAX_MS\) return;/);
  assert.match(grind, /\.then\(\(slapp\) => matLinje\(\{ min: natMin \}\)\.finally\(\(\) => slapp\?\.\(\)\)/, 'no clip is fetched while the line is measured, and they go on after it');
  assert.match(grind, /\.then\(\(m\) => \(m\.mbit >= natMin \? natOk\(m\) : natTrog\(m, slapp\?\.clean === false \? null : m\.mbit\)\)\)\)\.catch\(\(\) => natOk\(null\)\);/);
  assert.match(app, /tyst: \(\) => videoBuffer\.quiet\(\) \}\);/);
  // a visitor told the line is too slow orders no GPU, and Try again measures once more
  assert.match(grind, /if \(pagar \|\| lage === "inaktiv" \|\| lage === "nat" \|\|/);
  assert.match(grind, /if \(nat\.status === "trog"\) nat\.status = "ej"; visa\("laddar"\);/);
  for (const s of ['Connection too slow', 'Try again', 'För långsam anslutning', 'Försök igen']) assert.ok(grind.includes(`"${s}"`), s);
  // no lip sync on this server (the screen is taken away): nothing waits on the line
  assert.match(grind, /clearInterval\(natTimer\); linjeKlar\(\);/);
  assert.match(app, /tableMediaReady=true;await grind\?\.linje;const next=/, 'nothing else on the line while it is measured');
  assert.match(server, /if \(req\.method === "GET" && route === "speed"\) \{/);
  assert.match(server, /"Cache-Control": "no-store", "Content-Encoding": "identity"/);
  assert.ok(server.indexOf('route === "speed"') < server.indexOf('route.startsWith("lip/")'));
});
