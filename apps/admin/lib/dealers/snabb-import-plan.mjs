// Snabbimportens plan, ren och utan I/O: vad importen till Admin kräver av en snabbleverans och hur leveransens klipp
// blir Admins klipp (samma regler som robot-import.mjs). En källa för kravlistan: importen (snabb-import.mjs) planerar
// med planSnabbImport, workerns leverans (services/studio-worker/pipelines/snabblage/lib/leverans.mjs) samlar exakt de
// filer som snabbLeveransFiles räknar upp och prövar leveransen med samma planSnabbImport innan importen startar, och
// workerns plan prövar snabbImportPreflight innan något betalt steg körs. Bara rena kontrakt importeras här, så att
// workerns image kan läsa modulen (apps/admin/lib och packages kopieras dit).
import { createHash } from 'node:crypto';
import { canonicalStudioJson } from '../../../../packages/studio-registry/server/document-contract.mjs';
import { NEW_DEALER_ID_TAKEN, isActiveDealerId, isDealerId, isNewDealerId } from '../../../../packages/presentation/contracts/dealer-identity.mjs';
import { MAX_VIDEO_BYTES, validateVideoMetadata } from '../../../../packages/presentation/contracts/video-intake.mjs';
import { DEFAULT_DEALER_COMPOSITING } from '../../../../packages/presentation/contracts/dealer-compositing.mjs';
import { clipFitEligible } from '../../../../packages/presentation/contracts/clip-fit-status.mjs';
import { validateDealerSourceFit } from '../../../../packages/presentation/contracts/dealer-source-fit.mjs';
import { SCENE_TRANSITION_COMPOSITING, SCENE_TRANSITION_PLANE, SCENE_TRANSITION_SITUATIONS, isSceneTransitionEvent } from '../../../../packages/presentation/contracts/scene-transitions.mjs';
import { filmedTakePlacement } from '../../../../packages/presentation/contracts/filmed-bank-bindings.mjs';
import { NATIVE_ROOM_SPEECH_SLOTS } from '../../../../packages/presentation/contracts/native-room-game-budget.mjs';
import { MAX_IDLE_VARIANTS, validateIdlePolicy } from '../../../../packages/presentation/runtime/idle-policy.mjs';

export const SNABB_LEVERANS_SCHEMA = 'snabb-leverans/1';
/** Leveransens JSON-filer: relativ sökväg i dealerns mapp → namn i jobbets mapp (samma tabell som workerns leverans.mjs). */
export const SNABB_LEVERANS_JSON = Object.freeze({
  'klippkarta.json': 'klippkarta.json', 'vila.json': 'vila.json', 'admin_export/filmed_profile.json': 'filmed-profile.json', 'dealer_manifest.json': 'dealer-manifest.json',
});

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
export const invalid = (detail, problems) => { throw new SnabbImportError('studio_snabb_import_invalid', 422, detail, { problems }); };
export const missing = detail => { throw new SnabbImportError('studio_snabb_import_missing', 404, detail); };
export const conflict = detail => { throw new SnabbImportError('studio_snabb_import_conflict', 409, detail); };

export const SHA = /^[a-f0-9]{64}$/;
export const MP4_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.mp4$/;
export const REL = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
export const JSON_LIMIT = 8 * 1024 * 1024;
export const isObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
export const clone = value => structuredClone(value);
export const same = (a, b) => { try { return canonicalStudioJson(a ?? null) === canonicalStudioJson(b ?? null); } catch { return false; } };
export const sha256Of = bytes => createHash('sha256').update(bytes).digest('hex');
export const listText = (rows, max = 5) => `${rows.slice(0, max).join(' · ')}${rows.length > max ? ` (+${rows.length - max} till)` : ''}`;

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
    // passning.json och lobbymedia.json är workerns (inte bibliotekets filer): de står i förteckningen när de finns.
    const known = Object.hasOwn(SNABB_LEVERANS_JSON, row?.rel) ? SNABB_LEVERANS_JSON[row.rel] : [SNABB_PASSNING_JSON, SNABB_LOBBY_JSON].includes(row?.rel) ? row.rel : null;
    if (!isObject(row) || known === null || row.artifact !== known || json.has(row.rel)) invalid('leverans.json: okänd eller dubblerad JSON-fil.');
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
/**
 * Vilosekvensen (vila.json rotation, workerns dealer.mjs VILA_SEKVENS): med rotation överst blir vilopolicyn en rotation
 * (packages/presentation/runtime/idle-rotation.mjs: viktat urval, aldrig samma två gånger, huvudrörelser sällan,
 * variationsminne) i stället för grundloop plus schemalagda varianter. Varje rad bär sin plats: vikt 1–100, fas (any,
 * bets eller decide; decide = väntbit medan spelaren bestämmer sig), head (rör huvudet) och calm (lugn nog för beslutet).
 * Alla viloklipp går från VILA till VILA. En automatisk rad utan plats får SEKVENS_REST; en manuell rad står utanför
 * sekvensen (registreras men spelas aldrig av sig själv).
 */
