const SHA256 = /^[a-f0-9]{64}$/;

export class LabVideoManifestError extends Error {
  constructor(message) { super(message); this.name = 'LabVideoManifestError'; }
}

function fail(message) { throw new LabVideoManifestError(message); }
function isObject(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value); }

export function videoIdFromSha256(sha256) {
  if (typeof sha256 !== 'string' || !SHA256.test(sha256)) fail('Invalid SHA-256.');
  return `${sha256.slice(0, 8)}-${sha256.slice(8, 12)}-${sha256.slice(12, 16)}-${sha256.slice(16, 20)}-${sha256.slice(20, 32)}`;
}

// The catalogue carries no presentation bank: no dealer families and no bank items.
// Dealers' clips are uploaded media records; the game's and site's indexed assets
// are validated separately by the catalogue.
const EMPTY_PRESENTATION_SOURCE = 'scoutgaming-empty';
export function createEmptyPresentationManifest() {
  return { schemaVersion: 1, source: EMPTY_PRESENTATION_SOURCE, families: [], items: [] };
}
export function isEmptyPresentationManifest(manifest) {
  return isObject(manifest) && Object.keys(manifest).sort().join(',') === 'families,items,schemaVersion,source'
    && manifest.schemaVersion === 1 && manifest.source === EMPTY_PRESENTATION_SOURCE
    && Array.isArray(manifest.families) && !manifest.families.length && Array.isArray(manifest.items) && !manifest.items.length;
}
/** Only the explicit empty presentation is valid; the retired bank is not read. */
export function validatePresentationManifest(manifest) {
  if (!isEmptyPresentationManifest(manifest)) fail('Unsupported presentation manifest.');
  return manifest;
}
