// The mouth-miss log (Kevin 27 Nov 2026: "error logging so i we catch the mouth missed"): what the server keeps of a
// page's report and of its own lines, what it refuses, and that the page's draw loop, the page and the lip-sync service
// are wired to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createLipMiss, SEEN_GAP_MS, DRIFT_PX, LATE_MS } from '../server/lip-miss.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const read = f => readFileSync(path.join(here, '..', f), 'utf8');
const report = (o = {}) => ({ s: 'ks-paow', d: 'paow', lay: 'desk', miss: 12, frames: 240, hits: 228, gapMs: 300, far: 0, farMax: 0, driftPx: 0, first: ['pos3:41 [no patch yet]'], vis: true, fmt: 'av1', mob: false, w: 1440, h: 900, ua: 'chrome/mac', net: { type: '4g', downlink: 8.5, rtt: 60 }, ...o });
const ran = (o = {}) => ({ dealer: 'skorpionlive', room: 'ks-skorpionlive', what: 'goodluck', ver: 1, fran: 0, worker: 'box', queue: 12, first: 310, total: 1900, spare: 240, steg: null, error: null, pieces: 9, superseded: false, ...o });

test('a missed mouth is kept: one line in the file, one WARNING in the error log, the sums', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lipmiss-')), file = path.join(dir, 'lip-miss.jsonl'), logged = [];
  const log = createLipMiss({ file, errlog: { log: (err, ctx) => logged.push({ err, ctx }) }, now: () => 1795800000000 });
  const e = log.take(report());
  assert.equal(e.kind, 'missed'); assert.equal(e.source, 'page'); assert.equal(e.missed, 12); assert.equal(e.seen, true, `${SEEN_GAP_MS} ms or more is seen`);
  assert.deepEqual(e.net, { type: '4g', downlinkMbit: 8.5, rttMs: 60 });
  assert.equal(logged.length, 1); assert.equal(logged[0].ctx.fn, 'lip:miss'); assert.equal(logged[0].err.expected, true, 'a browser report never sets off the alarms');
  assert.match(logged[0].err.message, /mouth missed on 12 of 240 drawn frames, 300 ms at the longest \(paow, pos3:41/);
  await new Promise(r => setTimeout(r, 50));
  const lines = readFileSync(file, 'utf8').trim().split('\n'); assert.equal(lines.length, 1); assert.equal(JSON.parse(lines[0]).table, 'ks-paow');
  const s = log.state(); assert.equal(s.reports, 1); assert.equal(s.missedFrames, 12); assert.equal(s.seen, 1); assert.equal(s.worstGapMs, 300); assert.equal(s.byDealer.paow.reports, 1); assert.equal(s.last.length, 1);
  rmSync(dir, { recursive: true, force: true });
});

test('a flicker is kept but not called seen; a borrowed mouth and a mouth off its box have their own kinds', () => {
  const log = createLipMiss();
  assert.equal(log.take(report({ miss: 2, gapMs: 60 })).seen, false);
  assert.equal(log.take(report({ miss: 0, gapMs: 0, far: 5, farMax: 4 })).kind, 'borrowed');
  assert.equal(log.take(report({ miss: 0, gapMs: 0, driftPx: DRIFT_PX + 5 })).kind, 'drift');
});

