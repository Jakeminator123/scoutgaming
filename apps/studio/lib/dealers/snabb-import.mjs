// Snabbimport: dealerns del av en snabbleverans in i Admin, på servern. Samma steg som robot-import.mjs
// (services/studio-worker/pipelines/snabblage/skript/robot-import.mjs: dealers, clips, timing, bindings och fit med
// --fit identity), men med Admins egna serverfunktioner i stället för HTTP med en webbläsarsession. Scenens material,
// miljö, Forge, bolag och spelbord ingår inte.
//
// Leveransen ligger i jobbets mapp i privat Blob (croupier/jobs/<id>/artifacts/, skriven av workerns steg klippkarta,
// services/studio-worker/pipelines/snabblage/lib/leverans.mjs): leverans.json (snabb-leverans/1), klippkarta.json,
// vila.json (valfri), filmed-profile.json, dealer-manifest.json (valfri) och varje klipp som <sha256>.mp4.
//
// En Admin-route anropar run() om och om igen tills done är sant. Varje anrop läser om leveransen och Admins läge och
// fortsätter från första ofärdiga steg: dealer → clips → timing → bindings → fit → klar. Inget nytt arbete startas när
// budgeten är slut (det första skrivande arbetet i ett anrop startar alltid, så att varje anrop kommer framåt).
// Varje skrivning har samma vakter som Admins handlers: scope, readiness, CAS, aktiv dealer och mutationslås.
// Server only.
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { canonicalStudioJson, StudioStorageError, validateActor, validateStudioScope } from '../../../../packages/studio-registry/server/document-contract.mjs';
import { isStudioJobId, studioJobBlobKey } from '../../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { requireSavedVideoDealer } from '../../../../packages/studio-registry/server/video-dealer-registration.mjs';
import { assertStudioMediaStorageType } from '../../../../packages/studio-registry/server/stored-media-types.mjs';
import { mediaHeaderMatches } from '../../../../packages/shared/media-file-types.mjs';
import { StudioError } from '../../../../packages/shared/studio-error.mjs';
import { addDealer, validateProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { isActiveDealerId, isDealerId } from '../../../../packages/presentation/contracts/dealer-identity.mjs';
import { MAX_VIDEO_BYTES, validateVideoMetadata } from '../../../../packages/presentation/contracts/video-intake.mjs';
import { DEFAULT_DEALER_COMPOSITING } from '../../../../packages/presentation/contracts/dealer-compositing.mjs';
import { clipFitEligible } from '../../../../packages/presentation/contracts/clip-fit-status.mjs';
import { SCENE_TRANSITION_COMPOSITING, SCENE_TRANSITION_PLANE, isSceneTransitionEvent } from '../../../../packages/presentation/contracts/scene-transitions.mjs';
import { bindNativeFilmedBank, filmedTakePlacement } from '../../../../packages/presentation/contracts/filmed-bank-bindings.mjs';
import { bindSpeechSlotStandard } from '../../../../packages/presentation/contracts/speech-slot-bindings.mjs';
import { NATIVE_ROOM_SPEECH_SLOTS } from '../../../../packages/presentation/contracts/native-room-game-budget.mjs';
import { movingSpeechBanksAllowed } from '../../../../packages/presentation/contracts/dealer-speech-profile.mjs';
import { ownDealerIdle } from '../../../../packages/presentation/runtime/registered-idle.mjs';
import { createRegisteredIdlePolicy } from '../../../../packages/presentation/runtime/registered-idle-policy.mjs';
import { MAX_IDLE_VARIANTS, validateIdlePolicy } from '../../../../packages/presentation/runtime/idle-policy.mjs';
import { getPrivateMedia, mediaBlobPath, putPrivateMedia, validatePrivateMedia } from '../cloud-media-store.mjs';
import { assertNativeMediaReadiness } from '../native-media-readiness.mjs';
import { PRESENTATION_RUNTIME_UPDATE_REQUIRED } from '../presentation-runtime-readiness.mjs';
import { createDealerForgeService, ForgeError } from './dealer-forge-service.mjs';
import { changeDealerFilmedProfile, importedFilmedProfile } from './dealer-filmed-profile.mjs';

export const SNABB_LEVERANS_SCHEMA = 'snabb-leverans/1';
/** Leveransens JSON-filer: relativ sökväg i dealerns mapp → namn i jobbets mapp (samma tabell som workerns leverans.mjs). */
export const SNABB_LEVERANS_JSON = Object.freeze({
  'klippkarta.json': 'klippkarta.json', 'vila.json': 'vila.json', 'admin_export/filmed_profile.json': 'filmed-profile.json', 'dealer_manifest.json': 'dealer-manifest.json',
});
export const SNABB_IMPORT_PHASES = Object.freeze(['dealer', 'clips', 'timing', 'bindings', 'fit', 'klar']);
const PHASE_LABEL = Object.freeze({ dealer: 'dealern', clips: 'klippen', timing: 'speltiden', bindings: 'kopplingarna', fit: 'passningen', klar: 'klar', leverans: 'leveransen' });

/** Felet som importen kastar: en fast kod (studio_snabb_import_*), en kort svensk detalj och aldrig en stack eller hemlighet. */
export class SnabbImportError extends Error {
  // cause (inte uppräkningsbar) är bara till för serverns logg; svaret ska byggas av code, detail, reason och phase.
  constructor(code, statusCode = 422, detail = '', { reason = null, phase = null, problems = null, cause } = {}) {
    super(code, cause === undefined ? undefined : { cause });
    this.name = 'SnabbImportError';
    this.code = code;
    this.statusCode = statusCode;
    this.detail = String(detail ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 400);
    if (reason) this.reason = reason;
    if (phase) this.phase = phase;
    if (problems?.length) this.problems = problems.slice(0, 40).map(row => String(row).slice(0, 200));
  }
}
const invalid = (detail, problems) => { throw new SnabbImportError('studio_snabb_import_invalid', 422, detail, { problems }); };
const missing = detail => { throw new SnabbImportError('studio_snabb_import_missing', 404, detail); };
const conflict = detail => { throw new SnabbImportError('studio_snabb_import_conflict', 409, detail); };
// Inom Admins transaktioner överlever bara StudioStorageError reposets sanering (samma som handlers).
const fail = (code, statusCode = 503) => { throw new StudioStorageError(code, statusCode); };

const SHA = /^[a-f0-9]{64}$/;
const MP4_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.mp4$/;
const REL = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const JSON_LIMIT = 8 * 1024 * 1024;
const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const clone = value => structuredClone(value);
const same = (a, b) => { try { return canonicalStudioJson(a ?? null) === canonicalStudioJson(b ?? null); } catch { return false; } };
const sha256Of = bytes => createHash('sha256').update(bytes).digest('hex');
const listText = (rows, max = 5) => `${rows.slice(0, max).join(' · ')}${rows.length > max ? ` (+${rows.length - max} till)` : ''}`;

/** Deterministiskt UUID (version 5, variant 8–b) per dealer, sha256, händelse, situation och typ: ett nytt försök
 *  registrerar samma post i stället för en kopia (samma mönster som Forges forgeUuid). */
export function snabbMediaId(item) {
  const c = item.classification;
  const hex = sha256Of(`snabb-import:${canonicalStudioJson([c.dealerId, item.sha256, c.eventId, c.situation ?? '', c.kind])}`);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${((Number.parseInt(hex[16], 16) & 3) | 8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// --- Leveransens förteckning -----------------------------------------------------------------------
/** leverans.json: {schema, namn, prov:false, json:[{rel, artifact}], klipp:[{rel, sha256, size, artifact, v3?}]}. */
export function snabbLeveransIndex(leverans) {
  if (!isObject(leverans) || leverans.schema !== SNABB_LEVERANS_SCHEMA) invalid(`leverans.json har inte schemat ${SNABB_LEVERANS_SCHEMA}.`);
  if (leverans.prov === true) invalid('Leveransen kommer från ett provläge och har inga klipp. Kör klippkartan skarpt först.');
  if (leverans.prov !== false || !Array.isArray(leverans.json) || !Array.isArray(leverans.klipp) || leverans.json.length > 8 || leverans.klipp.length > 500) invalid('leverans.json har inte fälten prov, json och klipp.');
  const json = new Map(), klipp = new Map();
  for (const row of leverans.json) {
    if (!isObject(row) || !Object.hasOwn(SNABB_LEVERANS_JSON, row.rel) || row.artifact !== SNABB_LEVERANS_JSON[row.rel] || json.has(row.rel)) invalid('leverans.json: okänd eller dubblerad JSON-fil.');
    json.set(row.rel, row.artifact);
  }
  for (const rel of ['klippkarta.json', 'admin_export/filmed_profile.json']) if (!json.has(rel)) invalid(`leverans.json saknar ${rel}.`);
  for (const row of leverans.klipp) {
    const ok = isObject(row) && typeof row.rel === 'string' && REL.test(row.rel) && row.rel.endsWith('.mp4') && SHA.test(row.sha256 ?? '')
      && Number.isSafeInteger(row.size) && row.size >= 16 && row.size <= MAX_VIDEO_BYTES && row.artifact === `${row.sha256}.mp4`
      && (row.v3 === undefined || row.v3 === `${row.sha256}.v3.json`);
    if (!ok) invalid(`leverans.json: klippraden ${typeof row?.rel === 'string' ? row.rel.slice(0, 120) : '?'} är ogiltig.`);
    if (klipp.has(row.rel)) invalid(`leverans.json: ${row.rel} står två gånger.`);
    klipp.set(row.rel, { rel: row.rel, sha256: row.sha256, size: row.size, artifact: row.artifact, ...(row.v3 ? { v3: row.v3 } : {}) });
  }
  return { namn: typeof leverans.namn === 'string' ? leverans.namn : null, json, klipp };
}

// --- Planen (ren funktion; samma regler som robot-import.mjs) ----------------------------------------
const ADMIN_AUTOMATIC = Object.freeze({ averageEveryMs: 25000, jitterMs: 5000, cooldownMs: 15000, maxPerMinute: 3 });
const VILA_USES = ['automatic', 'manual', 'openclaw'];

function checkedDealer(dealer) {
  if (!isObject(dealer) || !isDealerId(dealer.id)) invalid('Dealer-id ska vara små bokstäver/siffror med bindestreck, högst 40 tecken.');
  if (typeof dealer.label !== 'string' || !dealer.label.trim() || dealer.label.length > 120 || /[\u0000-\u001f\u007f]/.test(dealer.label)) invalid('Ange dealerns visningsnamn (1–120 tecken).');
  return Object.freeze({ id: dealer.id, label: dealer.label.trim() });
}

/**
 * Planen för dealerns del av leveransen: vilka klipp som registreras (med klassning och artefakt i jobbets mapp),
 * grundloopar, vilovarianter, skoövergångar, tysta gester och identitetspassningen. Kastar studio_snabb_import_invalid
 * med en svensk detalj (och problems) när leveransen inte håller. Läser inget och skriver inget.
 */
export function planSnabbImport({ dealer, leverans, klippkarta, vila = null, filmedProfile, dealerManifest = null } = {}) {
  const D = checkedDealer(dealer);
  const index = snabbLeveransIndex(leverans);
  const problems = [], warnings = [];
  const problem = message => problems.push(message), warning = message => warnings.push(message);

  // Struktur först: resten av planen läser fälten utan vidare kontroller.
  if (!isObject(klippkarta) || !Array.isArray(klippkarta.clips) || klippkarta.clips.length > 400) invalid('klippkarta.json saknar listan clips.');
  if (klippkarta.speechSlots !== undefined && (!Array.isArray(klippkarta.speechSlots) || klippkarta.speechSlots.length > 40)) invalid('klippkarta.json: speechSlots ska vara en lista.');
  if (!isObject(filmedProfile) || !Array.isArray(filmedProfile.takes) || filmedProfile.takes.length > 128 || !isObject(filmedProfile.plane)) invalid('filmed-profile.json saknar takes eller plane.');
  if (vila !== null && !isObject(vila)) invalid('vila.json ska vara ett objekt.');
  if (dealerManifest !== null && !isObject(dealerManifest)) invalid('dealer-manifest.json ska vara ett objekt.');
  const KK = { ...klippkarta, speechSlots: klippkarta.speechSlots ?? [] };
  const FP = filmedProfile;
  const shape = [];
  for (const [i, c] of KK.clips.entries()) {
    const ok = isObject(c) && typeof c.file === 'string' && MP4_FILE.test(c.file) && (c.folder === undefined || typeof c.folder === 'string' && REL.test(c.folder))
      && typeof c.eventId === 'string' && (c.situation === undefined || typeof c.situation === 'string') && typeof c.kind === 'string' && typeof c.slotId === 'string'
      && SHA.test(c.sha256 ?? '') && Number.isSafeInteger(c.size) && c.size >= 16 && c.size <= MAX_VIDEO_BYTES && Number.isSafeInteger(c.frames) && c.frames > 0
      && (c.v3Manifest === undefined || c.v3Manifest === null || typeof c.v3Manifest === 'string');
    if (!ok) shape.push(`clips[${i}] ${typeof c?.file === 'string' ? c.file.slice(0, 80) : ''}`.trim());
  }
  for (const [i, s] of KK.speechSlots.entries()) {
    if (!isObject(s) || typeof s.slotId !== 'string' || typeof s.eventId !== 'string' || typeof s.situation !== 'string' || typeof s.file !== 'string'
      || !(MP4_FILE.test(s.file) || REL.test(s.file) && s.file.endsWith('.mp4')) || !SHA.test(s.sha256 ?? '') || (s.classification !== undefined && !isObject(s.classification))) shape.push(`speechSlots[${i}]`);
  }
  const G = KK.gesture;
  if (KK.speechSlots.length && (!isObject(G) || typeof G.file !== 'string' || !MP4_FILE.test(G.file) || !SHA.test(G.sha256 ?? '') || !Number.isSafeInteger(G.size) || G.size < 16 || !Number.isSafeInteger(G.frames) || G.frames < 1)) shape.push('gesture');
  for (const [i, t] of FP.takes.entries()) if (!isObject(t) || typeof t.key !== 'string' || typeof t.target !== 'string' || !SHA.test(t.sha256 ?? '') || !Number.isSafeInteger(t.frames)) shape.push(`takes[${i}]`);
  const plane = FP.plane;
  if (![plane.width, plane.height].every(n => Number.isSafeInteger(n) && n >= 16 && n <= 8192) || !Number.isFinite(plane.fps) || plane.fps <= 0) shape.push('plane');
  if (shape.length) invalid(`Leveransens JSON har ogiltiga rader: ${listText(shape)}.`, shape);

  const factoryVersion = String(dealerManifest?.tool ?? '').match(/(\d+\.\d+\.\d+)/)?.[1] ?? '?';
  const NOTES = `Dealer Factory v${factoryVersion}, profil ${KK.profileId}. Ingen visuell acceptans.`;
  const prefix = new RegExp(`^${String(KK.dealer ?? D.id).replace(/[^a-z0-9-]/gi, '')}_`);
  const clipName = file => file.replace(prefix, '').replace(/\.mp4$/, '');
  // Utan mapp ligger klippet i admin_export/klipp/, annars i <folder>/; gesterna i gest/ (samma som leverans.mjs).
  const clipRel = c => (c.folder ? `${c.folder}/${c.file}` : `admin_export/klipp/${c.file}`);
  const gestRel = file => (file.includes('/') ? file : `gest/${file}`);
  function clipClassification(c) {
    const kind = c.kind === 'transition' ? 'action' : c.kind;
    // Dealer kommer in / går ut (transition.scene) är ett helscensklipp: alltid opakt och utan poskedja.
    const scene = isSceneTransitionEvent(c.eventId);
    return { label: `${D.label} · ${clipName(c.file)} · ${c.sha256.slice(0, 8)}`.slice(0, 120), notes: NOTES, dealerId: D.id, kind, eventId: c.eventId,
      situation: c.situation ?? '', role: ['i', 'v', 'iv'].includes(c.variant) ? 'alternative' : 'standard', playback: 'once',
      compositing: scene ? { ...SCENE_TRANSITION_COMPOSITING } : { ...DEFAULT_DEALER_COMPOSITING }, ...(kind === 'action' && !scene ? { startPose: c.startPose, endPose: c.endPose } : {}) };
  }

  // Vila: grundloopen = klippkartans vila[0] (eller vila.json base), beteendeklippen (behaviour: true / role variant) blir
  // idle.ready-varianter i vilopolicyn. vila.json sätter description, use och automatic per fil.
  const isBehaviour = c => c?.behaviour === true;
  const behaviourWords = file => clipName(file).replace(/^(?:vila|idle)_/, '').replace(/_\d+$/, '').replace(/[-_]+/g, ' ').trim().slice(0, 80);
  function vilaItem({ file, rel, sha256, size, frames, role, row = {}, at, v3Manifest = null }) {
    const use = role === 'variant' ? (row.use ?? 'automatic') : null;
    if (role === 'variant' && !VILA_USES.includes(use)) problem(`vila ${at}: use ${use}; importen binder automatic, manual eller openclaw`);
    const description = String(row.description ?? (role === 'variant' ? behaviourWords(file) : '')).trim();
    if (description.length > 80 || /[\u0000-\u001f\u007f-\u009f]/.test(description)) problem(`vila ${at}: description högst 80 tecken utan kontrolltecken`);
    if (role === 'variant' && use === 'openclaw' && !description) problem(`vila ${at}: OpenClaw kräver en description`);
    const automatic = use === 'automatic' ? { ...ADMIN_AUTOMATIC, ...(isObject(row.automatic) ? row.automatic : {}) } : null;
    if (row.automatic !== undefined && use !== 'automatic') warning(`vila ${at}: automatic gäller bara use "automatic" och läses inte`);
    for (const key of ['startPose', 'endPose']) if (row[key] !== undefined && row[key] !== 'VILA') problem(`vila ${at}: ${key} ska vara VILA`);
    const sha = SHA.test(sha256 ?? '') ? sha256 : '0'.repeat(64);
    return { key: `vila:${file}`, rel, sha256: sha, size, frames, fps: 24, slotId: 'idle.ready/', variant: null, vila: role, use, automatic, description, v3Manifest,
      classification: { label: `${D.label} · ${clipName(file)} · ${sha.slice(0, 8)}`.slice(0, 120),
        notes: `${NOTES}${description ? ` Vila: ${description}` : ''}`.slice(0, 1500), dealerId: D.id, kind: 'idle', eventId: 'idle.ready',
        situation: '', role: role === 'base' ? 'standard' : 'alternative', playback: 'once', compositing: { ...DEFAULT_DEALER_COMPOSITING } } };
  }
  function readVila() {
    const out = { base: [], overrides: new Map(), extra: [] };
    if (!vila) return out;
    const doc = vila;
    if (doc.schemaVersion !== 1) problem('vila.json: schemaVersion ska vara 1');
    for (const key of Object.keys(doc)) if (!['schemaVersion', 'dealer', 'base', 'variants', 'note'].includes(key)) warning(`vila.json: okänt fält ${key} läses inte`);
    if (doc.dealer !== undefined && doc.dealer !== KK.dealer) warning(`vila.json: dealer "${doc.dealer}", klippkartans "${KK.dealer}"`);
    if (doc.variants !== undefined && !Array.isArray(doc.variants)) { problem('vila.json: variants ska vara en lista'); return out; }
    const allowed = ['file', 'weight', 'sha256', 'size', 'frames', 'fps', 'width', 'height', 'hasAudio', 'startPose', 'endPose', 'description', 'use', 'automatic'];
    const inKK = new Map(KK.clips.map(c => [c.file, c]));
    const check = (row, at) => {
      if (!isObject(row) || typeof row.file !== 'string' || !MP4_FILE.test(row.file)) { problem(`vila.json ${at}: ett objekt med file (MP4-filnamn utan mappar)`); return false; }
      for (const key of Object.keys(row)) if (!allowed.includes(key)) warning(`vila.json ${at}: okänt fält ${key} läses inte`);
      if (row.fps !== undefined && row.fps !== 24) problem(`vila.json ${at}: fps ${row.fps}, kräver 24`);
      if (row.hasAudio !== undefined && row.hasAudio !== false) problem(`vila.json ${at}: hasAudio ska vara false`);
      const clip = inKK.get(row.file);
      if (clip) {
        if (clip.eventId !== 'idle.ready') { problem(`vila.json ${at}: ${row.file} är inget idle.ready-klipp i klippkartan`); return false; }
        for (const key of ['sha256', 'size', 'frames']) if (row[key] !== undefined && row[key] !== clip[key]) problem(`vila.json ${at}: ${key} avviker från klippkartan`);
      } else {
        if (!SHA.test(row.sha256 ?? '')) problem(`vila.json ${at}: sha256 saknas (${row.file} står inte i klippkartan)`);
        if (!Number.isSafeInteger(row.size) || row.size < 16) problem(`vila.json ${at}: size (byte) saknas`);
        if (!Number.isSafeInteger(row.frames) || row.frames < 5) problem(`vila.json ${at}: frames saknas (minst 5 rutor)`);
      }
      return true;
    };
    const baseRows = Array.isArray(doc.base) ? doc.base : doc.base ? [doc.base] : [];
    out.base = baseRows.filter((row, i) => check(row, `base[${i}]`));
    if (out.base.length > 4) problem('vila.json: base tar 1–4 grundloopar');
    const weights = out.base.map(row => row.weight);
    if (weights.some(w => w !== undefined && (!Number.isInteger(w) || w < 1 || w > 100))) problem('vila.json: base[].weight ska vara ett heltal 1–100');
    if (weights.every(w => w !== undefined) && weights.length && weights.reduce((a, b) => a + b, 0) !== 100) problem('vila.json: base[].weight ska summera till 100');
    for (const [i, row] of (doc.variants ?? []).entries()) {
      if (!check(row, `variants[${i}]`)) continue;
      if (out.base.some(b => b.file === row.file)) { problem(`vila.json: ${row.file} står både i base och variants`); continue; }
      if (inKK.has(row.file)) out.overrides.set(row.file, row); else out.extra.push(row);
    }
    return out;
  }
  const VILA = readVila();
  const isVariantClip = c => c.role === 'variant' || (c.role === undefined && isBehaviour(c));
  const IDLE_CLIPS = KK.clips.filter(c => c.eventId === 'idle.ready');
  const BEHAVIOURS = IDLE_CLIPS.filter(isVariantClip);
  for (const listed of Array.isArray(KK.behaviours) ? KK.behaviours : []) if (!KK.clips.some(c => clipRel(c) === listed && isBehaviour(c))) problem(`klippkartans behaviours nämner ${listed}, men inget klipp med behaviour: true har den filen`);
  for (const c of IDLE_CLIPS) {
    if (c.kind !== 'idle' || (c.situation ?? '') !== '') problem(`${c.file}: idle.ready-klipp ska vara kind idle utan situation`);
    if (c.role !== undefined && !['standard', 'variant'].includes(c.role)) problem(`${c.file}: role ${c.role}, väntat standard eller variant`);
    if (c.startPose !== 'VILA' || c.endPose !== 'VILA') problem(`${c.file}: viloklippet ska börja och sluta i VILA`);
  }

  // Planerade klipp: grundlooparna först, sedan klippkartan, vilovarianterna och gesterna.
  const kkPlan = c => ({ key: `clip:${c.file}`, rel: clipRel(c), sha256: c.sha256, size: c.size, frames: c.frames, fps: c.fps, slotId: c.slotId, variant: c.variant ?? null,
    v3Manifest: c.v3Manifest ?? null, classification: clipClassification(c), ...(isSceneTransitionEvent(c.eventId) ? { fullScene: true } : {}) });
  // Helscen binds bara som det opaka helscensklippet 1920×1080; klippkartans dealerplansversion laddas inte upp.
  const fullSceneClip = c => c.fullScene === true && c.width === SCENE_TRANSITION_PLANE.width && c.height === SCENE_TRANSITION_PLANE.height;
  for (const c of KK.clips) if (isSceneTransitionEvent(c.eventId) && !fullSceneClip(c)) warning(`${c.file}: dealerplansversion av ${c.slotId} (inte helscen ${SCENE_TRANSITION_PLANE.width}×${SCENE_TRANSITION_PLANE.height}); laddas inte upp`);
  const KK_PLANNED = KK.clips.filter(c => c.eventId !== 'idle.ready' && (!isSceneTransitionEvent(c.eventId) || fullSceneClip(c))).map(kkPlan);
  const basePlan = (c, row = {}, weight) => ({ ...(c && !c.folder ? kkPlan(c) : vilaItem({ file: row.file ?? c.file, rel: c ? clipRel(c) : `vila/${row.file}`,
    sha256: c?.sha256 ?? row.sha256, size: c?.size ?? row.size, frames: c?.frames ?? row.frames, role: 'base', row, at: `base ${row.file ?? c.file}`, v3Manifest: c?.v3Manifest ?? null })), vila: 'base', weight });
  let BASES = [];
  if (VILA.base.length) {
    const given = VILA.base.map(row => row.weight), split = Math.floor(100 / VILA.base.length);
    BASES = VILA.base.map((row, i) => basePlan(KK.clips.find(c => c.file === row.file) ?? null, row,
      given.every(w => w !== undefined) ? row.weight : i === 0 ? 100 - split * (VILA.base.length - 1) : split));
  } else {
    const standard = IDLE_CLIPS.filter(c => !isVariantClip(c));
    const named = Array.isArray(KK.vila) && KK.vila[0] ? standard.find(c => c.file === KK.vila[0]) : null;
    if (Array.isArray(KK.vila) && KK.vila[0] && !named) problem(`klippkartans vila[0] ${KK.vila[0]} finns inte bland grundloopskandidaterna (role standard)`);
    if (!named && standard.length !== 1) problem(`klippkartan har ${standard.length} grundloopskandidater; ange vila[0] eller base i vila.json`);
    const chosen = named ?? (standard.length === 1 ? standard[0] : null);
    if (chosen) BASES = [basePlan(chosen, {}, 100)];
  }
  const baseFiles = new Set(BASES.map(p => p.rel.split('/').at(-1)));
  const VARIANT_ITEMS = [
    ...BEHAVIOURS.filter(c => !baseFiles.has(c.file)).map(c => vilaItem({ file: c.file, rel: clipRel(c), sha256: c.sha256, size: c.size, frames: c.frames, role: 'variant',
      row: VILA.overrides.get(c.file) ?? {}, at: c.file, v3Manifest: c.v3Manifest ?? null })),
    ...VILA.extra.map(row => vilaItem({ file: row.file, rel: `vila/${row.file}`, sha256: row.sha256, size: row.size, frames: row.frames, role: 'variant', row, at: `vila.json ${row.file}` })),
  ];
  for (const c of IDLE_CLIPS) if (!baseFiles.has(c.file) && !isVariantClip(c)) warning(`${c.file} (role standard) är inte vald som grundloop; det laddas inte upp`);
  for (const [file] of VILA.overrides) if (baseFiles.has(file) || !BEHAVIOURS.some(c => c.file === file)) warning(`vila.json variants: ${file} är ingen variant i klippkartan; raden läses inte`);
  {
    const seen = new Map();
    for (const p of [...BASES, ...VARIANT_ITEMS]) {
      if (seen.has(p.sha256)) problem(`${p.rel} har samma sha256 som ${seen.get(p.sha256)}`);
      seen.set(p.sha256, p.rel);
    }
    if (VARIANT_ITEMS.length > MAX_IDLE_VARIANTS) problem(`högst ${MAX_IDLE_VARIANTS} beteendeklipp i en vilopolicy`);
  }
  const PLANNED = [
    ...BASES,
    ...KK_PLANNED,
    ...VARIANT_ITEMS,
    ...KK.speechSlots.map(s => ({ key: `speech:${s.slotId}`, rel: gestRel(s.file), sha256: s.sha256, size: G?.size, frames: G?.frames, fps: G?.fps, slotId: s.slotId, gesture: true, source: s,
      classification: { label: `${D.label} · tyst gest · ${s.situation}`.slice(0, 120), notes: String(s.classification?.notes ?? '').slice(0, 300), dealerId: D.id,
        kind: 'speech', eventId: s.eventId, situation: s.situation, role: 'standard', playback: 'once', silentGesture: true, compositing: { ...DEFAULT_DEALER_COMPOSITING } } })),
  ];
  const keys = new Set();
  for (const p of PLANNED) { if (keys.has(p.key)) problem(`${p.key} står två gånger i klippkartan`); keys.add(p.key); }
  const SHOE = Object.fromEntries(['to-shoe', 'from-shoe'].map(s => [s, PLANNED.find(p => p.classification.eventId === 'transition.shoe' && p.classification.situation === s)]));
  const IDENTITY_FIT = { schemaVersion: 1, plane: { width: FP.plane.width, height: FP.plane.height, fps: FP.plane.fps }, lead: 0, cuts: [], fits: [[1, 0, 0]] };

  // Leveransens kontroller (robot-import.mjs deliveryChecks/coverage, utan lokal mätning av bytes).
  if (!isActiveDealerId(D.id)) problem(`dealer-id "${D.id}" är pensionerat och godtas inte`);
  if (KK.adminDealerId !== undefined && !isActiveDealerId(KK.adminDealerId)) warning(`exportens Admin-id "${KK.adminDealerId}" är pensionerat; importen använder "${D.id}"`);
  if (KK.counts?.behaviours !== undefined && KK.counts.behaviours !== BEHAVIOURS.length) problem(`klippkartans counts.behaviours ${KK.counts.behaviours} ≠ ${BEHAVIOURS.length} klipp med behaviour: true`);
  if (KK.counts && KK.counts.clips !== KK.clips.length) problem(`klippkartans counts.clips ${KK.counts.clips} ≠ ${KK.clips.length} klipp`);
  if (FP.derivedFrom !== KK.derivedFrom) problem(`profilens derivedFrom ${FP.derivedFrom} ≠ klippkartans ${KK.derivedFrom}`);
  if (FP.id !== KK.profileId) problem(`profilens id ${FP.id} ≠ klippkartans profileId ${KK.profileId}`);
  if (!G?.file || !index.klipp.has(gestRel(G.file))) problem(`gestklippet ${G?.file ? gestRel(G.file) : 'gest/?'} saknas i leveransen`);
  const bySlot = new Map();
  for (const c of KK.clips) {
    const slot = `${c.eventId}/${c.situation ?? ''}`;
    if (c.slotId !== slot) problem(`${c.file}: slotId ${c.slotId} stämmer inte med ${slot}`);
    bySlot.set(slot, [...(bySlot.get(slot) ?? []), c]);
  }
  const required = new Map([['idle.ready/', 'grundloop'], ['transition.shoe/to-shoe', 'till skon'], ['transition.shoe/from-shoe', 'från skon']]);
  for (const take of FP.takes) {
    const p = filmedTakePlacement(take), slot = `${p.eventId}/${p.situation}`;
    required.set(slot, required.get(slot) ?? `givbanken (${take.target})`);
    const clip = KK.clips.find(c => c.sha256 === take.sha256);
    if (!clip) problem(`tagningen ${take.key} har inget klipp i klippkartan`);
    else if (clip.slotId !== slot) problem(`tagningen ${take.key}: profilen lägger den i ${slot}, klippkartan i ${clip.slotId}`);
    else if (clip.frames !== take.frames) problem(`tagningen ${take.key}: profilen ${take.frames} rutor, klippkartan ${clip.frames}`);
  }
  for (const [slot, why] of required) {
    const n = slot === 'idle.ready/' ? BASES.length : (bySlot.get(slot) ?? []).length;
    if (!n) problem(`facket ${slot} (${why}) saknar klipp`);
  }
  for (const [slot] of bySlot) if (!required.has(slot) && !isSceneTransitionEvent(slot.split('/')[0])) warning(`klippkartans fack ${slot} används inte av givbanken; klippet registreras men binds inte`);
  for (const lineId of NATIVE_ROOM_SPEECH_SLOTS) if (!KK.speechSlots.some(s => s.situation === lineId)) problem(`talfacket ${lineId} saknas i klippkartan`);
  for (const s of KK.speechSlots) {
    if (!NATIVE_ROOM_SPEECH_SLOTS.includes(s.situation)) warning(`talfacket ${s.situation} krävs inte av spelbordet`);
    if (s.sha256 !== G?.sha256) warning(`${s.slotId}: annan fil än klippkartans gest (${s.file})`);
  }

  const items = [];
  for (const p of PLANNED) {
    // Varje planerat klipp ska finnas i leveransen med klippkartans sha256 och storlek.
    const row = index.klipp.get(p.rel);
    if (!row) problem(`${p.rel} saknas i leveransen`);
    else if (row.sha256 !== p.sha256 || row.size !== p.size) problem(`${p.rel}: sha256 eller storlek i leveransen avviker från klippkartan`);
    if (p.v3Manifest && !row?.v3) problem(`${p.v3Manifest} saknas i leveransen`);
    // Klassningen som intaget skriver (video-intake.mjs forWrite) och med identitetspassningen som fit-steget sparar.
    let written = null;
    try { written = validateVideoMetadata(clone(p.classification), { forWrite: true }); }
    catch (error) { problem(`${p.rel}: klassningen nekas av intaget (${String(error?.message ?? '').slice(0, 120)})`); }
    if (written && clipFitEligible(written)) {
      try { validateVideoMetadata({ ...clone(written), sourceFit: clone(IDENTITY_FIT) }, { forWrite: true }); }
      catch (error) { problem(`${p.rel}: identitetspassningen nekas (${String(error?.message ?? '').slice(0, 120)})`); }
    }
    if (p.gesture) {
      const c = p.source.classification ?? {};
      for (const key of ['kind', 'eventId', 'situation', 'role', 'playback', 'silentGesture']) if (c[key] !== p.classification[key]) problem(`${p.key}: klippkartans ${key}=${c[key]} avviker från ${p.classification[key]}`);
      if (Object.hasOwn(c, 'recordedSpeech')) problem(`${p.key}: en tyst gest får inte bära recordedSpeech`);
    }
    items.push({ key: p.key, rel: p.rel, artifact: row?.artifact ?? `${p.sha256}.mp4`, sha256: p.sha256, size: p.size, frames: p.frames,
      fps: Number.isFinite(p.fps) ? p.fps : 24, slotId: p.slotId, vila: p.vila ?? null,
      ...(p.vila === 'base' ? { weight: p.weight } : {}),
      ...(p.vila === 'variant' ? { use: p.use, automatic: p.automatic, description: p.description } : {}),
      gesture: Boolean(p.gesture), fullScene: Boolean(p.fullScene), classification: written ?? p.classification });
  }
  if (problems.length) invalid(`Leveransen håller inte: ${listText(problems)}.`, problems);
  return Object.freeze({
    dealer: D, namn: index.namn, items,
    bases: BASES.map(p => p.key), variants: VARIANT_ITEMS.map(p => p.key),
    shoe: { 'to-shoe': SHOE['to-shoe']?.key ?? null, 'from-shoe': SHOE['from-shoe']?.key ?? null },
    speech: PLANNED.filter(p => p.gesture).map(p => p.key),
    identityFit: IDENTITY_FIT, profile: clone(FP), warnings,
  });
}

// --- Admins läge -------------------------------------------------------------------------------------
// Ett planerat klipp finns redan när en aktiv post (inte raderad eller arkiverad) har samma dealer, sha256, händelse,
// situation och typ (robot-import.mjs prodKey/prodFor). Den äldsta vinner.
const prodKey = (c, sha) => canonicalStudioJson([c?.dealerId ?? null, sha ?? null, c?.eventId ?? null, c?.situation ?? '', c?.kind ?? null]);
const itemKey = item => prodKey(item.classification, item.sha256);
function prodFor(item, rows) {
  const key = itemKey(item);
  const hits = rows.filter(v => !v.deletion && !v.classification?.archived && prodKey(v.classification, v.sha256) === key);
  return hits.sort((a, b) => String(a.addedAt ?? a.updatedAt ?? '').localeCompare(String(b.addedAt ?? b.updatedAt ?? '')) || a.id.localeCompare(b.id))[0] ?? null;
}
const itemsOf = (plan, keys) => keys.map(key => plan.items.find(item => item.key === key));
const durationOf = v => Math.round(v.mediaTiming.video.frameCount / v.mediaTiming.video.fps * 1000);

// Vilopolicyn: grundlooparna som base (1–4 med vikter som summerar till 100), beteendeklippen som varianter.
// Befintliga varianter som inte är importens behålls; en vilosekvens (rotation) ändras inte härifrån.
function buildIdlePolicy(dealerId, old, baseVideos, variantVideos) {
  if (old?.rotation) throw new Error('dealern har en vilosekvens (rotation); ändra viloklippen i Admin');
  const [[, primary]] = baseVideos;
  const policy = createRegisteredIdlePolicy({ dealerId, baselineVideoId: primary.id, durationMs: durationOf(primary) });
  policy.base = baseVideos.map(([p, v]) => ({ videoId: v.id, weight: p.weight ?? 100, durationMs: durationOf(v) }));
  const ours = new Set(variantVideos.map(([, v]) => v.id)), bases = new Set(baseVideos.map(([, v]) => v.id));
  const kept = (old?.variants ?? []).filter(row => !ours.has(row.videoId) && !bases.has(row.videoId));
  policy.variants = [...clone(kept), ...variantVideos.map(([p, v]) => ({ videoId: v.id, durationMs: durationOf(v), use: p.use, automatic: p.use === 'automatic' ? { ...p.automatic } : null,
    ...(p.description ? { description: p.description } : {}) }))];
  return validateIdlePolicy(policy);
}
// Samma ändringar som Admins klippkarta: grundloopen som standard och vilopolicy med beteendeklippen, skoövergångarna som
// fackstandarder, givbanken (bindNativeFilmedBank) och varje tyst gest som talfackets standard.
function buildBindings(project, inventory, plan) {
  const D = plan.dealer.id;
  const need = item => { const v = prodFor(item, inventory.videos); if (!v) throw new Error(`klippet ${item.rel} saknas i Admin`); return v; };
  let next = clone(project);
  const lineOf = eventId => { const rows = next.lines.filter(l => l.dealerId === D && l.eventId === eventId); if (rows.length !== 1) throw new Error(`linjen ${eventId} saknas`); return rows[0]; };
  const timed = item => { const v = need(item); if (!v.mediaTiming?.video) throw new Error(`${item.rel} saknar speltid`); return [item, v]; };
  const bases = itemsOf(plan, plan.bases).map(timed), [[, idle]] = bases;
  const variants = itemsOf(plan, plan.variants).map(timed);
  const old = (next.dealerIdlePolicies ?? []).find(r => r.dealerId === D)?.policy;
  const policy = buildIdlePolicy(D, old, bases, variants);
  next.dealerIdlePolicies = [...(next.dealerIdlePolicies ?? []).filter(r => r.dealerId !== D), { dealerId: D, policy }];
  const idleLine = lineOf('idle.ready');
  const idleBase = idleLine.variants.find(v => v.id === idleLine.baselineVariantId);
  if (!idleBase) throw new Error('vilolinjen saknar sin standard');
  idleBase.videoGenerationId = idle.id;
  const shoe = lineOf('transition.shoe'), shoeBase = shoe.variants.find(v => v.id === shoe.baselineVariantId);
  if (!shoeBase) throw new Error('skolinjen saknar sin standard');
  for (const [situation, label] of [['to-shoe', 'Till skon'], ['from-shoe', 'Från skon']]) {
    const video = need(itemsOf(plan, [plan.shoe[situation]])[0]), id = `${D}.transition.shoe.slot.${situation}`, existing = shoe.variants.find(v => v.id === id);
    if (existing) existing.videoGenerationId = video.id;
    else shoe.variants.push({ id, label, priority: 0, triggerIds: [], assetId: shoeBase.assetId, videoGenerationId: video.id, selection: { rules: false, model: false, random: false } });
  }
  next = bindNativeFilmedBank(validateProject(next), inventory, D);
  for (const item of itemsOf(plan, plan.speech)) next = bindSpeechSlotStandard(next, { dealerId: D, eventId: item.classification.eventId, situation: item.classification.situation, videoId: need(item).id });
  return validateProject(next);
}
const contractText = error => String(error?.errors?.join(' ') || error?.message || 'okänt fel').replace(/[\u0000-\u001f\u007f]+/g, ' ').slice(0, 240);

// Simulerad speltid ur klippkartans rutantal (provkörningen mäter inga bytes; Admin mäter i steget timing).
function simulatedTiming(id, item) {
  const frames = item.frames, fps = item.fps, endUs = Math.ceil(frames * 1e6 / fps);
  return { schemaVersion: 1, mediaId: id, sha256: item.sha256, size: item.size, recordedSpeechIdentitySha256: null,
    video: { trackId: 1, frameCount: frames, fps, firstPtsUs: 0, lastPtsUs: Math.round((frames - 1) * 1e6 / fps), endUs }, audio: [], endUs, audioTailUs: 0 };
}
// Läget efter clips + timing: befintliga poster, och de som saknas eller saknar speltid med simulerad speltid.
function simulatedRows(plan, rows, shape) {
  const planned = new Set(plan.items.map(itemKey));
  const result = rows.filter(v => !(planned.has(prodKey(v.classification, v.sha256)) && !v.deletion && !v.classification?.archived && !v.mediaTiming));
  const added = new Set();
  for (const item of plan.items) {
    const existing = prodFor(item, rows);
    if (existing?.mediaTiming) continue;
    const id = existing?.id ?? snabbMediaId(item);
    if (added.has(id)) continue;
    added.add(id);
    result.push(shape({ ...(existing ?? {}), id, sha256: item.sha256, size: item.size, contentType: 'video/mp4', classification: existing?.classification ?? item.classification,
      revision: existing?.revision ?? 'studio-sim', mediaTiming: simulatedTiming(id, item) }));
  }
  return result;
}
const asRecord = row => { const { dealer: _dealer, bytes: _bytes, available: _available, integrity: _integrity, ...record } = row; return record; };
const asVideo = dealerId => row => ({ ...row, dealer: row.classification?.dealerId ?? dealerId, bytes: row.size, available: true, integrity: 'verified' });

// --- Läsning ur jobbets mapp -------------------------------------------------------------------------
async function cancelStream(file) { try { await file?.stream?.cancel?.(); } catch { /* Inget att läsa. */ } }
async function readStream(stream, limit) {
  const reader = stream.getReader(), chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel().catch(() => {}); return null; }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks, size);
}
async function hashStream(stream, limit) {
  const reader = stream.getReader(), hash = createHash('sha256'), header = [];
  let size = 0, headerSize = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel().catch(() => {}); return null; }
      if (headerSize < 32) { const part = Buffer.from(value.buffer, value.byteOffset, Math.min(value.byteLength, 32 - headerSize)); header.push(Buffer.from(part)); headerSize += part.length; }
      hash.update(value);
    }
  } finally { reader.releaseLock(); }
  return { size, sha256: hash.digest('hex'), header: Buffer.concat(header) };
}

