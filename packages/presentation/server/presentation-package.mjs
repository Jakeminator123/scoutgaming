import { createHash } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { EXTENDED_PRESENTATION_FORMAT, EXTENDED_PRESENTATION_DATA_LIMIT, LARGE_BRANDING_LIMIT, LEGACY_BRANDING_LIMIT, validatePresentationBranding } from './presentation-storage.mjs';
import { PRESENTATION_PACKAGE_LIMIT, PRESENTATION_PACKAGE_TOO_LARGE } from '../contracts/presentation-package-size.mjs';
import { OPERATOR_LIFECYCLE_KEY } from '../../operators/contracts/operator-lifecycle-key.mjs';
import { gzipSync, gunzipSync, brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib';
import { validatePresentationPackage } from '../contracts/presentation-layers.mjs';
import { canonicalStudioJson, StudioStorageError } from '../../studio-registry/server/document-contract.mjs';
import { resolveRoomBranding } from '../../operators/contracts/branding.mjs';

// A reserved, server-authored part of the existing immutable operator package.
// Legacy encodings retain their exact bounds. The explicit extended envelope
// requires optional storage version 020 and runtime capability 29 before writing;
// over 30 720 characters also storage 026 and an engine that advertises packageLimit
// (capability 50). Readers accept up to PRESENTATION_PACKAGE_LIMIT; the writers' gates are
// presentation-runtime-readiness.mjs (engine) and assertExtendedPresentationStorage (storage).
export const PRESENTATION_PACKAGE_KEY = '_scoutPresentation';
// Admins tilldelning till bolaget (apps/studio/lib/partner-assignment.mjs):
// följer med paketet men aldrig i den publika brandingen.
export const PARTNER_ASSIGNMENT_KEY = 'assignment';
const GZIP_LIMIT = 6500, BROTLI_LIMIT = 7400, OUTPUT_LIMIT = 256 * 1024;
const fail = (status = 422) => { throw new StudioStorageError('studio_invalid_presentation', status); };
// 413 names the limit that was exceeded, so Admin and scripts can show the size (presentation-package-size.mjs).
const tooLarge = (size, limit, measure) => {
  throw Object.assign(new StudioStorageError(PRESENTATION_PACKAGE_TOO_LARGE, 413), { details: { size, limit, measure } });
};
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
// The extended envelope's write limit is 30 720 characters unless the caller runs in a limit
// context: Admin's readiness sets the limit it negotiated (min of the engine's packageLimit and
// the storage's) for a verified transaction, and a preparation that hit 30 720 runs once more
// under the limit readiness resolved (presentation-runtime-readiness.mjs). No caller gets the
// larger limit by default. State: {limit, overflowed}; an encode that hits a limit below the
// reader bound marks overflowed, so the preparation knows a larger limit could change it.
const packageLimitContext = new AsyncLocalStorage();
export function presentationPackageWriteLimit() {
  const limit = packageLimitContext.getStore()?.limit;
  return Number.isSafeInteger(limit) && limit >= EXTENDED_PRESENTATION_DATA_LIMIT && limit <= PRESENTATION_PACKAGE_LIMIT ? limit : EXTENDED_PRESENTATION_DATA_LIMIT;
}
export function runWithPresentationPackageLimit(state, work) {
  return packageLimitContext.run(state, work);
}
// `limit` bounds the extended envelope: the context's limit by default, at most PRESENTATION_PACKAGE_LIMIT.
export function encodePresentationPackage(value, {allowExtended=false, limit=presentationPackageWriteLimit()} = {}) {
  if (!Number.isSafeInteger(limit) || limit < BROTLI_LIMIT || limit > PRESENTATION_PACKAGE_LIMIT) fail();
  const checked = validatePresentationPackage(value);
  const bytes = Buffer.from(canonicalStudioJson(checked));
  if (bytes.length > OUTPUT_LIMIT) tooLarge(bytes.length, OUTPUT_LIMIT, 'uncompressed');
  // Preserve historical bytes for packages that already fit the gzip contract.
  let data = gzipSync(bytes).toString('base64url'), encoding = 'gzip-base64url', format = 'croupier-lanes-v1';
  if (data.length > GZIP_LIMIT) {
    data = brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11,
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT } }).toString('base64url');
    encoding = 'br-base64url';
    // Mode is an encoder hint, not a different format. Try it only after text
    // overflow so all existing valid envelopes keep their original bytes.
    if (data.length > BROTLI_LIMIT) data = brotliCompressSync(bytes, { params: {
      [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_FONT } }).toString('base64url');
    if (data.length > BROTLI_LIMIT) {
      if (allowExtended !== true || data.length > limit) {
        const state = packageLimitContext.getStore();
        if (allowExtended === true && limit < PRESENTATION_PACKAGE_LIMIT && state && typeof state === 'object') state.overflowed = true;
        tooLarge(data.length, allowExtended === true ? limit : BROTLI_LIMIT, 'compressed');
      }
      format = EXTENDED_PRESENTATION_FORMAT;
    }
  }
  return Object.freeze({ format, encoding, sha256: digest(bytes), data });
}
export function decodePresentationPackage(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).sort().join(',') !== 'data,encoding,format,sha256'
    || !['croupier-lanes-v1',EXTENDED_PRESENTATION_FORMAT].includes(value.format) || !['gzip-base64url','br-base64url'].includes(value.encoding)
    || value.format === EXTENDED_PRESENTATION_FORMAT && value.encoding !== 'br-base64url'
    || typeof value.data !== 'string' || !value.data.length || value.data.length > (value.format === EXTENDED_PRESENTATION_FORMAT ? PRESENTATION_PACKAGE_LIMIT : value.encoding === 'br-base64url' ? BROTLI_LIMIT : GZIP_LIMIT)
    || !/^[A-Za-z0-9_-]+$/.test(value.data) || !/^[a-f0-9]{64}$/.test(value.sha256)) fail(503);
  try {
    const zipped = Buffer.from(value.data, 'base64url');
    if (zipped.toString('base64url') !== value.data) fail(503);
    const decompress = value.encoding === 'br-base64url' ? brotliDecompressSync : gunzipSync;
    const result = decompress(zipped, { maxOutputLength: OUTPUT_LIMIT, info: true });
    if (result.engine.bytesWritten !== zipped.length) fail(503);
    const bytes = result.buffer;
    if (digest(bytes) !== value.sha256) fail(503);
    const checked = validatePresentationPackage(JSON.parse(bytes.toString('utf8')));
    if (canonicalStudioJson(checked) !== bytes.toString('utf8')) fail(503);
    return checked;
  } catch { fail(503); }
}
export function readPackagePresentation(pack) {
  if (!pack?.branding || !Object.hasOwn(pack.branding, PRESENTATION_PACKAGE_KEY)) return null;
  const presentation = decodePresentationPackage(pack.branding[PRESENTATION_PACKAGE_KEY]);
  if (presentation.lanes.some(lane => !pack.lanes?.includes(lane.id))
    || pack.lanes?.some(id => !presentation.lanes.some(lane => lane.id === id))) fail(503);
  return presentation;
}
// The frozen lane bounds the dealer; its room override wins over the matching
// operator default. An explicit invalid choice must never fall back to a bank.
export function resolvePackageRoomDealer(pack, room, presentation = readPackagePresentation(pack)) {
  const lane = presentation?.lanes.find(row => row.id === room?.presentationLaneId);
  if (!lane || !room?.operatorId || pack?.operatorId !== room.operatorId
    || !pack.tables?.includes(room.id) || !pack.lanes?.includes(lane.id)) return null;
  const branding = resolveRoomBranding({lane:presentation.lanes[0].id,...pack.branding}, room.id, lane.id);
  const roomChoice = Object.hasOwn(pack.branding?.roomOverrides?.[room.id] ?? {}, 'dealer');
  // The existing operator writer uses null to clear its default. Room choices
  // are explicit strings; a malformed override remains an invalid selection.
  const dealerId = roomChoice ? branding.dealer : branding.dealer ?? lane.layers.dealer.default;
  return typeof dealerId === 'string' && lane.layers.dealer.allowed.includes(dealerId) ? dealerId : null;
}
export function withPackagePresentation(branding, presentation, options) {
  const kept = Object.fromEntries([OPERATOR_LIFECYCLE_KEY, PARTNER_ASSIGNMENT_KEY].filter(key => Object.hasOwn(branding ?? {}, key)).map(key => [key, structuredClone(branding[key])]));
  const next = { ...normalizePresentationBranding(branding,presentation), ...kept, [PRESENTATION_PACKAGE_KEY]: encodePresentationPackage(presentation,options) };
  try { validatePresentationBranding(next); } catch { brandingTooLarge(next); }
  return next;
}
// The whole branding (the company's choices and the envelope) and its ordinary part have
// the reader bounds of presentation-storage.mjs; the storage's own bound (32 768 without 026)
// is checked on the write connection. Other refusals keep the earlier 413.
function brandingTooLarge(next) {
  const bytes = value => { try { return Buffer.byteLength(canonicalStudioJson(value)); } catch { return 0; } };
  const ordinary = { ...next }; delete ordinary[PRESENTATION_PACKAGE_KEY];
  const total = bytes(next), own = bytes(ordinary);
  const limit = next[PRESENTATION_PACKAGE_KEY].format === EXTENDED_PRESENTATION_FORMAT ? LARGE_BRANDING_LIMIT : LEGACY_BRANDING_LIMIT;
  if (total > limit) tooLarge(total, limit, 'branding');
  if (own > LEGACY_BRANDING_LIMIT) tooLarge(own, LEGACY_BRANDING_LIMIT, 'branding');
  fail(413);
}
export function normalizePresentationBranding(branding,presentation) {
  const next=publicPackageBranding(branding);
  const lane=presentation.lanes.find(row=>row.id===next.lane)??presentation.lanes[0];
  if(Object.hasOwn(next,'lane')&&next.lane!==lane.id)delete next.lane;
  for(const role of ['background','table','dealer']) {
    if(next[role]!==undefined&&next[role]!==null&&!lane.layers[role].allowed.includes(next[role]))delete next[role];
  }
  const colors=lane.layers.table.colors;
  if(colors?.length&&Object.hasOwn(next,'color')&&!colors.includes(next.color))delete next.color;
  return next;
}
export function publicPackageBranding(branding) {
  const copy = structuredClone(branding ?? {});
  delete copy[PRESENTATION_PACKAGE_KEY];
  delete copy[OPERATOR_LIFECYCLE_KEY];
  delete copy[PARTNER_ASSIGNMENT_KEY];
  return copy;
}
