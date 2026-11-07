import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { resolveNativeRoomGameMaterial } from '../../../packages/presentation/server/native-room-game-material.mjs';
import { nativeRoomSpeechClips } from '../../../packages/presentation/server/native-room-speech-clips.mjs';
import { NATIVE_ROOM_SPEECH_SLOTS } from '../../../packages/presentation/contracts/native-room-game-budget.mjs';
import { bindSpeechSlotStandard, silentGestureForVideo, speechSlotEventId, speechSlotVideoFits } from '../../../packages/presentation/contracts/speech-slot-bindings.mjs';
import { validateVideoMetadata } from '../../../packages/presentation/contracts/video-intake.mjs';
import { extendedDealerMediaFeatures } from '../../../packages/presentation/contracts/dealer-media-features.mjs';
import { readPackagePresentation } from '../../../packages/presentation/server/presentation-package.mjs';
import { createFrozenDealerPresentationContext } from '../../../packages/presentation/server/frozen-dealer-presentation.mjs';
import { frozenPlaybackProject } from '../../../packages/presentation/contracts/frozen-dealer-playback.mjs';
import { canonicalStudioJson } from '../../../packages/studio-registry/server/document-contract.mjs';
import { withSpeechTakes } from '../../../services/game/shared-room/shared-room-filmed-steps.mjs';
import { selectSharedRoomPresentation } from '../../../services/game/shared-room/shared-room-presentation-selection.mjs';
import { selectPresentation } from '../../../services/game/presentation/presentation-selection.mjs';
import { nativeRoomMaterialFixture, measuredFixtureRecord } from '../../fixtures/native-room-game-material.mjs';

// A silent gesture (capability v45) fills a blackjack speech slot: the dealer
// gestures, without recorded speech, sound or line review. Synthetic records only.
const resolve = f => resolveNativeRoomGameMaterial(f.input, { version: 2 });
const denied = reason => error => error?.code === 'studio_room_game_material_unavailable' && error.statusCode === 422 && error.reason === reason;
const gestures = f => f.records.filter(row => row.classification.silentGesture === true);
const hashJson = value => createHash('sha256').update(canonicalStudioJson(value)).digest('hex');
const unbind = (f, lineId) => {
  const row = f.records.find(item => item.classification.kind === 'speech' && item.classification.situation === lineId);
  f.presentation.playback.media = f.records.filter(item => item.id !== row.id);
  const lines = bindSpeechSlotStandard({ dealers: [{ id: 'dragan' }], lines: f.presentation.playback.lines },
    { dealerId: 'dragan', eventId: speechSlotEventId(lineId), situation: lineId, videoId: null }).lines;
  f.presentation.playback.lines = lines; f.recapture();
};

test('a silent gesture is an explicit speech classification without recorded speech, and gates readers on v45', () => {
  const gesture = { label: 'Hyssj', dealerId: 'dragan', eventId: 'speak.other', kind: 'speech', role: 'standard', situation: 'lose', notes: '', playback: 'once', silentGesture: true };
  assert.equal(validateVideoMetadata(gesture).silentGesture, true);
  assert.equal(extendedDealerMediaFeatures(gesture).silentGesture, true);
  assert.equal(extendedDealerMediaFeatures({ ...gesture, silentGesture: undefined }).silentGesture, true, 'presence alone selects the reader');
  const { silentGesture: _omitted, ...plain } = gesture;
  assert.equal(extendedDealerMediaFeatures(plain).silentGesture, false);
  for (const invalid of [{ ...gesture, silentGesture: false }, { ...gesture, eventId: 'deal.dealer', kind: 'action', situation: 'dealer-up' },
    { ...gesture, mediaType: 'audio' }, { ...gesture, recordedSpeech: { schemaVersion: 1 } }])
    assert.throws(() => validateVideoMetadata(invalid), 'a gesture is a speech video of its own, never recorded speech, sound or another kind');
});