// --- Felöversättning ---------------------------------------------------------------------------------
const REASON_TEXT = Object.freeze({
  studio_conflict: 'Något ändrades samtidigt i Admin. Kör importen igen.',
  studio_forge_conflict: 'Något ändrades samtidigt i Admin. Kör importen igen.',
  studio_dealer_not_registered: 'Dealern finns inte i Admin.',
  studio_dealer_inactive: 'Dealern är inte aktiv i Admin.',
  studio_dealer_archived: 'Dealern ligger i papperskorgen.',
  studio_dealer_missing: 'Dealern finns inte i projektet.',
  studio_document_missing: 'Projektdokumentet saknas.',
  studio_media_missing: 'Ett klipp saknas i Admin.',
  studio_media_deletion_pending: 'Ett klipp väntar på radering i Admin.',
  studio_media_archived: 'Ett klipp är arkiverat i Admin.',
  studio_media_owned_elsewhere: 'Klippets fil tillhör en annan miljö.',
  studio_media_in_use: 'Ett klipp används av en raderad eller arkiverad post.',
  studio_retained_media_immutable: 'Klippet är ett låst bankklipp.',
  studio_invalid_media: 'Admin nekade klippets klassning eller speltid.',
  studio_media_timing_unsupported: 'Speltiden kan bara mätas på MP4.',
  studio_media_binding_invalid: 'Mediaregistret nekade kopplingarna.',
  studio_invalid_document: 'Projektet nekades av Admins kontrakt.',
  studio_invalid_game_policy: 'Projektet nekades av spelpolicyn.',
  studio_speech_bank_missing: 'Dealerns talbank saknas i den här miljön.',
  studio_filmed_profile_mismatch: 'Landningsprofilen passar inte dealerns klipp.',
  studio_filmed_profile_sha_missing: 'Landningsprofilen nämner klipp som saknas i Admin.',
  studio_filmed_profile_source_unknown: 'Landningsprofilens källprofil är okänd.',
  studio_filmed_profile_seeded: 'Dealern har en inbyggd landningsprofil som inte ändras.',
  studio_filmed_profile_invalid: 'Landningsprofilen gör projektet ogiltigt.',
  studio_media_storage_unavailable: 'Privat medielagring är inte konfigurerad.',
  studio_media_registry_unavailable: 'Mediaregistret svarar inte.',
  studio_media_inspection_cancelled: 'Mätningen avbröts.',
  studio_request_rejected: 'Behörigheten nekades.',
  studio_job_storage_unavailable: 'Jobbets mapp i privat lagring är inte konfigurerad.',
  studio_job_storage_failed: 'Jobbets mapp i privat lagring svarar inte.',
  studio_job_file_invalid: 'Ogiltigt filnamn i jobbets mapp.',
  [PRESENTATION_RUNTIME_UPDATE_REQUIRED]: 'Spelmotorn behöver uppdateras innan klippen kan sparas.',
});
function profileDetails(details) {
  const rows = [...(details?.mismatch ?? []), ...(details?.missing ?? []), ...(details?.candidates ?? [])]
    .map(row => `${String(row?.key ?? '?').slice(0, 40)}${row?.reason ? ` (${String(row.reason).slice(0, 20)})` : ''}`);
  return rows.length ? ` Tagningar: ${listText(rows, 6)}.` : '';
}
function publicError(error, phase) {
  if (error instanceof SnabbImportError) { if (phase && !error.phase) error.phase = phase; return error; }
  const status = Number.isInteger(error?.statusCode) ? error.statusCode : 503;
  const reason = typeof error?.code === 'string' && /^[a-z][a-z0-9_]{0,79}$/.test(error.code) ? error.code : null;
  const where = PHASE_LABEL[phase] ?? 'importen';
  let detail;
  if (error instanceof ForgeError) detail = error.message;
  else if (error instanceof StudioError) detail = error.message;
  else if (reason && REASON_TEXT[reason]) detail = `${REASON_TEXT[reason]}${error?.filmedProfileDetails ? profileDetails(error.filmedProfileDetails) : ''}`;
  else detail = `steget misslyckades${reason ? ` (${reason})` : ''}.`;
  const code = status === 403 ? 'studio_snabb_import_rejected' : status === 408 ? 'studio_snabb_import_cancelled'
    : [409, 410, 423].includes(status) ? 'studio_snabb_import_conflict' : [400, 404, 413, 415, 422].includes(status) ? 'studio_snabb_import_invalid' : 'studio_snabb_import_failed';
  const statusCode = code === 'studio_snabb_import_invalid' ? 422 : code === 'studio_snabb_import_failed' ? 503 : code === 'studio_snabb_import_conflict' ? 409 : status;
  return new SnabbImportError(code, statusCode, `${where[0].toUpperCase()}${where.slice(1)}: ${detail}`, { reason, phase, cause: error });
}

