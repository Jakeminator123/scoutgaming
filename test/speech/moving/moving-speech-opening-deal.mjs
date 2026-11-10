import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareMovingDealPlan, movingDealTransitions, openingSpeechCue, OPENING_SPEECH_TIMING, predictOpeningEvents, preparedOpeningTakeKey,
  committedOpeningTakeKey, createRoomDealReservations } from '../../../services/game/speech/moving/moving-speech-deal-plan.mjs';
import { DRAGAN_KEVIN_PROFILE as profile } from '../../../packages/presentation/contracts/filmed-profiles/kevin-dragan-f15b2af1.mjs';
import { createSeedProject, addDealer, defaultPresentationLane, normalizeProject } from '../../../packages/presentation/contracts/studio-model.mjs';
import { filmedDealSelection } from '../../../services/game/presentation/filmed-deal-selection.mjs';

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

// 10 Nov 2026: the shared table plans its opening with the dealer's shoe transitions (filmedDealSelection
// shoeTransitions), so the line must be planned the same way: the reach for the shoe, the base takes and the hole card.
function tableFixture() {
  const uuid = n => '72000000-0000-4000-8000-' + String(n).padStart(12, '0');
  const project = addDealer(createSeedProject(), 'dragan', 'Dragan');
  project.lanes = [defaultPresentationLane('dragan')]; project.lanes[0].id = 'fixture-lane';
  const classification = (eventId, situation, label) => ({ dealerId: 'dragan', eventId, situation, label, kind: 'action', role: 'alternative',
    notes: 'Test fixture only', compositing: { mode: 'green-screen', threshold: .23, softness: .15, despill: 0 } });
  const videos = profile.takes.map((take, i) => {
    const seat = Number(take.target) - 1;
    const eventId = take.target === 'flip' ? 'reveal.dealer' : ['dealer', 'hole'].includes(take.target) ? 'deal.dealer'
      : seat < 2 ? 'deal.player.left' : seat < 5 ? 'deal.player.centre' : 'deal.player.right';
    const situation = ['hole', 'flip'].includes(take.target) ? 'dealer-hole' : take.target === 'dealer' ? 'dealer-up' : 'box' + seat;
    return { id: uuid(i + 1), dealer: 'dragan', sha256: take.sha256, fileName: take.key + '.mp4', available: true, bytes: 1000 + i, frames: take.frames,
      classification: classification(eventId, situation, take.key) };
  });
  for (const line of project.lines.filter(row => row.dealerId === 'dragan')) {
    const bound = videos.filter(video => video.classification.eventId === line.eventId), baseline = structuredClone(line.variants[0]);
    if (bound.length) line.variants = [baseline, ...bound.map((video, i) => ({ ...structuredClone(baseline), id: `dragan.${line.eventId}.film${i}`,
      videoGenerationId: video.id, selection: { rules: false, model: false, random: false } }))];
  }
  const shoe = project.lines.find(row => row.dealerId === 'dragan' && row.eventId === 'transition.shoe');
  for (const [i, situation] of ['to-shoe', 'from-shoe'].entries()) {
    const video = { id: uuid(200 + i), dealer: 'dragan', sha256: String(i + 1).repeat(64), fileName: situation + '.mp4', available: true, bytes: 2000 + i,
      frames: 30 + i, classification: { dealerId: 'dragan', eventId: 'transition.shoe', situation, kind: 'action', role: 'standard', label: situation, notes: '' } };
    videos.push(video);
    shoe.variants.push({ ...structuredClone(shoe.variants[0]), id: `dragan.transition.shoe.slot.${situation}`, videoGenerationId: video.id });
  }
  const inventory = { videos, families: [], summary: {} };
  const records = videos.map(video => ({ id: video.id, sha256: video.sha256, size: video.bytes, contentType: 'video/mp4', classification: structuredClone(video.classification) }));
  const clips = videos.map(video => ({ videoId: video.id, sha256: video.sha256, bytes: video.bytes, fps: 24, frameCount: video.frames, width: 1080, height: 1920 }));
  const frozenContext = { schemaVersion: 3, project: normalizeProject(project), inventory, records };
  return { uuid, frozenContext, sourceSet: { dealerId: 'dragan', clips },
    publicVideo: id => ({ id, sha256: videos.find(video => video.id === id).sha256, src: '/api/presentation/registered-video/fixture/' + id }) };
}
const opening = (f, events) => ({ receipt: { version: 9, payload: JSON.stringify(events) }, version: 9, frozenContext: f.frozenContext, sourceSet: f.sourceSet,
  publicVideo: f.publicVideo, profile });

