import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedProject, createEmptyProject, addDealer, normalizeProject, validateProject, catalogEvents, ensureSeedEvent, isOptionalSeedEvent, isDeferredSeedEvent } from '../../../packages/presentation/contracts/studio-model.mjs';
import { SCENE_TRANSITION_EVENT_ID, SCENE_TRANSITION_SITUATIONS, sceneTransitionVariantId, isSceneTransitionCompositing, isSceneTransitionDealerPlane, sceneTransitionPlane } from '../../../packages/presentation/contracts/scene-transitions.mjs';
import { sceneTransitionClipsForDealer, sceneTransitionReferences } from '../../../packages/presentation/runtime/scene-transitions.mjs';
import { validateVideoMetadata, videoFitsLine, videoFitsEvent } from '../../../packages/presentation/contracts/video-intake.mjs';
import { extendedDealerMediaFeatures } from '../../../packages/presentation/contracts/dealer-media-features.mjs';
import { parseClipFilename, clipNamingGuide } from '../../../packages/presentation/contracts/clip-naming.mjs';
import { dealerClipGuide } from '../../../packages/presentation/contracts/dealer-clip-guide.mjs';
import { frozenPlaybackProject } from '../../../packages/presentation/contracts/frozen-dealer-playback.mjs';
import { presentationCapabilitiesForVersion } from '../../../packages/presentation/capability-contract.mjs';
import { resolveNativeRoomGameMaterial } from '../../../packages/presentation/server/native-room-game-material.mjs';
import { nativeRoomMaterialFixture } from '../../fixtures/native-room-game-material.mjs';
import { lifecycleProject } from '../../../apps/studio/lib/dealers/dealer-lifecycle.mjs';

// Dealer kommer in / går ut (capability v46): two whole-scene slots on the dealer's transition.scene line.
// Synthetic records only; nothing here is a visual acceptance of any clip.
const resolve = f => resolveNativeRoomGameMaterial(f.input, { version: 2 });
const denied = reason => error => error?.code === 'studio_room_game_material_unavailable' && error.statusCode === 422 && error.reason === reason;
const uuid = n => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sceneVideo = (dealerId, situation, n, extra = {}) => ({ id: uuid(n), sha256: String(n % 10).repeat(64), bytes: 4096, dealer: dealerId, available: true, integrity: 'verified', contentType: 'video/mp4',
  label: `${dealerId} ${situation}`, classification: { dealerId, eventId: SCENE_TRANSITION_EVENT_ID, situation, kind: 'action', role: 'standard', label: `${dealerId} ${situation}`, notes: '', playback: 'once', compositing: { mode: 'opaque' }, ...extra } });
const metadata = { label: 'Kevin kommer in', dealerId: 'kevin-v3', eventId: SCENE_TRANSITION_EVENT_ID, kind: 'action', role: 'standard', situation: 'enter', notes: '', playback: 'once' };

