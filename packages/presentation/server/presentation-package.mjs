import { createHash } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { EXTENDED_PRESENTATION_FORMAT, EXTENDED_PRESENTATION_DATA_LIMIT, EXTENDED_BRANDING_LIMIT, LARGE_BRANDING_LIMIT, LEGACY_BRANDING_LIMIT, isExtendedPresentationEnvelope, validatePresentationBranding } from './presentation-storage.mjs';
import { PRESENTATION_PACKAGE_LIMIT, PRESENTATION_PACKAGE_NODE_LIMIT, PRESENTATION_PACKAGE_OUTPUT_LIMIT, PRESENTATION_PACKAGE_READ_LIMIT, PRESENTATION_PACKAGE_READ_NODE_LIMIT, PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT, PRESENTATION_PACKAGE_TOO_LARGE } from '../contracts/presentation-package-size.mjs';
import { OPERATOR_LIFECYCLE_KEY } from '../../operators/contracts/operator-lifecycle-key.mjs';
import { gzipSync, gunzipSync, brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib';
import { validatePresentationPackage } from '../contracts/presentation-layers.mjs';
import { canonicalStudioJson, cloneStudioJson, StudioStorageError } from '../../studio-registry/server/document-contract.mjs';
import { resolveRoomBranding } from '../../operators/contracts/branding.mjs';

// A reserved, server-authored part of the existing immutable operator package.
// Legacy encodings retain their exact bounds. The explicit extended envelope
// requires optional storage version 020 and runtime capability 29 before writing;
// over 30 720 characters also storage 026 and an engine that advertises packageLimit
// (capability 50). Readers accept what capability 51 advertises: envelopes up to
// PRESENTATION_PACKAGE_READ_LIMIT characters and up to PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT bytes
// of JSON. Writers stay at OUTPUT_LIMIT and 20 000 values unless the engine advertises v51; their
// gates are presentation-runtime-readiness.mjs (engine) and assertExtendedPresentationStorage (storage).
export const PRESENTATION_PACKAGE_KEY = '_scoutPresentation';
// Admins tilldelning till bolaget (apps/studio/lib/partner-assignment.mjs):
// följer med paketet men aldrig i den publika brandingen.
export const PARTNER_ASSIGNMENT_KEY = 'assignment';
const GZIP_LIMIT = 6500, BROTLI_LIMIT = 7400, OUTPUT_LIMIT = PRESENTATION_PACKAGE_OUTPUT_LIMIT;
const fail = (status = 422) => { throw new StudioStorageError('studio_invalid_presentation', status); };
// 413 names the limit that was exceeded, so Admin and scripts can show the size (presentation-package-size.mjs).
const tooLarge = (size, limit, measure) => {
  throw Object.assign(new StudioStorageError(PRESENTATION_PACKAGE_TOO_LARGE, 413), { details: { size, limit, measure } });
};
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
// Write limits: the extended envelope (characters) and the whole branding (bytes). Legacy holds
// unless both the engine advertises packageLimit (v50, whose reader also takes branding up to
// 131 072) and the storage has Studio 026; then large holds. Without a limit context writers
// get legacy. Admin's readiness sets the limits it negotiated for a verified transaction, and
// a preparation that hit the legacy envelope runs once more under the limits readiness
// resolved (presentation-runtime-readiness.mjs). State: {limits, overflowed}; an encode that
// hits a legacy envelope limit marks overflowed, so the preparation knows a larger limit helps.
export const LEGACY_WRITE_LIMITS = Object.freeze({packageLimit: EXTENDED_PRESENTATION_DATA_LIMIT, brandingLimit: EXTENDED_BRANDING_LIMIT});
export const LARGE_WRITE_LIMITS = Object.freeze({packageLimit: PRESENTATION_PACKAGE_LIMIT, brandingLimit: LARGE_BRANDING_LIMIT});
// The unpacked JSON: 262 144 bytes and 20 000 values unless the engine advertises v51
// (packageOutputLimit, packageNodeLimit); a limit context without them gets these.
export const LEGACY_OUTPUT_LIMITS = Object.freeze({outputLimit: OUTPUT_LIMIT, nodeLimit: PRESENTATION_PACKAGE_NODE_LIMIT});
export const WIDE_OUTPUT_LIMITS = Object.freeze({outputLimit: PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT, nodeLimit: PRESENTATION_PACKAGE_READ_NODE_LIMIT});
const packageLimitContext = new AsyncLocalStorage();
const within = (value, low, high) => Number.isSafeInteger(value) && value >= low && value <= high;
// {packageLimit, brandingLimit} and, when the context carries v51's, {outputLimit, nodeLimit}.
export function presentationPackageWriteLimits() {
  const limits = packageLimitContext.getStore()?.limits;
  if (!(within(limits?.packageLimit, EXTENDED_PRESENTATION_DATA_LIMIT, PRESENTATION_PACKAGE_LIMIT)
    && within(limits?.brandingLimit, EXTENDED_BRANDING_LIMIT, LARGE_BRANDING_LIMIT))) return {...LEGACY_WRITE_LIMITS};
  const wide = within(limits.outputLimit, OUTPUT_LIMIT, PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT)
    && within(limits.nodeLimit, PRESENTATION_PACKAGE_NODE_LIMIT, PRESENTATION_PACKAGE_READ_NODE_LIMIT);
  return {packageLimit: limits.packageLimit, brandingLimit: limits.brandingLimit,
    ...(wide ? {outputLimit: limits.outputLimit, nodeLimit: limits.nodeLimit} : {})};
}
export function runWithPresentationPackageLimits(state, work) {
  return packageLimitContext.run(state, work);
}
const brandingBytes = value => { try { return Buffer.byteLength(canonicalStudioJson(value)); } catch { return 0; } };
/**
 * The limits for rewriting a package whose current branding is `branding`. A published envelope
 * over 30 720 characters, or a branding over 32 768 bytes, was only ever written under the large
 * limits (an engine advertising v50 and Studio 026), so rewriting such a package uses them:
 * dealer and scene retirement, the material trash and the company's merge never refuse a
 * published package for a size it already has, wherever they run. Any other package gets the
 * context's limits. The engine and the storage are still checked before and during SQL.
 */
export function presentationRewriteLimits(branding) {
  const limits = presentationPackageWriteLimits(), envelope = branding?.[PRESENTATION_PACKAGE_KEY];
  if (!isExtendedPresentationEnvelope(envelope)) return limits;
  const large = envelope.data.length > LEGACY_WRITE_LIMITS.packageLimit || brandingBytes(branding) > LEGACY_WRITE_LIMITS.brandingLimit;
  // A published package over 262 144 bytes or 20 000 values of JSON was only ever written under v51.
  const wide = !limits.outputLimit && wideEnvelope(envelope);
  if (!large && !wide) return limits;
  return {...(large ? LARGE_WRITE_LIMITS : limits), ...(wide ? WIDE_OUTPUT_LIMITS : {}),
    ...(!wide && limits.outputLimit ? {outputLimit: limits.outputLimit, nodeLimit: limits.nodeLimit} : {})};
}
const jsonValues = value => { let count = 1; if (value && typeof value === 'object') for (const item of Object.values(value)) count += jsonValues(item); return count; };
function wideEnvelope(envelope) {
  try {
    const bytes = brotliDecompressSync(Buffer.from(envelope.data, 'base64url'), { maxOutputLength: PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT });
    return bytes.length > OUTPUT_LIMIT || jsonValues(JSON.parse(bytes.toString('utf8'))) > PRESENTATION_PACKAGE_NODE_LIMIT;
  } catch { return false; }
}
// The package's unpacked size: {bytes, nodes} of its canonical JSON, up to what v51 reads (413 past it).
export function presentationPackageMeasure(value) {
  const checked = validatePresentationPackage(value), nodes = jsonValues(checked);
  if (nodes > PRESENTATION_PACKAGE_READ_NODE_LIMIT) tooLarge(nodes, PRESENTATION_PACKAGE_READ_NODE_LIMIT, 'nodes');
  const bytes = Buffer.byteLength(JSON.stringify(cloneStudioJson(checked, { maxNodes: PRESENTATION_PACKAGE_READ_NODE_LIMIT, maxBytes: Number.MAX_SAFE_INTEGER })));
  if (bytes > PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT) tooLarge(bytes, PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT, 'uncompressed');
  return {bytes, nodes};
}
// `limit` bounds the extended envelope: the context's limit by default, at most PRESENTATION_PACKAGE_LIMIT.
// `outputLimit` and `nodeLimit` bound the unpacked JSON of an extended write: the context's (v51) or
// 262 144 bytes and 20 000 values, at most what v51 reads. A write without allowExtended keeps the latter.
export function encodePresentationPackage(value, {allowExtended=false, limit=presentationPackageWriteLimits().packageLimit,
  outputLimit=presentationPackageWriteLimits().outputLimit ?? OUTPUT_LIMIT, nodeLimit=presentationPackageWriteLimits().nodeLimit ?? PRESENTATION_PACKAGE_NODE_LIMIT} = {}) {
  if (!Number.isSafeInteger(limit) || limit < BROTLI_LIMIT || limit > PRESENTATION_PACKAGE_LIMIT
    || !within(outputLimit, OUTPUT_LIMIT, PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT)
    || !within(nodeLimit, PRESENTATION_PACKAGE_NODE_LIMIT, PRESENTATION_PACKAGE_READ_NODE_LIMIT)) fail();
  if (allowExtended !== true) { outputLimit = OUTPUT_LIMIT; nodeLimit = PRESENTATION_PACKAGE_NODE_LIMIT; }
  const checked = validatePresentationPackage(value), nodes = jsonValues(checked);
  // Over the unpacked limit that applies: 413. A package that v51's limits would take marks the
  // preparation as overflowed, so it runs once more under the limits readiness resolves.
  const overflow = (size, applies, readable, measure) => {
    const state = packageLimitContext.getStore();
    if (allowExtended === true && applies < readable && size <= readable && state && typeof state === 'object') state.overflowed = true;
    tooLarge(size, applies, measure);
  };
  if (nodes > nodeLimit) overflow(nodes, nodeLimit, PRESENTATION_PACKAGE_READ_NODE_LIMIT, 'nodes');
  const bytes = Buffer.from(JSON.stringify(cloneStudioJson(checked, { maxNodes: nodeLimit, maxBytes: Number.MAX_SAFE_INTEGER })));
  if (bytes.length > outputLimit) overflow(bytes.length, outputLimit, PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT, 'uncompressed');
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
        // Only an envelope that a larger limit could still take is worth a second preparation.
        if (allowExtended === true && limit < PRESENTATION_PACKAGE_LIMIT && data.length <= PRESENTATION_PACKAGE_LIMIT && state && typeof state === 'object') state.overflowed = true;
        tooLarge(data.length, allowExtended === true ? limit : BROTLI_LIMIT, 'compressed');
      }
      format = EXTENDED_PRESENTATION_FORMAT;
    }
  }
  return Object.freeze({ format, encoding, sha256: digest(bytes), data });
}
export function decodePresentationPackage(value) {
  return decodeEnvelope(value).presentation;
}
// {presentation, size}: size is the package's bytes of JSON, which bound the memo below.
function decodeEnvelope(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).sort().join(',') !== 'data,encoding,format,sha256'
    || !['croupier-lanes-v1',EXTENDED_PRESENTATION_FORMAT].includes(value.format) || !['gzip-base64url','br-base64url'].includes(value.encoding)
    || value.format === EXTENDED_PRESENTATION_FORMAT && value.encoding !== 'br-base64url'
    || typeof value.data !== 'string' || !value.data.length || value.data.length > (value.format === EXTENDED_PRESENTATION_FORMAT ? PRESENTATION_PACKAGE_READ_LIMIT : value.encoding === 'br-base64url' ? BROTLI_LIMIT : GZIP_LIMIT)
    || !/^[A-Za-z0-9_-]+$/.test(value.data) || !/^[a-f0-9]{64}$/.test(value.sha256)) fail(503);
  try {
    const zipped = Buffer.from(value.data, 'base64url');
    if (zipped.toString('base64url') !== value.data) fail(503);
    const decompress = value.encoding === 'br-base64url' ? brotliDecompressSync : gunzipSync;
    const result = decompress(zipped, { maxOutputLength: PRESENTATION_PACKAGE_READ_OUTPUT_LIMIT, info: true });
    if (result.engine.bytesWritten !== zipped.length) fail(503);
    const bytes = result.buffer;
    if (digest(bytes) !== value.sha256) fail(503);
    const checked = validatePresentationPackage(JSON.parse(bytes.toString('utf8')));
    if (canonicalStudioJson(checked) !== bytes.toString('utf8')) fail(503);
    return { presentation: checked, size: bytes.length };
  } catch { fail(503); }
}
// A reader that walks every room and dealer of a package (Admin's catalogue) would otherwise decompress,
// hash and validate the same envelope about twice per selection. Inside runWithPresentationMemo each
// envelope is decoded once. The key is the envelope's own bytes, so a new publication is a new entry and
// nothing here can go stale; a failed decode is not kept. Readers in the memo share one deep-frozen
// presentation, so a reader that wrote to it would throw instead of changing what the next one sees.
const presentationMemo = new AsyncLocalStorage();
// At most 32 packages and 16 MiB of their JSON: 32 packages of today's 256 KiB, or 16 of the 1 MiB that v51 reads.
const PRESENTATION_MEMO_LIMIT = 32, PRESENTATION_MEMO_BYTES = 16 * 1024 * 1024;
const deepFreeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) { Object.freeze(value); for (const item of Object.values(value)) deepFreeze(item); }
  return value;
};
// A shared presentation is compared and hashed on every read of a room (shared-room-access.mjs). It never changes,
// so its canonical text stays with it; anything else is written out as before.
const canonicalTexts = new WeakMap();
export function canonicalPresentation(value) {
  const kept = canonicalTexts.get(value);
  if (kept === undefined) return canonicalStudioJson(value);
  if (kept !== null) return kept;
  const text = canonicalStudioJson(value);
  canonicalTexts.set(value, text);
  return text;
}
const sameEnvelope = (a, b) => a.data === b.data && a.encoding === b.encoding && a.format === b.format;
function decodeOnce(envelope) {
  const memo = presentationMemo.getStore();
  if (!memo) return decodePresentationPackage(envelope);
  const key = envelope?.sha256, kept = memo.get(key);
  if (kept && sameEnvelope(kept.envelope, envelope)) { memo.delete(key); memo.set(key, kept); return kept.presentation; }
  const decoded = decodeEnvelope(envelope), presentation = deepFreeze(decoded.presentation);
  canonicalTexts.set(presentation, null);
  memo.delete(key); memo.set(key, { envelope, presentation, size: decoded.size });
  const bytes = () => { let total = 0; for (const entry of memo.values()) total += Number.isSafeInteger(entry?.size) ? entry.size : 0; return total; };
  while (memo.size > 1 && (memo.size > PRESENTATION_MEMO_LIMIT || bytes() > PRESENTATION_MEMO_BYTES)) memo.delete(memo.keys().next().value);
  return presentation;
}
/** Runs `work` with `memo` (a Map the caller owns and may keep between runs) behind readPackagePresentation. */
export function runWithPresentationMemo(memo, work) {
  return presentationMemo.run(memo, work);
}
export function readPackagePresentation(pack) {
  if (!pack?.branding || !Object.hasOwn(pack.branding, PRESENTATION_PACKAGE_KEY)) return null;
  const presentation = decodeOnce(pack.branding[PRESENTATION_PACKAGE_KEY]);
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
// Rewrites `branding` with the presentation, within presentationRewriteLimits(branding): the
// context's write limits, never below the size this published package already has.
export function withPackagePresentation(branding, presentation, options) {
  const limits = presentationRewriteLimits(branding);
  const kept = Object.fromEntries([OPERATOR_LIFECYCLE_KEY, PARTNER_ASSIGNMENT_KEY].filter(key => Object.hasOwn(branding ?? {}, key)).map(key => [key, structuredClone(branding[key])]));
  const next = { ...normalizePresentationBranding(branding,presentation), ...kept,
    [PRESENTATION_PACKAGE_KEY]: encodePresentationPackage(presentation,{...options, limit: options?.limit ?? limits.packageLimit,
      outputLimit: options?.outputLimit ?? limits.outputLimit ?? LEGACY_OUTPUT_LIMITS.outputLimit, nodeLimit: options?.nodeLimit ?? limits.nodeLimit ?? LEGACY_OUTPUT_LIMITS.nodeLimit}) };
  try { validatePresentationBranding(next); } catch { brandingTooLarge(next); }
  // The whole branding follows the same limits as the envelope (020 and engines without v50: 32 768).
  const total = brandingBytes(next);
  if (next[PRESENTATION_PACKAGE_KEY].format === EXTENDED_PRESENTATION_FORMAT && total > limits.brandingLimit) tooLarge(total, limits.brandingLimit, 'branding');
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
