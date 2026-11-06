import { createHash } from 'node:crypto';
import { StudioStorageError, canonicalStudioJson, cloneStudioJson } from '../../studio-registry/server/storage-contract.mjs';
import { LEGACY_PRESENTATION_PACKAGE_LIMIT, PRESENTATION_PACKAGE_LIMIT, PRESENTATION_PACKAGE_READ_LIMIT, PRESENTATION_PACKAGE_TOO_LARGE } from '../contracts/presentation-package-size.mjs';

export const PRESENTATION_STORAGE_KEY = '_scoutPresentation';
export const EXTENDED_PRESENTATION_FORMAT = 'croupier-lanes-v2';
// 020 storage and an engine that does not advertise packageLimit: 30 720 characters.
export const EXTENDED_PRESENTATION_DATA_LIMIT = LEGACY_PRESENTATION_PACKAGE_LIMIT;
export const EXTENDED_BRANDING_LIMIT = 32 * 1024;
export const LEGACY_BRANDING_LIMIT = 8000;
// 026 storage: the whole branding up to 131 072. The envelope keeps a margin of 8 KiB for the
// company's own part (at most 8 000 bytes) and the envelope's other fields: 131 072 − 8 192 = 122 880.
export const LARGE_BRANDING_LIMIT = 128 * 1024;
export const PRESENTATION_STORAGE_MARGIN = 8 * 1024;
// The reader bound for the whole branding (v51): the reader's envelope bound and the same margin,
// 262 144 + 8 192 = 270 336. Writers stay within the storage's own bound (026: 131 072).
export const PRESENTATION_BRANDING_READ_LIMIT = PRESENTATION_PACKAGE_READ_LIMIT + PRESENTATION_STORAGE_MARGIN;
export const EXTENDED_PRESENTATION_STORAGE_VERSION = '020';
export const LARGE_PRESENTATION_STORAGE_VERSION = '026';
export const EXTENDED_PRESENTATION_CHECKS = Object.freeze(['operator_packages','operator_branding_drafts'].map(table =>
  Object.freeze({table,name:`${table}_branding_check`})));
export const presentationBrandingCheck = limit => `CHECK (length(branding) >= 2 AND length(branding) <= ${limit})`;
const brandingAlters = limit => Object.freeze(EXTENDED_PRESENTATION_CHECKS.map(({table,name}) =>
  `ALTER TABLE croupier_studio.${table} DROP CONSTRAINT ${name}, ADD CONSTRAINT ${name} CHECK (length(branding) BETWEEN 2 AND ${limit})`));
export const EXTENDED_PRESENTATION_ALTERS = brandingAlters(EXTENDED_BRANDING_LIMIT);
export const LARGE_PRESENTATION_ALTERS = brandingAlters(LARGE_BRANDING_LIMIT);
// This is the reviewed, normalized 020 source, including its explanatory comments.
const migrationSource = '-- Optional 020: extend immutable presentation envelopes without changing old rows.\n'
  + '-- Ordinary editable branding remains bounded to 8000 bytes in the application.\n'
  + EXTENDED_PRESENTATION_ALTERS.map(sql => sql + ';\n').join('');
export const EXTENDED_PRESENTATION_STORAGE_CHECKSUM = createHash('sha256').update(migrationSource).digest('hex');
// The reviewed, normalized 026 source (ops/neon-studio/026-presentation-package-limit.sql).
export const LARGE_PRESENTATION_MIGRATION_SOURCE = '-- Optional 026: the same two branding CHECKs as 020, raised from 32768 to 131072 characters,\n'
  + '-- for presentation envelopes up to 122880 characters (capability v50 packageLimit).\n'
  + '-- No row, column or other constraint changes; every existing row satisfies the wider bound.\n'
  + '-- Tolerant code first: without 026 the writer keeps 30720 characters. Apply only after\n'
  + '-- Jakob\'s explicit yes, after the code that knows 026 runs on Vercel and Render.\n'
  + '-- Rollback (only while no branding is longer than 32768): run 020\'s two ALTERs and\n'
  + '-- delete the 026 ledger row.\n'
  + LARGE_PRESENTATION_ALTERS.map(sql => sql + ';\n').join('');
export const LARGE_PRESENTATION_STORAGE_CHECKSUM = createHash('sha256').update(LARGE_PRESENTATION_MIGRATION_SOURCE).digest('hex');

/** The storage's branding bound and the envelope bound it leaves room for. */
export function presentationStorageLimits(brandingLimit) {
  if (brandingLimit === LARGE_BRANDING_LIMIT)
    return Object.freeze({brandingLimit, packageLimit:Math.min(PRESENTATION_PACKAGE_LIMIT, brandingLimit - PRESENTATION_STORAGE_MARGIN)});
  if (brandingLimit === EXTENDED_BRANDING_LIMIT) return Object.freeze({brandingLimit, packageLimit:EXTENDED_PRESENTATION_DATA_LIMIT});
  throw new StudioStorageError('studio_extended_presentation_storage_unavailable',503);
}

