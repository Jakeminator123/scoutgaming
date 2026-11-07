// En syntetisk snabbleverans (klippkarta, vila.json, filmad profil och små byte-klipp) i exakt det format som workerns
// leverans skriver och snabbimporten läser. Delas av importens prov (apps/admin/test/dealers/snabb-import.test.mjs) och
// workerns leveransprov (services/studio-worker/test/snabb.test.mjs). Ingen Neon, ingen Blob, inget nätverk.
import { createHash } from 'node:crypto';
import { STANDARD_FILM_BANK_ID, registeredFilmedProfileById } from '../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import { filmedTakePlacement } from '../../packages/presentation/contracts/filmed-bank-bindings.mjs';
import { speechSlotEventId } from '../../packages/presentation/contracts/speech-slot-bindings.mjs';
import { NATIVE_ROOM_SPEECH_SLOTS } from '../../packages/presentation/contracts/native-room-game-budget.mjs';

// En snabbleverans görs sedan 2026-11-07 på Standard 2 (STANDARD_FILM_BANK_ID); bank: INHERITED_FILM_BANK_ID ger en leverans ur
// en kedja från före Standard 2 (PAOW).
const hash = value => createHash('sha256').update(value).digest('hex');
const mp4 = (rel, omgjord = false) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.from(`syntetiskt klipp ${rel}${omgjord ? ' omgjord' : ''}`)]);

/**
 * {files: rel → bytes, v3: Set(rel med V3-manifest), leverans, klippkarta, vila, filmedProfile, dealerManifest}.
 * omgjorda: rel för klipp som har gjorts om (steget omgor): samma fack och namn, andra bytes.
 * vilosekvens: leveransen som workern skriver den sedan 2026-11-07: vila.json med rotation (vikt, fas, huvud, lugn per
 * rad) och en väntbit (25 rutor, fasen decide).
 */