const SEKVENS_FALT = ['weight', 'phase', 'head', 'calm'];
export const SEKVENS_REST = Object.freeze({ weight: 5, phase: 'any', head: false, calm: false });
function sekvensRad(value, at, problem) {
  if (!isObject(value) || Object.keys(value).some(key => !SEKVENS_FALT.includes(key)) || !SEKVENS_FALT.every(key => Object.hasOwn(value, key))
    || !Number.isFinite(value.weight) || value.weight <= 0 || value.weight > 100 || !['any', 'bets', 'decide'].includes(value.phase)
    || typeof value.head !== 'boolean' || typeof value.calm !== 'boolean' || (value.head && (value.phase !== 'any' || value.calm))) {
    problem(`vila.json ${at}: rotation ska vara {weight 1–100, phase any|bets|decide, head, calm}; en huvudrörelse har fasen any och är inte lugn`);
    return null;
  }
  return { weight: value.weight, phase: value.phase, head: value.head, calm: value.calm };
}

export function checkedDealer(dealer) {
  if (!isObject(dealer) || !isDealerId(dealer.id)) invalid('Dealer-id ska vara små bokstäver/siffror med bindestreck, högst 40 tecken.');
  if (typeof dealer.label !== 'string' || !dealer.label.trim() || dealer.label.length > 120 || /[\u0000-\u001f\u007f]/.test(dealer.label)) invalid('Ange dealerns visningsnamn (1–120 tecken).');
  return Object.freeze({ id: dealer.id, label: dealer.label.trim() });
}

