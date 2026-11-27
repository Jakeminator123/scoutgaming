import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';

// Emil 27 Nov ("the roulette too, for worse internet, hardware and phones"; croupier-consult/natsim): the blackjack's fixes,
// where the roulette has the same thing, and the roulette's own (the seek spiral, the round that never ended)
const js = (f) => readFileSync(new URL(`../public/roulette/js/${f}`, import.meta.url), 'utf8');
const media = (p) => new URL(`../public/media/${p}`, import.meta.url);

test('the clip format: VP9 before H.264, HEVC only on Apple, asked at once with 2 s, H.264 (not the originals) when one fails', () => {
  const f = js('format.mjs'), s = js('spel.mjs');
  assert.match(f, /\["vp9", 'video\/mp4; codecs="vp09\.00\.41\.08"'\],/);
  assert.match(f, /const tillatet = \(namn\) => \(namn !== "hevc" \|\| apple\) && \(namn !== "vp9" \|\| !apple\);/);
  assert.match(f, /PROBES\.filter\(\(\[namn\]\) => tillatet\(namn\)\)\.map/, 'all at once');
  assert.match(f, /setTimeout\(\(\) => ok\("h264"\), 2000\)/);
  assert.match(f, /if \(kept && tillatet\(kept\)\) return kept;/, 'a tab that kept HEVC off Apple asks again');
  assert.match(s, /const reserv = \(u\) => \(FORMAT === "orig" \? u : formatAdress\(u, "h264"\)\);/);
  assert.match(s, /k = videoKalla\(H, reserv\(c\.url\), opt\);/);
  for (const d of ['idle', 'kast']) {
    const h = readdirSync(media(`dealers/astrid2/roulette/${d}-h264/`)), v = readdirSync(media(`dealers/astrid2/roulette/${d}-vp9/`));
    assert.deepEqual(v, h, `${d}-vp9 has every clip of ${d}-h264`);
  }
});

test('the line is measured first, and the big downloads wait for it; a dropped clip is fetched again', () => {
  const g = js('grind.mjs'), s = js('spel.mjs');
  assert.match(g, /if \(linje === "ok"\) linjeOk\(\); else mat\(\);/);
  assert.match(g, /linje = "ok"; el\.dataset\.linje = linje; linjeOk\(\);/);
  assert.ok(s.indexOf('await grind.linjeKlar;') > 0 && s.indexOf('await grind.linjeKlar;') < s.indexOf('const FORMAT = await formatKlart;'));
  assert.match(s, /if \(e\.saknas \|\| n >= 7\) throw e; await new Promise\(\(ok\) => setTimeout\(ok, Math\.min\(8000, 1000 \* 2 \*\* n\)\)\);/);
});

test('"Connection problem" at the roulette too, and a round the server no longer has is ended instead of standing still', () => {
  const s = js('spel.mjs');
  assert.match(s, /import \{ createConnectionNotice \} from "\.\.\/\.\.\/connection-notice\.js";/);
  assert.match(s, /const konn = createConnectionNotice\(\{ active: \(\) => !grind\.uppe && !document\.hidden,/);
  assert.match(s, /vidLage: \(s\) => \{ konn\.ok\(\);/);
  assert.match(s, /konn\.late\(sen\);/);
  assert.match(s, /if \(R\.mal === null && !r && bordet\.lage\?\.nu > R\.stangerAt \+ 30_000\) \{/);
});

test('the idle clip catches up with its speed, never the seek spiral; her voice must be down to start and follows the clock', () => {
  const v = js('vila.mjs'), s = js('spel.mjs');
  assert.match(v, /if \(efter <= 1\.2 && LUGN\.has\(cur\.handling\)\) \{ const f = Math\.round\(Math\.min\(1\.25, 1 \+ efter \* 0\.5\) \* 100\) \/ 100;/);
  assert.match(v, /else if \(pnu - sokVid > 1500\) \{ sokVid = sokStart = pnu; cur\.video\.currentTime = Math\.min\(cur\.video\.duration - 0\.1, bor \+ sokKost\); \}/);
  assert.match(s, /const rostKlar = \(\) => rost\.readyState >= 3 && !rost\.error;/);
  assert.match(s, /if \(h\.ok && !rostKlar\(\)\) h = \{ \.\.\.h, ok: false, orsak: "rosten-ej-nere" \};/);
  assert.match(s, /rost\.playbackRate = glid > 0\.06 \? 0\.95 : glid < -0\.06 \? 1\.05 : 1;/);
});

test('a weak device: low quality by itself on slow frames, and the wheel photo at 2048 on a phone', () => {
  const s = js('spel.mjs'), h = js('hjul.mjs');
  assert.match(s, /if \(med > 28\) \{ auto\.gjord = true; satKvalitet\("lag"\);/);
  assert.match(h, /const foto = await ladda\(MOBIL \? F\.fil\.replace\(\/\\\.jpg\$\/, "_2048\.jpg"\) : F\.fil\)\.catch\(\(\) => ladda\(F\.fil\)\);/);
  assert.ok(existsSync(media('roulette/wheels/champagne_foto_skarp_2048.jpg')));
});

test('a stutter on a weak line shows "Connection problem": a frame over 0.25 s, or her clip seeking or waiting over 0.3 s', () => {
  const s = js('spel.mjs'), n = readFileSync(new URL('../public/connection-notice.js', import.meta.url), 'utf8');
  assert.match(n, /stutter\(\) \{ lateUntil = now\(\) \+ LATE_HOLD_MS; \},/);
  assert.match(s, /const svagLinje = \(\) => \(lips\?\.niva\?\.\(\) \?\? 0\) >= 1 \|\| \(START_KBPS != null && START_KBPS < 3000\) \|\| konn\.visible;/);
  assert.match(s, /if \(\(dt > 250 && dt <= 1500\) \|\| \(hackVid && nu - hackVid > 300\)\) \{ if \(svagLinje\(\)\) konn\.stutter\(\); \}/);
});

// Emil 27 Nov: one page for both games' GPUs (they share the endpoint): /studio/varm; the roulette's old address leads there
test('/studio/varm shows the blackjack\'s workers per dealer and the roulette\'s warm worker; /studio/roulette/varm leads there', () => {
  const routes = readFileSync(new URL('../server/roulette-routes.mjs', import.meta.url), 'utf8');
  assert.match(routes, /if \(p === "\/studio\/varm"\) \{ sendFile\(req, res, path\.join\(publicDir, "studio", "varm\.html"\)\); return true; \}/);
  assert.match(routes, /if \(p === "\/studio\/roulette\/varm"\) \{ redirect\(res, "\/studio\/varm"\); return true; \}/);
  const page = readFileSync(new URL('../public/studio/varm.html', import.meta.url), 'utf8'), js = readFileSync(new URL('../public/studio/varm.js', import.meta.url), 'utf8');
  for (const id of ['bj', 'styr', 'bokningar', 'varm', 'arbetare', 'bytta']) assert.ok(page.includes(`id="${id}"`), id);
  assert.match(page, /<link rel="stylesheet" href="roulette\/varm\.css">/);
  assert.match(js, /import "\.\/roulette\/varm\.js";/);
  assert.match(js, /fetch\("\/api\/lipsync-status", \{ cache: "no-store" \}\)/);
});
