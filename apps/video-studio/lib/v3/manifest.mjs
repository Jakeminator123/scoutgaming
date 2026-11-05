// Material V3 manifests for what the studio creates. The contract is the product's
// own (packages/presentation/contracts/media-standard-v3.mjs), imported, not copied.
// A manifest is built from the studio's own measurement (lib/v3/measure.mjs) and
// checked against that same measurement; a green check means the file follows the
// format, not that the picture is good (README §8).
import { MEDIA_STANDARD_V3, checkMediaStandardV3, validateMediaStandardV3 } from '../../../../packages/presentation/contracts/media-standard-v3.mjs';

export const SCENE_CANVAS = Object.freeze({ width: 1920, height: 1080 });
export const V3_KINDS = Object.freeze(['dealer-reference', 'dealer-video', 'background', 'table', 'chair']);
const TOKEN = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,119}$/;

/** A validated V3 manifest. `measured` is {sha256,size,contentType,width,height,video?}. */
export function buildManifestV3({ kind, measured, assetVersion, provenance, binding = {} }) {
  if (!V3_KINDS.includes(kind)) throw new Error('Okänd V3-typ.');
  if (!TOKEN.test(assetVersion ?? '')) throw new Error('Ogiltig assetVersion.');
  const manifest = {
    schemaVersion: 1, standard: { id: MEDIA_STANDARD_V3.id, revision: MEDIA_STANDARD_V3.revision }, kind, assetVersion,
    sha256: measured.sha256, size: measured.size, contentType: measured.contentType, width: measured.width, height: measured.height,
    binding: { sceneCanvas: { ...SCENE_CANVAS }, ...binding },
    ...(measured.contentType?.startsWith('video/') ? { video: { ...measured.video } } : {}),
    ...(provenance ? { provenance: { recipeId: provenance.recipeId, recipeVersion: provenance.recipeVersion, ...(provenance.sourceSha256 ? { sourceSha256: provenance.sourceSha256 } : {}) } } : {}),
  };
  return validateMediaStandardV3(manifest);
}

/** checkMediaStandardV3 against the studio's own measurement. */
export function checkManifestV3(manifest, measured, options = {}) {
  return checkMediaStandardV3(manifest, measured, options);
}

export { validateMediaStandardV3, checkMediaStandardV3 };