/**
 * Planen för dealerns del av leveransen: vilka klipp som registreras (med klassning och artefakt i jobbets mapp),
 * grundloopar, vilovarianter, skoövergångar och tysta gester. Kastar studio_snabb_import_invalid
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
  // Ankarbilder (snabbläget, studio-worker lib/ankare.mjs): klippkartans ankrad: true på klipp vars ruta 0 och sista ruta är
  // dealerns ankarbild för sin pose. Upplysning i klippets anteckning; binder inget.
  const ANKRADE = new Set([...KK.clips.filter(c => c?.ankrad === true).map(c => c.sha256), ...(KK.gesture?.ankrad === true ? [KK.gesture.sha256] : [])]);
  const notesFor = sha256 => (ANKRADE.has(sha256) ? `${NOTES} Ankrad: börjar och slutar i dealerns ankarbild.` : NOTES);
  const prefix = new RegExp(`^${String(KK.dealer ?? D.id).replace(/[^a-z0-9-]/gi, '')}_`);
  const clipName = file => file.replace(prefix, '').replace(/\.mp4$/, '');
  // Utan mapp ligger klippet i admin_export/klipp/, annars i <folder>/; gesterna i gest/ (samma som leverans.mjs).
  const clipRel = c => (c.folder ? `${c.folder}/${c.file}` : `admin_export/klipp/${c.file}`);
  const gestRel = file => (file.includes('/') ? file : `gest/${file}`);
  // Till bord / från bord på grön skärm (snabbläget, tillbord.mjs): 16:9 i dealerplanets inramning, ritat genom dealerlagret
  // med dealerns gröna nyckel (capability v54). Ett stående dealerplansklipp (1080×1920) fyller bara mitten av planet och
  // laddas inte upp.
  const scenePlaneClip = c => isSceneTransitionEvent(c.eventId) && c.fullScene !== true && c.plane === 'dealer'
    && c.width === SCENE_TRANSITION_PLANE.width && c.height === SCENE_TRANSITION_PLANE.height;
  function clipClassification(c) {
    const kind = c.kind === 'transition' ? 'action' : c.kind;
    // Dealer kommer in / går ut (transition.scene) har ingen poskedja: ett helscensklipp är opakt, ett dealerplansklipp
    // på grön skärm har dealerns gröna nyckel.
    const scene = isSceneTransitionEvent(c.eventId);
    return { label: `${D.label} · ${clipName(c.file)} · ${c.sha256.slice(0, 8)}`.slice(0, 120), notes: notesFor(c.sha256), dealerId: D.id, kind, eventId: c.eventId,
      situation: c.situation ?? '', role: ['i', 'v', 'iv'].includes(c.variant) ? 'alternative' : 'standard', playback: 'once',
      compositing: scene && !scenePlaneClip(c) ? { ...SCENE_TRANSITION_COMPOSITING } : { ...DEFAULT_DEALER_COMPOSITING }, ...(kind === 'action' && !scene ? { startPose: c.startPose, endPose: c.endPose } : {}) };
  }

  // Vila: grundloopen = klippkartans vila[0] (eller vila.json base), beteendeklippen (behaviour: true / role variant) blir
  // idle.ready-varianter i vilopolicyn. vila.json sätter description, use och automatic per fil.
  const isBehaviour = c => c?.behaviour === true;
  const behaviourWords = file => clipName(file).replace(/^(?:vila|idle)_/, '').replace(/_\d+$/, '').replace(/[-_]+/g, ' ').trim().slice(0, 80);
  function vilaItem({ file, rel, sha256, size, frames, role, row = {}, at, v3Manifest = null }) {
    const use = role === 'variant' ? (row.use ?? 'automatic') : null;
    // Platsen i vilosekvensen (bara när vila.json har rotation): radens egen, en automatisk rad utan plats SEKVENS_REST.
    const rotation = !VILA.rotation || role !== 'variant' || use === 'manual' ? null
      : row.rotation !== undefined ? sekvensRad(row.rotation, at, problem) : { ...SEKVENS_REST };
    if (row.rotation !== undefined && !VILA.rotation) warning(`vila ${at}: rotation gäller bara när vila.json har rotation och läses inte`);
    if (role === 'variant' && !VILA_USES.includes(use)) problem(`vila ${at}: use ${use}; importen binder automatic, manual eller openclaw`);
    const description = String(row.description ?? (role === 'variant' ? behaviourWords(file) : '')).trim();
    if (description.length > 80 || /[\u0000-\u001f\u007f-\u009f]/.test(description)) problem(`vila ${at}: description högst 80 tecken utan kontrolltecken`);
    if (role === 'variant' && use === 'openclaw' && !description) problem(`vila ${at}: OpenClaw kräver en description`);
    const automatic = use === 'automatic' ? { ...ADMIN_AUTOMATIC, ...(isObject(row.automatic) ? row.automatic : {}) } : null;
    if (row.automatic !== undefined && use !== 'automatic') warning(`vila ${at}: automatic gäller bara use "automatic" och läses inte`);
    for (const key of ['startPose', 'endPose']) if (row[key] !== undefined && row[key] !== 'VILA') problem(`vila ${at}: ${key} ska vara VILA`);
    const sha = SHA.test(sha256 ?? '') ? sha256 : '0'.repeat(64);
    return { key: `vila:${file}`, rel, sha256: sha, size, frames, fps: 24, slotId: 'idle.ready/', variant: null, vila: role, use, automatic, description, v3Manifest, rotation,
      classification: { label: `${D.label} · ${clipName(file)} · ${sha.slice(0, 8)}`.slice(0, 120),
        notes: `${notesFor(sha256)}${description ? ` Vila: ${description}` : ''}`.slice(0, 1500), dealerId: D.id, kind: 'idle', eventId: 'idle.ready',
        situation: '', role: role === 'base' ? 'standard' : 'alternative', playback: 'once', compositing: { ...DEFAULT_DEALER_COMPOSITING } } };
  }
  function readVila() {
    const out = { base: [], overrides: new Map(), extra: [], rotation: null };
    if (!vila) return out;
    const doc = vila;
    if (doc.schemaVersion !== 1) problem('vila.json: schemaVersion ska vara 1');
    for (const key of Object.keys(doc)) if (!['schemaVersion', 'dealer', 'base', 'variants', 'note', 'rotation'].includes(key)) warning(`vila.json: okänt fält ${key} läses inte`);
    if (doc.rotation !== undefined) {
      const weight = doc.rotation?.base?.weight;
      if (!isObject(doc.rotation) || Object.keys(doc.rotation).join(',') !== 'base' || !isObject(doc.rotation.base) || Object.keys(doc.rotation.base).join(',') !== 'weight'
        || !Number.isFinite(weight) || weight <= 0 || weight > 100) problem('vila.json: rotation ska vara {base: {weight 1–100}} (grundloopens vikt i vilosekvensen)');
      else out.rotation = { base: { weight } };
    }
    if (doc.dealer !== undefined && doc.dealer !== KK.dealer) warning(`vila.json: dealer "${doc.dealer}", klippkartans "${KK.dealer}"`);
    if (doc.variants !== undefined && !Array.isArray(doc.variants)) { problem('vila.json: variants ska vara en lista'); return out; }
    const allowed = ['file', 'weight', 'sha256', 'size', 'frames', 'fps', 'width', 'height', 'hasAudio', 'startPose', 'endPose', 'description', 'use', 'automatic', 'rotation'];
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
  // Helscen registreras som det opaka helscensklippet 1920×1080. Till bord / från bord på grön skärm i 16:9 (scenePlaneClip)
  // planeras för sig (plan.scene): importen lägger in och binder dem i ett eget steg efter resten, som aldrig stoppar
  // dealern (de är frivilliga, och en spelmotor före capability v54 nekar dem). Ett stående dealerplansklipp laddas inte upp.
  const fullSceneClip = c => c.fullScene === true && c.width === SCENE_TRANSITION_PLANE.width && c.height === SCENE_TRANSITION_PLANE.height;
  for (const c of KK.clips) {
    if (!isSceneTransitionEvent(c.eventId) || fullSceneClip(c) || scenePlaneClip(c)) continue;
    warning(`${c.file}: dealerplansversion av ${c.slotId} (inte helscen och inte grön skärm i ${SCENE_TRANSITION_PLANE.width}×${SCENE_TRANSITION_PLANE.height}); laddas inte upp`);
  }
  const KK_PLANNED = KK.clips.filter(c => c.eventId !== 'idle.ready' && (!isSceneTransitionEvent(c.eventId) || fullSceneClip(c))).map(kkPlan);
  const SCENE_PLANNED = KK.clips.filter(scenePlaneClip).map(c => ({ ...kkPlan(c), fullScene: false, scenePlane: true }));
  for (const situation of SCENE_TRANSITION_SITUATIONS) if (SCENE_PLANNED.filter(p => p.classification.situation === situation).length > 1) problem(`klippkartan har flera gröna ${situation === 'enter' ? 'Till bord' : 'Från bord'}`);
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
  // Vilosekvensen prövas som vilopolicyn den blir (samma validering som Admin och spelet), med platshållar-id.
  if (VILA.rotation) {
    if (BASES.length !== 1) problem(`vilosekvensen tar en grundloop (leveransen har ${BASES.length})`);
    else {
      const ids = new Map([...BASES, ...VARIANT_ITEMS].map((p, i) => [p.key, `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`]));
      try { validateIdlePolicy(snabbSekvensPolicy(D.id, { base: [[BASES[0], { id: ids.get(BASES[0].key) }]], variants: VARIANT_ITEMS.map(p => [p, { id: ids.get(p.key) }]), rotation: VILA.rotation, durationMs: (_v, p) => Math.max(200, Math.round(p.frames * 1000 / 24)) })); }
      catch (error) { problem(`vilosekvensen nekas (${String(error?.message ?? '').slice(0, 160)})`); }
    }
  }
  const PLANNED = [
    ...BASES,
    ...KK_PLANNED,
    ...SCENE_PLANNED,
    ...VARIANT_ITEMS,
    ...KK.speechSlots.map(s => ({ key: `speech:${s.slotId}`, rel: gestRel(s.file), sha256: s.sha256, size: G?.size, frames: G?.frames, fps: G?.fps, slotId: s.slotId, gesture: true, source: s,
      classification: { label: `${D.label} · tyst gest · ${s.situation}`.slice(0, 120), notes: `${String(s.classification?.notes ?? '')}${ANKRADE.has(s.sha256) ? ' Ankrad: börjar och slutar i dealerns ankarbild.' : ''}`.trim().slice(0, 300), dealerId: D.id,
        kind: 'speech', eventId: s.eventId, situation: s.situation, role: 'standard', playback: 'once', silentGesture: true, compositing: { ...DEFAULT_DEALER_COMPOSITING } } })),
  ];
  const keys = new Set();
  for (const p of PLANNED) { if (keys.has(p.key)) problem(`${p.key} står två gånger i klippkartan`); keys.add(p.key); }
  const SHOE = Object.fromEntries(['to-shoe', 'from-shoe'].map(s => [s, PLANNED.find(p => p.classification.eventId === 'transition.shoe' && p.classification.situation === s)]));
  // Bara för att pröva att intaget tar emot en passning på klippet; importen sparar aldrig den här (bara uppmätta).
  const FIT_PROBE = { schemaVersion: 1, plane: { width: FP.plane.width, height: FP.plane.height, fps: FP.plane.fps }, lead: 0, cuts: [], fits: [[1, 0, 0]] };

  // Leveransens kontroller (robot-import.mjs deliveryChecks/coverage, utan lokal mätning av bytes).
  if (!isActiveDealerId(D.id)) problem(`dealer-id "${D.id}" är pensionerat och godtas inte`);
  else if (!isNewDealerId(D.id)) problem(`dealer-id "${D.id}": ${NEW_DEALER_ID_TAKEN}`);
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

  const items = [], sceneItems = [];
  for (const p of PLANNED) {
    // Varje planerat klipp ska finnas i leveransen med klippkartans sha256 och storlek.
    const row = index.klipp.get(p.rel);
    if (!row) problem(`${p.rel} saknas i leveransen`);
    else if (row.sha256 !== p.sha256 || row.size !== p.size) problem(`${p.rel}: sha256 eller storlek i leveransen avviker från klippkartan`);
    if (p.v3Manifest && !row?.v3) problem(`${p.v3Manifest} saknas i leveransen`);
    // Klassningen som intaget skriver (video-intake.mjs forWrite), och att intaget tar emot en passning på klippet.
    let written = null;
    try { written = validateVideoMetadata(clone(p.classification), { forWrite: true }); }
    catch (error) { problem(`${p.rel}: klassningen nekas av intaget (${String(error?.message ?? '').slice(0, 120)})`); }
    if (written && clipFitEligible(written)) {
      try { validateVideoMetadata({ ...clone(written), sourceFit: clone(FIT_PROBE) }, { forWrite: true }); }
      catch (error) { problem(`${p.rel}: passningen nekas (${String(error?.message ?? '').slice(0, 120)})`); }
    }
    if (p.gesture) {
      const c = p.source.classification ?? {};
      for (const key of ['kind', 'eventId', 'situation', 'role', 'playback', 'silentGesture']) if (c[key] !== p.classification[key]) problem(`${p.key}: klippkartans ${key}=${c[key]} avviker från ${p.classification[key]}`);
      if (Object.hasOwn(c, 'recordedSpeech')) problem(`${p.key}: en tyst gest får inte bära recordedSpeech`);
    }
    (p.scenePlane ? sceneItems : items).push({ key: p.key, rel: p.rel, artifact: row?.artifact ?? `${p.sha256}.mp4`, sha256: p.sha256, size: p.size, frames: p.frames,
      fps: Number.isFinite(p.fps) ? p.fps : 24, slotId: p.slotId, vila: p.vila ?? null,
      ...(p.vila === 'base' ? { weight: p.weight } : {}),
      ...(p.vila === 'variant' ? { use: p.use, automatic: p.automatic, description: p.description, ...(p.rotation ? { rotation: p.rotation } : {}) } : {}),
      gesture: Boolean(p.gesture), fullScene: Boolean(p.fullScene), classification: written ?? p.classification });
  }
  if (problems.length) invalid(`Leveransen håller inte: ${listText(problems)}.`, problems);
  return Object.freeze({
    dealer: D, namn: index.namn, items,
    bases: BASES.map(p => p.key), variants: VARIANT_ITEMS.map(p => p.key),
    // Vilosekvensen ({base: {weight}}) när vila.json har den; importen gör då vilopolicyns rotation (snabbSekvensPolicy).
    rotation: VILA.rotation,
    shoe: { 'to-shoe': SHOE['to-shoe']?.key ?? null, 'from-shoe': SHOE['from-shoe']?.key ?? null },
    speech: PLANNED.filter(p => p.gesture).map(p => p.key),
    // Till bord / från bord på grön skärm: läggs in och binds sist, frivilligt (snabb-import.mjs steget scene).
    scene: sceneItems,
    // Ankarbilderna (klippkartans ankare: filerna och antalet ankrade klipp), när leveransen har dem.
    ankare: isObject(KK.ankare) ? clone(KK.ankare) : null,
    profile: clone(FP), warnings,
  });
}

/**
 * Vilopolicyn med vilosekvens ur planen: grundloopen som base (vikt 100) och första klipp i rotationen, varje variant med
 * en plats (item.rotation) som use rotation (openclaw behåller sin use och föreslås också), manuella utanför policyn.
 * base och variants är [[planens rad, {id}]] (Admins post), durationMs(rad eller post) klippets längd. kept: tidigare
 * rader i sekvensen som inte är importens ([{variant, clip}]), som behålls. Ren funktion; validateIdlePolicy prövar den.
 */
