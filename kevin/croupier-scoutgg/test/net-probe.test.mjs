import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { measureMbit, lineMbit, measurePing, measureLine, verdict, GRANS } from '../public/net-probe.js';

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

// SV2-898: block below 1 Mbit/s (Emil 27 Nov: every clip down before the table opens; 19 Nov it was 3, the ticket had 1.5),
// over 600 ms ping or over 8 % loss; a notice below 2 Mbit/s, over 250 ms or over 2 %; above that the table opens as it
// always did.
test('the limits: block, warn and ok, on speed, ping and loss', () => {
  assert.deepEqual(GRANS, { block: { mbit: 1, rtt: 600, loss: 8 }, warn: { mbit: 2, rtt: 250, loss: 2 } });
  assert.deepEqual(verdict({ mbit: 0.9, rtt: 80, loss: 0 }), { utfall: 'block', skal: ['mbit'] });
  assert.deepEqual(verdict({ mbit: 1, rtt: 80, loss: 0 }), { utfall: 'warn', skal: ['mbit'] }, '1 itself is let in');
  assert.deepEqual(verdict({ mbit: 1.9, rtt: 80, loss: 0 }), { utfall: 'warn', skal: ['mbit'] });
  assert.deepEqual(verdict({ mbit: 2, rtt: 250, loss: 2 }), { utfall: 'ok', skal: [] });
  assert.deepEqual(verdict({ mbit: 50, rtt: 700, loss: 0 }), { utfall: 'block', skal: ['rtt'] });
  assert.deepEqual(verdict({ mbit: 50, rtt: 300, loss: 0 }), { utfall: 'warn', skal: ['rtt'] });
  assert.deepEqual(verdict({ mbit: 50, rtt: 40, loss: 10 }), { utfall: 'block', skal: ['loss'] });
  assert.deepEqual(verdict({ mbit: 50, rtt: 40, loss: 5 }), { utfall: 'warn', skal: ['loss'] });
  assert.deepEqual(verdict({ mbit: 50, rtt: null, loss: null }), { utfall: 'ok', skal: [] }, 'a measure that is missing says nothing');
  assert.deepEqual(verdict({ mbit: 4.5 }, { block: { mbit: 5, rtt: 600, loss: 8 }, warn: GRANS.warn }).utfall, 'block', 'other limits from the server');
});

test('ping is the median of the small requests that came, loss the share that failed or took too long', async () => {
  let clock = 0, i = 0;
  const took = [40, 60, 50, null, 45, 55, 50, 52, 48, 51];   // the fourth fails
  const fetchImpl = async () => { const ms = took[i++]; if (ms == null) throw new Error('lost'); clock += ms; return { ok: true, arrayBuffer: async () => new ArrayBuffer(1000) }; };
  const p = await measurePing({ fetchImpl, now: () => clock });
  assert.deepEqual(p, { rtt: 50, loss: 10, n: 10 });
  const none = await measurePing({ n: 4, fetchImpl: async () => ({ ok: false }), now: () => 0 });
  assert.deepEqual(none, { rtt: null, loss: 100, n: 4 });
});

test('the whole measure: ping and loss, then the speed, and what they mean together', async () => {
  const m = await measureLine({ ping: async () => ({ rtt: 120, loss: 0 }), speed: async ({ min }) => { assert.equal(min, 2, 'measured again once when below the notice limit'); return { mbit: 1.4 }; } });
  assert.deepEqual(m, { mbit: 1.4, rtt: 120, loss: 0, utfall: 'warn', skal: ['mbit'] });
  const lossy = await measureLine({ ping: async () => ({ rtt: 90, loss: 20 }), speed: async () => ({ mbit: 30 }) });
  assert.equal(lossy.utfall, 'block');
  // not one small request came, yet the file did: the small ones say nothing
  const odd = await measureLine({ ping: async () => ({ rtt: null, loss: 100 }), speed: async () => ({ mbit: 30 }) });
  assert.deepEqual(odd, { mbit: 30, rtt: null, loss: null, utfall: 'ok', skal: [] });
  await assert.rejects(measureLine({ ping: async () => ({ rtt: 50, loss: 0 }), speed: async () => { throw new Error('no speed probe'); } }), /no speed probe/);
});

