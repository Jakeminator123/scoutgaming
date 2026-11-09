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
// Ren modul: ingen I/O, inga miljövariabler.
import { StudioError } from '../../shared/studio-error.mjs';
import { validatePrivateMedia } from './private-media-contract.mjs';

export const MOVING_SPEECH_REGISTRATION_SCHEMA = 1;
export const MOVING_SPEECH_MANIFEST_MAX_BYTES = 128 * 1024;
const KEYS = Object.freeze(['schemaVersion', 'record', 'bankHash', 'sourceSetSha256', 'enabled', 'jobId', 'builtAtMs']);
const SHA = /^[a-f0-9]{64}$/, UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/, DEALER = /^[a-z][a-z0-9-]{0,39}$/;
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

const same = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (object(value)) return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}
// Dealerns sparade talbank, aktiv eller i papperskorgen (en återställd dealer får behålla sin).
function savedRegistrations(saved) {
  const found = new Map();
  for (const dealer of saved?.dealers ?? []) if (dealer?.movingSpeech) found.set(dealer.id, dealer.movingSpeech);
  for (const entry of saved?.dealerTrash ?? []) if (entry?.dealer?.movingSpeech && !found.has(entry.dealer.id)) found.set(entry.dealer.id, entry.dealer.movingSpeech);
  return found;
}

/**
 * Projektets sparning från Admins klient: fältet är serverägt. Ett utkast utan fältet får det sparade värdet tillbaka
 * (dealern, aktiv eller arkiverad, behåller sin talbank); ett utkast som lägger till eller ändrar det nekas med 409
 * studio_moving_speech_server_owned (ett gammalt utkast: läs in det sparade igen). Returnerar ett nytt utkast; draft ändras inte.
 */
export function carryServerOwnedMovingSpeech(draft, saved) {
  if (!object(draft)) return draft;
  const registrations = savedRegistrations(saved);
  const refuse = () => { throw new MovingSpeechRegistrationError('studio_moving_speech_server_owned', 409); };
  const carry = dealer => {
    if (!object(dealer)) return dealer;
    const before = registrations.get(dealer.id);
    if (Object.hasOwn(dealer, 'movingSpeech')) {
      if (!before || !same(dealer.movingSpeech, before)) refuse();
      return dealer;
    }
    return before ? { ...dealer, movingSpeech: structuredClone(before) } : dealer;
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
