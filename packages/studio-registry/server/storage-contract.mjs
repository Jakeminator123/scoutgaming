import { StudioStorageError, validateStudioScope } from '../../studio-access/studio-scope.mjs';
export { StudioStorageError, validateStudioEnvironmentId, validateStudioScope } from '../../studio-access/studio-scope.mjs';
import { createHash } from 'node:crypto';
import { validateRoomGameDrafts } from '../../presentation/contracts/room-game-config.mjs';
import { validateManagedStudioMedia } from './managed-media-contract.mjs';
import { normalizeMediaTiming,mediaTimingSpeechIdentity } from '../../presentation/contracts/media-timing.mjs';

export const STUDIO_DOCUMENT_KINDS = Object.freeze(['project', 'social-policy', 'administration']);
export const STUDIO_SNAPSHOT_FORMAT = 'croupier-studio-documents-v1';
export const STUDIO_JSON_LIMIT = 1024 * 1024;
export const STUDIO_SNAPSHOT_LIMIT = STUDIO_JSON_LIMIT * STUDIO_DOCUMENT_KINDS.length + 4096;
const kinds = new Set(STUDIO_DOCUMENT_KINDS);
const id = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const sha = /^[a-f0-9]{64}$/;
const adminKeys = new Set(['tiers', 'rooms', 'pitboss', 'tournaments', 'voiceReview', 'genVerdicts', 'genLandings', 'legacyClipReview', 'gameLane', 'gameLanes', 'roomGameConfigs']);

export function studioStorageFailure(error) {
  if (error instanceof StudioStorageError) return error;
  if (['23505', '23503', '40001', '40P01'].includes(error?.code)) return new StudioStorageError('studio_conflict', 409);
  if (['23514', '22P02'].includes(error?.code)) return new StudioStorageError('studio_invalid_data', 422);
  if (error?.code === '55P03') return new StudioStorageError('studio_busy', 423);
  // undefined_table: the public code stays the same; a non-enumerable mark lets a tolerant store
  // (operator-portal-store.mjs) see that an optional table is gone and fall back.
  if (error?.code === '42P01') return Object.defineProperty(new StudioStorageError('studio_storage_unavailable'), 'undefinedTable', { value: true });
  return new StudioStorageError('studio_storage_unavailable');
}

export function validateDocumentKind(kind) {
  if (!kinds.has(kind)) throw new StudioStorageError('studio_invalid_document_kind', 422);
  return kind;
}

export function validateRevision(value) {
  if (typeof value !== 'string' || !id.test(value)) throw new StudioStorageError('studio_invalid_revision', 422);
  return value;
}

export function validateActor(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 128 || /[\u0000-\u001f\u007f-\u009f]/.test(value)) throw new StudioStorageError('studio_invalid_actor', 422);
  return value;
}

export function cloneStudioJson(value, { maxBytes = STUDIO_JSON_LIMIT, maxNodes = 20000, maxDepth = 24 } = {}) {
  const seen = new Set(); let count = 0;
  function clone(item, depth) {
    if (++count > maxNodes || depth > maxDepth) throw new StudioStorageError('studio_invalid_data', 422);
    if (typeof item === 'string') {
      if (item.includes('\0') || !item.isWellFormed()) throw new StudioStorageError('studio_invalid_data', 422);
      return item;
    }
    if (item === null || typeof item === 'boolean') return item;
    if (typeof item === 'number' && Number.isFinite(item)) return item;
    if (!item || typeof item !== 'object' || seen.has(item)) throw new StudioStorageError('studio_invalid_data', 422);
    const array = Array.isArray(item), prototype = Object.getPrototypeOf(item);
    if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) throw new StudioStorageError('studio_invalid_data', 422);
    seen.add(item);
    const output = array ? [] : {};
    const keys = Object.keys(item);
    if (Object.getOwnPropertySymbols(item).length || Object.getOwnPropertyNames(item).length !== keys.length + (array ? 1 : 0)
      || array && (keys.length !== item.length || keys.some((key, index) => key !== String(index)))) throw new StudioStorageError('studio_invalid_data', 422);
    for (const key of keys.sort()) {
      const property = Object.getOwnPropertyDescriptor(item, key);
      if (!property || !Object.hasOwn(property, 'value') || ['__proto__', 'constructor', 'prototype'].includes(key)
        || key.length > 128 || key.includes('\0')) throw new StudioStorageError('studio_invalid_data', 422);
      output[key] = clone(property.value, depth + 1);
    }
    seen.delete(item);
    return output;
  }
  const result = clone(value, 0);
  if (Buffer.byteLength(JSON.stringify(result), 'utf8') > maxBytes) throw new StudioStorageError('studio_invalid_data', 422);
  return result;
}

// The canonical text of a held value (hashes, comparisons, stored copies) has the same 1 MiB bound
// as any studio JSON and room for the nodes of a 1 MiB presentation package (capability v51, about
// 40 000–50 000). cloneStudioJson keeps 20 000 for documents and requests; the package writer keeps
// its own bound (presentation-package.mjs), so nothing written grows with this reader bound.
export const STUDIO_CANONICAL_NODE_LIMIT = 100000;
export const canonicalStudioJson = value => JSON.stringify(cloneStudioJson(value, { maxNodes: STUDIO_CANONICAL_NODE_LIMIT }));
export const studioContentHash = value => createHash('sha256').update(canonicalStudioJson(value)).digest('hex');

