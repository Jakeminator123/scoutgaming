import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { encodingFor, compressedFile } from '../server/compress-static.mjs';
import { createClockSync } from '../public/clock-sync.js';

// Emil 12 Nov: "the game must flow on a worse computer and a worse line too". Step A: what the page sends for and how
// often, measured on staging (croupier-consult/tempo-prov/webbprov/prov-laddning.mjs, prova-flyt.mjs).
const pub = f => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const srv = f => fs.readFileSync(new URL(`../server/${f}`, import.meta.url), 'utf8');

test('the game\'s text files go compressed to a browser that takes it, and only those', () => {
  assert.equal(encodingFor('/x/app.js', 5000, 'gzip, deflate, br'), 'br');
  assert.equal(encodingFor('/x/app.js', 5000, 'gzip, deflate'), 'gzip');
  assert.equal(encodingFor('/x/app.js', 5000, 'br;q=0.5, gzip;q=1'), 'br');
  assert.equal(encodingFor('/x/app.js', 5000, 'gzip;q=0, identity'), null, 'q=0 is a no');
  assert.equal(encodingFor('/x/app.js', 5000, ''), null);
  assert.equal(encodingFor('/x/pos3.mp4', 500000, 'br, gzip'), null, 'a clip is compressed already');
  assert.equal(encodingFor('/x/room.png', 500000, 'br, gzip'), null);
  assert.equal(encodingFor('/x/tiny.js', 200, 'br, gzip'), null);
  for (const ext of ['css', 'html', 'json', 'svg', 'mjs']) assert.equal(encodingFor(`/x/a.${ext}`, 5000, 'gzip'), 'gzip');
});

test('a file is compressed once per version, and comes back as it was', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'packad-')), file = path.join(dir, 'a.js');
  const text = 'const table = "blackjack";\n'.repeat(400);
  fs.writeFileSync(file, text);
  const stat = fs.statSync(file);
  const br = compressedFile(file, stat, 'br'), gz = compressedFile(file, stat, 'gzip');
  assert.ok(br.length < text.length / 10 && gz.length < text.length / 10);
  assert.equal(brotliDecompressSync(br).toString(), text);
  assert.equal(gunzipSync(gz).toString(), text);
  assert.equal(compressedFile(file, stat, 'br'), br, 'the same bytes, not compressed again');
  // the file changed: its new bytes
  const next = 'const table = "roulette";\n'.repeat(300);
  fs.writeFileSync(file, next);
  assert.equal(gunzipSync(compressedFile(file, { mtimeMs: stat.mtimeMs + 1000, size: next.length }, 'gzip')).toString(), next);
  fs.rmSync(dir, { recursive: true });
});