export function snabbSekvensPolicy(dealerId, { base, variants, rotation, durationMs, kept = [] }) {
  const [[basePlan, baseVideo]] = base, ordered = variants.filter(([p]) => p.rotation);
  return { schemaVersion: 1, familyId: `${dealerId}/idle.ready/ready`,
    base: [{ videoId: baseVideo.id, weight: 100, durationMs: durationMs(baseVideo, basePlan) }],
    variants: [...kept.map(row => structuredClone(row.variant)), ...ordered.map(([p, v]) => ({ videoId: v.id, durationMs: durationMs(v, p), use: p.use === 'openclaw' ? 'openclaw' : 'rotation', automatic: null,
      ...(p.description ? { description: p.description } : {}) }))],
    rotation: { clips: [{ videoId: baseVideo.id, phase: 'any', from: 'rest', to: 'rest', weight: rotation.base.weight, head: false, calm: true },
      ...kept.map(row => structuredClone(row.clip)), ...ordered.map(([p, v]) => ({ videoId: v.id, phase: p.rotation.phase, from: 'rest', to: 'rest', weight: p.rotation.weight, head: p.rotation.head, calm: p.rotation.calm }))] } };
}

// --- Klippassningen (passning.json) ------------------------------------------------------------------
// Workern mäter varje vilo-, hand- och gestklipp mot grundloopen med spelmotorns egen mätning (measureClipFitFiles i
// packages/presentation/server/clip-fit-measurement.mjs, samma som Admins Mät passning via POST /api/studio-clip-fit)
// på leveransens filer, och lägger resultatet i jobbets mapp. Importen sparar bara uppmätta passningar; ett klipp utan
// mätning får ingen passning alls, så att Admin visar det som inte mätt och Mät passning listar det.
export const SNABB_PASSNING_JSON = 'passning.json';
export const SNABB_PASSNING_SCHEMA = 'snabb-passning/1';
const PASSNING_RANK = (own, row) => (row.eventId === own.eventId && (row.situation ?? '') === (own.situation ?? '') ? 0 : row.eventId === own.eventId ? 1 : 2);