// Only uploaded media records are valid; the retired bank originals are not.
// No provider I/O, automatic import or alternate source selection occurs here.
export function validateStudioMedia(record) {
  const copy = cloneStudioJson(record);
  try {
    const deletion = copy?.deletion;
    if (deletion !== undefined) {
      if (!deletion || Array.isArray(deletion) || !['pending','deleted'].includes(deletion.state)
        || Object.keys(deletion).sort().join(',') !== (deletion.state === 'deleted' ? 'completedAt,requestedAt,state' : 'requestedAt,state')
        || copy.classification?.archived !== true) throw Error();
      for (const key of deletion.state === 'deleted' ? ['requestedAt','completedAt'] : ['requestedAt']) {
        if (typeof deletion[key] !== 'string' || !Number.isFinite(Date.parse(deletion[key])) || new Date(deletion[key]).toISOString() !== deletion[key]) throw Error();
      }
      if (deletion.completedAt && Date.parse(deletion.completedAt) < Date.parse(deletion.requestedAt)) throw Error();
      delete copy.deletion;
    }
    const checked = validateManagedStudioMedia(copy);
    if(checked.mediaTiming) {
      const speech=checked.classification.recordedSpeech;
      const digest=speech?createHash('sha256').update(mediaTimingSpeechIdentity(speech)).digest('hex'):null;
      checked.mediaTiming=normalizeMediaTiming(checked.mediaTiming,{mediaId:checked.id,sha256:checked.sha256,size:checked.size,
        recordedSpeech:speech,recordedSpeechIdentitySha256:digest});
    }
    return deletion === undefined ? checked : {...checked,deletion};
  }
  catch { throw new StudioStorageError('studio_invalid_media', 422); }
}

export function validateMediaId(value) {
  if (typeof value !== 'string' || !uuid.test(value)) throw new StudioStorageError('studio_invalid_media', 422);
  return value;
}

export function createStudioDocumentContract({validateProject,validateSocialPolicy,gameLaneConfiguration}) {
  if (![validateProject,validateSocialPolicy,gameLaneConfiguration].every(value=>typeof value==='function')) throw new TypeError('Explicit document policies required');
  function validateDocumentValue(kind, value, revision, { allowLegacyRead = false } = {}) {
    validateDocumentKind(kind); validateRevision(revision);
    const copy = cloneStudioJson(value);
    if (!copy || typeof copy !== 'object' || Array.isArray(copy)) throw new StudioStorageError('studio_invalid_document', 422);
    try {
      if (kind === 'project') return validateProject({ ...copy, revision }, { allowIncompatibleAnimations: allowLegacyRead });
      if (kind === 'social-policy') return validateSocialPolicy({ ...copy, revision });
      if (Object.keys(copy).some(key => !adminKeys.has(key))) throw new Error('unsupported administration field');
      gameLaneConfiguration(copy);
      if (Object.hasOwn(copy, 'roomGameConfigs')) validateRoomGameDrafts(copy.roomGameConfigs, copy.rooms);
      return copy;
    } catch { throw new StudioStorageError('studio_invalid_document', 422); }
  }

  function validateSnapshot(snapshot, scope) {
    const copy = cloneStudioJson(snapshot, { maxBytes: STUDIO_SNAPSHOT_LIMIT, maxNodes: 60100, maxDepth: 28 }), checkedScope = validateStudioScope(scope);
    if (!copy || Array.isArray(copy) || Object.keys(copy).sort().join(',') !== 'documents,format,scope'
      || copy.format !== STUDIO_SNAPSHOT_FORMAT || canonicalStudioJson(validateStudioScope(copy.scope)) !== canonicalStudioJson(checkedScope)
      || !Array.isArray(copy.documents) || copy.documents.length > STUDIO_DOCUMENT_KINDS.length) throw new StudioStorageError('studio_invalid_snapshot', 422);
    const seen = new Set();
    for (const document of copy.documents) {
      if (!document || Object.keys(document).sort().join(',') !== 'checksum,kind,revision,updatedAt,value'
        || seen.has(document.kind) || typeof document.updatedAt !== 'string' || !Number.isFinite(Date.parse(document.updatedAt))
        || new Date(document.updatedAt).toISOString() !== document.updatedAt) throw new StudioStorageError('studio_invalid_snapshot', 422);
      const checked = validateDocumentValue(document.kind, document.value, document.revision);
      if (canonicalStudioJson(checked) !== canonicalStudioJson(document.value) || !sha.test(document.checksum)
        || document.checksum !== studioContentHash(document.value)) throw new StudioStorageError('studio_invalid_snapshot', 422);
      seen.add(document.kind);
    }
    return copy;
  }
  return {validateDocumentValue,validateSnapshot};
}
