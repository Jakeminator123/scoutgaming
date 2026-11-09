// Snabbimport: dealerns del av en snabbleverans in i Admin, på servern. Samma steg som robot-import.mjs
// (services/studio-worker/pipelines/snabblage/skript/robot-import.mjs: dealers, clips, timing, bindings och fit), men
// med Admins egna serverfunktioner i stället för HTTP med en webbläsarsession. Passningen är workerns mätning av
// leveransens klipp mot grundloopen (passning.json, samma mätning som Admins Mät passning); ett klipp utan giltig
// mätning får ingen passning, så att Admin visar det som inte mätt. Scenens material, miljö, Forge, bolag och spelbord ingår inte.
//
// Leveransen ligger i jobbets mapp i privat Blob (croupier/jobs/<id>/artifacts/, skriven av workerns steg klippkarta,
// services/studio-worker/pipelines/snabblage/lib/leverans.mjs): leverans.json (snabb-leverans/1), klippkarta.json,
// vila.json (valfri), filmed-profile.json, dealer-manifest.json (valfri), passning.json (valfri) och varje klipp som <sha256>.mp4.
//
// En Admin-route anropar run() om och om igen tills done är sant. Varje anrop läser om leveransen och Admins läge och
// fortsätter från första ofärdiga steg: dealer → clips → timing → bindings → fit → lobby → scene → klar. Steget scene
// (Till bord / Från bord på grön skärm, frivilliga) stoppar aldrig dealern: ett fel där blir en varning. Inget nytt arbete startas när
// budgeten är slut (det första skrivande arbetet i ett anrop startar alltid, så att varje anrop kommer framåt).
// Varje skrivning har samma vakter som Admins handlers: scope, readiness, CAS, aktiv dealer och mutationslås.
//
// Övertagandet (steget dealer): en befintlig dealer med kedjans id fylls bara på när kedjans bindning äger den och dess
// poster är leveransens egna, en tidigare snabbimports (som en ny leverans efter omgörning ersätter) eller inspelat tal
// (recordedSpeechTake: talkörarens och Admins taltagningar i alla granskningslägen, som importen aldrig rör). Lobbymedia
// är layerAssets i projektet och räknas inte. Varje annan post för dealern är någon annans klipp och stoppar importen.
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
import { addDealer, ensureSeedEvent, validateProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { NEW_DEALER_ID_TAKEN, isNewDealerId } from '../../../../packages/presentation/contracts/dealer-identity.mjs';
import { SCENE_TRANSITION_EVENT_ID, sceneTransitionVariantId } from '../../../../packages/presentation/contracts/scene-transitions.mjs';
import { validateVideoMetadata } from '../../../../packages/presentation/contracts/video-intake.mjs';
import { normalizeRecordedSpeech } from '../../../../packages/presentation/contracts/recorded-speech.mjs';
import { DEFAULT_DEALER_COMPOSITING } from '../../../../packages/presentation/contracts/dealer-compositing.mjs';
import { clipFitEligible } from '../../../../packages/presentation/contracts/clip-fit-status.mjs';
import { sourceFitFitsTiming } from '../../../../packages/presentation/contracts/dealer-source-fit.mjs';
import { dealerFitFrame, IDENTITY_FIT } from '../../../../packages/presentation/contracts/clip-fit-measure.mjs';
import { bindNativeFilmedBank } from '../../../../packages/presentation/contracts/filmed-bank-bindings.mjs';
import { bindSpeechSlotStandard, speechSlotStandard } from '../../../../packages/presentation/contracts/speech-slot-bindings.mjs';
import { movingSpeechBanksAllowed } from '../../../../packages/presentation/contracts/dealer-speech-profile.mjs';
import { ownDealerIdle } from '../../../../packages/presentation/runtime/registered-idle.mjs';
import { createRegisteredIdlePolicy } from '../../../../packages/presentation/runtime/registered-idle-policy.mjs';
import { validateIdlePolicy } from '../../../../packages/presentation/runtime/idle-policy.mjs';
import { deletePrivateMedia, getPrivateMedia, mediaBlobPath, putPrivateMedia, validatePrivateMedia } from '../cloud-media-store.mjs';
import { assertNativeMediaReadiness } from '../native-media-readiness.mjs';
import { PRESENTATION_RUNTIME_UPDATE_REQUIRED } from '../presentation-runtime-readiness.mjs';
import { createDealerForgeService, ForgeError } from './dealer-forge-service.mjs';
import { changeDealerFilmedProfile, importedFilmedProfile } from './dealer-filmed-profile.mjs';
import { SEKVENS_REST, SNABB_LEVERANS_JSON, SNABB_LEVERANS_SCHEMA, SNABB_PASSNING_JSON, SnabbImportError, JSON_LIMIT, checkedDealer, clone, conflict, invalid, listText, missing, planSnabbImport, same, sha256Of,
  snabbLeveransIndex, snabbLobbyMedia, snabbMediaId, snabbPassningFits, snabbSekvensPolicy, SNABB_LOBBY_JSON } from './snabb-import-plan.mjs';
import { createLobbyMediaBinder, LobbyMediaError } from './dealer-lobby-media-api.mjs';
import { inspectLayerMedia } from '../layer-media-inspection.mjs';
export { SNABB_LEVERANS_JSON, SNABB_LEVERANS_SCHEMA, SnabbImportError, planSnabbImport, snabbLeveransIndex, snabbMediaId } from './snabb-import-plan.mjs';

export const SNABB_IMPORT_PHASES = Object.freeze(['dealer', 'clips', 'timing', 'bindings', 'fit', 'lobby', 'scene', 'klar']);
const PHASE_LABEL = Object.freeze({ dealer: 'dealern', clips: 'klippen', timing: 'speltiden', bindings: 'kopplingarna', fit: 'passningen', lobby: 'lobbymedia', scene: 'till och från bord', klar: 'klar', leverans: 'leveransen' });
const SCENE_LABEL = Object.freeze({ enter: 'Till bord', exit: 'Från bord' });
/** Till bord / Från bord som fackstandard på dealerns transition.scene-linje (samma form som skons fack). */
export function bindSceneTransitions(project, dealerId, videos) {
  let next = project.events.some(event => event?.id === SCENE_TRANSITION_EVENT_ID) ? clone(project) : clone(ensureSeedEvent(project, SCENE_TRANSITION_EVENT_ID));
  const line = next.lines.find(row => row.dealerId === dealerId && row.eventId === SCENE_TRANSITION_EVENT_ID);
  const base = line?.variants.find(row => row.id === line.baselineVariantId);
  if (!line || !base) throw new Error('linjen transition.scene saknas');
  for (const [situation, video] of Object.entries(videos)) {
    const id = sceneTransitionVariantId(dealerId, situation), existing = line.variants.find(row => row.id === id);
    if (existing) existing.videoGenerationId = video.id;
    else line.variants.push({ id, label: SCENE_LABEL[situation], priority: 0, triggerIds: [], assetId: base.assetId, videoGenerationId: video.id, selection: { rules: false, model: false, random: false } });
  }
  next = validateProject(next);
  return next;
}

// Inom Admins transaktioner överlever bara StudioStorageError reposets sanering (samma som handlers).
const fail = (code, statusCode = 503) => { throw new StudioStorageError(code, statusCode); };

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
/**
 * Den uppmätta passningen som får sparas på posten: workerns mätning för klippet, på postens servermätta rutnät
 * (sourceFitFitsTiming) och mätt i dealerns ram. Workern mäter i leveransens ram (passning.json ram, identitet när
 * grundloopen ligger på filmbankens bordskant), så mätningen gäller bara medan grundloopens sparade passning ger samma
 * ram, eller medan grundloopen ännu saknar passning (den får ramen först). Annars null: klippet lämnas utan passning.
 */
function measuredFitFor(item, record, fits, baseRecord, ram = IDENTITY_FIT, isBase = false) {
  const fit = fits.get(item.key), timing = record?.mediaTiming?.video;
  if (!fit || !timing || !sourceFitFitsTiming(fit, timing)) return null;
  if (isBase || !baseRecord?.classification?.sourceFit) return fit;
  const frame = dealerFitFrame(baseRecord.classification.sourceFit);
  if (frame.s !== ram.s || frame.tx !== ram.tx || frame.ty !== ram.ty) return null;
  return fit;
}

// Ett omgjort klipp (steget omgor i workern) kommer i en ny leverans med nya bytes och därmed en ny post. Den gamla posten
// är en tidigare snabbimports post för samma dealer (id:t är snabbMediaId av dess egen klassning), med samma händelse,
// situation, typ och klippnamn (etiketten utan sha-prefixet). Kopplingarna flyttas från den gamla posten till den nya;
// den gamla ligger kvar orörd (den publicerade miljön kan använda den tills nästa publicering).
const labelStem = label => String(label ?? '').replace(/ · [0-9a-f]{8}$/, '');
export const fromEarlierSnabbImport = row => { try { return snabbMediaId({ classification: row.classification, sha256: row.sha256 }) === row.id; } catch { return false; } };
// Inspelat tal: en talvideo (kind speech) vars recordedSpeech följer kontraktet och hör till dealern, postens replik
// (situation) och postens egna bytes, oavsett källa och granskning (pending, approved eller rejected). Så laddar talköraren
// (services/studio-worker/tools/tal-upload.mjs) och Admins Inspelat tal upp tagningar; de hör till dealerns talflöde och
// aldrig till en snabbleverans (leveransens tysta gester bär inget recordedSpeech, video-intake.mjs).
export const recordedSpeechTake = (row, dealerId) => {
  const c = row?.classification;
  if (c?.kind !== 'speech' || c.dealerId !== dealerId || !Object.hasOwn(c, 'recordedSpeech')) return false;
  try { normalizeRecordedSpeech(c.recordedSpeech, { dealerId, lineId: c.situation, videoSha256: row.sha256 }); return true; } catch { return false; }
};
/** Om talfackets standard är en inspelad taltagning hos dealern (recordedSpeechTake) som inte är underkänd. */
export function recordedSpeechStandard(project, videos, dealerId, eventId, situation) {
  const held = speechSlotStandard(project, dealerId, eventId, situation)?.videoGenerationId;
  const row = held ? videos.find(video => video?.id === held) : null;
  return Boolean(row && !row.deletion && !row.classification?.archived && recordedSpeechTake(row, dealerId)
    && row.classification.recordedSpeech.review?.status !== 'rejected');
}
const slotOf = c => canonicalStudioJson([c?.dealerId ?? null, c?.eventId ?? null, c?.situation ?? '', c?.kind ?? null, labelStem(c?.label)]);
/** Gamla postens id → nya postens id för leveransens klipp som ersätter en tidigare snabbimports post. */
function replacedVideos(rows, plan) {
  const planned = new Map();
  for (const item of plan.items) { const v = prodFor(item, rows); if (v) planned.set(slotOf(item.classification), v.id); }
  const ids = new Set(planned.values()), remap = new Map();
  for (const row of rows) {
    if (row.deletion || row.classification?.archived || row.classification?.dealerId !== plan.dealer.id || ids.has(row.id) || !fromEarlierSnabbImport(row)) continue;
    const next = planned.get(slotOf(row.classification));
    if (next) remap.set(row.id, next);
  }
  return remap;
}

// Vilopolicyn: grundlooparna som base (1–4 med vikter som summerar till 100), beteendeklippen som varianter.
// Befintliga varianter som inte är importens behålls; en vilosekvens (rotation) ändras inte härifrån, utom när leveransen
// själv har vilosekvensen (vila.json rotation, sekvensPolicy).
function buildIdlePolicy(dealerId, old, baseVideos, variantVideos, replaced = new Map(), rotation = null) {
  if (rotation) return sekvensPolicy(dealerId, old, baseVideos, variantVideos, replaced, rotation);
  if (old?.rotation) throw new Error('dealern har en vilosekvens (rotation); ändra viloklippen i Admin');
  const [[, primary]] = baseVideos;
  const policy = createRegisteredIdlePolicy({ dealerId, baselineVideoId: primary.id, durationMs: durationOf(primary) });
  policy.base = baseVideos.map(([p, v]) => ({ videoId: v.id, weight: p.weight ?? 100, durationMs: durationOf(v) }));
  const ours = new Set(variantVideos.map(([, v]) => v.id)), bases = new Set(baseVideos.map(([, v]) => v.id));
  const kept = (old?.variants ?? []).filter(row => !ours.has(row.videoId) && !bases.has(row.videoId) && !replaced.has(row.videoId));
  policy.variants = [...clone(kept), ...variantVideos.map(([p, v]) => ({ videoId: v.id, durationMs: durationOf(v), use: p.use, automatic: p.use === 'automatic' ? { ...p.automatic } : null,
    ...(p.description ? { description: p.description } : {}) }))];
  return validateIdlePolicy(policy);
}
/**
 * Vilopolicyn med vilosekvens (leveransens vila.json rotation): grundloopen och varianterna med plats i sekvensen
 * (snabbSekvensPolicy). Dealerns tidigare varianter som inte är importens behålls i sekvensen: med sin plats när den
 * fanns, en automatisk eller föreslagen (openclaw, rules) med SEKVENS_REST. En manuell står utanför policyn; klippet finns
 * kvar i Admin. En omkörning med samma leverans ger samma policy.
 */
function sekvensPolicy(dealerId, old, baseVideos, variantVideos, replaced, rotation) {
  if (baseVideos.length !== 1) throw new Error('vilosekvensen tar en grundloop');
  const ours = new Set(variantVideos.map(([, v]) => v.id)), base = baseVideos[0][1].id;
  const kept = (old?.variants ?? []).filter(row => !ours.has(row.videoId) && row.videoId !== base && !old.base.some(b => b.videoId === row.videoId) && !replaced.has(row.videoId))
    .flatMap(row => {
      const clip = old.rotation?.clips.find(c => c.videoId === row.videoId);
      if (clip) return [{ variant: row, clip }];
      if (!['automatic', 'openclaw', 'rules'].includes(row.use)) return [];
      return [{ variant: { videoId: row.videoId, durationMs: row.durationMs, use: row.use === 'automatic' ? 'rotation' : row.use, automatic: null, ...(row.description ? { description: row.description } : {}) },
        clip: { videoId: row.videoId, phase: SEKVENS_REST.phase, from: 'rest', to: 'rest', weight: SEKVENS_REST.weight, head: SEKVENS_REST.head, calm: SEKVENS_REST.calm } }];
    });
  return validateIdlePolicy(snabbSekvensPolicy(dealerId, { base: baseVideos.map(([p, v]) => [p, v]), variants: variantVideos, rotation, durationMs: v => durationOf(v), kept }));
}
// Samma ändringar som Admins klippkarta: grundloopen som standard och vilopolicy med beteendeklippen, skoövergångarna som
// fackstandarder, givbanken (bindNativeFilmedBank) och varje tyst gest som talfackets standard, utom där standarden redan
// är en inspelad taltagning.
function buildBindings(project, inventory, plan) {
  const D = plan.dealer.id;
  const need = item => { const v = prodFor(item, inventory.videos); if (!v) throw new Error(`klippet ${item.rel} saknas i Admin`); return v; };
  let next = clone(project);
  const lineOf = eventId => { const rows = next.lines.filter(l => l.dealerId === D && l.eventId === eventId); if (rows.length !== 1) throw new Error(`linjen ${eventId} saknas`); return rows[0]; };
  const timed = item => { const v = need(item); if (!v.mediaTiming?.video) throw new Error(`${item.rel} saknar speltid`); return [item, v]; };
  const bases = itemsOf(plan, plan.bases).map(timed), [[, idle]] = bases;
  const variants = itemsOf(plan, plan.variants).map(timed);
  const old = (next.dealerIdlePolicies ?? []).find(r => r.dealerId === D)?.policy;
  // Omgjorda klipp: varje koppling i dealerns linjer som pekar på en ersatt post pekar nu på den nya (givbanken nekar annars
  // en ändrad givkoppling). Bara dealerns egna linjer; inget annat i projektet rörs.
  const replaced = replacedVideos(inventory.videos ?? [], plan);
  for (const line of next.lines) if (line.dealerId === D) for (const variant of line.variants) if (replaced.has(variant.videoGenerationId)) variant.videoGenerationId = replaced.get(variant.videoGenerationId);
  const policy = buildIdlePolicy(D, old, bases, variants, replaced, plan.rotation ?? null);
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
  // Ett talfack vars standard är en inspelad taltagning (recordedSpeechStandard) lämnas orört: talköraren godkänner och
  // kopplar sina tagningar själv, och en omimport efter det får inte lägga tillbaka leveransens tysta gest.
  for (const item of itemsOf(plan, plan.speech)) {
    const { eventId, situation } = item.classification;
    if (recordedSpeechStandard(next, inventory.videos ?? [], D, eventId, situation)) continue;
    next = bindSpeechSlotStandard(next, { dealerId: D, eventId, situation, videoId: need(item).id });
  }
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
export function createSnabbImport({ runtime, jobBlob, now = () => Date.now(), env = process.env, privateMedia = { get: getPrivateMedia, put: putPrivateMedia, delete: deletePrivateMedia },
  inspectMedia = inspectLayerMedia } = {}) {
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
      filmedProfile: await json('admin_export/filmed_profile.json'), dealerManifest: await json('dealer_manifest.json'), passning: await json(SNABB_PASSNING_JSON),
      lobbymedia: await json(SNABB_LOBBY_JSON) };
  }
  /** En lobbyfil ur jobbets mapp med exakt lobbymedia.json:s storlek och sha256, annars null. */
  async function lobbyFile(jobId, row) {
    const file = await jobBlob.get(studioJobBlobKey(jobId, `artifacts/${row.artifact}`));
    if (!file) return null;
    const bytes = await readStream(file.stream, row.size);
    return bytes && bytes.length === row.size && sha256Of(bytes) === row.sha256 ? bytes : null;
  }
  // Lobbymedia sparas och binds med Admins egen väg (dealer-lobby-media-api.mjs), med kedjans aktör i stället för en session.
  let lobbyBinder = null;
  const binder = () => (lobbyBinder ??= createLobbyMediaBinder({ repository, mutationTransaction, env, inspectMedia, privateMedia }));

  return Object.freeze({
    /**
     * Ett anrop: kör stegen i ordning tills allt är klart eller budgeten är slut.
     * stillAuthorized (valfri): routens omprövning av sessionen; ska svara true och anropas före varje skrivning,
     * som i Admins handlers. Utan den gäller aktören som routen redan har prövat.
     * binding (valfri, routen ger den): dealerns bindning till kedjan. claim() körs innan dealern skapas och confirm()
     * när den är skapad; owned() svarar om en befintlig dealer med samma id bevisligen skapades av samma kedja. En dealer som
     * finns men inte är kedjans fylls aldrig på (en annans dealer eller en redan publicerad).
     * Svar: {done, phase, counts:{klipp, dealer, nyaKlipp, matta, landningar, projekt, passade, kvar}, summary, warnings}.
     */
    async run({ leveransJobId, dealer, actor, dryRun = false, budgetMs = 45_000, signal, stillAuthorized, binding = null } = {}) {
      let phase = 'leverans';
      try {
        if (!isStudioJobId(leveransJobId)) invalid('Ogiltigt jobb-ID för leveransen.');
        try { actor = validateActor(actor); } catch { invalid('Inloggad aktör saknas.'); }
        if (!Number.isFinite(budgetMs) || budgetMs < 0) invalid('Ogiltig tidsbudget.');
        if (stillAuthorized !== undefined && typeof stillAuthorized !== 'function') invalid('Ogiltig behörighetskontroll.');
        if (binding !== null && ['state', 'claim', 'confirm'].some(name => typeof binding?.[name] !== 'function')) invalid('Ogiltig bindning till kedjan.');
        const notOurs = id => conflict(`Dealern ${id} finns redan i Admin och skapades inte av det här snabbjobbet; den fylls inte på. Börja om med ett annat namn.`);
        const authorized = async () => { if (stillAuthorized && await stillAuthorized() !== true) fail('studio_request_rejected', 403); return true; };
        const checkSignal = () => { if (signal?.aborted) throw new SnabbImportError('studio_snabb_import_cancelled', 408, 'Importen avbröts.', { phase }); };
        assertScope();
        const deadline = now() + budgetMs;
        const timeLeft = () => now() < deadline;
        let units = 0;
        // Det första skrivande arbetet i ett anrop startar alltid; därefter bara medan budgeten räcker.
        const mayStart = () => { checkSignal(); if (units > 0 && !timeLeft()) return false; units += 1; return true; };
        const { passning, lobbymedia, ...delivery } = await readDelivery(leveransJobId);
        const plan = planSnabbImport({ dealer: checkedDealer(dealer), ...delivery });
        const D = plan.dealer;
        const measuredFits = snabbPassningFits(passning, plan);
        const warnings = [...plan.warnings, ...measuredFits.warnings.slice(0, 10)];
        // ankrade: klipp som börjar och slutar i dealerns ankarbild (klippkartans ankare, snabbläget lib/ankare.mjs).
        const counts = { klipp: plan.items.length, dealer: 0, nyaKlipp: 0, matta: 0, landningar: 0, projekt: 0, passade: 0, omatta: 0, lobby: 0, kvar: 0, ankrade: plan.ankare?.ankrade ?? 0 };
        const result = (done, at, summary) => ({ done, phase: at, counts: { ...counts }, summary, warnings: [...new Set(warnings)].slice(0, 40) });
        // Lobbymedia ur workerns lobbymedia.json (lobbybild och lobbyloop ur grundloopen), eller en varning om varför inte.
        const lobby = snabbLobbyMedia(lobbymedia, plan);
        if (lobby.warning) warnings.push(lobby.warning);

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

        // Uppmätt passning: samma vakter som classify (studio-media-api.mjs), föregående klassning som CAS.
        async function classifyFit(record, sourceFit) {
          const previous = record.classification;
          const metadata = { ...previous, sourceFit: clone(sourceFit) };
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
          if (exists && binding && !['claimed', 'created'].includes(await binding.state())) notOurs(D.id);
          phase = 'bindings';
          const rows = await recordsNow();
          const project = await gamePolicy.projectStore({ actor }).load();
          const registry = await inventoryNow();
          let sim = clone(project);
          if (!sim.dealers.some(row => row.id === D.id)) {
            if (!isNewDealerId(D.id)) invalid(`Dealern kan inte läggas till: ${NEW_DEALER_ID_TAKEN}`);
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
          // Klipp utan passning: med workerns mätning passas de, utan blir de kvar som inte mätta (Admin mäter dem).
          const unfitted = new Map(plan.items.map(item => [item, prodFor(item, rows) ?? { id: snabbMediaId(item), classification: item.classification }])
            .filter(([, row]) => clipFitEligible(row.classification) && !row.classification.sourceFit).map(([item, row]) => [row.id, item]));
          counts.passade = [...unfitted.values()].filter(item => measuredFits.fits.has(item.key)).length;
          counts.omatta = unfitted.size - counts.passade;
          counts.lobby = !lobby.warning && !saved.value.dealers.find(row => row.id === D.id)?.lobby ? 1 : 0;
          return result(true, 'klar', `Provkörning: leveransen för ${D.label} (${D.id}) håller. ${plan.items.length} klipp, ${counts.nyaKlipp} nya, ${counts.matta} att mäta, ${counts.passade} med uppmätt passning${counts.omatta ? `, ${counts.omatta} utan mätning (Admin mäter dem)` : ''}; dealern ${counts.dealer ? 'skapas' : 'finns'}, landningar ${counts.landningar ? 'sparas' : 'oförändrade'}, kopplingar ${counts.projekt ? 'sparas' : 'oförändrade'}, lobbymedia ${counts.lobby ? 'sparas' : lobby.warning ? 'saknas' : 'finns'}. Inget skrevs.`);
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
            // Bindningen sparas före dealern: ett avbrott däremellan lämnar en bindning utan dealer, aldrig tvärtom.
            if (binding) { await authorized(); await binding.claim(); }
            // Dealer-id:t är reserverat för kedjan medan dess betalda steg körs; bara kedjans import får skapa dealern.
            await forgeService().createDealer({ dealerId: D.id, label: D.label }, { actor, stillAuthorized: authorized, snabbKedja: binding?.kedja ?? null });
            // Först nu är dealern kedjans: ett avbrott före bekräftelsen ger ett säkert nej i nästa anrop, aldrig påfyllning.
            if (binding) await binding.confirm();
            counts.dealer = 1; changed();
          } else {
            if (binding) {
              // Kedjans egen dealer: created går vidare; claimed (createDealer lyckades men bekräftelsen skrevs aldrig,
              // till exempel efter ett Blob-fel) slutförs nu, idempotent. Ingen bindning för kedjan: någon annans dealer.
              const state = await binding.state();
              if (state === 'claimed') { await authorized(); await binding.confirm(); }
              else if (state !== 'created') notOurs(D.id);
            }
            // En dealer med kedjans id tas bara över om den saknar klipp eller bara har klipp ur den här leveransen
            // (ett tidigare försök av samma import). En dealer som någon annan gjort i Admin under tiden rörs inte.
            // Kedjans egen dealer (bindningen created) får också ha poster ur kedjans tidigare leveranser: en ny leverans
            // efter steget omgor ersätter dem (replacedVideos). Klipp som någon annan lagt in stoppar fortfarande.
            // Inspelat tal (recordedSpeechTake) hos kedjans egen dealer räknas inte som främmande: talköraren laddar upp tagningar
            // till dealern medan kedjan väntar (Maud 7 nov 2026: tio taltagningar stoppade omgörningens import). De är talflödet;
            // importen ersätter eller kopplar dem aldrig, och de ligger kvar orörda. Lobbymedia (kedjans eller Admins)
            // är projektets layerAssets på dealern, inte poster i medielistan, och räknas därför inte här.
            const planned = new Set([...plan.items, ...plan.scene].map(item => snabbMediaId(item)));
            const ours = binding ? await binding.state() === 'created' : false;
            const foreign = (await recordsNow()).filter(row => row.classification?.dealerId === D.id && !row.deletion && !planned.has(row.id)
              && !(ours && (fromEarlierSnabbImport(row) || recordedSpeechTake(row, D.id))));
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
          // En dealer som redan har landningar (en ny leverans efter steget omgor): landningarna och kopplingarna sparas i
          // samma projektsparning nedan, så att ett misslyckat byte lämnar dealerns klippkarta som den var.
          const swap = Boolean(current.filmedProfile) && !same(current.filmedProfile, wanted);
          if (!swap && !same(current.filmedProfile, wanted)) {
            if (!mayStart()) return result(false, phase, 'Pågår: landningarna sparas i nästa anrop. Anropa igen.');
            await changeDealerFilmedProfile({ repository, gamePolicy, mutationTransaction, dealerId: D.id,
              stillAuthorized: async () => { await authorized(); return actor; }, body: { expectedRevision: saved.revision, profile: clone(plan.profile) } });
            counts.landningar = 1; changed();
          }
          const store = gamePolicy.projectStore({ actor });
          const project = await store.load();
          let next;
          try {
            let base = project;
            if (swap) { base = clone(project); base.dealers = base.dealers.map(row => (row.id === D.id ? { ...row, filmedProfile: clone(wanted) } : row)); base = validateProject(base, { allowIncompatibleAnimations: true }); }
            next = buildBindings(base, await inventoryNow(), plan);
          }
          catch (error) { invalid(`Kopplingarna kunde inte byggas: ${contractText(error)}`); }
          if (swap) counts.landningar = 1;
          if (!same(next, project)) {
            if (!mayStart()) return result(false, phase, 'Pågår: kopplingarna sparas i nästa anrop. Anropa igen.');
            // Samma kontroller som projektets PUT (studio-document-api.mjs).
            await validateProjectBindings(next);
            const banks = typeof runtime.movingSpeechDealers === 'function' ? runtime.movingSpeechDealers(project) : [];
            if (!movingSpeechBanksAllowed(next, null, banks) && !movingSpeechBanksAllowed(next, project, banks)) fail('studio_speech_bank_missing', 422);
            await mutationTransaction(async () => { await authorized(); return store.save(next, project.revision); }, { presentationMutation: { kind: 'project', value: next } });
            counts.projekt = 1; changed();
          }
        }

        // 5. Uppmätt passning (workerns passning.json) på varje vilo-, hand- och gestklipp som saknar passning, grundloopen
        // (ramen) först. Ett klipp utan giltig mätning får ingen passning: Admin visar det som inte mätt och Mät passning listar det.
        phase = 'fit';
        {
          const rows = await recordsNow();
          const project = await gamePolicy.projectStore({ actor }).load();
          const base = ownDealerIdle(project, await inventoryNow(), D.id);
          const idle = prodFor(itemsOf(plan, [plan.bases[0]])[0], rows);
          if (!base || base.id !== idle?.id) conflict('Grundloopen är inte kopplad som dealerns basloop. Kör importen igen.');
          // Grundloopen först (den bär dealerns ram). Ett klipp vars sparade passning skiljer sig från leveransens mätning
          // (en omgjord grundloop eller en ny ram) får den nya; samma mätning två gånger skriver inget.
          const pending = new Map(), unmeasured = new Set(), stale = new Set();
          const baseKey = plan.bases[0], ram = measuredFits.ram ?? IDENTITY_FIT;
          const ramIdentity = ram.s === 1 && ram.tx === 0 && ram.ty === 0;
          const ordered = [...plan.items.filter(item => item.key === baseKey), ...plan.items.filter(item => item.key !== baseKey)];
          for (const item of ordered) {
            const record = prodFor(item, rows);
            if (!record) conflict(`${item.rel} saknas i Admin. Kör importen igen.`);
            if (!clipFitEligible(record.classification) || pending.has(record.id)) continue;
            const isBase = item.key === baseKey;
            // Med en ram får inget klipp passning förrän grundloopen har (eller får) ramen.
            const fit = !isBase && !ramIdentity && !idle?.classification?.sourceFit && !measuredFits.fits.has(baseKey) ? null
              : measuredFitFor(item, record, measuredFits.fits, pending.has(idle?.id) ? null : idle, ram, isBase);
            const saved = record.classification.sourceFit;
            if (fit && !same(saved, fit)) { pending.set(record.id, [record, fit]); unmeasured.delete(record.id); stale.delete(record.id); }
            else if (!fit && !saved) unmeasured.add(record.id);
            else if (!fit && saved && !measuredFits.fits.has(item.key) && measuredFits.fits.has(baseKey)) stale.add(record.id);
          }
          let i = 0;
          for (const [record, fit] of pending.values()) {
            if (!mayStart()) { counts.kvar = pending.size - i; return result(false, phase, `Pågår: ${counts.passade} klipp passade i det här anropet, ${counts.kvar} kvar. Anropa igen.`); }
            i += 1;
            await classifyFit(record, fit);
            counts.passade += 1; changed();
          }
          counts.omatta = unmeasured.size;
          if (counts.omatta) warnings.push(`${counts.omatta} klipp saknar uppmätt passning och ritas i sin egen ram tills de mäts: Admin, dealerns klippkarta, Mät passning.`);
          if (stale.size) warnings.push(`${stale.size} klipp behåller en passning som är mätt mot en tidigare grundloop (den nya mätningen gick inte att använda): mät om dem i Admin, dealerns klippkarta, Mät passning.`);
        }
        // 6. Lobbymedia: workerns lobbybild och lobbyloop ur grundloopen, sparade och bundna med Admins egen väg
        // (createLobbyMediaBinder, samma kontroller som Admins knapp och den automatiska vägen) när dealern saknar dem. Källan
        // ska vara dealerns sparade grundloop. Ett fel här stoppar aldrig importen: dealern är klar, och Admin tar fram
        // lobbymedia när grundloopen sparas nästa gång (eller med tools/lobby-media-auto.mjs).
        phase = 'lobby';
        let lobbyBound = false;
        if (!lobby.warning) {
          const saved = await projectDocument();
          if (!saved.value.dealers.find(row => row.id === D.id)?.lobby) {
            if (!mayStart()) return result(false, phase, 'Pågår: lobbymedia sparas i nästa anrop. Anropa igen.');
            const base = prodFor(itemsOf(plan, [plan.bases[0]])[0], await recordsNow());
            const [still, loop] = await Promise.all([lobbyFile(leveransJobId, lobby.still), lobby.loop ? lobbyFile(leveransJobId, lobby.loop) : null]);
            if (!base || !still || (lobby.loop && !loop)) warnings.push('Lobbymedia: filerna saknas i jobbets mapp eller har ändrats; Admin tar fram dem när grundloopen sparas.');
            else {
              try {
                await binder().bind({ actor, signal, onlyMissing: true, stillAuthorized: authorized,
                  input: { dealerId: D.id, expectedRevision: saved.revision, source: { id: base.id, sha256: base.sha256 },
                    still: { bytes: still, contentType: lobby.still.contentType }, loop: loop ? { bytes: loop, contentType: lobby.loop.contentType } : null } });
                counts.lobby = 1; lobbyBound = true; changed();
              } catch (error) {
                // Ett samtidigt sparande: nästa anrop försöker igen mot det nya projektet. Behörighet och avbrott stoppar som annars.
                if (['lobby_media_stale', 'studio_conflict'].includes(error?.code)) return result(false, phase, 'Pågår: projektet ändrades medan lobbymedia sparades. Anropa igen.');
                if (signal?.aborted || error?.statusCode === 403) throw error;
                if (error?.code !== 'lobby_media_exists') warnings.push(`Lobbymedia kunde inte sparas (${error instanceof LobbyMediaError || typeof error?.code === 'string' ? error.code : 'okänt fel'}); Admin tar fram dem när grundloopen sparas.`);
              }
            }
          }
        }
        // 7. Till bord / Från bord på grön skärm (plan.scene, frivilliga): registreras, mäts och binds som fackstandard på
        // dealerns transition.scene-linje. En spelmotor före capability v54 nekar posten (studio_presentation_runtime_update_
        // required): dealern är ändå klar, och nästa import (Gör om ett klipp, eller Försök igen) lägger in dem.
        phase = 'scene';
        let sceneBound = 0;
        if (plan.scene.length) {
          try {
            let rows = await recordsNow();
            for (const item of plan.scene) {
              if (prodFor(item, rows)) continue;
              if (!mayStart()) return result(false, phase, 'Pågår: till och från bord läggs in i nästa anrop. Anropa igen.');
              await registerClip(item, await clipBytes(item)); changed(); rows = await recordsNow();
            }
            for (const item of plan.scene) {
              const record = prodFor(item, rows);
              if (!record) conflict(`${item.rel} saknas i Admin. Kör importen igen.`);
              if (record.mediaTiming) continue;
              if (!mayStart()) return result(false, phase, 'Pågår: till och från bord mäts i nästa anrop. Anropa igen.');
              await measureClip(record); changed(); rows = await recordsNow();
            }
            const store = gamePolicy.projectStore({ actor });
            const project = await store.load();
            const next = bindSceneTransitions(project, D.id, Object.fromEntries(plan.scene.map(item => [item.classification.situation, prodFor(item, rows)])));
            if (!same(next, project)) {
              if (!mayStart()) return result(false, phase, 'Pågår: till och från bord kopplas i nästa anrop. Anropa igen.');
              await validateProjectBindings(next);
              await mutationTransaction(async () => { await authorized(); return store.save(next, project.revision); }, { presentationMutation: { kind: 'project', value: next } });
              counts.projekt = 1; changed();
            }
            sceneBound = plan.scene.length;
          } catch (error) {
            if (signal?.aborted || error?.statusCode === 403) throw error;
            if (error?.code === 'studio_conflict') return result(false, phase, 'Pågår: projektet ändrades medan till och från bord kopplades. Anropa igen.');
            warnings.push(error?.code === PRESENTATION_RUNTIME_UPDATE_REQUIRED
              ? 'Till bord och från bord läggs in när spelservern är uppdaterad: gör om dem på snabbsidan, eller kör importen igen.'
              : `Till bord och från bord kunde inte läggas in (${typeof error?.code === 'string' ? error.code : 'okänt fel'}); dealern är klar utan dem.`);
          }
        }
        phase = 'klar';
        const wrote = counts.dealer + counts.nyaKlipp + counts.matta + counts.landningar + counts.projekt + counts.passade + counts.lobby;
        return result(true, 'klar', `Klart: ${D.label} (${D.id}) har ${plan.items.length} klipp med speltid, landningar, vila, sko, givbank, tysta gester och uppmätt passning${counts.omatta ? ` (${counts.omatta} klipp utan mätning; mät dem i Admin)` : ''}${lobbyBound ? ', och lobbymedia ur grundloopen' : ''}${sceneBound ? `, ${sceneBound === 2 ? 'till och från bord' : 'ett av till och från bord'}` : ''}${wrote ? '' : ' (inget nytt att skriva)'}.`);
      } catch (error) {
        throw publicError(error, phase);
      }
    },
  });
}
