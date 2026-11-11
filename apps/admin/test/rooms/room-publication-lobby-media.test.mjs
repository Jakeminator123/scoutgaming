import test from 'node:test';
import assert from 'node:assert/strict';
import {cloudPresentationFixture} from '../fixtures/cloud-presentation.mjs';
import {defaultPresentationLane} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {validatePresentationPackage} from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import {withoutPresentationLanes} from '../../../../packages/presentation/contracts/retained-presentation.mjs';
import {withPackagePresentation} from '../../../../packages/presentation/server/presentation-package.mjs';
import {roomPresentationEffect,selectedRoomPresentation} from '../../../../packages/presentation/server/room-game-publication.mjs';
import {StudioStorageError,studioStorageFailure} from '../../../../packages/studio-registry/server/document-contract.mjs';
import {layerAssetPath} from '../../../../packages/presentation/contracts/layer-asset-contract.mjs';
import {removePresentationMaterial,replacePresentationMaterial} from '../../lib/material-replacement.mjs';

// Produktion 5 nov 2026 (jakobsspel): när dealerna fått lobbymedia (dealers[].lobby) svarade publish-room och
// Admins "Publicera igen" 503 studio_storage_unavailable. Spelbordets utsnitt (withoutPresentationLanes) behöll
// dealerns lobby men tog bort lobbybilden ur assets, så paketkontraktet nekade utsnittet med ett vanligt Error,
// som lagringslagret gjorde om till 503.
const operatorId = 'jakobsspel';
function portrait(n, dealerId, contentType) {
  const id = `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, sha256 = String(n % 10).repeat(64);
  const video = contentType.startsWith('video/');
  return {schemaVersion:1, id, role:'portrait', label:`${dealerId} · lobby${video ? 'loop' : 'bild'} v1`, sha256, size:4096, contentType,
    pathname:`croupier/media/portraits/${id}/${sha256}.${video ? 'mp4' : 'jpg'}`, width:video ? 540 : 720, height:video ? 540 : 720,
    ...(video ? {video:{fps:25, frames:75, durationMs:3000, hasAudio:false}} : {})};
}
/** Ett paket med en miljö per dealer; varje dealer har lobbybild och lobbyloop bundna. */
function lobbyPackage(dealerIds = ['vera-v1', 'kevin-v3']) {
  const lanes = dealerIds.map(dealerId => ({...defaultPresentationLane(dealerId), id:`${dealerId}-prov`}));
  const {presentation} = cloudPresentationFixture({lanes});
  dealerIds.forEach((dealerId, index) => {
    const still = portrait(index * 2 + 1, dealerId, 'image/jpeg'), loop = portrait(index * 2 + 2, dealerId, 'video/mp4');
    presentation.registeredDealers.find(row => row.id === dealerId).lobby = {still:still.id, loop:loop.id, source:{id:`00000000-0000-4000-8000-0000000001${String(index).padStart(2, '0')}`, sha256:'e'.repeat(64)}};
    presentation.assets.push(still, loop);
  });
  return validatePresentationPackage(presentation);
}
const lobbyIds = (presentation, dealerId) => {
  const {still, loop} = presentation.registeredDealers.find(row => row.id === dealerId).lobby;
  return [still, loop];
};

test('a retained package keeps each surviving dealer\'s lobbymedia and its portraits, and drops a removed dealer\'s', () => {
  const presentation = lobbyPackage();
  const whole = withoutPresentationLanes(presentation, []);
  assert.deepEqual(whole, presentation, 'nothing removed: the same valid package');
  const retained = withoutPresentationLanes(presentation, ['kevin-v3-prov']);
  assert.deepEqual(retained.registeredDealers.map(row => row.id), ['vera-v1']);
  assert.deepEqual(retained.registeredDealers[0].lobby, presentation.registeredDealers.find(row => row.id === 'vera-v1').lobby);
  assert.deepEqual(retained.assets.map(row => row.id).sort(), lobbyIds(presentation, 'vera-v1').sort(), 'vera-v1\'s portraits stay; kevin-v3\'s leave with him');
  assert.deepEqual(validatePresentationPackage(retained), retained);
});

test('a room whose dealer has lobbymedia gets its selected presentation and effect, so publish-room is not refused', () => {
  const presentation = lobbyPackage();
  const lanes = presentation.lanes.map(lane => lane.id), rooms = lanes.map((lane, index) => ({id:`bord-${index + 1}`, operatorId, presentationLaneId:lane}));
  const pack = {operatorId, revision:5, lanes, games:['blackjack'], tables:rooms.map(room => room.id), rooms, branding:withPackagePresentation({}, presentation, {allowExtended:true})};
  for (const [index, room] of rooms.entries()) {
    const dealerId = presentation.lanes[index].layers.dealer.default;
    const selected = selectedRoomPresentation(pack, room);
    assert.deepEqual(selected.lanes.map(lane => lane.id), [room.presentationLaneId]);
    assert.deepEqual(selected.registeredDealers.map(row => row.id), [dealerId]);
    assert.deepEqual(selected.assets.map(row => row.id).sort(), lobbyIds(presentation, dealerId).sort());
    const effect = roomPresentationEffect(pack, room);
    assert.equal(effect.dealerId, dealerId);
    assert.match(effect.presentationHash, /^[a-f0-9]{64}$/);
    assert.deepEqual(roomPresentationEffect(pack, room), effect, 'the effect is stable');
  }
});

test('a room projection the package contract refuses is 422 material, never a 503 storage outage', () => {
  const presentation = lobbyPackage(['vera-v1']);
  const room = {id:'bord-1', operatorId, presentationLaneId:presentation.lanes[0].id};
  const pack = {operatorId, revision:5, lanes:[room.presentationLaneId], games:['blackjack'], tables:[room.id], rooms:[room], branding:withPackagePresentation({}, presentation, {allowExtended:true})};
  // A frozen source whose lobby still is missing from its assets (as the old projection produced).
  const broken = structuredClone(presentation);
  broken.assets = broken.assets.filter(row => row.id !== broken.registeredDealers[0].lobby.still);
  let error;
  try { selectedRoomPresentation(pack, room, broken); } catch (caught) { error = caught; }
  assert.ok(error instanceof StudioStorageError);
  assert.equal(error.code, 'studio_room_game_material_unavailable');
  assert.equal(error.statusCode, 422);
  assert.equal(studioStorageFailure(error).statusCode, 422);
  assert.throws(() => roomPresentationEffect(pack, room, broken), {code:'studio_room_game_material_unavailable', statusCode:422});
});

// Ta bort ett tillåtet val (layer-asset-deletion.mjs) och Ersätt publicerar om bolaget med material-replacement.mjs.
// Samma fel som 5 november: paketet tappade dealernas lobbybilder ur assets och nekades med 422 studio_invalid_presentation.
test('removing or replacing a scene material keeps every registered dealer\'s lobbymedia, so the company can be published again', () => {
  const presentation = structuredClone(lobbyPackage(['vera-v1']));
  const background = (n, sha) => { const value = {schemaVersion:1, id:`eb000000-0000-4000-8000-00000000000${n}`, role:'background', label:`Bakgrund ${n}`,
    sha256:sha.repeat(64), size:128, contentType:'image/png', width:1920, height:1080}; return {...value, pathname:layerAssetPath(value)}; };
  const keep = background(7, 'c'), offered = background(1, 'b'), other = background(9, 'd');
  presentation.assets.push(keep, offered);
  const layer = presentation.lanes[0].layers.background;
  layer.allowed = [...new Set([...layer.allowed, keep.id, offered.id])]; layer.enabled = true; layer.default = keep.id; layer.mode = 'image';
  const offeredPackage = validatePresentationPackage(presentation), lobby = lobbyIds(offeredPackage, 'vera-v1');
  const removed = removePresentationMaterial(offeredPackage, offered);
  assert.equal(removed.lanes[0].layers.background.allowed.includes(offered.id), false);
  assert.equal(removed.lanes[0].layers.background.default, keep.id, 'the table shows the same background');
  assert.deepEqual(lobby.filter(id => removed.assets.some(row => row.id === id)), lobby, 'the lobby still and loop stay');
  const replaced = replacePresentationMaterial(offeredPackage, offered, other);
  assert.deepEqual(lobby.filter(id => replaced.assets.some(row => row.id === id)), lobby);
  assert.equal(replaced.lanes[0].layers.background.allowed.includes(other.id), true);
});
