import test from 'node:test';
import assert from 'node:assert/strict';
import { addDealer, createEmptyProject, defaultPresentationLane, validateProject } from '../../../packages/presentation/contracts/studio-model.mjs';
import { LOBBY_MEDIA_ROLE, LOBBY_MEDIA_PLANE, validateDealerLobbyMedia, lobbyMediaAssetIds, dealerLobbyAssets, lobbyMediaStatus } from '../../../packages/presentation/contracts/lobby-media.mjs';
import { MATERIAL_ROLES, UPLOAD_MATERIAL_ROLES, layerAssetPath, validateLayerAsset } from '../../../packages/presentation/contracts/layer-asset-contract.mjs';
import { validateFrozenRegisteredDealers, validatePresentationPackage, buildPresentationPackage } from '../../../packages/presentation/contracts/presentation-layers.mjs';
import { validatePublicOperatorRooms } from '../../../packages/presentation/contracts/operator-rooms-contract.mjs';
import { roomDealerPortrait } from '../../../packages/presentation/contracts/room-environment.mjs';
import { presentationCapabilitiesForVersion } from '../../../packages/presentation/capability-contract.mjs';
import { mergePresentation } from '../../../apps/studio/lib/rooms/presentation-room-api.mjs';
import { layerAssetReferences } from '../../../packages/studio-registry/server/layer-asset-lifecycle.mjs';

