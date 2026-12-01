import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// SV2-878 A (Kevin 18 Nov, Betsson): at a table's tempo a dealing take gets slack after it, so a take that comes up a
// little late ends before the next card starts instead of being cut mid-motion. The take itself still plays at the tempo.
const { readyTimeline, takeSlack, TAKE_SLACK_S } = await import('../server/shared-table.mjs');
const meta = id => JSON.parse(fs.readFileSync(new URL(`../public/media/dealers/${id}/v2/meta.json`, import.meta.url), 'utf8'));
const step = (take, at) => ({ kind: take === 'flip' ? 'reveal' : 'deal', track: take, seat: take, startAt: at, endAt: at + 1500, clip: { url: `/media/deal/${take}.mp4` } });
const lay = (id, tempo) => { const steps = ['4', 'dealer', '4', 'hole'].map((t, i) => step(t, 1000 + i * 1500)); readyTimeline(steps, meta(id), tempo); return steps; };

test('slack: none at Astrid\'s own pace, 160 ms at a quicker table, 240 ms at Fast', () => {
  assert.equal(takeSlack(1), 0);
  assert.equal(takeSlack(1.5), TAKE_SLACK_S.quick);
  assert.equal(takeSlack(2), TAKE_SLACK_S.fast);
  assert.equal(takeSlack(2.5), TAKE_SLACK_S.fast);
});

test('a dealer with his own slack in meta.json (Paow) gets it in place of the default', () => {
  const paow = meta('paow');
  assert.deepEqual(paow.slack, { quick: 0.42, fast: 0.32 }, 'Paow\'s takes come up later: more slack (18 Nov; 0.36 left 1 of 12 desk takes cut, 0.42 from window 6)');
  assert.equal(takeSlack(1.5, paow), 0.42); assert.equal(takeSlack(2, paow), 0.32); assert.equal(takeSlack(1, paow), 0);
  assert.equal(takeSlack(1.5, meta('astrid2')), TAKE_SLACK_S.quick, 'Astrid keeps the default');
  for (const s of lay('paow', 1.5)) assert.equal(s.slack, 0.42);
});

test('a dealing take\'s slot is its frames at the tempo plus the slack; the take\'s own length and rate are unchanged', () => {
  for (const id of ['paow', 'astrid2']) {
    const fast = lay(id, 2), own = lay(id, 1);
    fast.forEach((s, i) => {
      assert.ok(s.frames > 0, `${id} ${s.track} has frames`);
      assert.equal(s.slack, meta(id).slack?.fast ?? TAKE_SLACK_S.fast);
      assert.equal(s.rate, 2);
      assert.equal(s.clip.dur, s.frames / 24, 'the take keeps its own length');
      assert.ok(Math.abs((s.endAt - s.startAt) - (s.frames / 24 / 2 * 1000 + s.slack * 1000)) < 1e-6, `${id} ${s.track}: slot = frames/(24*2) + slack`);
      assert.equal(own[i].slack, undefined, 'no slack at tempo 1');
      assert.ok(Math.abs((own[i].endAt - own[i].startAt) - own[i].frames / 24 * 1000) < 1e-6);
    });
    // the next take starts after the slack (plus the 80 ms breath between takes that are not joined)
    for (let i = 1; i < fast.length; i++) assert.ok(fast[i].startAt >= fast[i - 1].endAt, 'takes never overlap');
  }
});

test('SV2-878 A corrected (19 Nov, the dealer ahead of the cards on the demo): the slot clock is the step\'s wall clock, taken before the fit block rebinds timelineTime to media time', () => {
  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const start = app.indexOf('const wallClock = item.timelineTime;');
  const fit = app.indexOf('if (wall) item.timelineTime = () => wall() * rate;');
  const bind = app.indexOf('item.wallTime=wallClock??item.timelineTime;');
  assert.ok(start > -1 && fit > -1 && bind > -1, 'the three lines exist');
  assert.ok(start < fit && fit < bind, 'wall clock captured before the fit block, wallTime bound from it after');
  assert.match(app, /const over=item\.fit&&item\.slot&&item\.wallTime\?item\.wallTime\(\)>=item\.slot:target>=item\.dur;/, 'a fitted take is cut by WALL time against the slot, never by media time');
});

test('the deal take keeps its table timing: startOffset and timelineTime are code, not inside the SV2-878 A comment (5556, 1 Dec)', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../public/shared-table.js', import.meta.url), 'utf8');
  const at = src.indexOf('without its slack'), call = src.slice(src.lastIndexOf('playNow(', at), src.indexOf('});', at));
  const live = (key) => call.split('\n').some((l) => { const p = l.indexOf(key), c = l.indexOf('//'); return p >= 0 && (c < 0 || p < c); });
  for (const key of ['startOffset:', 'timelineTime:', 'onStart:', 'onFrame:']) assert.ok(live(key), `${key} is live in the playNow call`);
});
