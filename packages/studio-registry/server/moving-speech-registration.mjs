// Dealerns talbank i projektdokumentet: dealers[].movingSpeech (serverägt fält, schemaVersion 1).
//
//   { schemaVersion: 1, record, bankHash, sourceSetSha256, enabled, jobId, builtAtMs }
//
// record är exakt det som ett värde i CROUPIER_MOVING_SPEECH_BANK_RECORDS är: bankens privata manifestpost
// (validatePrivateMedia, application/json, högst 128 KiB) under croupier/media/dealers/<dealer>/runtime/moving-bank/.
// Spelmotorn läser fältet (services/game/speech/moving, PR C2) och laddar manifestet; inget här ger åtkomst till något.
//
// Bara servern skriver fältet: jobbet talbank (services/studio-worker/kinds/talbank.mjs) lämnar resultatet till Admins
// rutt POST /admin-app/api/jobs/<id>/talbank, som kontrollerar banken och sparar (apps/admin/lib/talbank-route.mjs).
// Projektets PUT från Admins klient bär över det sparade värdet och nekar varje ändring (carryServerOwnedMovingSpeech).
// Fältet publiceras aldrig: operatörspaketens dealerrader väljer sina fält (frozen-dealer-idle.mjs) och nekar okända.
//
// Dealerns GPU-plats i samma rad: dealers[].movingEndpoint (serverägt fält, schemaVersion 1).
//
//   { schemaVersion: 1, endpointId, templateId, jobId, createdAtMs }
//
// endpointId är dealerns egen serverless-endpoint hos RunPod, templateId mallen den skapades med (null när den inte är
// känd, till exempel en endpoint som fanns före knappen), jobId jobbet som lämnade den. Fältet bär ingen release och
// ingen talbank: motorn kräver sin egen release av workern och läser talbanken ur movingSpeech, så en ny workerrelease
// ändrar ingen rad. Spelmotorn och Admin läser fältet före miljövariabeln CROUPIER_STUDIO_MOVING_DRIFT_PROFILES
// (packages/presentation/server/moving-speech-endpoints.mjs). Bara servern skriver det: jobbtjänsten lämnar en skapad
// endpoint till POST /admin-app/api/jobs/<id>/talplats (apps/admin/lib/talplats-route.mjs). Samma regler som talbanken:
// projektets PUT bär över det sparade värdet och nekar varje ändring, och fältet publiceras aldrig.
// Ren modul: ingen I/O, inga miljövariabler.
import { StudioError } from '../../shared/studio-error.mjs';
import { validatePrivateMedia } from './private-media-contract.mjs';

export const MOVING_SPEECH_REGISTRATION_SCHEMA = 1;
export const MOVING_SPEECH_MANIFEST_MAX_BYTES = 128 * 1024;
const KEYS = Object.freeze(['schemaVersion', 'record', 'bankHash', 'sourceSetSha256', 'enabled', 'jobId', 'builtAtMs']);
const SHA = /^[a-f0-9]{64}$/, UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/, DEALER = /^[a-z][a-z0-9-]{0,39}$/;
const ENDPOINT_KEYS = Object.freeze(['schemaVersion', 'endpointId', 'templateId', 'jobId', 'createdAtMs']);
export const MOVING_ENDPOINT_REGISTRATION_SCHEMA = 1;
/** En endpoint eller mall hos RunPod: samma form som talbankjobbets endpoint (STUDIO_TALBANK_ENDPOINT i studio-jobs-contract.mjs),
 * som också ryms i motorns driftobservatör (moving-drift-observer.mjs). */
export const MOVING_ENDPOINT_ID = /^[a-z0-9]{8,40}$/;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export class MovingSpeechRegistrationError extends Error {
  constructor(code = 'studio_moving_speech_invalid', statusCode = 422) {
    super(code); this.name = 'MovingSpeechRegistrationError'; this.code = code; this.statusCode = statusCode;
  }
}
const invalid = () => { throw new MovingSpeechRegistrationError(); };