export function syntheticSnabbDelivery(DEALER = { id: 'snabbtest', label: 'Snabbtest' }, { omgjorda = [], bank = STANDARD_FILM_BANK_ID, vilosekvens = false } = {}) {
  const standard = registeredFilmedProfileById(bank);
  const files = new Map(), v3 = new Set();
  const add = rel => { const bytes = mp4(rel, omgjorda.includes(rel)); files.set(rel, bytes); return { sha256: hash(bytes), size: bytes.length }; };
  const clips = [], takeSha = new Map();
  for (const take of standard.takes) {
    const slot = filmedTakePlacement(take), file = `snabb_${take.key.replace(':', '_')}.mp4`, bytes = add(`admin_export/klipp/${file}`);
    takeSha.set(take.key, bytes.sha256);
    clips.push({ file, slotId: `${slot.eventId}/${slot.situation}`, eventId: slot.eventId, situation: slot.situation, kind: 'action', startPose: take.startPose, endPose: take.endPose,
      takeKey: take.key, target: take.target, variant: take.variant || 'base', ...bytes, frames: take.frames, fps: 24, hasAudio: false });
  }
  for (const [situation, startPose, endPose, file] of [['to-shoe', 'VILA', 'REDO', 'snabb_vila_till_redo.mp4'], ['from-shoe', 'REDO', 'VILA', 'snabb_redo_till_vila.mp4']]) {
    clips.push({ file, slotId: `transition.shoe/${situation}`, eventId: 'transition.shoe', situation, kind: 'transition', startPose, endPose, ...add(`admin_export/klipp/${file}`), frames: 30, fps: 24 });
  }
  const idle = (file, extra) => ({ file, folder: 'vila', slotId: 'idle.ready/', eventId: 'idle.ready', situation: '', kind: 'idle', startPose: 'VILA', endPose: 'VILA', ...add(`vila/${file}`), fps: 24, ...extra });
  clips.push(idle('snabb_vila_andning_01.mp4', { frames: 48, role: 'standard', v3Manifest: 'vila/snabb_vila_andning_01.mp4.v3.json' }));
  v3.add('vila/snabb_vila_andning_01.mp4');
  clips.push(idle('snabb_vila_blick_01.mp4', { frames: 36, role: 'variant', behaviour: true }));
  clips.push(idle('snabb_vila_ler_01.mp4', { frames: 30, role: 'variant', behaviour: true }));
  if (vilosekvens) clips.push(idle('snabb_vila_vantbit-1_01.mp4', { frames: 25, role: 'variant', behaviour: true }));
  // Helscen: dealerplansversionen (grön, 1080×1920) laddas inte upp; helscensklippet 1920×1080 gör det.
  clips.push({ file: 'snabb_scen_enter_plan.mp4', slotId: 'transition.scene/enter', eventId: 'transition.scene', situation: 'enter', kind: 'transition', startPose: 'TOM', endPose: 'VILA',
    fullScene: false, width: 1080, height: 1920, ...add('admin_export/klipp/snabb_scen_enter_plan.mp4'), frames: 72, fps: 24 });
  clips.push({ file: 'snabb_scen_exit_full.mp4', folder: 'scen', slotId: 'transition.scene/exit', eventId: 'transition.scene', situation: 'exit', kind: 'transition', startPose: 'VILA', endPose: 'TOM',
    fullScene: true, width: 1920, height: 1080, ...add('scen/snabb_scen_exit_full.mp4'), frames: 72, fps: 24 });
  const gesture = { file: 'snabb_gest_mun_01.mp4', ...add('gest/snabb_gest_mun_01.mp4'), frames: 48, fps: 24, hasAudio: false, kind: 'speech', silentGesture: true };
  const speechSlots = NATIVE_ROOM_SPEECH_SLOTS.map(situation => {
    const eventId = speechSlotEventId(situation);
    return { slotId: `${eventId}/${situation}`, eventId, situation, lineId: situation, file: gesture.file, sha256: gesture.sha256, role: 'standard',
      classification: { label: gesture.file, notes: 'Tyst gest, platshållare.', dealerId: DEALER.id, kind: 'speech', eventId, situation, role: 'standard', playback: 'once', silentGesture: true } };
  });
  const filmedProfile = { version: standard.version, id: 'factory-snabb-0001', game: standard.game, derivedFrom: standard.id, plane: standard.plane, card: standard.card, positions: standard.positions, tracks: standard.tracks,
    takes: standard.takes.map(take => ({ ...take, sha256: takeSha.get(take.key), repositoryPath: `dealer-factory/snabb/snabb_${take.key.replace(':', '_')}.mp4` })) };
  const behaviours = ['vila/snabb_vila_blick_01.mp4', 'vila/snabb_vila_ler_01.mp4', ...(vilosekvens ? ['vila/snabb_vila_vantbit-1_01.mp4'] : [])];
  const klippkarta = { schemaVersion: 1, dealer: 'snabb', adminDealerId: DEALER.id, profileId: filmedProfile.id, derivedFrom: standard.id, counts: { clips: clips.length, behaviours: behaviours.length },
    vila: ['snabb_vila_andning_01.mp4'], behaviours, clips, gesture, speechSlots };
  const vila = { schemaVersion: 1, dealer: 'snabb', ...(vilosekvens ? { rotation: { base: { weight: 30 } } } : {}), variants: [
    { file: 'snabb_vila_blick_01.mp4', description: 'Blickar åt sidan', use: 'automatic', automatic: { averageEveryMs: 45000, jitterMs: 15000, cooldownMs: 30000, maxPerMinute: 1 },
      ...(vilosekvens ? { rotation: { weight: 8, phase: 'any', head: true, calm: false } } : {}) },
    { file: 'snabb_vila_ler_01.mp4', use: 'manual' },
    ...(vilosekvens ? [{ file: 'snabb_vila_vantbit-1_01.mp4', description: 'Väntar: andas djupt', use: 'automatic', automatic: { averageEveryMs: 30000, jitterMs: 10000, cooldownMs: 20000, maxPerMinute: 2 },
      rotation: { weight: 10, phase: 'decide', head: false, calm: true } }] : [])] };
  const dealerManifest = { tool: 'dealer-factory 1.7.0' };
  const leverans = { schema: 'snabb-leverans/1', namn: 'snabb', prov: false,
    json: [['klippkarta.json', 'klippkarta.json'], ['vila.json', 'vila.json'], ['admin_export/filmed_profile.json', 'filmed-profile.json'], ['dealer_manifest.json', 'dealer-manifest.json']].map(([rel, artifact]) => ({ rel, artifact })),
    klipp: [...files].sort(([a], [b]) => a.localeCompare(b)).map(([rel, bytes]) => ({ rel, sha256: hash(bytes), size: bytes.length, artifact: `${hash(bytes)}.mp4`, ...(v3.has(rel) ? { v3: `${hash(bytes)}.v3.json` } : {}) })) };
  return { files, v3, leverans, klippkarta, vila, filmedProfile, dealerManifest };
}
