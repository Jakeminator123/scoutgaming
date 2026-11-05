// Nycklarna i studions lager (docs/storage/BLOB-NEON.md#sökvägar-i-blob). Allt studion skriver i
// privat Blob ligger under croupier/skapa/ och är verktygsutkast, aldrig produktens register:
// Studio och spelmotorn godtar bara croupier/media/ (validatePrivateMedia) och kan varken läsa,
// publicera eller radera de här objekten. Ren modul utan Node-importer.
//
//   croupier/skapa/media/<sha256>.<ext>                   mediebytes, oföränderliga (en nyckel per innehåll)
//   croupier/skapa/media/index.json                       logisk sökväg → sha256, storlek, mått, mätning
//   croupier/skapa/coordinates/<typ>/<id>.json            sparade koordinatfiler (lagret vinner över repots)
//   croupier/skapa/runway/<ÅÅÅÅ-MM-DD>/<jobb>/<fil>       Runway-journalen
//   croupier/skapa/runway/<ÅÅÅÅ-MM-DD>/usage.json         dagens förbrukning mot kredittaket (lib/runway/budget.mjs)
import { ID_PATTERN, KINDS, KIND_NAMES, SHA256_PATTERN, isSafeMediaPath } from '../coordinates/validate.mjs';

export const SKAPA_PREFIX = 'croupier/skapa/';
export const MEDIA_PREFIX = `${SKAPA_PREFIX}media/`;
export const MEDIA_INDEX_KEY = `${MEDIA_PREFIX}index.json`;
export const COORDINATES_PREFIX = `${SKAPA_PREFIX}coordinates/`;
export const RUNWAY_PREFIX = `${SKAPA_PREFIX}runway/`;

// Medietyper som lagret tar emot och serverar. SVG saknas med flit: en SVG från samma origin kan bära
// skript. Filändelsen avgör typen; uppladdningen kontrollerar dessutom filens första byte.
export const MEDIA_TYPES = Object.freeze({
  webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav',
  json: 'application/json', gltf: 'model/gltf+json', glb: 'model/gltf-binary',
});
// Högsta storlek per familj. Uppladdningen går direkt webbläsare → Blob, så funktionens gräns på
// 4,5 MB gäller inte; servern läser ändå tillbaka, hashar och cachar varje fil i funktionens /tmp,
// därför högst 200 MB per video.
export const MAX_MEDIA_BYTES = Object.freeze({ image: 40 * 1024 * 1024, video: 200 * 1024 * 1024, audio: 64 * 1024 * 1024, model: 64 * 1024 * 1024, application: 8 * 1024 * 1024 });

const MEDIA_KEY = new RegExp(`^croupier/skapa/media/([0-9a-f]{64})\\.(${Object.keys(MEDIA_TYPES).join('|')})$`);
const COORDINATE_KEY = new RegExp(`^croupier/skapa/coordinates/(${Object.values(KINDS).join('|')})/([a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?)\\.json$`);
const RUNWAY_KEY = /^croupier\/skapa\/runway\/(\d{4}-\d{2}-\d{2})\/(\d{8}-\d{6}-[a-z][a-z0-9-]{1,39}-[a-f0-9]{6})\/([a-z][a-z0-9.-]{0,63})$/;
const RUNWAY_USAGE_KEY = /^croupier\/skapa\/runway\/(\d{4}-\d{2}-\d{2})\/usage\.json$/;

const fail = (message, statusCode = 400, code = 'storage_key_invalid') => { throw Object.assign(new Error(message), { statusCode, code }); };

/** Filändelsen (gemener) för en logisk mediesökväg, eller null. */
export function mediaExtension(path) {
  if (!isSafeMediaPath(path)) return null;
  const match = /\.([A-Za-z0-9]+)$/.exec(path);
  const ext = match?.[1].toLowerCase();
  return ext && Object.hasOwn(MEDIA_TYPES, ext) ? ext : null;
}

export function mediaContentType(ext) { return Object.hasOwn(MEDIA_TYPES, ext) ? MEDIA_TYPES[ext] : null; }
export function mediaFamily(contentType) { return typeof contentType === 'string' ? contentType.split('/')[0] : null; }
export function maxMediaBytes(contentType) { return MAX_MEDIA_BYTES[mediaFamily(contentType)] ?? 0; }

/** croupier/skapa/media/<sha256>.<ext> */
export function mediaKey(sha256, ext) {
  if (typeof sha256 !== 'string' || !SHA256_PATTERN.test(sha256) || !Object.hasOwn(MEDIA_TYPES, ext)) fail('Ogiltig medienyckel.');
  return `${MEDIA_PREFIX}${sha256}.${ext}`;
}

/** croupier/skapa/coordinates/<typ>/<id>.json för typen (background …) eller mappen (backgrounds …). */
export function coordinateKey(kind, id) {
  const folder = KIND_NAMES.includes(kind) ? KINDS[kind] : Object.values(KINDS).includes(kind) ? kind : null;
  if (!folder) fail('Okänd typ', 404, 'storage_kind_unknown');
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) fail('Ogiltigt id');
  return `${COORDINATES_PREFIX}${folder}/${id}.json`;
}

/** croupier/skapa/runway/<ÅÅÅÅ-MM-DD>/<jobb>/<fil>: Runway-journalen på webben. */
export function runwayKey(jobId, file) {
  const match = typeof jobId === 'string' ? /^(\d{4})(\d{2})(\d{2})-\d{6}-[a-z][a-z0-9-]{1,39}-[a-f0-9]{6}$/.exec(jobId) : null;
  if (!match) fail('Ogiltigt jobb-id.');
  const key = `${RUNWAY_PREFIX}${match[1]}-${match[2]}-${match[3]}/${jobId}/${file}`;
  if (!RUNWAY_KEY.test(key)) fail('Ogiltig journalfil.');
  return key;
}

/** Vad en nyckel är, eller null för allt utanför studions kontrakt (även andra croupier/-nycklar). */
export function parseKey(key) {
  if (typeof key !== 'string') return null;
  if (key === MEDIA_INDEX_KEY) return { type: 'media-index' };
  let match = MEDIA_KEY.exec(key);
  if (match) return { type: 'media', sha256: match[1], ext: match[2], contentType: MEDIA_TYPES[match[2]] };
  match = COORDINATE_KEY.exec(key);
  if (match) return { type: 'coordinate', folder: match[1], kind: KIND_NAMES.find(kind => KINDS[kind] === match[1]), id: match[2] };
  match = RUNWAY_KEY.exec(key);
  if (match) return { type: 'runway', date: match[1], jobId: match[2], file: match[3] };
  match = RUNWAY_USAGE_KEY.exec(key);
  if (match) return { type: 'runway-usage', date: match[1] };
  return null;
}

export const isSkapaKey = key => parseKey(key) !== null;
export const isJsonKey = key => {
  const parsed = parseKey(key);
  return parsed?.type === 'media-index' || parsed?.type === 'coordinate' || parsed?.type === 'runway-usage' || (parsed?.type === 'runway' && parsed.file.endsWith('.json'));
};
