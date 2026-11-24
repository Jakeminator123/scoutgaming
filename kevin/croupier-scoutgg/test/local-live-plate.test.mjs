import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Kevin 23 Nov: the new Skorpion is filmed from higher up at a table of his own. A locally built dealer may carry his own
// table picture (plate.png in the build folder): the page shows it behind him instead of a room and cuts nothing of him at a
// room's rail; and his build may have takes that end or start at rest on film (as Paow's hole card and turn).

function build(dir, { plate, meta }) {
  mkdirSync(join(dir, 'live-1'), { recursive: true });
  writeFileSync(join(dir, 'current.json'), JSON.stringify({ dir: 'live-1', v: 7, chosen: ['in', 'pos1'] }));
  writeFileSync(join(dir, 'live-1', 'meta.json'), JSON.stringify(meta));
  writeFileSync(join(dir, 'live-1', 'andas.mp4'), '');
  if (plate) { writeFileSync(join(dir, 'live-1', 'plate.png'), ''); writeFileSync(join(dir, 'live-1', 'plate-wide.jpg'), ''); }
}

test('the server reads a build\'s own table picture and its rest takes', async () => {
  const pub = mkdtempSync(join(tmpdir(), 'live-plate-'));
  try {
    build(join(pub, 'media', 'dealers', 'own'), { plate: true, meta: { in: 39, land: { 1: 24, '1v': 26 }, restStart: ['flip'], restEnd: ['hole', 'flip'] } });
    build(join(pub, 'media', 'dealers', 'old'), { plate: false, meta: { land: { 1: 23 } } });
    const { liveDealers } = await import('../server/local-dealers.mjs');
    const live = liveDealers(['own', 'old', 'gone'], pub);
    assert.equal(live.own.plate, true); assert.equal(live.own.wide, true); assert.deepEqual(live.own.restEnd, ['hole', 'flip']); assert.deepEqual(live.own.restStart, ['flip']); assert.equal(live.own.in, 39);
    assert.deepEqual(live.own.idles, ['andas']); assert.equal(live.own.land['1v'], 26);
    // a build made before this (Skorpion Betsson, Betsson-dam): no picture, nothing at rest, in = 39 as the page assumed
    assert.equal(live.old.plate, false); assert.equal(live.old.wide, false); assert.deepEqual(live.old.restEnd, []); assert.deepEqual(live.old.restStart, []); assert.equal(live.old.in, 39);
    assert.equal(live.gone, undefined);
  } finally { rmSync(pub, { recursive: true, force: true }); }
});

test('the page gives a dealer with his own table picture that table, uncut, and the old local dealers their room as before', async () => {
  const before = { d: globalThis.LOCAL_DEALERS, l: globalThis.LOCAL_LIVE };
  globalThis.LOCAL_DEALERS = ['skorpionlive', 'skorpionbetsson'];
  globalThis.LOCAL_LIVE = {
    skorpionlive: { dir: 'live-9', v: 42, land: { 1: 24, '1v': 26, hole: 22, flip: 25 }, tracks: null, plate: true, wide: true, in: 39, restStart: ['flip'], restEnd: ['hole', 'flip'], idles: ['andas', 'fingrar'] },
    skorpionbetsson: { dir: 'live-8', v: 41, land: { 1: 23 }, tracks: null, plate: false, in: 39, restStart: [], restEnd: [], idles: ['andas'] },
  };
  try {
    const { DEALERS, clipTiers } = await import('../public/dealers.js?own-table');
    const s = DEALERS.skorpionlive, o = DEALERS.skorpionbetsson;
    assert.equal(s.plate, '/media/dealers/skorpionlive/live-9/plate.png?v=42'); assert.equal(s.still, s.plate); assert.equal(s.plateWide, '/media/dealers/skorpionlive/live-9/plate-wide.jpg?v=42');
    assert.equal(s.keyed.bodyCut, undefined, 'nothing of him is cut at a room\'s rail'); assert.equal(s.keyed.still, '/media/dealers/skorpionlive/live-9/vila.png');
    assert.deepEqual(s.ready.restEnd, ['hole', 'flip']); assert.deepEqual(s.ready.restStart, ['flip']); assert.equal(s.ready.land['1v'], 26); assert.equal(s.preloadHits, true);
    assert.deepEqual(s.idles.map(i => i.id).sort(), ['andas', 'fingrar']);
    // on a timed table his seat take starts joined or from rest and ends joined or as the hit take; his turn of the hole card is one file
    const t = clipTiers('/media/dealers/skorpionlive/live-9/pos1.mp4', true, s);
    assert.deepEqual(t.first.map(u => u.split('/').pop()), ['pos1.mp4', 'pos1-i.mp4']); assert.deepEqual(t.next.map(u => u.split('/').pop()), ['pos1-v.mp4', 'pos1-iv.mp4']);
    assert.deepEqual(clipTiers('/media/dealers/skorpionlive/live-9/flip.mp4', true, s).next.map(u => u.split('/').pop()), ['flip.mp4']);
    assert.equal(o.plate, undefined); assert.equal(o.plateWide, undefined); assert.equal(o.keyed.bodyCut, 714); assert.match(o.still, /rooms-v2\/darkhall\.png/); assert.equal(o.ready.restEnd, undefined); assert.equal(o.preloadHits, undefined);
  } finally { globalThis.LOCAL_DEALERS = before.d; globalThis.LOCAL_LIVE = before.l; }
});