test('the slot is a deferred seed event: in the catalogue, absent from new projects, added only by ensureSeedEvent', () => {
  assert.deepEqual(SCENE_TRANSITION_SITUATIONS, ['enter', 'exit']);
  assert.equal(isOptionalSeedEvent(SCENE_TRANSITION_EVENT_ID), true); assert.equal(isDeferredSeedEvent(SCENE_TRANSITION_EVENT_ID), true);
  assert.equal(isOptionalSeedEvent('transition.shoe'), true); assert.equal(isDeferredSeedEvent('transition.shoe'), false);
  for (const project of [createSeedProject(), createEmptyProject()]) {
    assert.equal(project.events.some(event => event.id === SCENE_TRANSITION_EVENT_ID), false, 'a new project does not carry the slot');
    assert.deepEqual(normalizeProject(structuredClone(project)), project, 'a read never appends it');
    assert.equal(catalogEvents(project).at(-1).id, SCENE_TRANSITION_EVENT_ID, 'the clip map still shows it');
  }
  const project = addDealer(addDealer(createEmptyProject(), 'kevin-v3', 'Kevin V3'), 'photo-2b6f3f97bacb', 'Mannen i blått'), before = structuredClone(project);
  const ensured = ensureSeedEvent(project, SCENE_TRANSITION_EVENT_ID);
  assert.deepEqual(project, before, 'the source project is untouched');
  assert.equal(ensured.events.length, project.events.length + 1);
  assert.equal(ensured.events.at(-1).id, SCENE_TRANSITION_EVENT_ID, 'seed order: after transition.shoe');
  for (const dealerId of ['kevin-v3', 'photo-2b6f3f97bacb']) {
    const line = ensured.lines.find(row => row.dealerId === dealerId && row.eventId === SCENE_TRANSITION_EVENT_ID);
    assert.equal(line.baselineVariantId, `${dealerId}.${SCENE_TRANSITION_EVENT_ID}.standard`);
    assert.equal(line.variants.length, 1); assert.equal(line.variants[0].videoGenerationId, null);
  }
  assert.ok(ensured.assets.some(asset => asset.id === 'transition.scene.standard'));
  assert.equal(ensureSeedEvent(ensured, SCENE_TRANSITION_EVENT_ID), ensured, 'idempotent');
  assert.deepEqual(validateProject(structuredClone(ensured)), ensured);
  const later = addDealer(ensured, 'linnea', 'Linnea');
  assert.equal(later.lines.filter(row => row.dealerId === 'linnea' && row.eventId === SCENE_TRANSITION_EVENT_ID).length, 1, 'a dealer registered afterwards gets the line too');
  assert.throws(() => ensureSeedEvent(project, 'speak.other'), /valfritt fack/);
  // An archived dealer's snapshot is left as stored (an ordinary project save may not change dealerTrash);
  // the project stays valid, and restoring the dealer brings the slot's standard line back.
  const archived = lifecycleProject(project, { dealerId: 'photo-2b6f3f97bacb', archived: true, records: [], now: '2026-11-04T00:00:00.000Z' });
  const adopted = ensureSeedEvent(archived, SCENE_TRANSITION_EVENT_ID);
  assert.deepEqual(adopted.dealerTrash, archived.dealerTrash, 'the archived snapshot is untouched');
  assert.equal(adopted.lines.filter(row => row.eventId === SCENE_TRANSITION_EVENT_ID).length, 1, 'only the active dealer gets a line');
  assert.deepEqual(validateProject(structuredClone(adopted)), adopted);
  const restored = lifecycleProject(adopted, { dealerId: 'photo-2b6f3f97bacb', archived: false, records: [] });
  assert.equal(restored.lines.filter(row => row.dealerId === 'photo-2b6f3f97bacb' && row.eventId === SCENE_TRANSITION_EVENT_ID).length, 1, 'the restored dealer has the slot line');
  assert.deepEqual(validateProject(structuredClone(restored)), restored);
  // A deferred slot that is simply missing stays a valid project; a stripped mandatory event does not.
  const stripped = structuredClone(ensured); stripped.events = stripped.events.filter(event => event.id !== SCENE_TRANSITION_EVENT_ID);
  stripped.lines = stripped.lines.filter(line => line.eventId !== SCENE_TRANSITION_EVENT_ID);
  assert.deepEqual(normalizeProject(stripped), stripped);
});