/**
 * Vad workern ska mäta för planen: ett mål per klipp som har passning (clipFitEligible), grundloopen (plan.bases[0])
 * som referens. siblings är dealerns handklipp som slutar i VILA och kan låna ett REDO-avsnitt sin ram, i samma
 * ordning som spelmotorns clipFitSiblings (samma fack, samma händelse, resten; därefter post-id), högst tolv.
 */
export function snabbPassningTargets(plan) {
  const eligible = plan.items.filter(item => clipFitEligible(item.classification));
  const base = plan.items.find(item => item.key === plan.bases[0]);
  if (!base || !eligible.includes(base)) return { base: null, targets: [] };
  const donors = eligible.filter(item => item.classification.kind === 'action' && item.classification.endPose === 'VILA');
  const idOf = new Map(eligible.map(item => [item, snabbMediaId(item)]));
  return {
    base: base.key,
    targets: eligible.map(item => ({
      key: item.key, rel: item.rel, sha256: item.sha256, frames: item.frames, fps: item.fps, classification: item.classification, isReference: item === base,
      siblings: donors.filter(row => idOf.get(row) !== idOf.get(item))
        .sort((a, b) => PASSNING_RANK(item.classification, a.classification) - PASSNING_RANK(item.classification, b.classification) || idOf.get(a).localeCompare(idOf.get(b)))
        .slice(0, 12).map(row => row.key),
    })),
  };
}