/** Bankens prefix för en dealer: manifestet, arkivet och kvittot ligger alltid under det. */
export const movingSpeechBankPrefix = dealerId => `croupier/media/dealers/${dealerId}/runtime/moving-bank/`;

/** Manifestposten, samma kontroll som motorn gör på ett värde i CROUPIER_MOVING_SPEECH_BANK_RECORDS (bunden till dealern). */
export function validateMovingSpeechManifestRecord(record, dealerId) {
  if (!DEALER.test(dealerId ?? '') || !object(record)) invalid();
  try { validatePrivateMedia(record); } catch (error) { if (error instanceof StudioError) invalid(); throw error; }
  if (record.contentType !== 'application/json' || record.size > MOVING_SPEECH_MANIFEST_MAX_BYTES
    || !record.pathname.startsWith(movingSpeechBankPrefix(dealerId))) invalid();
  return { provider: record.provider, pathname: record.pathname, contentType: record.contentType, size: record.size, sha256: record.sha256 };
}

/** dealers[].movingSpeech, oförändrat, eller MovingSpeechRegistrationError (422 studio_moving_speech_invalid). */
export function validateDealerMovingSpeech(value, { dealerId } = {}) {
  if (!object(value) || Object.keys(value).length !== KEYS.length || !KEYS.every(key => Object.hasOwn(value, key))
    || value.schemaVersion !== MOVING_SPEECH_REGISTRATION_SCHEMA || !SHA.test(value.bankHash ?? '') || !SHA.test(value.sourceSetSha256 ?? '')
    || typeof value.enabled !== 'boolean' || !(value.jobId === null || UUID.test(value.jobId ?? ''))
    || !Number.isSafeInteger(value.builtAtMs) || value.builtAtMs < 0) invalid();
  validateMovingSpeechManifestRecord(value.record, dealerId);
  return value;
}

/** Ett nytt värde i kanonisk nyckelordning (det som sparas). */
export function movingSpeechRegistration({ record, bankHash, sourceSetSha256, enabled = true, jobId = null, builtAtMs }, { dealerId } = {}) {
  const value = { schemaVersion: MOVING_SPEECH_REGISTRATION_SCHEMA, record: validateMovingSpeechManifestRecord(record, dealerId),
    bankHash, sourceSetSha256, enabled, jobId, builtAtMs };
  return validateDealerMovingSpeech(value, { dealerId });
}

/** dealers[].movingEndpoint, oförändrat, eller MovingSpeechRegistrationError (422 studio_moving_endpoint_invalid). */
export function validateDealerMovingEndpoint(value) {
  if (!object(value) || Object.getPrototypeOf(value) !== Object.prototype
    || Object.keys(value).length !== ENDPOINT_KEYS.length || !ENDPOINT_KEYS.every(key => Object.hasOwn(value, key))
    || value.schemaVersion !== MOVING_ENDPOINT_REGISTRATION_SCHEMA
    || typeof value.endpointId !== 'string' || !MOVING_ENDPOINT_ID.test(value.endpointId)
    || !(value.templateId === null || typeof value.templateId === 'string' && MOVING_ENDPOINT_ID.test(value.templateId))
    || !(value.jobId === null || typeof value.jobId === 'string' && UUID.test(value.jobId))
    || !Number.isSafeInteger(value.createdAtMs) || value.createdAtMs < 0) throw new MovingSpeechRegistrationError('studio_moving_endpoint_invalid');
  return value;
}

/** Ett nytt värde i kanonisk nyckelordning (det som sparas). */
export function movingEndpointRegistration({ endpointId, templateId = null, jobId = null, createdAtMs }) {
  return validateDealerMovingEndpoint({ schemaVersion: MOVING_ENDPOINT_REGISTRATION_SCHEMA, endpointId, templateId, jobId, createdAtMs });
}