test('classification: an opaque whole scene without key, framing, placement or pose chain; names and guide know both directions', () => {
  const written = validateVideoMetadata(metadata, { forWrite: true });
  assert.deepEqual(written.compositing, { mode: 'opaque' }, 'a write is always baked, also when no compositing is given');
  assert.ok(isSceneTransitionCompositing(written.compositing)); assert.equal(isSceneTransitionCompositing({ mode: 'alpha' }), false);
  assert.equal(validateVideoMetadata({ ...metadata, situation: 'exit', compositing: { mode: 'opaque' } }).situation, 'exit');
  for (const [invalid, pattern] of [
    [{ ...metadata, compositing: { mode: 'alpha' } }, /opaque/],
    [{ ...metadata, compositing: { mode: 'green-screen', threshold: .23, softness: 0, despill: 0 } }, /nyckling|friläggning/i],
    [{ ...metadata, startPose: 'VILA', endPose: 'VILA' }, /poskedja/],
    [{ ...metadata, framing: { scale: 1, x: 0, y: 0 } }, /inramning/],
    [{ ...metadata, sourceFit: { schemaVersion: 1, plane: { width: 1080, height: 1920, fps: 24 }, lead: 0, cuts: [], fits: [[1, 0, 0]] } }, /klippassning/],
    [{ ...metadata, situation: 'to-shoe' }, /Situationen/],
    [{ ...metadata, kind: 'idle' }, /Videotypen/],
    [{ ...metadata, mediaType: 'audio' }, /./],
  ]) assert.throws(() => validateVideoMetadata(invalid, { forWrite: true }), pattern, JSON.stringify(invalid).slice(0, 90));
  // Dealer Factory marks the empty end of an entrance or exit "TOM". That is a pose chain on a blackjack
  // scene clip, refused as such, never as roulette media (robot_scen_enter_01 / _exit_01, 2026-11-05).
  for (const poses of [{ startPose: 'TOM', endPose: 'VILA' }, { startPose: 'VILA', endPose: 'TOM' }]) {
    assert.throws(() => validateVideoMetadata({ ...metadata, ...poses }, { forWrite: true }), error => /poskedja/.test(error.message) && !/Roulett/.test(error.message), JSON.stringify(poses));
    assert.equal(extendedDealerMediaFeatures({ ...metadata, ...poses }).rouletteMedia, false);
  }
  assert.equal(extendedDealerMediaFeatures(metadata).sceneTransition, true);
  assert.equal(extendedDealerMediaFeatures(metadata).sceneTransitionDealerPlane, false);
  assert.equal(extendedDealerMediaFeatures({ ...metadata, eventId: 'transition.shoe', situation: 'to-shoe' }).sceneTransition, false);
  const video = sceneVideo('kevin-v3', 'enter', 1);
  assert.equal(videoFitsLine(video, 'kevin-v3', SCENE_TRANSITION_EVENT_ID), true);
  assert.equal(videoFitsLine(video, 'photo-2b6f3f97bacb', SCENE_TRANSITION_EVENT_ID), false);
  assert.equal(videoFitsEvent(video, { type: 'deal', to: 'box', box: 0 }), false, 'never a game event');
  for (const [name, slotId] of [['kevin-enter-palma.mp4', 'transition.scene/enter'], ['kevin-exit-palma.mp4', 'transition.scene/exit'], ['dealer-kommer-in.mp4', 'transition.scene/enter'], ['utgang.webm', 'transition.scene/exit'],
    ['pos1-in.mp4', 'deal.player.left/box0'], ['in_vila_till_redo.mp4', 'transition.shoe/to-shoe'],
    // Dealer Factory's names for a blackjack dealer: the dealer-plane source and the composed whole scene.
    ['robot_scen_enter_01.mp4', 'transition.scene/enter'], ['robot_scen_exit_01.mp4', 'transition.scene/exit'],
    ['robot_scen_enter_full_01.mp4', 'transition.scene/enter'], ['robot_scen_exit_full_01.mp4', 'transition.scene/exit'],
    // A line, a deal or a flip that happens to contain a scene word keeps its own reading: the scene words are read last.
    ['dragan-farewell-leave-sv-1.mp4', 'speak.other/farewell'], ['goodluck-exit-en-2.mp4', 'speak.goodluck/goodluck'], ['pos3-entry.mp4', 'deal.player.centre/box2'], ['flip-exit.mp4', 'reveal.dealer/dealer-hole']]) {
    const parsed = parseClipFilename(name); assert.equal(parsed.slotId, slotId, name);
    if (slotId.startsWith('transition.scene/')) { assert.equal(parsed.poses, null, name); assert.equal(parsed.canonical, true, name); }
  }
  const farewell = parseClipFilename('dragan-farewell-leave-sv-1.mp4'); assert.equal(farewell.language, 'sv'); assert.equal(farewell.take, 1);
  // A behaviour word beside the scene word proposes both; the operator chooses the slot.
  assert.deepEqual(parseClipFilename('blick-exit.mp4').slotIds, ['transition.scene/exit', 'idle.ready/']); assert.equal(parseClipFilename('blick-exit.mp4').slotId, null);
  assert.deepEqual(parseClipFilename('kevin-enter.mp4', { path: 'idle-v2/' }).slotIds, ['transition.scene/enter', 'idle.ready/']);
  assert.deepEqual(parseClipFilename('blick6101.mp4').slotIds, ['idle.ready/'], 'a plain behaviour take is unchanged');
  const guided = clipNamingGuide().filter(row => row.slotId.startsWith('transition.scene/'));
  assert.deepEqual(guided.map(row => row.slotId), ['transition.scene/enter', 'transition.scene/exit']);
  for (const row of guided) assert.equal(parseClipFilename(row.example).slotId, row.slotId);
  for (const situation of SCENE_TRANSITION_SITUATIONS) {
    const guide = dealerClipGuide({ id: `transition.scene/${situation}`, eventId: SCENE_TRANSITION_EVENT_ID, situation });
    assert.equal(guide.known, true); assert.match(guide.title, situation === 'enter' ? /kommer in/ : /går ut/);
    assert.equal(guide.poses[situation === 'enter' ? 'end' : 'start'], 'VILA'); assert.equal(guide.poses[situation === 'enter' ? 'start' : 'end'], null);
  }
});