// The reader bound: what this code (and an engine advertising v51) reads. Writers stay within
// the engine's advertised limit and the storage's (presentation-runtime-readiness.mjs).
export function isExtendedPresentationEnvelope(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).sort().join(',') === 'data,encoding,format,sha256'
    && value.format === EXTENDED_PRESENTATION_FORMAT && value.encoding === 'br-base64url'
    && typeof value.sha256 === 'string' && /^[a-f0-9]{64}$/.test(value.sha256)
    && typeof value.data === 'string' && value.data.length > 0 && value.data.length <= PRESENTATION_PACKAGE_READ_LIMIT
    && /^[A-Za-z0-9_-]+$/.test(value.data);
}

// Keep the public/editable part bounded independently. A valid extended header
// only permits the additional server-authored compressed envelope, not a larger
// arbitrary branding object. The codec separately verifies its complete body.
// These are reader bounds; the storage's own bound is checked on the write connection.
export function validatePresentationBranding(value) {
  const copy = cloneStudioJson(value,{maxBytes:PRESENTATION_BRANDING_READ_LIMIT,maxNodes:200,maxDepth:6});
  if (!copy || typeof copy !== 'object' || Array.isArray(copy)) throw new StudioStorageError('studio_invalid_data',422);
  const extended = isExtendedPresentationEnvelope(copy[PRESENTATION_STORAGE_KEY]);
  if (Buffer.byteLength(canonicalStudioJson(copy)) > (extended ? PRESENTATION_BRANDING_READ_LIMIT : LEGACY_BRANDING_LIMIT))
    throw new StudioStorageError('studio_invalid_data',422);
  if (extended) {
    const ordinary = {...copy}; delete ordinary[PRESENTATION_STORAGE_KEY];
    if (Buffer.byteLength(canonicalStudioJson(ordinary)) > LEGACY_BRANDING_LIMIT) throw new StudioStorageError('studio_invalid_data',422);
  }
  return copy;
}

const tooLarge = (size, limit, measure) => {
  throw Object.assign(new StudioStorageError(PRESENTATION_PACKAGE_TOO_LARGE, 413), { details: { size, limit, measure } });
};
/** 413 with the storage's own limit when a branding does not fit it (presentation-package-size.mjs). */
// The CHECK counts characters of the stored text (canonical JSON); writers already hold the
// stricter byte bound, so this refuses only what would otherwise fail the CHECK.
export function assertPresentationStorageFits(branding, {brandingLimit, packageLimit}) {
  const envelope = branding?.[PRESENTATION_STORAGE_KEY];
  if (isExtendedPresentationEnvelope(envelope) && envelope.data.length > packageLimit) tooLarge(envelope.data.length, packageLimit, 'compressed');
  const total = canonicalStudioJson(branding).length;
  if (total > brandingLimit) tooLarge(total, brandingLimit, 'branding');
}

const brandingChecks = parameter => `(SELECT count(*)::integer FROM pg_constraint c
        JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
        WHERE n.nspname='croupier_studio' AND c.contype='c' AND c.convalidated AND NOT c.condeferrable AND NOT c.condeferred
          AND ((t.relname='operator_packages' AND c.conname='operator_packages_branding_check')
            OR (t.relname='operator_branding_drafts' AND c.conname='operator_branding_drafts_branding_check'))
          AND pg_get_constraintdef(c.oid,true)=${parameter})`;
// query is the existing scoped operator-store runner: $1/$2 retain its scope.
// No writes, repairs, cache or fallback. Run again on the publication connection.
// 020 alone: both CHECKs at 32 768. 020 and 026: both at 131 072. Anything else is 503.
// Returns {brandingLimit, packageLimit}; with `branding` it also refuses one that does not fit (413).
export async function assertExtendedPresentationStorage(query, branding) {
  const rows = await query(`/* operator-store:extended-presentation-ready */
    SELECT m.checksum,m.structure_checksum,${brandingChecks('$3')} AS matching_checks,${brandingChecks('$4')} AS large_checks,
      l.checksum AS large_checksum,l.structure_checksum AS large_structure_checksum
      FROM croupier_studio.storage_migrations m
      LEFT JOIN croupier_studio.storage_migrations l ON l.version='026'
      WHERE $1::text IS NOT NULL AND $2::text IS NOT NULL AND m.version='020'`,
  [presentationBrandingCheck(EXTENDED_BRANDING_LIMIT), presentationBrandingCheck(LARGE_BRANDING_LIMIT)]);
  const unavailable = () => { throw new StudioStorageError('studio_extended_presentation_storage_unavailable',503); };
  const hex = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
  if (rows.length !== 1 || rows[0].checksum !== EXTENDED_PRESENTATION_STORAGE_CHECKSUM || !hex(rows[0].structure_checksum)) unavailable();
  const [row] = rows, large = row.large_checksum !== null && row.large_checksum !== undefined;
  if (large ? row.large_checksum !== LARGE_PRESENTATION_STORAGE_CHECKSUM || !hex(row.large_structure_checksum) || row.large_checks !== 2
    : row.matching_checks !== 2) unavailable();
  const limits = presentationStorageLimits(large ? LARGE_BRANDING_LIMIT : EXTENDED_BRANDING_LIMIT);
  if (branding !== undefined) assertPresentationStorageFits(branding, limits);
  return limits;
}