/**
 * passning.json ur jobbets mapp → Map(nyckel → giltig sourceFit) för planens klipp. En rad gäller bara när nyckeln,
 * sha256 och grundloopen stämmer med planen och passningen håller kontraktet; resten blir varningar och klippet
 * lämnas utan passning (Admin mäter det). Kastar aldrig för innehållet.
 */
export function snabbPassningFits(passning, plan) {
  const fits = new Map(), warnings = [];
  let ram = { s: 1, tx: 0, ty: 0 };
  if (passning === null || passning === undefined) return { fits, ram, warnings: ['Leveransen saknar uppmätt passning (passning.json); klippen lämnas utan passning och mäts i Admin (Mät passning).'] };
  const base = plan.items.find(item => item.key === plan.bases[0]);
  if (!isObject(passning) || passning.schema !== SNABB_PASSNING_SCHEMA || !Array.isArray(passning.klipp) || passning.klipp.length > 500) return { fits, ram, warnings: ['passning.json har inte schemat snabb-passning/1; klippen lämnas utan passning.'] };
  if (!base || passning.bas?.key !== base.key || passning.bas?.sha256 !== base.sha256) return { fits, ram, warnings: ['passning.json är mätt mot en annan grundloop; klippen lämnas utan passning.'] };
  // Dealerns ram (valfri; frånvaro = identitet): grundloopens lodräta rest mot filmbanken, som passningen är mätt i.
  if (passning.ram !== undefined) {
    const r = passning.ram;
    if (!isObject(r) || !(r.s >= 0.7 && r.s <= 1.45) || ![r.tx, r.ty].every(v => Number.isFinite(v) && Math.abs(v) <= 200)) return { fits, ram, warnings: ['passning.json har en ogiltig ram; klippen lämnas utan passning.'] };
    ram = { s: r.s, tx: r.tx, ty: r.ty };
  }
  const byKey = new Map(plan.items.map(item => [item.key, item]));
  for (const row of passning.klipp) {
    const item = isObject(row) ? byKey.get(row.key) : null;
    if (!item || row.sha256 !== item.sha256 || !clipFitEligible(item.classification) || fits.has(item.key)) { warnings.push(`passning.json: raden ${String(row?.key ?? '?').slice(0, 80)} hör inte till leveransen`); continue; }
    try { fits.set(item.key, validateDealerSourceFit(row.sourceFit)); }
    catch { warnings.push(`passning.json: ${item.rel} har en ogiltig passning`); }
  }
  return { fits, ram, warnings };
}

