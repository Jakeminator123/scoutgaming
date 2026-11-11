import test from 'node:test';
import assert from 'node:assert/strict';
import contract from '../../../../packages/presentation/contracts/policies/studio-contract.json' with { type: 'json' };
import { createEmptyProject, addDealer, addVariant, validateProject, normalizeProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { createStudioProjectBindings } from '../../../../packages/presentation/server/studio-project-bindings.mjs';
import { SPEECH_SLOT_IDS, OTHER_SPEECH_SLOT_IDS, speechSlotEventId, speechSlotVariantId, speechSlotStandard,
  bindSpeechSlotStandard, speechSlotVideoFits, recordedTakeTakesSpeechSlot } from '../../../../packages/presentation/contracts/speech-slot-bindings.mjs';

const id = n => `20000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const slot = situation => ({ dealerId: 'dragan', eventId: speechSlotEventId(situation), situation });
const project = () => addDealer(createEmptyProject(), 'dragan', 'Dragan');
const recording = situation => ({ schemaVersion: 1, dealerId: 'dragan', lineId: situation, takeId: `${situation}_1`, language: 'sv', exactText: 'En testreplik.',
  videoSha256: 'a'.repeat(64), audioSha256: 'b'.repeat(64), indexSha256: 'c'.repeat(64), fps: 24, frameCount: 72, audioDelayMs: 0,
  entryPose: 'VILA', exitPose: 'VILA', calibrationRevision: 'test-v1', recording: { status: 'pending' }, review: { status: 'pending' } });
const video = (situation = 'greeting', n = 1) => ({ id: id(n), dealer: 'dragan', sha256: 'a'.repeat(64), bytes: 32,
  available: true, integrity: 'verified', contentType: 'video/mp4', classification: { ...slot(situation), kind: 'speech', role: 'standard',
    label: situation, notes: '', playback: 'once', compositing: { mode: 'opaque' }, recordedSpeech: recording(situation) } });
const rejected = error => error.code === 'invalid_speech_slot_binding';

test('all 18 exact slots (the catalogue and the line for a spent speech budget) round-trip in the same project rows with 15 reserved standards and four normal alternatives', () => {
  assert.equal(SPEECH_SLOT_IDS.length, 18); assert.equal(OTHER_SPEECH_SLOT_IDS.length, 15); assert.equal(SPEECH_SLOT_IDS.at(-1), 'nofunds');
  for (const situation of SPEECH_SLOT_IDS) assert.ok(contract.events.find(event => event.id === speechSlotEventId(situation)).situations.includes(situation));
  const original = project(); let saved = original;
  for (const [index, situation] of SPEECH_SLOT_IDS.entries()) saved = bindSpeechSlotStandard(saved, { ...slot(situation), videoId: id(index + 1) });
  for (let index = 0; index < 4; index++) saved = addVariant(saved, 'dragan', 'speak.other');
  assert.equal(saved.lines.find(line => line.eventId === 'speak.other').variants.length, 20);
  assert.throws(() => addVariant(saved, 'dragan', 'speak.other'), /fyra/);
  assert.deepEqual(normalizeProject(JSON.parse(JSON.stringify(saved))), saved);
  for (const [index, situation] of SPEECH_SLOT_IDS.entries()) {
    assert.equal(speechSlotStandard(saved, 'dragan', speechSlotEventId(situation), situation).videoGenerationId, id(index + 1));
    assert.equal(speechSlotStandard(original, 'dragan', speechSlotEventId(situation), situation), null);
  }
  assert.equal(speechSlotVariantId('dragan', 'speak.goodluck', 'goodluck'), 'dragan.speak.goodluck.standard');
  assert.equal(speechSlotStandard(saved, 'absent', 'speak.other', 'greeting'), null);
  const detached = bindSpeechSlotStandard(saved, { ...slot('greeting'), videoId: null });
  assert.equal(speechSlotStandard(detached, 'dragan', 'speak.other', 'greeting'), null);
  assert.equal(speechSlotStandard(detached, 'dragan', 'speak.other', 'blackjack').videoGenerationId,
    speechSlotStandard(saved, 'dragan', 'speak.other', 'blackjack').videoGenerationId);
  assert.equal(speechSlotStandard(bindSpeechSlotStandard(saved, { ...slot('goodluck'), videoId: null }), 'dragan', 'speak.goodluck', 'goodluck'), null);
});

test('reserved names reject malformed mappings, duplicate IDs, reused slot UUIDs and accidental adviser eligibility', () => {
  const saved = bindSpeechSlotStandard(project(), { ...slot('greeting'), videoId: id(1) });
  assert.throws(() => bindSpeechSlotStandard(saved, { ...slot('greeting'), eventId: 'settle.win', videoId: id(2) }), rejected);
  assert.throws(() => bindSpeechSlotStandard(saved, { ...slot('greeting'), videoId: 'file.mp4' }), rejected);
  assert.throws(() => bindSpeechSlotStandard(saved, { ...slot('blackjack'), videoId: id(1) }), rejected);
  for (const edit of [
    line => line.variants.push(structuredClone(line.variants.at(-1))),
    line => { line.variants.at(-1).id = 'dragan.speak.other.slot-goodluck'; },
    line => { line.variants.at(-1).id = 'vera.speak.other.slot-greeting'; },
    line => { line.variants.at(-1).selection.random = true; },
    line => { line.variants.at(-1).triggerIds = ['missing']; },
    line => { line.variants.at(-1).videoGenerationId = null; },
  ]) {
    const broken = structuredClone(saved); edit(broken.lines.find(line => line.eventId === 'speak.other'));
    assert.throws(() => validateProject(broken));
    assert.throws(() => bindSpeechSlotStandard(broken, { ...slot('greeting'), videoId: id(2) }), rejected);
  }
  const duplicate = structuredClone(saved); duplicate.lines.push(duplicate.lines.find(line => line.eventId === 'speak.other'));
  assert.throws(() => speechSlotStandard(duplicate, 'dragan', 'speak.other', 'greeting'), rejected);
});

test('a slot binding is persisted only for its exact dealer, speech event, situation and immutable tuple', async () => {
  const draft = bindSpeechSlotStandard(project(), { ...slot('greeting'), videoId: id(1) });
  const checked = async rows => createStudioProjectBindings({ videoRegistry: async () => ({ videos: rows, families: [] }) })(draft);
  await checked([video()]);
  for (const mutate of [
    row => { row.dealer = 'vera'; }, row => { row.classification.dealerId = 'vera'; },
    row => { row.classification.eventId = 'speak.goodluck'; }, row => { row.classification.situation = 'blackjack'; },
    row => { row.available = false; }, row => { row.deletion = { state: 'pending' }; },
    row => { row.deletion = { state: 'deleted' }; }, row => { row.classification.archived = true; },
    row => { row.classification.mediaType = 'audio'; }, row => { row.sha256 = 'invalid'; },
    row => { row.classification.recordedSpeech.videoSha256 = 'b'.repeat(64); },
    row => { delete row.classification.recordedSpeech; },
  ]) {
    const wrong = video(); mutate(wrong);
    assert.equal(speechSlotVideoFits(wrong, { ...slot('greeting'), requireRecordedSpeech: true }), false);
    await assert.rejects(checked([wrong]), error => error.code === 'studio_media_binding_invalid');
  }
  await assert.rejects(checked([video(), video()]), error => error.code === 'studio_media_registry_unavailable');
});

test('dedicated speech baselines keep legacy support but cannot persist an incorrect exact situation', async () => {
  for (const situation of ['goodluck', 'insurance', 'double']) {
    const draft = bindSpeechSlotStandard(project(), { ...slot(situation), videoId: id(1) }), row = video(situation);
    delete row.classification.recordedSpeech;
    const verify = createStudioProjectBindings({ videoRegistry: async () => ({ videos: [row], families: [] }) });
    await verify(draft);
    row.classification.situation = 'greeting';
    await assert.rejects(verify(draft), error => error.code === 'studio_media_binding_invalid');
  }
});

// Talkedjans automatik (Jakob 7 nov 2026): när en godkänd inspelad tagning tar talfackets standard.
test('a baked take takes an empty slot, a silent gesture or an older run of its language; a newer take, another language and a hand pick stay', () => {
  const at = minute => `2026-11-07T19:${String(minute).padStart(2, '0')}:00.000Z`;
  const baked = (n, { language = 'sv', minute = 47, review = 'approved', lineId = 'greeting' } = {}) => {
    const sha = String(n).repeat(64), identity = { sourceKind: 'embedded-mp4-av', dealerId: 'dragan', lineId, takeId: `take-${n}`, language,
      exactText: 'En testreplik.', videoSha256: sha, fps: 24, frameCount: 72, videoTrackId: 1, audioTrackId: 2, entryPose: 'VILA', exitPose: 'VILA' };
    const proof = status => (status === 'pending' ? { status } : { status, by: 'Talkedjan', at: at(minute), identity });
    return { id: id(n), sha256: sha, size: 4096, available: true, contentType: 'video/mp4',
      mediaTiming: { schemaVersion: 1, mediaId: id(n), sha256: sha, size: 4096, recordedSpeechIdentitySha256: 'f'.repeat(64),
        video: { trackId: 1, frameCount: 72, fps: 24, firstPtsUs: 0, lastPtsUs: 2958333, endUs: 3000000 }, audio: [{ trackId: 2, firstPtsUs: 0, endUs: 3200000 }], endUs: 3200000, audioTailUs: 200000 },
      classification: { ...slot(lineId), kind: 'speech', role: 'alternative', label: `take ${n}`, notes: '', playback: 'once',
        recordedSpeech: { schemaVersion: 2, ...identity, source: proof('verified-embedded-av'), review: proof(review) } } };
  };
  const gesture = n => ({ id: id(n), sha256: String(n).repeat(64), available: true, contentType: 'video/mp4',
    classification: { ...slot('greeting'), kind: 'speech', role: 'standard', label: 'gest', notes: '', playback: 'once', silentGesture: true } });
  const hand = n => ({ id: id(n), sha256: String(n).repeat(64), available: true, contentType: 'video/mp4',
    classification: { ...slot('greeting'), kind: 'speech', role: 'alternative', label: 'egen fil', notes: '', playback: 'once' } });
  const standardOf = (videos, n) => (n ? bindSpeechSlotStandard(project(), { ...slot('greeting'), videoId: id(n) }) : project());
  const takes = (videos, standard, n) => recordedTakeTakesSpeechSlot(standardOf(videos, standard), videos, { dealerId: 'dragan', videoId: id(n) });
  assert.equal(takes([baked(2)], null, 2), true, 'an empty slot');
  assert.equal(takes([gesture(1), baked(2)], 1, 2), true, 'the silent gesture from the chain');
  assert.equal(takes([baked(1, { minute: 10 }), baked(2, { minute: 47 })], 1, 2), true, 'a newer run replaces an older take of the same language');
  assert.equal(takes([baked(1, { minute: 47 }), baked(2, { minute: 10 })], 1, 2), false, 'an older run never replaces a newer take');
  assert.equal(takes([baked(1, { minute: 10, language: 'en' }), baked(2)], 1, 2), false, 'a standard in another language stays');
  assert.equal(takes([baked(1, { minute: 50, review: 'rejected' }), baked(2)], 1, 2), true, 'a rejected standard is replaced');
  assert.equal(takes([hand(1), baked(2)], 1, 2), false, 'a clip someone picked by hand stays');
  assert.equal(takes([gesture(1), baked(2, { review: 'pending' })], 1, 2), false, 'a take waiting for review never becomes standard');
  assert.equal(takes([baked(2)], 2, 2), false, 'already the standard');
  assert.equal(takes([baked(1, { minute: 10 })], 3, 1), true, 'a standard that is gone from the register');
});