// Kevin 24 Nov 09:30 ("she dosent talk i hear"): a live dealer's own table calls (script/live_calls.py) count only where the
// call and its sound are both there; the page then plays them as Paow's (lines, linesDir, linesV).
test('a live dealer with his own recorded calls gets them at the table, one without them stays silent as before', async () => {
  const pub = mkdtempSync(join(tmpdir(), 'live-calls-'));
  try {
    const own = join(pub, 'media', 'dealers', 'own'), half = join(pub, 'media', 'dealers', 'half');
    build(own, { plate: false, meta: { land: { 1: 23 } } }); build(half, { plate: false, meta: { land: { 1: 23 } } });
    for (const [d, sound] of [[own, true], [half, false]]) {
      mkdirSync(join(d, 'repliker', 'en'), { recursive: true }); writeFileSync(join(d, 'repliker', 'en', 'bust_1.mp4'), '');
      mkdirSync(join(d, 'repliker', '_work', 'en'), { recursive: true });   // the voice takes' work folder is not a language
      if (sound) { mkdirSync(join(d, 'repliker-ljud', 'en'), { recursive: true }); writeFileSync(join(d, 'repliker-ljud', 'en', 'bust_1.m4a'), ''); }
    }
    const { liveDealers } = await import('../server/local-dealers.mjs');
    const live = liveDealers(['own', 'half'], pub);
    assert.deepEqual(live.own.lines, ['en']); assert.ok(Number.isInteger(live.own.linesV) && live.own.linesV > 1_700_000_000);
    assert.equal(live.half.lines, undefined, 'a call without its sound is not offered'); assert.equal(live.half.linesV, undefined);
  } finally { rmSync(pub, { recursive: true, force: true }); }
  const before = { d: globalThis.LOCAL_DEALERS, l: globalThis.LOCAL_LIVE };
  globalThis.LOCAL_DEALERS = ['betssondam', 'skorpionbetsson'];
  globalThis.LOCAL_LIVE = {
    betssondam: { dir: 'live-5', v: 3, land: { 1: 23 }, tracks: null, plate: false, in: 39, restStart: [], restEnd: [], idles: ['andas'], lines: ['en'], linesV: 1795509322 },
    skorpionbetsson: { dir: 'live-8', v: 41, land: { 1: 23 }, tracks: null, plate: false, in: 39, restStart: [], restEnd: [], idles: ['andas'] },
  };
  try {
    const { DEALERS } = await import('../public/dealers.js?live-calls');
    const b = DEALERS.betssondam, o = DEALERS.skorpionbetsson;
    assert.deepEqual(b.lines, ['en']); assert.equal(b.linesDir, '/media/dealers/betssondam/repliker/'); assert.equal(b.linesV, '?v=1795509322');
    assert.equal(o.lines, undefined); assert.equal(o.linesDir, undefined);
    // Kevin 24 Nov ("her arms are not fixed"): her own jersey colour for the cut at the rail, nobody else's changes
    assert.deepEqual(b.keyed.jersey, [2.3, 2.6, .14, .18]); assert.equal(o.keyed.jersey, undefined);
    // Kevin 24 Nov ("the mouth is jumping again"): their talk runs over calm takes only, as Paow's
    assert.equal(b.calmTalk, true); assert.equal(o.calmTalk, true);
  } finally { globalThis.LOCAL_DEALERS = before.d; globalThis.LOCAL_LIVE = before.l; }
});