test('with the shoe transitions the line is planned over exactly the takes the table commits: same take key', () => {
  const f = tableFixture(), events = predictOpeningEvents([5, 2]);
  // The table: every committed deal event gets its filmed take from the selection the shared room uses.
  const committedEvents = events.map(event => {
    if (event.type !== 'deal') return event;
    const chosen = filmedDealSelection({ project: f.frozenContext.project, inventory: f.frozenContext.inventory, dealerId: 'dragan', sourceEvent: event,
      published: events, shoeTransitions: true, profile });
    assert.ok(chosen?.video, 'the table films every opening card');
    return { ...event, filmedTake: { ...chosen.filmedTake, id: chosen.video.id, sha256: chosen.video.sha256 }, transitions: chosen.transitions };
  });
  const deals = committedEvents.filter(event => event.type === 'deal');
  assert.deepEqual(deals.map(event => event.filmedTake.takeKey), ['6:base', '3:base', 'dealer:base', '6:base', '3:base', 'hole:base']);
  assert.equal(deals[0].transitions.before.id, f.uuid(200));
  assert.ok(deals.slice(1).every(event => !event.transitions.before && !event.transitions.after));

  const transitions = movingDealTransitions(f.frozenContext, 'dragan');
  assert.deepEqual([transitions.toShoe.id, transitions.fromShoe.id], [f.uuid(200), f.uuid(201)]);
  const plan = prepareMovingDealPlan({ ...opening(f, events), transitions });
  assert.match(preparedOpeningTakeKey(plan), /^[a-f0-9]{64}$/);
  assert.equal(preparedOpeningTakeKey(plan), committedOpeningTakeKey(committedEvents));
  // Without the transitions the plan takes the pose variants (the solo table): another key, so the line is dropped.
  assert.notEqual(preparedOpeningTakeKey(prepareMovingDealPlan(opening(f, events))), committedOpeningTakeKey(committedEvents));

  // The sequence: the reach for the shoe (its clip whole), then the six takes; the transition step has no event.
  const length = key => profile.takes.find(take => take.key === key).frames;
  let at = 0;
  const expected = [['before', 30], ...['6:base', '3:base', 'dealer:base', '6:base', '3:base', 'hole:base'].map(key => [key, length(key)])]
    .map(([name, frames]) => [name, at, at += frames]);
  assert.deepEqual(plan.steps.map(step => [step.transition ?? step.video.filmedTake.takeKey, step.first, step.end]), expected);
  assert.deepEqual(Object.keys(plan.steps[0]).sort(), ['end', 'first', 'transition', 'video']);
  assert.equal(plan.steps[0].video.filmedTake, undefined);
  assert.equal(plan.frames.length, at);
  assert.deepEqual(plan.frames.slice(0, 30), Array.from({ length: 30 }, (_, frame) => ({ videoId: f.uuid(200), frame })));
  assert.ok(plan.sources.some(source => source.videoId === f.uuid(200) && source.url.endsWith(f.uuid(200))));
  // Emil's cue: 600 ms into the reach for the shoe, i.e. into the transition step; after counts cards only.
  assert.deepEqual({ ...openingSpeechCue(plan) }, { after: 0, frame: 9, silenceMs: 375, audioLeadMs: 220 });
  assert.equal(openingSpeechCue(plan, { after: 1 }).frame, Math.round(30 + 0.62 * length('6:base') - 0.22 * 24));
  assert.throws(() => openingSpeechCue(plan, { after: 6 }), /moving_deal_cue/);
});

test('a bank without the shoe transition, or a transition clip that differs, refuses the plan (goodluck as before)', () => {
  const f = tableFixture(), input = opening(f, predictOpeningEvents([3]));
  const transitions = movingDealTransitions(f.frozenContext, 'dragan');
  const clips = change => ({ ...input, transitions, sourceSet: { ...f.sourceSet, clips: change(f.sourceSet.clips) } });
  assert.throws(() => prepareMovingDealPlan(clips(rows => rows.filter(clip => clip.videoId !== f.uuid(200)))), /moving_deal_source_mismatch/);
  assert.throws(() => prepareMovingDealPlan(clips(rows => rows.map(clip => clip.videoId === f.uuid(200) ? { ...clip, sha256: 'e'.repeat(64) } : clip))),
    /moving_deal_source_mismatch/);
  assert.throws(() => prepareMovingDealPlan(clips(rows => rows.map(clip => clip.videoId === f.uuid(200) ? { ...clip, fps: 25 } : clip))), /moving_deal_source_mismatch/);
  const recorded = structuredClone(f.frozenContext);
  recorded.records.find(row => row.id === f.uuid(200)).classification.recordedSpeech = { schemaVersion: 1 };
  assert.throws(() => prepareMovingDealPlan({ ...input, frozenContext: recorded, transitions }), /moving_deal_source_mismatch/);
  // A transition the table did not choose is never used for a planned step.
  assert.throws(() => prepareMovingDealPlan({ ...input, transitions: { toShoe: { ...transitions.toShoe, id: f.uuid(201) }, fromShoe: null } }),
    /moving_deal_source_mismatch/);
  // Another key or framing on the transition clip would be refused by the player after the render: refused here.
  const framed = { ...input, transitions, publicVideo: id => ({ ...f.publicVideo(id), ...(id === f.uuid(200) ? { framing: { scale: 2 } } : {}) }) };
  assert.throws(() => prepareMovingDealPlan(framed), /moving_deal_geometry_changed/);
  assert.equal(prepareMovingDealPlan({ ...input, transitions }).steps[0].transition, 'before');
});
