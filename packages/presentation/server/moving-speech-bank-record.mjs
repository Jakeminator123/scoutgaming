// Server-only contract for a dealer's moving speech bank record, shared by the
// cloud configuration check (env), the game engine (env and project document)
// and Admin (read only). The record is the private manifest's media reference;
// its pathname binds the bank to its own dealer's moving-bank folder.
import {validatePrivateMedia} from '../../studio-registry/server/private-media-contract.mjs';
import {MOVING_DRIFT_DEALER_ID} from '../contracts/moving-drift/moving-drift.mjs';
import {movingSpeechProfiles} from './moving-speech-endpoints.mjs';

export const MOVING_BANK_RECORD_MAX_BYTES = 128 * 1024;
const SHA = /^[a-f0-9]{64}$/, UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const ANY_DEALER = /^croupier\/media\/dealers\/[a-z][a-z0-9-]{0,39}\/runtime\/moving-bank\//;
const fail = () => { throw Error('moving_bank_record_invalid'); };

/** The only folder a dealer's bank manifest, archive and receipt may live in. */
export function movingBankPrefix(dealerId) {
  if (typeof dealerId !== 'string' || !MOVING_DRIFT_DEALER_ID.test(dealerId)) fail();
  return `croupier/media/dealers/${dealerId}/runtime/moving-bank/`;
}

/** A private JSON manifest reference in some dealer's moving-bank folder (any dealer). */
export function movingBankRecordShape(value) {
  let record;
  try { record = validatePrivateMedia(value); } catch { fail(); }
  if (record.contentType !== 'application/json' || record.size > MOVING_BANK_RECORD_MAX_BYTES
    || !ANY_DEALER.test(record.pathname)) fail();
  return Object.freeze({...record});
}

export function movingBankBelongsTo(record, dealerId) {
  try { return typeof record?.pathname === 'string' && record.pathname.startsWith(movingBankPrefix(dealerId)); }
  catch { return false; }
}

/** One bank record of exactly this dealer; throws moving_bank_record_invalid otherwise. */
export function movingBankRecord(dealerId, value) {
  const record = movingBankRecordShape(value);
  if (!movingBankBelongsTo(record, dealerId)) fail();
  return record;
}

const FIELD_KEYS = ['schemaVersion', 'record', 'bankHash', 'sourceSetSha256', 'enabled', 'jobId', 'builtAtMs'];

/** dealers[].movingSpeech (schemaVersion 1), written only by the server (Admin's job route). */
export function movingSpeechDocumentBank(dealerId, value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype
    || Object.keys(value).length !== FIELD_KEYS.length || FIELD_KEYS.some(key => !Object.hasOwn(value, key))
    || value.schemaVersion !== 1 || !SHA.test(value.bankHash ?? '') || !SHA.test(value.sourceSetSha256 ?? '')
    || typeof value.enabled !== 'boolean' || !(value.jobId === null || UUID.test(value.jobId ?? ''))
    || !Number.isSafeInteger(value.builtAtMs) || value.builtAtMs < 0) fail();
  return Object.freeze({dealerId, record:movingBankRecord(dealerId, value.record), bankHash:value.bankHash,
    sourceSetSha256:value.sourceSetSha256, enabled:value.enabled, jobId:value.jobId, builtAtMs:value.builtAtMs});
}

/** Every dealer's document bank. A field that does not validate is listed under invalid
 * (never trusted, never served); a dealer id that occurs twice is invalid as a whole. */
export function movingSpeechDocumentBanks(project) {
  const banks = new Map(), invalid = new Set(), seen = new Set();
  for (const dealer of Array.isArray(project?.dealers) ? project.dealers : []) {
    const dealerId = dealer?.id;
    if (typeof dealerId !== 'string' || !MOVING_DRIFT_DEALER_ID.test(dealerId)) continue;
    if (seen.has(dealerId)) { banks.delete(dealerId); invalid.add(dealerId); continue; }
    seen.add(dealerId);
    if (dealer.movingSpeech === undefined || dealer.movingSpeech === null) continue;
    try { banks.set(dealerId, movingSpeechDocumentBank(dealerId, dealer.movingSpeech)); }
    catch { invalid.add(dealerId); }
  }
  return {banks, invalid:[...invalid].sort()};
}

/** What the engine serves per dealer, as Admin can see it (Vercel has the drift profiles but
 * not CROUPIER_MOVING_SPEECH_BANK_RECORDS): an env bank is a profile with a 64-hex bankHash; a
 * document bank needs a profile for its endpoint (the dealer's row, dealers[].movingEndpoint, or
 * else its env profile: moving-speech-endpoints.mjs); an enabled document bank that differs from
 * the env bank is a conflict and the engine keeps that dealer off.
 * enabled: true only when the engine will serve that bank. */
export function movingSpeechBankSummaries({configuration, project}) {
  const {banks} = movingSpeechDocumentBanks(project), result = new Map();
  // An env bank is the variable's own; the endpoint a document bank uses is the dealer's effective profile.
  const profiles = new Map((configuration?.profiles ?? []).map(profile => [profile.dealerId, profile]));
  const effective = new Set(movingSpeechProfiles({configuration, project}).configuration.profiles.map(profile => profile.dealerId));
  for (const [dealerId, profile] of profiles) {
    if (SHA.test(profile.bankHash ?? '') && !banks.get(dealerId)?.enabled)
      result.set(dealerId, {bankHash:profile.bankHash, builtAtMs:null, enabled:true, source:'env'});
  }
  for (const [dealerId, bank] of banks) {
    if (!bank.enabled && result.has(dealerId)) continue;
    const profile = profiles.get(dealerId), envHash = SHA.test(profile?.bankHash ?? '') ? profile.bankHash : null;
    // A profile without its own bank (no 64-hex hash) is the endpoint slot a document bank uses.
    const served = bank.enabled && effective.has(dealerId) && (envHash === null || envHash === bank.bankHash);
    result.set(dealerId, {bankHash:bank.bankHash, builtAtMs:bank.builtAtMs, enabled:served, source:'document'});
  }
  return result;
}