// --- Importen ----------------------------------------------------------------------------------------
/**
 * runtime: studioNativeRuntime() (repository, gamePolicy, mutationTransaction, videoRegistry, validateProjectBindings,
 * inspectMediaTiming, config, movingSpeechDealers). jobBlob: createStudioJobBlob(...). env och privateMedia: Blob-lagret
 * för produktens media (cloud-media-store.mjs); tester ersätter dem.
 */
export function createSnabbImport({ runtime, jobBlob, now = () => Date.now(), env = process.env, privateMedia = { get: getPrivateMedia, put: putPrivateMedia } } = {}) {
  const unavailable = () => { throw new SnabbImportError('studio_snabb_import_unavailable', 503, 'Snabbimporten saknar Admins serverfunktioner.'); };
  const repository = runtime?.repository;
  if (!['readDocument', 'listMedia', 'getMedia', 'registerMedia', 'classifyMedia', 'saveMediaTiming', 'transaction'].every(name => typeof repository?.[name] === 'function')
    || typeof runtime.mutationTransaction !== 'function' || typeof runtime.gamePolicy?.projectStore !== 'function' || typeof runtime.videoRegistry !== 'function'
    || typeof runtime.validateProjectBindings !== 'function' || typeof runtime.inspectMediaTiming !== 'function' || typeof jobBlob?.get !== 'function'
    || typeof privateMedia?.get !== 'function' || typeof privateMedia?.put !== 'function' || typeof now !== 'function') unavailable();
  let scope;
  try { scope = validateStudioScope(runtime.config?.scope); } catch { unavailable(); }
  const { mutationTransaction, gamePolicy, videoRegistry, validateProjectBindings, inspectMediaTiming } = runtime;
  const mediaOptions = { env: Object.freeze({ ...env }), cacheDir: join(tmpdir(), 'croupier-private-media') };
  let forge = null;
  const forgeService = () => (forge ??= createDealerForgeService({ repository, scope, env, mutationTransaction, gamePolicy, videoRegistry, validateProjectBindings }));
  const assertScope = () => { if (canonicalStudioJson(validateStudioScope(repository.scope)) !== canonicalStudioJson(scope)) fail('studio_request_rejected', 403); };

  // Blob-sökvägar för media är oföränderliga: hittar ett nytt försök objektet med samma hash har förra försöket lyckats.
  async function putImmutable(pathname, bytes, { sha256, size, contentType }) {
    try { await privateMedia.put(pathname, bytes, { sha256, size, contentType, env: mediaOptions.env, cacheDir: mediaOptions.cacheDir }); }
    catch (cause) {
      let present = false;
      try {
        const response = await privateMedia.get(validatePrivateMedia({ provider: 'vercel-blob', pathname, sha256, size, contentType }), new Request('https://snabb-import.internal/verify', { method: 'HEAD' }), mediaOptions);
        await response.body?.cancel?.(); present = response.ok;
      } catch { present = false; }
      if (!present) throw cause;
    }
  }

  async function readDelivery(jobId) {
    const read = async (name, limit) => {
      const file = await jobBlob.get(studioJobBlobKey(jobId, `artifacts/${name}`));
      if (!file) return null;
      if (file.size !== null && file.size > limit) { await cancelStream(file); invalid(`${name} är för stor.`); }
      const bytes = await readStream(file.stream, limit);
      if (!bytes) invalid(`${name} är för stor.`);
      try { return JSON.parse(bytes.toString('utf8')); } catch { invalid(`${name} är inte giltig JSON.`); }
    };
    const leverans = await read('leverans.json', JSON_LIMIT);
    if (!leverans) missing('Leveransen (leverans.json) saknas i jobbets mapp. Kör snabbjobbets steg klippkarta först.');
    const index = snabbLeveransIndex(leverans);
    const json = async rel => {
      if (!index.json.has(rel)) return null;
      const value = await read(index.json.get(rel), JSON_LIMIT);
      if (value === null) missing(`${index.json.get(rel)} saknas i jobbets mapp.`);
      return value;
    };
    return { leverans, klippkarta: await json('klippkarta.json'), vila: await json('vila.json'),
      filmedProfile: await json('admin_export/filmed_profile.json'), dealerManifest: await json('dealer_manifest.json') };
  }

  return Object.freeze({
    /**
     * Ett anrop: kör stegen i ordning tills allt är klart eller budgeten är slut.
     * stillAuthorized (valfri): routens omprövning av sessionen; ska svara true och anropas före varje skrivning,
     * som i Admins handlers. Utan den gäller aktören som routen redan har prövat.
     * Svar: {done, phase, counts:{klipp, dealer, nyaKlipp, matta, landningar, projekt, passade, kvar}, summary, warnings}.
     */
    async run({ leveransJobId, dealer, actor, dryRun = false, budgetMs = 45_000, signal, stillAuthorized } = {}) {
      let phase = 'leverans';
      try {
        if (!isStudioJobId(leveransJobId)) invalid('Ogiltigt jobb-ID för leveransen.');
        try { actor = validateActor(actor); } catch { invalid('Inloggad aktör saknas.'); }
        if (!Number.isFinite(budgetMs) || budgetMs < 0) invalid('Ogiltig tidsbudget.');
        if (stillAuthorized !== undefined && typeof stillAuthorized !== 'function') invalid('Ogiltig behörighetskontroll.');
        const authorized = async () => { if (stillAuthorized && await stillAuthorized() !== true) fail('studio_request_rejected', 403); return true; };
        const checkSignal = () => { if (signal?.aborted) throw new SnabbImportError('studio_snabb_import_cancelled', 408, 'Importen avbröts.', { phase }); };
        assertScope();
        const deadline = now() + budgetMs;
        const timeLeft = () => now() < deadline;
        let units = 0;
        // Det första skrivande arbetet i ett anrop startar alltid; därefter bara medan budgeten räcker.
        const mayStart = () => { checkSignal(); if (units > 0 && !timeLeft()) return false; units += 1; return true; };
        const plan = planSnabbImport({ dealer: checkedDealer(dealer), ...(await readDelivery(leveransJobId)) });
        const D = plan.dealer;
        const warnings = [...plan.warnings];
        const counts = { klipp: plan.items.length, dealer: 0, nyaKlipp: 0, matta: 0, landningar: 0, projekt: 0, passade: 0, kvar: 0 };
        const result = (done, at, summary) => ({ done, phase: at, counts: { ...counts }, summary, warnings: [...new Set(warnings)].slice(0, 40) });
        const lobbyWarning = 'Lobbymedia skapas inte av importen; Admin tar fram dem senare.';

        // Gemensamma läsningar; ogiltigförklaras efter varje skrivning.
        let records = null, inventory = null;
        const recordsNow = async () => (records ??= await repository.listMedia({ limit: 5000 }));
        const inventoryNow = async () => (inventory ??= await videoRegistry());
        const changed = () => { records = null; inventory = null; };
        const projectDocument = async () => { const saved = await repository.readDocument('project'); if (!saved) fail('studio_document_missing', 503); return saved; };
        const uniqueArtifacts = () => [...new Map(plan.items.map(item => [item.artifact, item])).values()];
        const artifactKey = item => studioJobBlobKey(leveransJobId, `artifacts/${item.artifact}`);

        // Klippen i jobbets mapp: finns, har rätt storlek och (när hash begärs) rätt sha256 och MP4-huvud.
        async function verifyArtifacts({ hash }) {
          let unhashed = 0;
          for (const item of uniqueArtifacts()) {
            checkSignal();
            const file = await jobBlob.get(artifactKey(item));
            if (!file) missing(`${item.rel} (${item.artifact}) saknas i jobbets mapp.`);
            if (file.size !== null && file.size !== item.size) { await cancelStream(file); invalid(`${item.rel}: filen i jobbets mapp har ${file.size} byte, leveransen anger ${item.size}.`); }
            if (!hash || !timeLeft()) { await cancelStream(file); if (hash) unhashed += 1; continue; }
            const read = await hashStream(file.stream, item.size);
            if (!read || read.size !== item.size || read.sha256 !== item.sha256) invalid(`${item.rel}: sha256 eller storlek i jobbets mapp avviker från leveransen.`);
            if (!mediaHeaderMatches('video/mp4', read.header)) invalid(`${item.rel}: MP4-huvudet (ftyp) känns inte igen.`);
          }
          return unhashed;
        }
        async function clipBytes(item) {
          const file = await jobBlob.get(artifactKey(item));
          if (!file) missing(`${item.rel} (${item.artifact}) saknas i jobbets mapp.`);
          if (file.size !== null && file.size !== item.size) { await cancelStream(file); invalid(`${item.rel}: filen i jobbets mapp har fel storlek.`); }
          const bytes = await readStream(file.stream, item.size);
          if (!bytes || bytes.length !== item.size || sha256Of(bytes) !== item.sha256) invalid(`${item.rel}: sha256 eller storlek i jobbets mapp avviker från leveransen.`);
          // Samma huvudkontroll som uppladdningens commit (studio-upload-service.mjs).
          if (!mediaHeaderMatches('video/mp4', bytes.subarray(0, 32))) invalid(`${item.rel}: MP4-huvudet (ftyp) känns inte igen.`);
          return bytes;
        }

        // Registrera ett klipp ur jobbets mapp: samma vakter som uppladdningens commit, Forges oföränderliga Blob-skrivning.
        async function registerClip(item, bytes) {
          const classification = item.classification, id = snabbMediaId(item);
          const record = { id, sha256: item.sha256, size: item.size, contentType: 'video/mp4', classification,
            pathname: mediaBlobPath(`dealers/${classification.dealerId}/review/uploads`, id, item.sha256, 'mp4') };
          if (classification.archived) fail('studio_invalid_media', 422);
          assertStudioMediaStorageType(record.contentType);
          await assertNativeMediaReadiness(repository, classification);
          await requireSavedVideoDealer(repository, classification.dealerId);
          const prior = await repository.getMedia(id);
          if (prior?.deletion) conflict(`${item.rel} finns redan i Admin men väntar på radering (${id}). Vänta tills raderingen är klar.`);
          if (prior?.classification?.archived) conflict(`${item.rel} finns redan i Admin men är arkiverat (${id}). Återställ eller ta bort det först.`);
          if (prior && prodKey(prior.classification, prior.sha256) !== itemKey(item)) conflict(`${item.rel} finns redan i Admin med en annan klassning (${id}).`);
          if (!prior) await putImmutable(record.pathname, bytes, { sha256: record.sha256, size: record.size, contentType: record.contentType });
          const presentationMutation = { metadata: classification };
          return mutationTransaction(async () => {
            await authorized();
            return repository.transaction(async () => {
              await requireSavedVideoDealer(repository, classification.dealerId);
              await assertNativeMediaReadiness(repository, classification);
              const existing = await repository.getMedia(id);
              if (existing) {
                if (existing.deletion) fail('studio_media_deletion_pending', 409);
                if (['sha256', 'size', 'contentType', 'pathname'].some(field => existing[field] !== record[field])) fail('studio_conflict', 409);
                return { id, duplicate: true };
              }
              const saved = await repository.registerMedia(record, { actor });
              return { id, duplicate: saved.duplicate };
            }, { presentationMutation });
          }, { presentationMutation });
        }

        // Speltid: samma vakter som measure-timing (studio-media-api.mjs), utan HTTP.
        async function measureClip(source0) {
          const { id, sha256, revision: expectedRevision } = source0;
          const checkedSource = async () => {
            const record = await repository.getMedia(id);
            if (!record) fail('studio_media_missing', 404);
            if (record.retainedBank || record.classification.familyId) fail('studio_retained_media_immutable', 409);
            if (record.deletion) fail('studio_media_deletion_pending', 409);
            if (record.classification.archived) fail('studio_media_archived', 409);
            if (record.revision !== expectedRevision || record.sha256 !== sha256) fail('studio_conflict', 409);
            if (record.contentType !== 'video/mp4') fail('studio_media_timing_unsupported', 422);
            await requireSavedVideoDealer(repository, record.classification.dealerId);
            return record;
          };
          const source = await checkedSource(), sourceIdentity = canonicalStudioJson(source);
          if (signal?.aborted) fail('studio_media_inspection_cancelled', 408);
          // Verifierad Blob-läsning och avkodning före båda SQL-låsen; servern äger kvittot.
          const mediaTiming = await inspectMediaTiming(clone(source), signal ? { signal } : {});
          if (signal?.aborted) fail('studio_media_inspection_cancelled', 408);
          await authorized();
          const presentationMutation = { metadata: source.classification, mediaTiming };
          return mutationTransaction(async () => {
            await authorized();
            return repository.transaction(async () => {
              if (signal?.aborted) fail('studio_media_inspection_cancelled', 408);
              const current = await checkedSource();
              if (canonicalStudioJson(current) !== sourceIdentity) fail('studio_conflict', 409);
              if (signal?.aborted) fail('studio_media_inspection_cancelled', 408);
              return repository.saveMediaTiming(id, { sha256, expectedRevision, mediaTiming, actor });
            }, { presentationMutation });
          }, { presentationMutation });
        }

        // Identitetspassning: samma vakter som classify (studio-media-api.mjs), föregående klassning som CAS.
        async function classifyFit(record) {
          const previous = record.classification;
          const metadata = { ...previous, sourceFit: clone(plan.identityFit) };
          const proposedMetadata = { ...metadata, ...(metadata.mediaType === 'audio' ? {} : { compositing: metadata.compositing ?? DEFAULT_DEALER_COMPOSITING }) };
          const writeMetadata = value => { try { return validateVideoMetadata(value, { forWrite: true }); } catch (error) { fail(error?.code === 'dealer_background_required' ? 'studio_dealer_background_required' : 'studio_invalid_media', 422); } };
          await assertNativeMediaReadiness(repository, proposedMetadata);
          // Kompositionen kopieras från den sparade klassningen (saknas den blir den grönskärm), så handlerns alfaprov av
          // bytes, som bara gäller ett nytt alfaläge, behövs aldrig; låst bankklipp och sha256 prövas i transaktionen.
          const presentationMutation = { metadata: proposedMetadata };
          await mutationTransaction(async () => {
            await authorized();
            return repository.transaction(async () => {
              const current = await repository.getMedia(record.id);
              if (current?.retainedBank) fail('studio_retained_media_immutable', 409);
              if (!current || current.sha256 !== record.sha256 || current.classification.familyId || canonicalStudioJson(previous) !== canonicalStudioJson(current.classification)) fail('studio_conflict', 409);
              if (Boolean(metadata.archived) !== Boolean(current.classification.archived)) fail('studio_invalid_request', 400);
              await requireSavedVideoDealer(repository, metadata.dealerId);
              await repository.classifyMedia(record.id, { sha256: record.sha256, expectedRevision: current.revision, metadata: writeMetadata(proposedMetadata), actor });
            }, { presentationMutation });
          }, { presentationMutation });
        }

        if (dryRun) {
          phase = 'leverans';
          const unhashed = await verifyArtifacts({ hash: true });
          if (unhashed) warnings.push(`${unhashed} klipp kontrollerades bara på storlek (tidsbudgeten); sha256 kontrolleras när de registreras.`);
          phase = 'dealer';
          const saved = await projectDocument();
          const exists = saved.value.dealers.some(row => row.id === D.id);
          if (!exists && (saved.value.dealerTrash ?? []).some(row => row.dealer?.id === D.id)) conflict(`Dealern ${D.id} ligger i papperskorgen. Återställ eller ta bort den i Admin först.`);
          phase = 'bindings';
          const rows = await recordsNow();
          const project = await gamePolicy.projectStore({ actor }).load();
          const registry = await inventoryNow();
          let sim = clone(project);
          if (!sim.dealers.some(row => row.id === D.id)) {
            try { sim = addDealer(sim, D.id, D.label); } catch (error) { invalid(`Dealern kan inte läggas till: ${contractText(error)}`); }
          }
          const simRecords = simulatedRows(plan, rows, asRecord);
          const simInventory = { ...registry, videos: simulatedRows(plan, registry.videos ?? [], asVideo(D.id)) };
          let profile;
          try { profile = importedFilmedProfile({ dealerId: D.id, profile: clone(plan.profile), records: simRecords }); }
          catch (error) { invalid(`Landningarna skulle nekas: ${REASON_TEXT[error?.code] ?? contractText(error)}${profileDetails(error?.filmedProfileDetails)}`); }
          const before = sim.dealers.find(row => row.id === D.id)?.filmedProfile;
          sim.dealers = sim.dealers.map(row => (row.id === D.id ? { ...row, filmedProfile: profile } : row));
          let next;
          try { next = buildBindings(validateProject(sim, { allowIncompatibleAnimations: true }), simInventory, plan); }
          catch (error) { invalid(`Kopplingarna skulle nekas: ${contractText(error)}`); }
          counts.dealer = exists ? 0 : 1;
          counts.nyaKlipp = plan.items.filter(item => !prodFor(item, rows)).length;
          counts.matta = new Set(plan.items.filter(item => !prodFor(item, rows)?.mediaTiming).map(item => prodFor(item, rows)?.id ?? snabbMediaId(item))).size;
          counts.landningar = same(before, profile) ? 0 : 1;
          counts.projekt = same(next, sim) ? 0 : 1;
          counts.passade = new Set(plan.items.map(item => prodFor(item, rows) ?? { id: snabbMediaId(item), classification: item.classification })
            .filter(row => clipFitEligible(row.classification) && !row.classification.sourceFit).map(row => row.id)).size;
          warnings.push(lobbyWarning);
          return result(true, 'klar', `Provkörning: leveransen för ${D.label} (${D.id}) håller. ${plan.items.length} klipp, ${counts.nyaKlipp} nya, ${counts.matta} att mäta, ${counts.passade} att passa; dealern ${counts.dealer ? 'skapas' : 'finns'}, landningar ${counts.landningar ? 'sparas' : 'oförändrade'}, kopplingar ${counts.projekt ? 'sparas' : 'oförändrade'}. Inget skrevs.`);
        }

        // 1. Dealern (Forges createDealer). En dealer i papperskorgen återställs inte härifrån.
        phase = 'dealer';
        {
          const saved = await projectDocument();
          if (!saved.value.dealers.some(row => row.id === D.id)) {
            if ((saved.value.dealerTrash ?? []).some(row => row.dealer?.id === D.id)) conflict(`Dealern ${D.id} ligger i papperskorgen. Återställ eller ta bort den i Admin först.`);
            if (!mayStart()) return result(false, phase, `Snabbimporten har inte börjat: ${D.label} skapas i nästa anrop.`);
            // Ingen dealer skapas för en leverans vars klipp saknas i jobbets mapp.
            await verifyArtifacts({ hash: false });
            await forgeService().createDealer({ dealerId: D.id, label: D.label }, { actor, stillAuthorized: authorized });
            counts.dealer = 1; changed();
          } else {
            // En dealer med kedjans id tas bara över om den saknar klipp eller bara har klipp ur den här leveransen
            // (ett tidigare försök av samma import). En dealer som någon annan gjort i Admin under tiden rörs inte.
            const planned = new Set(plan.items.map(item => snabbMediaId(item)));
            const foreign = (await recordsNow()).filter(row => row.classification?.dealerId === D.id && !row.deletion && !planned.has(row.id));
            if (foreign.length) conflict(`Dealern ${D.id} finns redan i Admin med andra klipp (${foreign.length}); snabbjobbet tar inte över den.`);
          }
        }

        // 2. Klippen: varje planerat klipp som inte redan finns registreras ur jobbets mapp.
        phase = 'clips';
        {
          const rows = await recordsNow();
          const pending = plan.items.filter(item => !prodFor(item, rows));
          const ids = new Set(), bytesByArtifact = new Map();
          const shared = new Set(plan.items.filter((item, i) => plan.items.findIndex(other => other.artifact === item.artifact) !== i).map(item => item.artifact));
          for (const [i, item] of pending.entries()) {
            const id = snabbMediaId(item);
            if (ids.has(id)) continue;
            if (!mayStart()) { counts.kvar = pending.length - i; return result(false, phase, `Pågår: ${counts.nyaKlipp} klipp registrerade i det här anropet, ${counts.kvar} kvar. Anropa igen.`); }
            ids.add(id);
            const bytes = bytesByArtifact.get(item.artifact) ?? await clipBytes(item);
            if (shared.has(item.artifact)) bytesByArtifact.set(item.artifact, bytes);
            await registerClip(item, bytes);
            counts.nyaKlipp += 1; changed();
          }
        }

        // 3. Speltid: Admins mätning av varje registrerat klipp som saknar den.
        phase = 'timing';
        {
          const rows = await recordsNow();
          const pending = new Map();
          for (const item of plan.items) {
            const record = prodFor(item, rows);
            if (!record) conflict(`${item.rel} saknas i Admin. Kör importen igen.`);
            if (!record.mediaTiming && !pending.has(record.id)) pending.set(record.id, [item, record]);
          }
          let i = 0;
          for (const [item, record] of pending.values()) {
            if (!mayStart()) { counts.kvar = pending.size - i; return result(false, phase, `Pågår: ${counts.matta} klipp mätta i det här anropet, ${counts.kvar} kvar. Anropa igen.`); }
            i += 1;
            const saved = await measureClip(record);
            const frames = saved?.mediaTiming?.video?.frameCount;
            if (Number.isSafeInteger(frames) && frames !== item.frames) warnings.push(`${item.rel}: Admin mätte ${frames} rutor, klippkartan anger ${item.frames}.`);
            counts.matta += 1; changed();
          }
        }

        // 4. Kopplingar: landningarna (Admins profilimport) och sedan en projektsparning med vila, sko, givbank och gester.
        phase = 'bindings';
        {
          const rows = await recordsNow();
          const untimed = plan.items.filter(item => !prodFor(item, rows)?.mediaTiming).map(item => item.rel);
          if (untimed.length) conflict(`Klipp saknas eller saknar speltid: ${listText(untimed)}.`);
          const saved = await projectDocument();
          const current = saved.value.dealers.find(row => row.id === D.id);
          if (!current) fail('studio_dealer_missing', 409);
          let wanted;
          try { wanted = importedFilmedProfile({ dealerId: D.id, profile: clone(plan.profile), records: rows }); }
          catch (error) { throw publicError(error, phase); }
          if (!same(current.filmedProfile, wanted)) {
            if (!mayStart()) return result(false, phase, 'Pågår: landningarna sparas i nästa anrop. Anropa igen.');
            await changeDealerFilmedProfile({ repository, gamePolicy, mutationTransaction, dealerId: D.id,
              stillAuthorized: async () => { await authorized(); return actor; }, body: { expectedRevision: saved.revision, profile: clone(plan.profile) } });
            counts.landningar = 1; changed();
          }
          const store = gamePolicy.projectStore({ actor });
          const project = await store.load();
          let next;
          try { next = buildBindings(project, await inventoryNow(), plan); }
          catch (error) { invalid(`Kopplingarna kunde inte byggas: ${contractText(error)}`); }
          if (!same(next, project)) {
            if (!mayStart()) return result(false, phase, 'Pågår: kopplingarna sparas i nästa anrop. Anropa igen.');
            // Samma kontroller som projektets PUT (studio-document-api.mjs).
            await validateProjectBindings(next);
            const banks = typeof runtime.movingSpeechDealers === 'function' ? runtime.movingSpeechDealers() : [];
            if (!movingSpeechBanksAllowed(next, null, banks) && !movingSpeechBanksAllowed(next, project, banks)) fail('studio_speech_bank_missing', 422);
            await mutationTransaction(async () => { await authorized(); return store.save(next, project.revision); }, { presentationMutation: { kind: 'project', value: next } });
            counts.projekt = 1; changed();
          }
          warnings.push(lobbyWarning);
        }

        // 5. Identitetspassning (fits [1,0,0]) på varje vilo-, hand- och gestklipp som saknar passning.
        phase = 'fit';
        {
          const rows = await recordsNow();
          const project = await gamePolicy.projectStore({ actor }).load();
          const base = ownDealerIdle(project, await inventoryNow(), D.id);
          const idle = prodFor(itemsOf(plan, [plan.bases[0]])[0], rows);
          if (!base || base.id !== idle?.id) conflict('Grundloopen är inte kopplad som dealerns basloop. Kör importen igen.');
          const pending = new Map();
          for (const item of plan.items) {
            const record = prodFor(item, rows);
            if (!record) conflict(`${item.rel} saknas i Admin. Kör importen igen.`);
            if (clipFitEligible(record.classification) && !record.classification.sourceFit && !pending.has(record.id)) pending.set(record.id, record);
          }
          let i = 0;
          for (const record of pending.values()) {
            if (!mayStart()) { counts.kvar = pending.size - i; return result(false, phase, `Pågår: ${counts.passade} klipp passade i det här anropet, ${counts.kvar} kvar. Anropa igen.`); }
            i += 1;
            await classifyFit(record);
            counts.passade += 1; changed();
          }
        }
        phase = 'klar';
        const wrote = counts.dealer + counts.nyaKlipp + counts.matta + counts.landningar + counts.projekt + counts.passade;
        return result(true, 'klar', `Klart: ${D.label} (${D.id}) har ${plan.items.length} klipp med speltid, landningar, vila, sko, givbank, tysta gester och identitetspassning${wrote ? '' : ' (inget nytt att skriva)'}.`);
      } catch (error) {
        throw publicError(error, phase);
      }
    },
  });
}