// --- Lobbymedia (lobbymedia.json) ----------------------------------------------------------------------
// Workern tar fram dealerns lobbybild (720², JPEG eller PNG med alfa) och lobbyloop (540² MP4 utan ljud) ur leveransens
// grundloop med spelmotorns egen härledning (deriveLobbyMediaFiles i packages/presentation/server/lobby-media-derivation.mjs,
// samma som Admins automatiska lobbymedia ur grundloopen) och lägger filerna i jobbets mapp. Importen sparar och binder dem
// med Admins egen väg (createLobbyMediaBinder i dealer-lobby-media-api.mjs) när dealern saknar lobbymedia.
export const SNABB_LOBBY_JSON = 'lobbymedia.json';
export const SNABB_LOBBY_SCHEMA = 'snabb-lobbymedia/1';
// Typen följer härledningen (files.still.contentType): JPEG före lobbybilden med genomskinlig kant (#1111), PNG efter.
// Filens namn i jobbets mapp har typens ändelse.
export const SNABB_LOBBY_FILES = Object.freeze({
  still: Object.freeze({ types: Object.freeze({ 'image/jpeg': 'lobby-still.jpg', 'image/png': 'lobby-still.png' }), limit: 1_000_000 }),
  loop: Object.freeze({ types: Object.freeze({ 'video/mp4': 'lobby-loop.mp4' }), limit: 2_000_000 }),
});
/** Lobbyfilens namn i jobbets mapp för typen (kind still eller loop), eller null för en typ som inte tas emot. */
export function snabbLobbyArtifact(kind, contentType) {
  const types = SNABB_LOBBY_FILES[kind]?.types ?? {};
  return typeof contentType === 'string' && Object.hasOwn(types, contentType) ? types[contentType] : null;
}
/**
 * lobbymedia.json mot planen: {still, loop|null} (artefakt, sha256, storlek) när filen gäller planens grundloop, annars
 * {warning}. Kastar aldrig: utan giltiga lobbymedia blir dealern ändå klar, och Admin tar fram dem senare.
 */
export function snabbLobbyMedia(value, plan) {
  if (value === null || value === undefined) return { warning: 'Lobbymedia saknas i leveransen (lobbymedia.json); Admin tar fram dem när grundloopen sparas.' };
  const base = plan.items.find(item => item.key === plan.bases[0]);
  const file = (row, kind) => {
    const artifact = isObject(row) ? snabbLobbyArtifact(kind, row.contentType) : null;
    return artifact && row.artifact === artifact && SHA.test(row.sha256 ?? '')
      && Number.isSafeInteger(row.size) && row.size >= 16 && row.size <= SNABB_LOBBY_FILES[kind].limit ?Object.freeze({ artifact: row.artifact, contentType: row.contentType, sha256: row.sha256, size: row.size }) : null;
  };
  if (!isObject(value) || value.schema !== SNABB_LOBBY_SCHEMA || !isObject(value.source)) return { warning: `Lobbymedia: lobbymedia.json har inte schemat ${SNABB_LOBBY_SCHEMA}; lobbymedia sparas inte.` };
  if (!base || value.source.rel !== base.rel || value.source.sha256 !== base.sha256) return { warning: 'Lobbymedia: lobbymedia.json är gjord ur en annan grundloop; lobbymedia sparas inte.' };
  const still = file(value.still, 'still'), loop = value.loop === null ? null : file(value.loop, 'loop');
  if (!still || (value.loop !== null && !loop)) return { warning: 'Lobbymedia: lobbymedia.json har ogiltiga filer; lobbymedia sparas inte.' };
  return { still, loop, source: Object.freeze({ rel: base.rel, sha256: base.sha256 }) };
}