test('Admin binds one gesture record per slot; the same bytes may fill every slot', () => {
  const f = nativeRoomMaterialFixture({ silentGestureSlots: NATIVE_ROOM_SPEECH_SLOTS });
  const rows = gestures(f);
  assert.equal(rows.length, 10);
  assert.equal(new Set(rows.map(row => row.sha256)).size, 1, 'one gesture file');
  assert.equal(new Set(rows.map(row => row.id)).size, 10, 'ten records: a record binds its own eventId and situation');
  for (const row of rows) {
    const slot = { dealerId: 'dragan', eventId: row.classification.eventId, situation: row.classification.situation };
    const video = { ...row, available: true };
    assert.equal(speechSlotVideoFits(video, { ...slot, requireRecordedSpeech: true }), true, slot.situation);
    assert.equal(speechSlotVideoFits(video, { ...slot, situation: slot.situation === 'lose' ? 'win' : 'lose', eventId: 'speak.other', requireRecordedSpeech: true }), false,
      'a record is never another slot\'s clip');
    assert.equal(silentGestureForVideo(video, { dealerId: 'paow', lineId: slot.situation }), false, 'another dealer');
  }
});

test('ten silent gestures publish; their measured length, not a recorded take, sets the speech budget', () => {
  const recorded = resolve(nativeRoomMaterialFixture());
  for (const language of ['sv', 'en']) {
    const f = nativeRoomMaterialFixture({ language, silentGestureSlots: NATIVE_ROOM_SPEECH_SLOTS, gestureFrames: 96 });
    const material = resolve(f);
    assert.equal(material.language, language, 'a gesture has no language: the same gestures serve every room language');
    assert.equal(material.media.length, f.records.length);
    for (const row of gestures(f)) assert.ok(material.media.some(ref => ref.id === row.id && ref.sha256 === row.sha256));
    // The recorded fixture takes are 2.0 s; these gestures 4.0 s. leadMs has two spoken lines plus a whole placebets.
    assert.equal(material.leadMs, recorded.leadMs + 3 * 2000);
    assert.equal(material.cardMs, recorded.cardMs, 'cards, rules and money are untouched');
  }
  const short = resolve(nativeRoomMaterialFixture({ silentGestureSlots: NATIVE_ROOM_SPEECH_SLOTS, gestureFrames: 24 }));
  assert.equal(short.leadMs, recorded.leadMs - 3 * 1000, 'a 1.0 s gesture shortens the budget the same exact way');
});

test('recorded speech and silent gestures mix freely; the longest measured clip sets the budget', () => {
  const half = NATIVE_ROOM_SPEECH_SLOTS.filter((_, index) => index % 2 === 0);
  const f = nativeRoomMaterialFixture({ silentGestureSlots: half, gestureFrames: 72 });
  assert.equal(gestures(f).length, half.length);
  assert.equal(f.records.filter(row => row.classification.recordedSpeech).length, NATIVE_ROOM_SPEECH_SLOTS.length - half.length);
  const recorded = resolve(nativeRoomMaterialFixture()), mixed = resolve(f);
  assert.ok(!half.includes('placebets'), 'placebets keeps its 2.0 s recorded take');
  assert.equal(mixed.leadMs, recorded.leadMs + 2 * 1000, 'the 3.0 s gesture is the longest spoken clip');
});

test('a slot with neither speech nor gesture still blocks publication, and a gesture with sound is refused', () => {
  for (const options of [{ silentGestureSlots: NATIVE_ROOM_SPEECH_SLOTS }, { silentGestureSlots: ['lose', 'win'] }, {}]) {
    const f = nativeRoomMaterialFixture(options);
    unbind(f, 'lose');
    assert.throws(() => resolve(f), denied('native_material_speech_slot_missing'), JSON.stringify(options));
  }
  const loud = nativeRoomMaterialFixture({ silentGestureSlots: NATIVE_ROOM_SPEECH_SLOTS });
  measuredFixtureRecord(gestures(loud)[0], { frames: 48, audioEndUs: 1_000_000 }); loud.recapture();
  assert.throws(() => resolve(loud), denied('native_material_gesture_audio'));
});