// Lobbymedia (capability v47): a dealer's lobby still and silent loop as `portrait` materials bound on the dealer,
// frozen with the package and projected to the public catalogue. Synthetic records; nothing here is a picture.
const uuid = n => `50000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const material = (n, extra) => { const row = { schemaVersion: 1, id: uuid(n), role: LOBBY_MEDIA_ROLE, sha256: String(n % 10).repeat(64), size: 4096, ...extra }; return { ...row, pathname: layerAssetPath(row) }; };
const stillOf = n => material(n, { label: `Kevin V3 · lobbybild v${n}`, contentType: 'image/jpeg', width: LOBBY_MEDIA_PLANE.still, height: LOBBY_MEDIA_PLANE.still });
const loopOf = n => material(n, { label: `Kevin V3 · lobbyloop v${n}`, contentType: 'video/mp4', width: LOBBY_MEDIA_PLANE.loop, height: LOBBY_MEDIA_PLANE.loop, video: { fps: 24, frames: 96, durationMs: 4000, hasAudio: false } });
const source = { id: uuid(9), sha256: 'a'.repeat(64) };
const invalidPresentation = error => error.message === 'studio_invalid_presentation' && error.statusCode === 422;
function projectWith(assets, lobby) {
  const project = addDealer(createEmptyProject(), 'kevin-v3', 'Kevin V3');
  const lane = defaultPresentationLane('kevin-v3'); lane.id = 'palma'; lane.label = 'Palma';
  project.lanes = [lane]; project.layerAssets = assets;
  if (lobby) project.dealers.find(row => row.id === 'kevin-v3').lobby = lobby;
  return project;
}

test('the portrait role: paths under portraits/, an image or a video, never uploaded by hand and never a layer', () => {
  assert.ok(MATERIAL_ROLES.includes('portrait')); assert.ok(!UPLOAD_MATERIAL_ROLES.includes('portrait'));
  const still = stillOf(1), loop = loopOf(2);
  assert.equal(still.pathname, `croupier/media/portraits/${still.id}/${still.sha256}.jpg`);
  assert.deepEqual(validateLayerAsset(still), still); assert.deepEqual(validateLayerAsset(loop), loop);
  assert.throws(() => layerAssetPath({ ...still, contentType: 'audio/wav' }), invalidPresentation, 'a portrait is a picture or a film');
  assert.throws(() => validateLayerAsset({ ...still, game: 'blackjack' }), invalidPresentation, 'a portrait belongs to a dealer, not a game');
  // Portrait paths take the same managed-media fence as the other material folders.
  assert.deepEqual(layerAssetReferences({ assets: [still, loop] }).paths, [still.pathname, loop.pathname].sort());
});

test('the dealer binding names a still, an optional loop and the base loop it came from; the status follows that source', () => {
  const still = stillOf(1), loop = loopOf(2), lobby = { still: still.id, loop: loop.id, source };
  assert.deepEqual(validateDealerLobbyMedia(lobby), lobby);
  assert.deepEqual(validateDealerLobbyMedia({ ...lobby, loop: null }).loop, null);
  assert.deepEqual(lobbyMediaAssetIds(lobby), [still.id, loop.id]); assert.deepEqual(lobbyMediaAssetIds({ ...lobby, loop: null }), [still.id]); assert.deepEqual(lobbyMediaAssetIds(null), []);
  for (const bad of [{ still: still.id, loop: null }, { ...lobby, loop: still.id }, { ...lobby, source: { id: source.id } }, { ...lobby, source: { ...source, sha256: 'x' } }, { ...lobby, still: 'kevin' }])
    assert.throws(() => validateDealerLobbyMedia(bad), error => error.code === 'studio_invalid_lobby_media' && error.statusCode === 422, JSON.stringify(bad));
  assert.deepEqual(dealerLobbyAssets(lobby, [still, loop]), { still, loop });
  assert.throws(() => dealerLobbyAssets(lobby, [{ ...still, role: 'illustration' }, loop]), /lobbybild/, 'the still must be a portrait material');
  assert.throws(() => dealerLobbyAssets(lobby, [still, { ...loop, video: { ...loop.video, hasAudio: true } }]), /tyst lobbyloop/, 'the loop is silent');
  assert.throws(() => dealerLobbyAssets(lobby, [still]), /tyst lobbyloop/, 'a missing loop material');
  assert.equal(lobbyMediaStatus(lobby, null), 'unavailable'); assert.equal(lobbyMediaStatus(null, { sha256: source.sha256 }), 'missing');
  assert.equal(lobbyMediaStatus(lobby, { sha256: source.sha256 }), 'current'); assert.equal(lobbyMediaStatus(lobby, { sha256: 'b'.repeat(64) }), 'stale');
});

test('a saved project binds lobbymedia on the dealer against the library and never lets a portrait be chosen as a layer', () => {
  const still = stillOf(1), loop = loopOf(2), lobby = { still: still.id, loop: loop.id, source };
  const project = projectWith([still, loop], lobby);
  assert.doesNotThrow(() => validateProject(project));
  assert.throws(() => validateProject(projectWith([still], lobby)), /dealers\[0\]\.lobby.*tyst lobbyloop/s, 'the loop must be in the library');
  assert.throws(() => validateProject(projectWith([{ ...still, role: 'illustration', contentType: 'image/webp', pathname: layerAssetPath({ ...still, role: 'illustration', contentType: 'image/webp' }) }, loop], lobby)), /dealers\[0\]\.lobby.*lobbybild/s);
  assert.throws(() => validateProject(projectWith([still, loop], { ...lobby, source: { id: 'nope', sha256: source.sha256 } })), /dealers\[0\]\.lobby.*grundloopen/s);
  const asLayer = projectWith([still, loop], lobby);
  asLayer.lanes[0].layers.background = { enabled: true, mode: 'image', default: still.id, allowed: [still.id] };
  assert.throws(() => validateProject(asLayer), /lanes\[0\]\.layers.*lobbymedia kan aldrig väljas/s);
});

test('frozen registered dealers carry the binding; the package keeps the portraits with the lanes\' materials and rejects a loose or wrong one', () => {
  const still = stillOf(1), loop = loopOf(2), lobby = { still: still.id, loop: loop.id, source };
  const registered = [{ id: 'kevin-v3', label: 'Kevin V3', idle: null, lobby }];
  assert.deepEqual(validateFrozenRegisteredDealers(registered, { dealerIds: ['kevin-v3'] })[0].lobby, lobby);
  assert.equal(Object.hasOwn(validateFrozenRegisteredDealers([{ id: 'kevin-v3', label: 'Kevin V3', idle: null }], { dealerIds: ['kevin-v3'] })[0], 'lobby'), false);
  assert.throws(() => validateFrozenRegisteredDealers([{ ...registered[0], lobby: { still: still.id } }], { dealerIds: ['kevin-v3'] }), invalidPresentation);
  const project = projectWith([still, loop], lobby);
  const pack = buildPresentationPackage(project, ['palma'], project.layerAssets, { registeredDealers: registered });
  assert.equal(pack.schemaVersion, 2); assert.deepEqual(pack.assets.map(row => row.id).sort(), [still.id, loop.id].sort(), 'the portraits travel with the package');
  assert.deepEqual(pack.registeredDealers[0].lobby, lobby);
  assert.deepEqual(validatePresentationPackage(pack), pack);
  // Without the binding the same portraits are loose material: the package refuses them, as any unused asset.
  assert.throws(() => validatePresentationPackage({ ...pack, registeredDealers: [{ id: 'kevin-v3', label: 'Kevin V3', idle: null }] }), invalidPresentation);
  // The still must be a portrait image and the loop a silent portrait film.
  assert.throws(() => validatePresentationPackage({ ...pack, assets: [{ ...still, role: 'illustration', contentType: 'image/webp', pathname: layerAssetPath({ ...still, role: 'illustration', contentType: 'image/webp' }) }, loop] }), invalidPresentation);
  assert.throws(() => validatePresentationPackage({ ...pack, assets: [still, { ...loop, video: { ...loop.video, hasAudio: true } }] }), invalidPresentation);
  // The reader: v47 advertises lobbymedia; v46 and older reject the role and the field by their exact validators.
  assert.equal(presentationCapabilitiesForVersion(47).lobbyMedia, 'dealer-portraits-v1'); assert.equal(presentationCapabilitiesForVersion(46).lobbyMedia, undefined);
});

test('the public catalogue carries portraits per room as material ids for the lobby\'s dealer card only', () => {
  const still = stillOf(1), loop = loopOf(2);
  const dealer = id => ({ id, label: id, presentation: 'layered', independentLayers: true, table: { enabled: false, default: null, allowed: [] }, background: { enabled: false, mode: 'baked', default: null, allowed: [] } });
  const room = { id: 'room-palma', name: 'Palma', laneId: 'palma-lane', presentation: { id: 'palma', label: 'Palma' }, dealerDefault: 'kevin-v3', dealers: [dealer('kevin-v3'), dealer('nora')],
    playUrl: '/play/blackjack?operator=north&table=room-palma', portraits: [{ id: 'kevin-v3', still: still.id, loop: loop.id }, { id: 'nora', still: still.id, loop: null }] };
  const catalogue = { schemaVersion: 1, operator: { slug: 'north', name: 'North' }, packageRevision: 7, rooms: [room] };
  const checked = validatePublicOperatorRooms(catalogue, { operatorSlug: 'north' });
  assert.deepEqual(checked.rooms[0].portraits, room.portraits);
  assert.deepEqual(roomDealerPortrait(checked.rooms[0], 'kevin-v3', 'north'), { image: `/api/presentation/layers/north/${still.id}`, clip: `/api/presentation/layers/north/${loop.id}` });
  assert.deepEqual(roomDealerPortrait(checked.rooms[0], 'nora', 'north'), { image: `/api/presentation/layers/north/${still.id}` }, 'no loop, no clip');
  assert.equal(roomDealerPortrait({ ...room, portraits: undefined }, 'kevin-v3', 'north'), undefined);
  for (const portraits of [[{ id: 'selma', still: still.id, loop: null }], [{ id: 'kevin-v3', still: 'kevin', loop: null }], [{ id: 'kevin-v3', still: still.id }], [{ id: 'kevin-v3', still: still.id, loop: null, url: '/x' }]])
    assert.throws(() => validatePublicOperatorRooms({ ...catalogue, rooms: [{ ...room, portraits }] }), /Invalid operator rooms/, JSON.stringify(portraits));
  const bare = validatePublicOperatorRooms({ ...catalogue, rooms: [(({ portraits, ...rest }) => rest)(room)] });
  assert.equal(Object.hasOwn(bare.rooms[0], 'portraits'), false);
});

test('merging a lane into the frozen package keeps every registered dealer\'s lobbymedia and lets a renewed one follow any lane\'s publication', () => {
  const stillV1 = stillOf(1), loopV1 = loopOf(2), stillV2 = stillOf(3), loopV2 = loopOf(4);
  const registeredWith = lobby => [{ id: 'kevin-v3', label: 'Kevin V3', idle: null, lobby }];
  const lobbyV1 = { still: stillV1.id, loop: loopV1.id, source }, lobbyV2 = { still: stillV2.id, loop: loopV2.id, source: { ...source, sha256: 'b'.repeat(64) } };
  const oldProject = projectWith([stillV1, loopV1], lobbyV1);
  const second = defaultPresentationLane('kevin-v3'); second.id = 'lounge'; second.label = 'Lounge'; oldProject.lanes.push(second);
  const old = buildPresentationPackage(oldProject, ['palma', 'lounge'], oldProject.layerAssets, { registeredDealers: registeredWith(lobbyV1) });
  // Palma is published again with new lobbymedia (the base loop changed); Lounge is preserved.
  const newProject = projectWith([stillV2, loopV2], lobbyV2); newProject.revision = 'rev-2';
  const selected = buildPresentationPackage(newProject, ['palma'], newProject.layerAssets, { registeredDealers: registeredWith(lobbyV2) });
  const merged = mergePresentation({ marker: 'current' }, selected, old);
  assert.deepEqual(merged.lanes.map(row => row.id), ['palma', 'lounge']);
  assert.deepEqual(merged.registeredDealers[0].lobby, lobbyV2, 'the preserved lane does not freeze the old pictures');
  assert.deepEqual(merged.assets.map(row => row.id).sort(), [stillV2.id, loopV2.id].sort(), 'the old portraits leave with their binding');
  assert.deepEqual(validatePresentationPackage(merged), merged);
  // A changed idle on a preserved dealer is still shared published data that needs full review.
  const idle = { id: uuid(7), sha256: 'c'.repeat(64), size: 4096, contentType: 'video/mp4', pathname: `croupier/media/dealers/kevin-v3/review/uploads/${uuid(7)}/${'c'.repeat(64)}.mp4`,
    classification: { dealerId: 'kevin-v3', eventId: 'idle.ready', kind: 'idle', role: 'standard', situation: '', label: 'Grundloop', notes: '', playback: 'once', compositing: { mode: 'green-screen', threshold: .23, softness: .15, despill: 0 } } };
  const changedIdle = buildPresentationPackage(newProject, ['palma'], newProject.layerAssets, { registeredDealers: [{ ...registeredWith(lobbyV2)[0], idle }] });
  assert.throws(() => mergePresentation({ marker: 'current' }, changedIdle, old), error => error.statusCode === 409 && error.code === 'studio_presentation_shared_dealer_conflict');
});