// --- Kravlistan för workern (samma källa som planen ovan) ---------------------------------------------
const gestPath = file => (String(file).includes('/') ? String(file) : `gest/${file}`);
const clipPath = c => (c.folder ? `${c.folder}/${c.file}` : `admin_export/klipp/${c.file}`);
/** JSON-filerna som importen kräver i leveransen (de övriga läses när de finns). */
export const SNABB_LEVERANS_KRAVS_JSON = Object.freeze(['klippkarta.json', 'admin_export/filmed_profile.json']);

/**
 * Filerna i dealerns mapp som importen läser för en klippkarta och vila.json: varje klipp (rel) och dess V3-manifest
 * (v3: klippkartans v3Manifest, som då krävs; annars <rel>.v3.json när den finns). Klippkartans klipp, gesten,
 * talfackens filer och vila.json-rader som inte står i klippkartan (vila/<fil>). Workerns leverans laddar upp exakt dessa.
 */
export function snabbLeveransFiles(klippkarta, vila = null) {
  const clips = new Map();
  const add = (rel, v3 = null) => {
    const row = clips.get(rel);
    if (!row) clips.set(rel, { rel, v3: typeof v3 === 'string' && v3 ? v3 : null });
    else if (!row.v3 && typeof v3 === 'string' && v3) row.v3 = v3;
  };
  for (const c of Array.isArray(klippkarta?.clips) ? klippkarta.clips : []) if (typeof c?.file === 'string') add(clipPath(c), c.v3Manifest ?? null);
  if (typeof klippkarta?.gesture?.file === 'string') add(gestPath(klippkarta.gesture.file));
  for (const s of Array.isArray(klippkarta?.speechSlots) ? klippkarta.speechSlots : []) if (typeof s?.file === 'string') add(gestPath(s.file));
  const inKK = new Set((Array.isArray(klippkarta?.clips) ? klippkarta.clips : []).map(c => c?.file));
  const rows = [...(Array.isArray(vila?.base) ? vila.base : isObject(vila?.base) ? [vila.base] : []), ...(Array.isArray(vila?.variants) ? vila.variants : [])];
  for (const row of rows) if (typeof row?.file === 'string' && !inKK.has(row.file)) add(`vila/${row.file}`);
  return Object.freeze({
    json: Object.entries(SNABB_LEVERANS_JSON).map(([rel, artifact]) => Object.freeze({ rel, artifact, required: SNABB_LEVERANS_KRAVS_JSON.includes(rel) })),
    clips: [...clips.values()].sort((a, b) => a.rel.localeCompare(b.rel)).map(row => Object.freeze(row)),
  });
}

/**
 * Det importen kräver som redan går att pröva i planen, innan något betalt körs: dealer-id:t (samma checkedDealer och
 * isActiveDealerId som planSnabbImport), den tysta gesten för spelbordets talfack, dealersteget med filmbanken
 * (givbanken, skon och landningarna) och högst MAX_IDLE_VARIANTS vilovarianter. libraryPlan är snabblägets plan.json.
 * Svarar med problemen som svenska meningar (tom lista när importen kan ta emot det planen ger).
 */
export function snabbImportPreflight({ dealer, libraryPlan }) {
  const problems = [];
  try { const D = checkedDealer(dealer); if (!isNewDealerId(D.id)) problems.push(isActiveDealerId(D.id) ? `dealer-id "${D.id}": ${NEW_DEALER_ID_TAKEN}` : `dealer-id "${D.id}" godtas inte för en ny dealer`); }
  catch (error) { problems.push(error?.detail || 'dealer-id:t godtas inte'); }
  const indata = libraryPlan?.indata ?? {};
  if (indata.gest !== true && NATIVE_ROOM_SPEECH_SLOTS.length) problems.push(`den tysta gesten måste göras: spelbordet kräver ${NATIVE_ROOM_SPEECH_SLOTS.length} talfack`);
  if (!Array.isArray(libraryPlan?.steg) || !libraryPlan.steg.some(row => row?.id === 'dealer')) problems.push('planen saknar dealersteget (givbanken, skon och landningarna)');
  const variants = 1 + (Array.isArray(indata.beteenden) ? indata.beteenden.length : 0) + (Number.isInteger(indata.vantbitar) ? indata.vantbitar : 0);
  if (variants > MAX_IDLE_VARIANTS) problems.push(`högst ${MAX_IDLE_VARIANTS} vilovarianter (planen ger ${variants})`);
  if (!Number.isInteger(indata.vilaCykler) || indata.vilaCykler < 1) problems.push('planen saknar standardvilan');
  // Bordsstandardens placering för kedjans filmbank prövas inte här (workern ser inte Admins manifest) utan levande av Admin
  // när en riktig kedja startas (snabb-api.mjs proceed, dealer-studio-service.mjs bankTableStandard).
  return problems;
}