test('the file handler sends the compressed bytes with their own ETag, never for a part of a file', () => {
  const server = srv('server.mjs');
  assert.match(server, /const encoding = req\.headers\.range \? null : encodingFor\(file, stat\.size/);
  assert.match(server, /"Content-Encoding": encoding, "Content-Length": packed\.length/);
  assert.match(server, /base\.ETag = `"\$\{stat\.mtimeMs\.toString\(36\)\}-\$\{stat\.size\.toString\(36\)\}-\$\{encoding\}"`/);
  assert.match(server, /base\.Vary = "Accept-Encoding"/);
});

test('the table\'s clock follows the answer with the shortest round trip, not the latest', () => {
  const clock = createClockSync();
  // the server is 5000 ms ahead. A quick answer (40 ms there and back, even) names it exactly
  assert.equal(clock.add(100_000 + 5000 + 20, 100_000, 100_040), 5000);
  // then slow answers, all the delay on the way back: the middle of each is off by 150-200 ms
  assert.equal(clock.add(101_000 + 5000 + 20, 101_000, 101_340), 5000, 'a slow answer does not move the clock');
  assert.equal(clock.add(102_000 + 5000 + 20, 102_000, 102_420), 5000);
  // before, the latest answer decided: 150 and 190 ms off
  assert.equal(102_000 + 5000 + 20 - (102_000 + 102_420) / 2, 4810);
  // a quicker answer still wins
  assert.equal(clock.add(103_000 + 5000 + 5, 103_000, 103_010), 5000);
  assert.equal(clock.offset, 5000);
});

test('a clock that was set, or samples grown old, do not hold the table\'s clock back', () => {
  const clock = createClockSync({ windowMs: 20000 });
  clock.add(100_000 + 5000 + 10, 100_000, 100_020);
  // this device's clock is set back two seconds: the server is now 7000 ahead; the old best sample cannot be true any more
  assert.equal(clock.add(101_000 + 7000 + 100, 101_000, 101_200), 7000);
  // the best sample is 20 s old: a slower one takes over (the device's clock drifts)
  const c2 = createClockSync({ windowMs: 20000 });
  c2.add(100_000 + 5000 + 10, 100_000, 100_020);
  assert.equal(c2.add(121_000 + 5003 + 30, 121_000, 121_060), 5003);
  // after reset() (the tab comes back from the background) the next answer decides alone
  c2.reset();
  assert.equal(c2.add(200_000 + 5100 + 50, 200_000, 200_100), 5100);
  assert.equal(c2.add(NaN, 1, 2), 5100, 'an answer without a time changes nothing');
});

test('the page asks for the state by the one it has, and keeps it when the server says it is the same', () => {
  const shared = pub('shared-table.js');
  assert.match(shared, /offset=clock\.add\(next\.serverNow,sentAt\);state=next;if\(next\.sig\)stateSig=next\.sig;/);
  assert.match(shared, /op:'state',\.\.\.\(state&&stateSig\?\{since:stateSig\}:\{\}\)/);
  assert.match(shared, /if\(b\.same&&state\)\{if\(b\.serverNow>=state\.serverNow\)\{offset=clock\.add\(b\.serverNow,sentAt\);state\.serverNow=b\.serverNow;\}if\(lost\)render\(\);\}else accept\(b,sentAt\);/);
  assert.match(shared, /clock\.reset\(\);fetchState\(\)/);
  assert.doesNotMatch(shared, /offset=next\.serverNow-\(sentAt\+Date\.now\(\)\)\/2/);
});

test('the server answers a state question that names the state it would send with its time alone', () => {
  const service = srv('table-service.mjs');
  assert.match(service, /const sig = createHash\('sha1'\)\.update\(JSON\.stringify\(\{ \.\.\.snapshot, serverNow: 0 \}\)\)\.digest\('base64url'\)\.slice\(0, 16\);/);
  assert.match(service, /if \(\(input\.op \?\? 'state'\) === 'state' && input\.since === sig\) \{/);
  assert.match(service, /JSON\.stringify\(\{ same: true, sig, serverNow: snapshot\.serverNow \}\)/);
  assert.match(service, /snapshot\.sig = sig;/);
});

test('a take that is late does not hold the game: the card waits for the take within its slot, lies by the clock once the slot is over (SV2-878 C), and the take is given up when its step is over', () => {
  const shared = pub('shared-table.js'), app = pub('app.js');
  // until the take's first frame is on screen the card waits for it; once the step's slot is over (the take never came, or
  // was given up) the table's clock places it (both for a card and for his turn of the hole card)
  assert.match(shared, /const elapsedOf=s=>dealStarted&&currentDeal\?\.shoeDraw===s\.shoeDraw&&currentDeal\?\.kind===s\.kind\?sourceFrame:\(!s\.clip\|\|now>=s\.endAt\)\?sinceStart\(s\):-Infinity;/);
  assert.equal(shared.split('const elapsed=elapsedOf(s);').length, 3);
  assert.match(shared, /onStart:\(\)=>\{if\(stepKey!==key\)return;dealStarted=true;/);
  assert.match(shared, /dealStarted=false;\r?\n\s*currentDeal=step\.kind==='deal'/);
  assert.match(shared, /kind:'shared-game',slot:\(step\.endAt-step\.startAt\)\/1000,/);
  assert.match(app, /if \(item\.timelineTime\(\) >= item\.slot\) \{ clearInterval\(lateTimer\); finish\(true\); \}/);
  assert.match(app, /clearTimeout\(loadTimeout\); clearInterval\(lateTimer\);/);
});

test('she is never left on one picture for a clip still being fetched: a calm take already down plays, a remark is left unsaid', () => {
  const app = pub('app.js');
  assert.match(app, /const down = cached\.length \? cached : restingPool\(manifest\.idle\)\.filter\(c => !c\.fas && \(c\.from \?\? 'vila'\) === pose && \(c\.to \?\? 'vila'\) === pose && videoBuffer\.has\(c\.url\)\);/);
  assert.match(app, /if \(item\.kind === 'remark' && !videoBuffer\.has\(item\.url\)\) \{/);
  assert.match(app, /if \(c && item !== prepared && !videoBuffer\.has\(item\.url\)\) \{/);
});

test('exactly one video element is the one on screen', () => {
  const app = pub('app.js');
  assert.match(app, /function showOnly\(v\) \{\r?\n  v\.classList\.add\("on"\);\r?\n  for \(const o of VIDEOS\) if \(o !== v && o\.classList\.contains\("on"\)\) \{ o\.classList\.remove\("on"\); o\.pause\(\); \}/);
  assert.equal(app.split('showOnly(v);').length, 3, 'when the clip is shown, and again when it plays');
  assert.doesNotMatch(app, /cur\.classList\.remove\("on"\);\s*cur\.pause\(\)/);
  assert.match(app, /const free = VIDEOS\.filter\(v => v !== cur && v !== loadingVideo && !v\.classList\.contains\("on"\)\);/);
});

// Emil 13 Nov: "she never said 21: her mouth moved a little, no sound came"; the rule: her voice always together with its
// lip-sync clip, never one without the other; on a line too poor for that, the text alone.
test('every recorded line has its sound as a small audio-only file, and a line\'s voice is that file', () => {
  const root = new URL('../public/media/dealers/', import.meta.url);
  for (const dealer of ['astrid2', 'paow']) for (const lang of fs.readdirSync(new URL(`${dealer}/repliker/`, root)).filter(l => /^[a-z]{2}$/.test(l))) {   // Klippstudio keeps thumbs/, _work/ and klippstudio.json beside the languages (Kevin 22 Nov)
    const clips = fs.readdirSync(new URL(`${dealer}/repliker/${lang}/`, root)).filter(f => f.endsWith('.mp4'));
    if (!clips.length) continue;   // a language no longer in the game: the server keeps its empty folder
    for (const c of clips) {
      const m4a = new URL(`${dealer}/repliker-ljud/${lang}/${c.replace('.mp4', '.m4a')}`, root);
      assert.ok(fs.existsSync(m4a), `${dealer}/repliker-ljud/${lang}/${c.replace('.mp4', '.m4a')} is missing: run tools/line-audio.sh`);
      assert.ok(fs.statSync(m4a).size < 120_000, `${m4a.pathname} is ${fs.statSync(m4a).size} bytes`);
    }
  }
  const app = pub('app.js');
  assert.ok(app.includes("'/repliker-ljud/$1/$2.m4a'") && app.includes('const lineVoiceUrl = u =>'), 'the line voice is the audio-only file');
  assert.match(app, /: lineVoiceUrl\(dealerLineUrl\(t\.clip\?\.url, lang\)\);/);
  assert.match(app, /await Promise\.all\(\[prepareAll\(clips,onProgress\),warmVoices\(language\)\]\);tableMediaReady=true;/, 'Emil 26 Nov: every line voice is down before the table opens');
  assert.match(srv('server.mjs'), /"\.m4a": "audio\/mp4"/);
});

test('a talk starts only with both her voice and her mouth here; a table line waits a moment for them, else the words alone', () => {
  const shared = pub('shared-table.js'), app = pub('app.js');
  assert.match(shared, /const sound=!mouthFirst\|\|voiceReady\(t\);/);
  assert.match(shared, /lips\?\.talk\(t,now<t\.startAt-40\?sound&&mouthAt\(t\.startAt\):false\);/, 'before her first word her mouth shows only when the word is sure to follow');
  assert.match(shared, /const ok=sound&&mouthAt\(Math\.max\(now,t\.startAt\)\);\r?\n\s*if\(!ok&&t\.kind==='line'&&now<t\.startAt\+MOUTH_GRACE\)continue;/);
  assert.match(shared, /lips\?\.talk\(t,speak\(t,Math\.max\(0,now-t\.startAt\),t\.endAt-now,\{tyst:!ok\}\)!==false&&ok\);/);
  assert.match(shared, /const both=!mouthFirst\|\|\(lips\?\.hinner\(t\.id,t\.startAt,12\)===true&&voiceReady\(t\)\);/);
  assert.doesNotMatch(shared, /const said=/, 'never her voice without her mouth, for a table line either');
  assert.match(app, /voiceReady:t=>\{[^\n]*return a\.readyState>=3&&!a\.error;\},/);
});

test('the table plays for someone watching: no seat is needed to see the takes, the cards and the lines', () => {
  const shared = pub('shared-table.js');
  // Kevin 23 Nov ("she needs to keep going even if im off screen ... like it loses connection"): a hidden page keeps following
  // the table (its state, its clock, her lines); only the takes wait until it is shown, unless it is still being painted
  assert.match(shared, /if\(document\.hidden&&!painting\(\)\)\{updateClock\(\);if\(state\)syncTalk\(time\(\)\);return;\}\n\s*updateClock\(\);if\(!state\)return;/);
  assert.match(shared, /const painting=\(\)=>performance\.now\(\)-paintedAt<600;/);
  assert.match(shared, /\n\s*if\(polling\|\|sending\)return;polling=true;/, 'the state is asked for while the page is hidden too');
  assert.doesNotMatch(shared, /if\(document\.hidden\|\|polling\|\|sending\)return/);
  assert.match(shared, /document\.addEventListener\('visibilitychange',\(\)=>\{if\(!document\.hidden\)\{stepKey=null;clock\.reset\(\);fetchState\(\);syncPlayback\(\);\}\}\);/, 'shown again: the takes start in step with the clock');
  assert.doesNotMatch(shared, /if\(!state\|\|!entered\)return;/);
  assert.match(shared, /if\(!entered&&!mediaPromise\)void ensureMedia\(\);/);
  assert.match(pub('scout-ui.css'), /\.gate\[data-step=boxes\] \{ background:none; backdrop-filter:none; pointer-events:none; \}/);
});