// Capability v54: a dealer-plane clip on green screen (snabbläget's Till bord / Från bord) keeps the dealer's green key,
// is read by a v54 player through the dealer layer, and still has no framing, placement or pose chain.
test('classification: a dealer-plane clip on green screen keeps its key (v54) and nothing else', () => {
  const key = { mode: 'green-screen', threshold: .23, softness: .15, despill: 0 };
  const written = validateVideoMetadata({ ...metadata, compositing: key }, { forWrite: true });
  assert.deepEqual(written.compositing, key);
  assert.equal(isSceneTransitionDealerPlane(written.compositing), true); assert.equal(isSceneTransitionCompositing(written.compositing), false);
  assert.deepEqual([sceneTransitionPlane(key), sceneTransitionPlane({ mode: 'opaque' }), sceneTransitionPlane(undefined)], ['dealer', 'scene', 'scene']);
  assert.equal(extendedDealerMediaFeatures({ ...metadata, compositing: key }).sceneTransitionDealerPlane, true);
  for (const [invalid, pattern] of [[{ ...metadata, compositing: key, framing: { scale: 1, x: 0, y: 0 } }, /inramning/],
    [{ ...metadata, compositing: key, startPose: 'TOM', endPose: 'VILA' }, /poskedja/]]) assert.throws(() => validateVideoMetadata(invalid, { forWrite: true }), pattern);
  assert.equal(videoFitsLine(sceneVideo('kevin-v3', 'exit', 3, { compositing: key }), 'kevin-v3', SCENE_TRANSITION_EVENT_ID), true);
  assert.equal(presentationCapabilitiesForVersion(54).sceneTransitionDealerPlane, 'green-key-dealer-layer-v1');
  assert.equal(presentationCapabilitiesForVersion(53).sceneTransitionDealerPlane, undefined);
});

test('runtime resolution: only the saved slot standard per direction counts, per dealer', () => {
  const dealerId = 'kevin-v3', project = ensureSeedEvent(addDealer(createEmptyProject(), dealerId, 'Kevin V3'), SCENE_TRANSITION_EVENT_ID);
  const enter = sceneVideo(dealerId, 'enter', 1), exit = sceneVideo(dealerId, 'exit', 2), inventory = { videos: [enter, exit], families: [] };
  assert.deepEqual(sceneTransitionClipsForDealer(project, inventory, dealerId), { enter: null, exit: null }, 'uploaded is not bound');
  const line = project.lines.find(row => row.dealerId === dealerId && row.eventId === SCENE_TRANSITION_EVENT_ID);
  line.variants.push({ id: sceneTransitionVariantId(dealerId, 'enter'), label: 'Dealer kommer in', priority: 0, triggerIds: [], assetId: line.variants[0].assetId, videoGenerationId: enter.id, selection: { rules: false, model: false, random: false } });
  validateProject(project);
  assert.equal(sceneTransitionClipsForDealer(project, inventory, dealerId).enter, enter);
  assert.deepEqual(sceneTransitionReferences(project, inventory, dealerId), { enter: { id: enter.id, sha256: enter.sha256 }, exit: null });
  assert.deepEqual(sceneTransitionReferences(project, inventory, 'photo-2b6f3f97bacb'), { enter: null, exit: null }, 'another dealer has empty slots');
  // The bound clip must still fit its slot: archived, another dealer's or a wrong situation gives null, never a neighbour.
  for (const change of [row => { row.classification.archived = true; }, row => { row.classification.dealerId = 'paow'; row.dealer = 'paow'; }, row => { row.classification.situation = 'exit'; }, row => { row.available = false; }]) {
    const changed = structuredClone(enter); change(changed);
    assert.equal(sceneTransitionClipsForDealer(project, { videos: [changed, exit] }, dealerId).enter, null);
  }
  // Same resolution as the shoe transitions: a legacy baseline holding a fitting clip counts when no slot standard is
  // saved, and a saved slot standard always wins, even when it names a clip that no longer fits.
  const legacy = ensureSeedEvent(addDealer(createEmptyProject(), dealerId, 'Kevin V3'), SCENE_TRANSITION_EVENT_ID);
  const legacyLine = legacy.lines.find(row => row.dealerId === dealerId && row.eventId === SCENE_TRANSITION_EVENT_ID);
  legacyLine.variants.find(row => row.id === legacyLine.baselineVariantId).videoGenerationId = exit.id;
  assert.equal(sceneTransitionClipsForDealer(legacy, inventory, dealerId).exit, exit, 'the baseline is the legacy standard');
  assert.equal(sceneTransitionClipsForDealer(legacy, inventory, dealerId).enter, null, 'the baseline fits only its own situation');
  legacyLine.variants.push({ id: sceneTransitionVariantId(dealerId, 'exit'), label: 'Dealer går ut', priority: 0, triggerIds: [], assetId: legacyLine.variants[0].assetId, videoGenerationId: enter.id, selection: { rules: false, model: false, random: false } });
  assert.equal(sceneTransitionClipsForDealer(legacy, inventory, dealerId).exit, null, 'a saved slot standard that does not fit is null, never the baseline');
  assert.throws(() => sceneTransitionVariantId(dealerId, 'sideways'));
});