// The engine's plan carries each slot's clip as speechTake; POST select chooses the same clip in the off mode.
test('a played hand reaches each silent slot\'s gesture: speechTake and POST select name the same clip, marked silent', async () => {
  const f = nativeRoomMaterialFixture({ dealerId: 'jakob-2', copyOf: 'standard', silentGestureSlots: ['goodluck', 'lose', 'placebets'] });
  const material = resolve(f), pack = f.input.package, dealerId = 'jakob-2';
  const config = { configVersion: 'room-config-11111111-1111-4111-8111-111111111111', roomId: f.input.room.id, operatorId: pack.operatorId,
    packageRevision: pack.revision, presentationLaneId: f.input.room.presentationLaneId, presentationHash: hashJson(readPackagePresentation(pack)), language: 'sv', material };
  const clips = nativeRoomSpeechClips({ package: pack, config });
  assert.deepEqual(Object.keys(clips).sort(), [...NATIVE_ROOM_SPEECH_SLOTS].sort(), 'every slot has its clip, recorded or silent');
  const hand = withSpeechTakes({ roomId: config.roomId, ver: 6, talkId: 'talk-6', kind: 'plan', status: 'ready', configVersion: config.configVersion, language: 'sv',
    startAt: 1000, endAt: 9000, events: [{ type: 'speak', line: 'goodluck', blocking: true }, { type: 'speak', line: 'lose' }] }, clips);
  const silentIds = new Set(gestures(f).map(row => row.id));
  assert.ok(hand.events.every(event => silentIds.has(event.speechTake.id)), 'both lines of the hand play gestures');

  const presentation = readPackagePresentation(pack), context = { operatorSlug: 'north', roomId: config.roomId, packageRevision: pack.revision, dealerId };
  const project = frozenPlaybackProject(presentation.playback, { registeredDealers: presentation.registeredDealers, projectRevision: presentation.projectRevision });
  const records = presentation.playback.media.filter(row => row.classification.dealerId === dealerId);
  const videos = records.map(row => ({ id: row.id, dealer: dealerId, sha256: row.sha256, bytes: row.size, available: true, integrity: 'verified', eventId: row.classification.eventId,
    playbackType: 'once', fileName: row.classification.label, classification: structuredClone(row.classification) }));
  const frozen = { context, dealer: { id: dealerId }, project, inventory: { videos, families: [] }, projectRevision: presentation.projectRevision,
    configurationSource: 'operator-package-v3', lane: { openclaw: { speak: 'off', idle: 'off' } } };
  // The real frozen projection a browser receives, under the shared room's room-video URL (shared-room-presentation-context.mjs).
  const frozenContext = createFrozenDealerPresentationContext({ readCurrentContext: async () => assert.fail('no read'), readPresentation: async () => assert.fail('no read'), privateMedia: async () => assert.fail('no media') });
  const projected = id => frozenContext.publicVideo({ records, schemaVersion: 3, context }, id);
  const frozenDealerContext = { resolve: async () => frozen, publicVideo: (_frozen, id) => {
    const value = projected(id); return value && { ...value, src: value.src.replace('/api/presentation/registered-video/', '/api/presentation/room-video/') }; } };
  for (const event of hand.events) {
    const { speechTake, ...committed } = event;
    const capture = { sourceEvent: committed, published: [committed], material, configVersion: config.configVersion, version: 6, roomId: config.roomId, talkId: 'talk-6',
      language: 'sv', presentationContext: context, operatorId: pack.operatorId, packageRevision: pack.revision };
    const body = { dealerId, mode: 'off', version: 6, event: committed, presentationContext: context, sharedRoom: { roomId: config.roomId, ver: 6, talkId: 'talk-6' } };
    const answer = await selectSharedRoomPresentation({ capture, body, frozenDealerContext, select: selectPresentation, request: null, playerId: 'alice', signal: new AbortController().signal });
    assert.deepEqual({ id: answer.video.id, sha256: answer.video.sha256 }, speechTake, event.line);
    assert.equal(answer.video.silentGesture, true, 'the browser learns the clip plays without sound');
    assert.equal(answer.video.recordedSpeech, undefined);
    assert.equal(answer.decision.media.reason, 'shared_exact_material');
  }
  const recordedAnswer = projected(clips.win.id);
  assert.equal(Object.hasOwn(recordedAnswer, 'silentGesture'), false, 'a recorded take is projected as before');
});
