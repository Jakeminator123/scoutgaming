import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareMovingDealPlan, openingSpeechCue, OPENING_SPEECH_TIMING, predictOpeningEvents, preparedOpeningTakeKey,
  committedOpeningTakeKey, createRoomDealReservations } from '../../../services/game/speech/moving/moving-speech-deal-plan.mjs';
import { DRAGAN_KEVIN_PROFILE as profile } from '../../../packages/presentation/contracts/filmed-profiles/kevin-dragan-f15b2af1.mjs';

// PR E (tal under given): the shared table's opening line over the opening deal, on Emil's timing.
function fixture(events) {
  const clips = profile.takes.map((t, i) => ({ videoId: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, sha256: t.sha256,
    bytes: 100 + i, fps: 24, frameCount: t.frames, width: 1080, height: 1920 }));
  const videos = clips.map(c => ({ id: c.videoId, sha256: c.sha256, size: c.bytes, available: true, classification: { dealerId: 'dragan', kind: 'action' } }));
  const frozenContext = { schemaVersion: 3, records: videos, inventory: { videos }, project: { lines: [{ dealerId: 'dragan', variants: clips.map(c => ({ videoGenerationId: c.videoId })) }] } };
  return { receipt: { version: 7, payload: JSON.stringify(events) }, version: 7, sourceSet: { dealerId: 'dragan', clips }, frozenContext,
    publicVideo: id => ({ id, sha256: clips.find(c => c.videoId === id).sha256, src: '/api/presentation/registered-video/fixture/' + id }) };
}
const committed = [{ type: 'speak', line: 'goodluck' }, { type: 'deal', to: 'box', box: 3, shoeDraw: 41 }, { type: 'deal', to: 'dealer', faceDown: false, shoeDraw: 42 },
  { type: 'deal', to: 'box', box: 3, shoeDraw: 43 }, { type: 'deal', to: 'dealer', faceDown: true, shoeDraw: 44 }];

test('the predicted opening deals every boxed seat right to left, the up card, the seats again and the hole', () => {
  const events = predictOpeningEvents([3, 5, 3]);
  assert.deepEqual(events.map(e => e.type === 'deal' ? [e.to, e.box, e.faceDown] : e.line),
    ['goodluck', ['box', 5, false], ['box', 3, false], ['dealer', null, false], ['box', 5, false], ['box', 3, false], ['dealer', null, true]]);
  assert.equal(predictOpeningEvents([]), null);
  assert.equal(predictOpeningEvents([9, -1]), null);
});

test('Emil\'s cue: the voice 600 ms into the reach for the shoe, or 62 % into a landed card, the map 220 ms earlier on a whole frame', () => {
  const plan = prepareMovingDealPlan(fixture(predictOpeningEvents([3])));
  assert.deepEqual(plan.steps.map(s => [s.first, s.end]), [[0, 66], [66, 105], [105, 144], [144, 183]]);
  const first = openingSpeechCue(plan);
  // 600 ms = 14.4 frames; the map starts 5.28 frames earlier: frame 9, i.e. 375 ms of silence before the voice.
  assert.deepEqual({ ...first }, { after: 0, frame: 9, silenceMs: 375, audioLeadMs: 220 });
  const landed = openingSpeechCue(plan, { after: 1 });
  assert.equal(landed.frame, Math.round(0.62 * 66 - 0.22 * 24));
  assert.equal(landed.silenceMs, Math.round(landed.frame * 1000 / 24));
  assert.equal(OPENING_SPEECH_TIMING.audioLeadMs, 220);
  for (const after of [-1, 4, 1.5]) assert.throws(() => openingSpeechCue(plan, { after }), /moving_deal_cue/);
  assert.throws(() => openingSpeechCue({ steps: [], frames: [] }), /moving_deal_cue/);
});

test('a bank without the opening takes falls back: the plan is refused and no cue exists', () => {
  const input = fixture(predictOpeningEvents([3])), used = prepareMovingDealPlan(input).frames[0].videoId;
  input.sourceSet = { ...input.sourceSet, clips: input.sourceSet.clips.filter(clip => clip.videoId !== used) };
  assert.throws(() => prepareMovingDealPlan(input), /moving_deal_source_mismatch/);
});

test('the planned take key equals the committed start\'s, whatever its shoe positions; other seats differ', () => {
  const plan = prepareMovingDealPlan(fixture(predictOpeningEvents([3])));
  const filmed = committed.map(event => {
    if (event.type !== 'deal') return event;
    const step = plan.steps[committed.filter(e => e.type === 'deal').indexOf(event)];
    return { ...event, filmedTake: { profileId: profile.id, takeKey: step.video.filmedTake.takeKey, id: plan.frames[step.first].videoId, sha256: step.video.sha256 } };
  });
  assert.match(preparedOpeningTakeKey(plan), /^[a-f0-9]{64}$/);
  assert.equal(committedOpeningTakeKey(filmed), preparedOpeningTakeKey(plan));
  const two = prepareMovingDealPlan(fixture(predictOpeningEvents([3, 5])));
  assert.notEqual(preparedOpeningTakeKey(two), preparedOpeningTakeKey(plan));
  // Without the server's filmed choice the committed start has no key: no line.
  assert.equal(committedOpeningTakeKey(committed), null);
});

test('a room reservation holds one line per round; another round, other takes or a release drop late packets', () => {
  let clock = 0;
  const rooms = createRoomDealReservations({ now: () => clock }), key = 'a'.repeat(64), other = 'b'.repeat(64);
  assert.throws(() => rooms.claim('room-a', 'w1', key), /not_available/);
  rooms.committed('room-a', 'w1');
  const line = rooms.claim('room-a', 'w1', key);
  assert.throws(() => rooms.claim('room-a', 'w1', key), /not_available/, 'one line per round');
  line.assertCurrent();
  assert.equal(rooms.planned('room-a', 'w1', key), true); line.assertCurrent();
  // The committed start dealt other takes: the line's packets are late.
  rooms.committed('room-b', 'w1'); const changed = rooms.claim('room-b', 'w1', key);
  assert.equal(rooms.planned('room-b', 'w1', other), false); assert.throws(() => changed.assertCurrent(), /moving_deal_changed/);
  // A new round closes the old one.
  rooms.committed('room-a', 'w2'); assert.throws(() => line.assertCurrent(), /moving_deal_changed/);
  // A released (unused) claim gives the round back.
  const again = rooms.claim('room-a', 'w2', key); again.release(); assert.throws(() => again.assertCurrent(), /moving_deal_changed/);
  rooms.claim('room-a', 'w2', other).assertCurrent();
  // Expiry.
  rooms.committed('room-c', 'w1'); clock = 200000; rooms.committed('room-d', 'w1');
  assert.throws(() => rooms.claim('room-c', 'w1', key), /not_available/);
});