const same = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (object(value)) return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}
// De serverägda fälten i dealerns rad: talbanken och GPU-platsen.
const SERVER_OWNED = Object.freeze(['movingSpeech', 'movingEndpoint']);
// Dealerns sparade värde för ett serverägt fält, aktiv eller i papperskorgen (en återställd dealer får behålla sitt).
function savedRegistrations(saved, field) {
  const found = new Map();
  for (const dealer of saved?.dealers ?? []) if (dealer?.[field]) found.set(dealer.id, dealer[field]);
  for (const entry of saved?.dealerTrash ?? []) if (entry?.dealer?.[field] && !found.has(entry.dealer.id)) found.set(entry.dealer.id, entry.dealer[field]);
  return found;
}

/**
 * Projektets sparning från Admins klient: talbanken (movingSpeech) och GPU-platsen (movingEndpoint) är serverägda. Ett
 * utkast utan fältet får det sparade värdet tillbaka (dealern, aktiv eller arkiverad, behåller sitt); ett utkast som lägger
 * till eller ändrar det nekas med 409 studio_moving_speech_server_owned (ett gammalt utkast: läs in det sparade igen).
 * Returnerar ett nytt utkast; draft ändras inte.
 */
export function carryServerOwnedMovingSpeech(draft, saved) {
  if (!object(draft)) return draft;
  const registrations = new Map(SERVER_OWNED.map(field => [field, savedRegistrations(saved, field)]));
  const refuse = () => { throw new MovingSpeechRegistrationError('studio_moving_speech_server_owned', 409); };
  const carry = dealer => {
    if (!object(dealer)) return dealer;
    let next = dealer;
    for (const field of SERVER_OWNED) {
      const before = registrations.get(field).get(dealer.id);
      if (Object.hasOwn(dealer, field)) { if (!before || !same(dealer[field], before)) refuse(); }
      else if (before) next = { ...next, [field]: structuredClone(before) };
    }
    return next;
  };
  const next = { ...draft };
  if (Array.isArray(draft.dealers)) next.dealers = draft.dealers.map(carry);
  if (Array.isArray(draft.dealerTrash)) next.dealerTrash = draft.dealerTrash.map(entry => object(entry) && object(entry.dealer) ? { ...entry, dealer: carry(entry.dealer) } : entry);
  return next;
}

/** Projektet med dealerns nya talbank (serverns enda skrivväg). Kastar 404 studio_dealer_not_found utan aktiv dealer. */
export function withDealerMovingSpeech(project, dealerId, value) {
  const index = (project?.dealers ?? []).findIndex(row => row?.id === dealerId);
  if (index < 0) throw new MovingSpeechRegistrationError('studio_dealer_not_found', 404);
  const checked = validateDealerMovingSpeech(value, { dealerId });
  const next = structuredClone(project);
  next.dealers[index] = { ...next.dealers[index], movingSpeech: structuredClone(checked) };
  return next;
}

/** Projektet med dealerns GPU-plats (serverns enda skrivväg). Kastar 404 studio_dealer_not_found utan aktiv dealer. */
export function withDealerMovingEndpoint(project, dealerId, value) {
  const index = (project?.dealers ?? []).findIndex(row => row?.id === dealerId);
  if (index < 0) throw new MovingSpeechRegistrationError('studio_dealer_not_found', 404);
  const checked = validateDealerMovingEndpoint(value);
  const next = structuredClone(project);
  next.dealers[index] = { ...next.dealers[index], movingEndpoint: structuredClone(checked) };
  return next;
}

/**
 * Projektet utan dealerns GPU-plats (Ta bort GPU-plats, serverns enda väg att ta bort fältet; talplats-route.mjs). Dealern
 * faller då tillbaka på sin profil i miljövariabeln, om hon har en. Kastar 404 studio_dealer_not_found utan aktiv dealer.
 */
export function withoutDealerMovingEndpoint(project, dealerId) {
  const index = (project?.dealers ?? []).findIndex(row => row?.id === dealerId);
  if (index < 0) throw new MovingSpeechRegistrationError('studio_dealer_not_found', 404);
  const next = structuredClone(project);
  const { movingEndpoint: _removed, ...rest } = next.dealers[index];
  next.dealers[index] = rest;
  return next;
}
