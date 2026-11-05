import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEventSchedule, chairSpinAngle, chairSwayDegrees, clockAngle, eventAt, interactiveState, projectorPhase, withManualEvent } from '../scene/clock.mjs';
import { EVENT_IDS, LOUNGE_EVENTS, nextAmbientEvent } from '../scene/events.mjs';
import { envelope } from '../scene/motion.mjs';
import { buildTimeline, clipAt } from '../scene/timeline.mjs';

test('händelsekatalogen har Palmas 25 stabila id', () => {
  assert.equal(LOUNGE_EVENTS.length, 25);
  assert.equal(new Set(EVENT_IDS).size, 25);
  assert.ok(Object.isFrozen(LOUNGE_EVENTS[0]));
});

test('påsen: varje vald händelse en gång per varv och annan familj när det går', () => {
  let bag = [], last = '', seen = [];
  const ids = ['guest-arrives', 'guest-leaves', 'lamp-rests', 'moonlight'];
  for (let i = 0; i < 4; i++) { const next = nextAmbientEvent(ids, bag, last, () => .3); bag = next.remaining; last = next.id; seen.push(next.id); }
  assert.deepEqual([...seen].sort(), [...ids].sort());
  for (let i = 1; i < seen.length; i++) assert.notEqual(seen[i], seen[i - 1]);
});

test('samma frö ger samma schema; tempot styr pauserna', () => {
  const a = buildEventSchedule({ ids: EVENT_IDS, pace: 'normal', seed: 7, durationMs: 600000 });
  const b = buildEventSchedule({ ids: EVENT_IDS, pace: 'normal', seed: 7, durationMs: 600000 });
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, buildEventSchedule({ ids: EVENT_IDS, pace: 'normal', seed: 8, durationMs: 600000 }));
  assert.equal(a[0].startMs, 1000);
  for (let i = 1; i < a.length; i++) {
    const gap = a[i].startMs - (a[i - 1].startMs + a[i - 1].durationMs);
    assert.ok(gap >= 20000 && gap <= 45000, `paus ${gap}`);
  }
  const demo = buildEventSchedule({ ids: ['lamp-rests'], pace: 'demo', seed: 1, durationMs: 30000 });
  assert.equal(demo[1].startMs - demo[0].startMs, 7000 + 2000);
  assert.deepEqual(buildEventSchedule({ ids: [], durationMs: 1000 }), []);
});

test('händelsen vid en tid och dess envelope härleds bara ur tiden', () => {
  const schedule = buildEventSchedule({ ids: ['lamp-rests'], pace: 'demo', seed: 1, durationMs: 20000 });
  assert.equal(eventAt(schedule, 999), null);
  assert.deepEqual(eventAt(schedule, 1000 + 3500), { id: 'lamp-rests', kind: 'lamp', seed: 1, progress: .5 });
  assert.equal(eventAt(schedule, 8000), null);
  assert.equal(envelope(0), 0); assert.equal(envelope(1), 0); assert.equal(envelope(.5), 1);
  const manual = withManualEvent(schedule, 'moonlight', 2000, 99);
  assert.equal(eventAt(manual, 3000).id, 'moonlight');
  assert.equal(manual.filter(item => item.id === 'lamp-rests' && item.startMs === 1000).length, 0, 'den manuella avbryter pågående');
});

test('svaj, snurr, projektor och klocka är rena funktioner av tiden', () => {
  assert.equal(chairSwayDegrees([], 500), 0);
  assert.ok(Math.abs(chairSwayDegrees([1000], 1000 + .28 * 3600) - -.7) < 1e-9);
  assert.ok(Math.abs(chairSwayDegrees([1000], 1000 + .65 * 3600) - .45) < 1e-9);
  assert.equal(chairSwayDegrees([1000], 1000 + 3600), 0);
  assert.equal(chairSpinAngle([], 0), .6);
  assert.ok(Math.abs(chairSpinAngle([0], 3599.999) - (.6 + Math.PI * 2)) < 1e-6);
  assert.equal(projectorPhase(6000), .5); assert.equal(projectorPhase(12000), 0);
  const clock = buildEventSchedule({ ids: ['clock-hand'], pace: 'demo', seed: 1, durationMs: 20000 });
  assert.equal(clockAngle(clock, 0), 0);
  assert.ok(Math.abs(clockAngle(clock, 1000 + 4500) - 6) < 1e-9);
  assert.deepEqual(interactiveState({ neon: 4, chairSwings: [1, 'x'] }), { lampOn: true, musicOn: false, projectorOn: false, curtainsOpen: false, neon: 1, chairSwings: [1] });
});

test('scenens tidslinje är agent C:s lib/clipmap/timeline.mjs och ger klipp och bildruta vid en tid', async () => {
  const clipmap = await import('../lib/clipmap/timeline.mjs');
  assert.equal(buildTimeline, clipmap.buildTimeline);
  assert.equal(clipAt, clipmap.clipAt);
  const dealer = { plane: { fps: 24 }, clips: [
    { slot: 'idle.ready/', path: 'd/idle1.mp4', sha256: 'a'.repeat(64), frames: 48 },
    { slot: 'transition.shoe/to-shoe', path: 'd/shoe.mp4', sha256: 'c'.repeat(64), frames: 12, sourceFit: null },
  ] };
  const timeline = buildTimeline({ sequence: [{ slot: 'idle.ready/' }, { slot: 'transition.shoe/to-shoe' }] }, dealer);
  assert.ok(timeline.items.length >= 2);
  const first = clipAt(timeline, 0);
  assert.equal(first.item.path, 'd/idle1.mp4'); assert.equal(first.frame, 0);
  const shoe = timeline.items.find(item => item.slot === 'transition.shoe/to-shoe');
  const hit = clipAt(timeline, shoe.startMs + 250);
  assert.equal(hit.item.slot, 'transition.shoe/to-shoe');
  assert.ok(hit.frame >= 0 && hit.frame < 12);
});