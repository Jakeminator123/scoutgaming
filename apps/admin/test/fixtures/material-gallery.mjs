// Ett litet bibliotek för materialgalleriets prov: bord A i biblioteket två gånger och hos en dealer, Svarta bordet
// målat på bord A, ett 3D-bord i fel mått, en bakgrund i en publicerad scen med ett rörelseklipp, ett för litet panorama,
// en film utan scen, skon och lobbymedia (en som dealern visar, en som ingen visar).
import { STANDARD_FILM_BANK_ID, registeredTableStandard } from '../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';

// Bord A är filmbankens registrerade standardbord (registry.mjs), så att fixturen följer med när bordet byts.
export const STANDARD_SHA = registeredTableStandard(STANDARD_FILM_BANK_ID).tableSha256;
export const STANDARD_2 = 'kevin-astrid2-99d6447b';
const sha = letter => letter.repeat(64);
const asset = (id, role, label, extra = {}) => ({ schemaVersion: 1, id, role, label, contentType: 'image/png', width: 1920, height: 1080,
  pathname: `croupier/media/${role}/${id}.png`, sha256: sha(id[0]), size: 4096, ...extra });
const video = { contentType: 'video/mp4', width: 1280, height: 720 };

export const assets = [
  asset('bordA', 'table', 'Bord A', { width: 2048, height: 928, sha256: STANDARD_SHA }),
  asset('bordA2', 'table', 'Bord A v2', { width: 2048, height: 928, sha256: STANDARD_SHA }),
  asset('svart', 'table', 'Svarta bordet', { width: 2048, height: 928, sha256: sha('5') }),
  asset('robot', 'table', 'Robot · 3D-bord v2 (V3)', { sha256: sha('7') }),
  asset('hall', 'background', 'Hall', { height: 1440 }),
  asset('pano', 'background', 'la panorama', { width: 1774, height: 887 }),
  asset('gardin', 'background', 'Hall · gardin', video),
  asset('film', 'background', 'Film', { ...video, sha256: sha('f') }),
  asset('sko', 'detail', 'Sko', { width: 480, height: 400 }),
  asset('still', 'portrait', 'Vera · lobbybild v2', { contentType: 'image/jpeg', width: 720, height: 720 }),
  asset('old', 'portrait', 'Märta · lobbybild v1', { width: 720, height: 720, sha256: sha('0') }),
];
const layer = id => ({ default: id, allowed: [id], enabled: true });
export const lanes = [
  { id: 'vera-hall', label: 'Vera · Hall', layers: { background: { ...layer('hall'), mode: 'image' }, table: layer('bordA'), dealer: layer('vera') },
    composition: { details: [{ kind: 'sko', assetId: 'sko' }] }, backgroundExperience: { backgroundId: 'hall', media: [{ assetId: 'gardin' }] } },
  { id: 'astrid-svart', label: 'Astrid · Svart', layers: { background: { ...layer('pano'), mode: 'image' }, table: layer('svart'), dealer: layer('astrid-6') }, composition: null },
];
export const project = { dealers: [{ id: 'vera', label: 'Vera', lobby: { still: 'still' } }, { id: 'astrid-6', label: 'Astrid' }], lanes, layerAssets: assets };
const studio = (id, label, sha256, recipeId, method) => ({ kind: 'studio-material', id, role: 'table', label, contentType: 'image/png', width: 2048, height: 928, sha256,
  manifest: { kind: 'table', provenance: { recipeId, recipeVersion: 1 }, placements: [{ filmBank: STANDARD_2, method }] } });
export const states = [{ dealer: { id: 'robot', label: 'Orbit' }, versions: [], materials: [
  studio('m-bordA', 'Bord A (V3, placering)', STANDARD_SHA, 'djup-bord-k16-tryck', 'uppmätt'),
  studio('m-svart', 'Svarta bordet', sha('5'), 'miljo-v6-svarta-bordet', 'förslag'),
  // En biblioteksfil som dealerns svar också listar är inte dealerns sparade material.
  { ...assets[4] },
] }];
// Katalogens listor för det publicerade spelbordet (lib/material-shown.mjs): förvalen, skon och rörelseklippet visas.
export const SHOWN = Object.freeze(['bordA', 'gardin', 'hall', 'sko']);
export const rooms = [{ id: 'r1', name: 'Bord 1', compositionId: 'vera-hall', state: 'live', published: true, shownMaterials: [...SHOWN], pausedMaterials: [] },
  { id: 'r2', name: 'Gammalt', compositionId: 'astrid-svart', state: 'archived' }];
export const operators = [{ id: 'o', name: 'Bolaget', archivedAt: null, packageLanes: ['vera-hall'] }, { id: 'stängt', archivedAt: 5, packageLanes: ['astrid-svart'] }];