test('a frozen package carries the slot only when its lines were captured, and v46 advertises the reader', () => {
  const without = nativeRoomMaterialFixture(), withScene = nativeRoomMaterialFixture({ sceneTransitions: ['enter'] });
  const options = f => ({ registeredDealers: f.presentation.registeredDealers, projectRevision: f.presentation.projectRevision });
  assert.equal(frozenPlaybackProject(without.presentation.playback, options(without)).events.some(event => event.id === SCENE_TRANSITION_EVENT_ID), false);
  const project = frozenPlaybackProject(withScene.presentation.playback, options(withScene));
  assert.equal(project.events.at(-1).id, SCENE_TRANSITION_EVENT_ID);
  assert.equal(project.lines.filter(line => line.eventId === SCENE_TRANSITION_EVENT_ID).length, 1);
  assert.equal(presentationCapabilitiesForVersion(46).sceneTransitions, 'full-scene-clips-v1');
  assert.equal(presentationCapabilitiesForVersion(45).sceneTransitions, undefined);
});

test('publication: bound, measured, silent whole-scene clips pass outside every budget; empty slots never block; sound or an unbound record is refused', () => {
  const baseline = resolve(nativeRoomMaterialFixture());
  const both = nativeRoomMaterialFixture({ sceneTransitions: ['enter', 'exit'] }), material = resolve(both);
  const scenes = both.records.filter(row => row.classification.eventId === SCENE_TRANSITION_EVENT_ID);
  assert.equal(scenes.length, 2);
  for (const row of scenes) assert.ok(material.media.some(ref => ref.id === row.id && ref.sha256 === row.sha256), 'the frozen material lists the clip');
  assert.equal(material.leadMs, baseline.leadMs, 'an 8 s entry is no part of the deal budget');
  assert.equal(material.cardMs, baseline.cardMs);
  assert.equal(material.media.length, baseline.media.length + 2);
  const onlyEnter = nativeRoomMaterialFixture({ sceneTransitions: ['enter'] });
  assert.equal(resolve(onlyEnter).media.length, baseline.media.length + 1, 'one empty direction blocks nothing');
  const loud = nativeRoomMaterialFixture({ sceneTransitions: ['enter'], sceneAudioEndUs: 1_000_000 });
  assert.throws(() => resolve(loud), denied('native_material_scene_audio'));
  // A frozen record is always referenced by some line; only the slot standard per direction (or the legacy
  // baseline) is admitted. A clip hanging on another variant is not a standard and is refused.
  const unbound = nativeRoomMaterialFixture({ sceneTransitions: ['enter'] });
  const line = unbound.presentation.playback.lines.find(row => row.eventId === SCENE_TRANSITION_EVENT_ID);
  const slot = line.variants.find(row => row.id === sceneTransitionVariantId('dragan', 'enter'));
  line.variants.push({ ...structuredClone(slot), id: 'dragan.transition.scene.alt', label: 'Alternativ' }); slot.videoGenerationId = null; unbound.recapture();
  assert.throws(() => resolve(unbound), denied('native_material_take_unrecognized'), 'a captured record that is no slot standard is not admitted');
  // The legacy baseline counts as the standard, exactly as for the shoe transitions.
  const legacy = nativeRoomMaterialFixture({ sceneTransitions: ['enter'] });
  const legacyLine = legacy.presentation.playback.lines.find(row => row.eventId === SCENE_TRANSITION_EVENT_ID);
  const legacySlot = legacyLine.variants.find(row => row.id === sceneTransitionVariantId('dragan', 'enter'));
  legacyLine.variants.find(row => row.id === legacyLine.baselineVariantId).videoGenerationId = legacySlot.videoGenerationId; legacySlot.videoGenerationId = null; legacy.recapture();
  assert.equal(resolve(legacy).media.length, baseline.media.length + 1);
});