test('the server\'s own say on a line: no mouth at all and a late mouth are kept, a line in time, replaced or stopped is not', () => {
  const logged = [], log = createLipMiss({ errlog: { log: (err, ctx) => logged.push({ err, ctx }) } });
  assert.equal(log.line(ran()), null, 'its mouth came in time');
  assert.equal(log.line(ran({ spare: -LATE_MS })), null, 'at the limit is not late');
  const late = log.line(ran({ spare: -400, first: 2100 })); assert.equal(late.kind, 'late'); assert.equal(late.source, 'server'); assert.equal(late.lateMs, 400); assert.equal(late.seen, true);
  assert.match(logged.at(-1).err.message, /the mouth of line "goodluck" came 400 ms late \(skorpionlive, worker box/);
  assert.equal(log.line(ran({ spare: -150 })).seen, false, 'a little late is kept, not called seen');
  for (const [o, why] of [[{ error: 'timeout', first: null, pieces: 0 }, /timeout/], [{ error: 'worker gone', first: 300, pieces: 2 }, /worker gone/], [{ error: 'no worker', first: null, pieces: 0, worker: null }, /no worker/], [{ first: null, pieces: 0 }, /the worker sent no patch/]]) {
    const e = log.line(ran(o)); assert.equal(e.kind, 'no-mouth'); assert.equal(e.seen, true); assert.match(logged.at(-1).err.message, why);
  }
  assert.equal(log.line(ran({ error: 'timeout', superseded: true })), null, 'a version a newer one replaced was not what the players saw');
  assert.equal(log.line(ran({ error: 'avbruten' })), null, 'stopped on purpose');
  assert.equal(log.line(ran({ room: '__forvarm', spare: -650, first: 650 })), null, 'a mouth made ahead for later is on no one\'s screen');
  for (const junk of [null, 'x', 3, { error: 'timeout' }]) assert.equal(log.line(junk), null);
  const s = log.state(); assert.equal(s.linesWithoutMouth, 4); assert.equal(s.linesLate, 2); assert.equal(s.byDealer.skorpionlive.linesWithoutMouth, 4); assert.equal(s.byDealer.skorpionlive.linesLate, 2);
  assert.ok(logged.every(l => l.err.expected === true && l.ctx.fn === 'lip:miss' && l.err.code === 'LIP_MISS'));
});

test('nothing wrong, nonsense and floods are not kept', () => {
  const log = createLipMiss({ perMinute: 5, perSessionMinute: 3, now: () => 1795800000000 });
  assert.equal(log.take(report({ miss: 0, gapMs: 0, driftPx: DRIFT_PX - 1 })), null, 'a clean stretch is not a report');
  for (const junk of [null, 'x', 7, [], { miss: 5 }]) assert.equal(log.take(junk), null);
  assert.equal(log.take(report({ miss: 'NaN', far: -4, driftPx: 'x' })), null);
  for (let i = 0; i < 3; i++) assert.ok(log.take(report()));
  assert.equal(log.take(report()), null, 'the fourth of one table in a minute');
  assert.ok(log.take(report({ s: 'other' }))); assert.ok(log.take(report({ s: 'third' })));
  assert.equal(log.take(report({ s: 'fourth' })), null, 'the sixth in all in a minute');
  assert.equal(log.state().dropped, 2);
});

test('what a page sends is clipped: no long strings, no control characters, six examples at most', () => {
  const e = createLipMiss().take(report({ s: 'x'.repeat(500), first: Array.from({ length: 30 }, (_, i) => `pos1:${i}\n[${'y'.repeat(300)}]`), ua: 'chrome/mac' + 'z'.repeat(99) }));
  assert.equal(e.table.length, 64); assert.equal(e.first.length, 6); assert.ok(e.first.every(x => x.length <= 90 && !/[\n\r]/.test(x))); assert.ok(e.browser.length <= 24);
});

test('the draw loop reports every frame of a spoken line, the page loads the counter, the server and the lip-sync service are wired', () => {
  const layer = read('public/dealer-layer.js'), page = read('public/index.html'), server = read('server/server.mjs'), counter = read('public/lip-miss.js'), rorlig = read('server/rorlig-lipsync.mjs');
  assert.match(layer, /if \(v && globalThis\.__lipMiss && lips\?\.active\(\)\) globalThis\.__lipMiss\(!lip && !\(lips\.silentNow\?\.\(\) \|\| lips\.pastEnd\?\.\(\)\), lip, name, raw, lips, rest\);/);
  assert.match(page, /<script src="\/lip-miss\.js"><\/script>/);
  assert.match(server, /route === "lipmiss"/); assert.match(server, /createLipMiss\(\{ file: path\.join\(path\.dirname\(tableDb\), "lip-miss\.jsonl"\), errlog \}\)/);
  assert.match(server, /onLine: r => lipMiss\.line\(r\),/);
  assert.match(rorlig, /onPiece = \(\) => \{\}, onLine = null,/);
  assert.match(rorlig, /return resolve\('retry'\);\n        \}\n[^\n]*\n[^\n]*\n        try \{ this\.onLine\?\.\(\{ dealer, room, pieces: rec\.pieces\.length, superseded: rec !== this\.talks\.get\(talk\.id\), \.\.\.tm \}\); \} catch \{\}\n        resolve\(\); \};/, 'every line that ran on a worker, once it is over (a retried one only at its end)');
  assert.match(rorlig, /rec\.error = 'no worker'; rec\.done = true; try \{ this\.onLine\?\.\(/, 'and a line no worker could take');
  assert.match(counter, /sendBeacon\?\.\('\/api\/lipmiss', body\)/);
  assert.doesNotMatch(counter, /guest|player|email/i, 'nothing personal is sent');
});