test('the loading screen holds the table on the line, every clip waits for the measure, and the server answers the probe', () => {
  const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  const grind = read('public/gpu-grind.js'), app = read('public/app.js'), server = read('server/server.mjs');
  assert.match(grind, /import \{ GRANS, measureLine \} from "\.\/net-probe\.js";/);
  assert.match(grind, /const natPa = natQ !== "0", natEgen = Number\(natQ\) > 0 \? \{ mbit: Number\(natQ\) \} : \{\};/, '?net=0 skips it, ?net=<n> sets another block limit');
  // Emil 26 Nov: measured first, once the page's own files are in, before any clip; a probe that fails opens as before
  assert.match(grind, /if \(document\.readyState !== "complete"\) return;/);
  assert.doesNotMatch(grind, /MEDIA_MAX_MS/);
  assert.match(grind, /\.then\(\(slapp\) => matLinje\(\{ grans \}\)\.finally\(\(\) => slapp\?\.\(\)\)/, 'no clip is fetched while the line is measured, and they go on after it');
  // block closes the table only where the server lets it; warn opens with a notice; every measure is told to the server
  assert.match(grind, /\.then\(\(m\) => \{ rapport\(m\); return m\.utfall === "block" && blockera \? natTrog\(m, slapp\?\.clean === false \? null : m\) : natOk\(m\); \}\)\)\.catch\(\(\) => natOk\(null\)\);/);
  assert.match(grind, /nat\.varning = m && m\.utfall && m\.utfall !== "ok" \? m : null;/);
  assert.match(grind, /lage = "spel"; el\.classList\.add\("klar"\); borta = null; varna\(\); \};/, 'the notice comes up as the table opens');
  assert.match(grind, /if \(n\.blockera === false\) blockera = false;/);
  assert.match(grind, /natServer\(g\.nat\);/);
  assert.match(app, /tyst: \(\) => videoBuffer\.quiet\(\) \}\);/);
  // a visitor told the line is not enough orders no GPU, and Measure again measures once more
  assert.match(grind, /if \(pagar \|\| lage === "inaktiv" \|\| lage === "nat" \|\|/);
  assert.match(grind, /if \(nat\.status === "trog"\) nat\.status = "ej"; visa\("laddar"\);/);
  for (const t of ['Connection too weak', 'Measure again', 'För svag anslutning', 'Mät igen', 'Din anslutning räcker inte för live-dealern']) assert.ok(grind.includes(`"${t}"`), t);
  // no lip sync on this server (the screen is taken away): nothing waits on the line
  assert.match(grind, /clearInterval\(natTimer\); linjeKlar\(\);/);
  assert.match(app, /prepareMedia:async\(seats,onProgress,language\)=>\{await grind\?\.linje;const tiers=/, 'nothing else on the line while it is measured: no clip before it');
  assert.match(server, /if \(req\.method === "GET" && route === "speed"\) \{/);
  assert.match(server, /"Cache-Control": "no-store", "Content-Encoding": "identity"/);
  assert.ok(server.indexOf('route === "speed"') < server.indexOf('route.startsWith("lip/")'));
  // the server's say: NETCHECK_BLOCK=0 = a notice only, NETCHECK_LIMITS = other limits; one anonymous line per measure
  assert.match(server, /blockera: process\.env\.NETCHECK_BLOCK !== "0"/);
  assert.match(server, /"ansluter" : "hyr", nat: NETCHECK, \.\.\.\(fel \? \{ fel \} : \{\}\) \}\);/);
  assert.match(server, /if \(req\.method === "GET" && route === "netcheck"\) \{/);
  assert.match(server, /return json\(res, 200, NETCHECK\);/, 'the roulette asks for the say here');
});

// Emil 19 Nov: "the same for the roulette". Only js/grind.mjs is touched (its words too: text.mjs, spel.mjs, ui.mjs and
// bordet.mjs belong to an update on its way).
test('the roulette: its loading screen measures the line when all is loaded and opens only on a line that is enough', () => {
  const g = readFileSync(new URL('../public/roulette/js/grind.mjs', import.meta.url), 'utf8');
  assert.match(g, /import \{ GRANS, measureLine, lineValues, lineNotice \} from "\.\.\/\.\.\/net-probe\.js";/);
  assert.match(g, /oppna\("laddar"\);\s+mat\(\);/, 'measured when the clips, the wheel and the room are down');
  // a line too weak never finished loading (2 Mbit/s: over 200 s): after a minute it is measured anyway and told
  assert.match(g, /setTimeout\(\(\) => \{ if \(!laddat && linje === "ej"\) \{ tidig = true; mat\(\); \} \}, 60_000\);/);
  assert.match(g, /if \(lage === "nat"\) return;\s+\/\/ redan stoppad/);
  assert.match(g, /if \(redo\(\) && linje === "ok"\) stang\(\);/, 'the GPU approved AND the line measured');
  assert.match(g, /if \(m\.utfall === "block" && blockera\) \{ linje = "trog"; el\.dataset\.linje = linje; if \(uppe\) oppna\("nat"\); return; \}/);
  assert.match(g, /if \(lage === "nat"\) \{ linje = "ej"; varm\(\); oppna\("laddar"\); mat\(\); return; \}/, 'Measure again');
  assert.match(g, /if \(varning && !varnad\) \{ varnad = true; lineNotice\(fyll\(N\.varning, varning, grans\.warn\), new URLSearchParams\(location\.search\)\.get\("lang"\) === "sv" \? "Stäng" : "Close"\); \}/, 'a weak line: the notice as the table opens');
  assert.match(g, /let linje = av \|\| natQ === "0" \? "ok" : "ej"/, 'no GPU wait (solo, ?grind=0) or ?net=0: as before');
  assert.match(g, /\} catch \{\}\s+\/\/ mätningen gick inte att göra: som förut\s+linje = "ok";/, 'a measure that cannot be made opens as before');
  for (const t of ['Connection too weak', 'Measure again', 'För svag anslutning', 'Mät igen']) assert.ok(g.includes(`"${t}"`), t);
  const text = readFileSync(new URL('../public/roulette/js/text.mjs', import.meta.url), 'utf8');
  assert.ok(!text.includes('natOver'), 'the words are in grind.mjs');
});
