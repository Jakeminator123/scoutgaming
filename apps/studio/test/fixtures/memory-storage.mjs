// Studions lager i minnet (SkapaStorage, lib/storage/index.d.mts) för prov av webbläget. Samma regler som
// blob.mjs: JSON med etag (create = ingen överskrivning, annars If-Match; utan villkor 428), oföränderliga
// media per sha256, och läsning av media som kontrollerar storlek och sha256. Som Blob ger readJson etag med
// citattecken och writeJson utan. `hooks.beforeWrite(key, storage)` låter ett prov skriva "från en annan
// instans" precis före en skrivning. Inget nätverk.
import { createHash } from 'node:crypto';
import { sameEtag } from '../../lib/coordinates/store.mjs';
import { writeMediaIndexEntries } from '../../lib/coordinates/media.mjs';
import { MEDIA_TYPES, isJsonKey, mediaExtension, mediaKey, parseKey } from '../../lib/storage/keys.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const error = (message, statusCode, code) => Object.assign(new Error(message), { statusCode, code });

export function memoryStorage() {
  const objects = new Map(), hooks = { beforeWrite: null }, log = [];
  let version = 0;
  const storage = {
    mode: 'blob', sharesDefaults: false, objects, hooks, log,
    async readJson(key) {
      if (!isJsonKey(key)) throw error('Ogiltig nyckel', 400, 'storage_key_invalid');
      const row = objects.get(key);
      if (!row) return null;
      let value, invalid = false;
      try { value = JSON.parse(row.text); } catch { invalid = true; }
      return { value, etag: `"${row.etag}"`, invalid, text: row.text };
    },
    async writeJson(key, value, { ifMatch, create } = {}) {
      if (!isJsonKey(key)) throw error('Ogiltig nyckel', 400, 'storage_key_invalid');
      if (!create && !(typeof ifMatch === 'string' && ifMatch)) throw error('Ladda om sidan: sparningen saknar version (If-Match).', 428, 'storage_precondition_required');
      const hook = hooks.beforeWrite;
      if (hook) await hook(key, storage);
      const current = objects.get(key);
      if (create ? current : !current || !sameEtag(`"${current.etag}"`, ifMatch)) throw error('Filen har ändrats av någon annan sedan du läste den.', 409, 'storage_conflict');
      const text = `${JSON.stringify(value, null, 2)}\n`, etag = `e${++version}`;
      objects.set(key, { text, etag });
      log.push(['json', key]);
      return { etag };
    },
    async list(prefix) {
      return [...objects.keys()].filter(key => key.startsWith(prefix) && parseKey(key)).sort()
        .map(key => ({ key, size: objects.get(key).bytes?.length ?? Buffer.byteLength(objects.get(key).text ?? ''), etag: `"${objects.get(key).etag}"` }));
    },
    async putImmutable(key, body, { sha256, size, contentType }) {
      const parsed = parseKey(key);
      if (parsed?.type !== 'media' || parsed.sha256 !== sha256 || MEDIA_TYPES[parsed.ext] !== contentType) throw error('Ogiltig mediepost.', 422, 'media_record_invalid');
      if (!(body instanceof Uint8Array) || body.byteLength !== size || sha(body) !== sha256) throw error('Filens hash eller storlek stämmer inte.', 409, 'media_hash_mismatch');
      if (objects.has(key)) return { created: false };
      objects.set(key, { bytes: Buffer.from(body), contentType, etag: `m${++version}` });
      log.push(['media', key]);
      return { created: true };
    },
    async readMedia({ key, sha256, size }) {
      const row = objects.get(key);
      if (!row?.bytes) throw error('Mediefilen saknas i lagret.', 404, 'media_missing');
      if (row.bytes.length !== size || sha(row.bytes) !== sha256) throw error('Mediefilens hash stämmer inte med indexet.', 409, 'media_hash_mismatch');
      return Buffer.from(row.bytes);
    },
    async headMedia(key) { const row = objects.get(key); return row?.bytes ? { size: row.bytes.length, contentType: row.contentType } : null; },
    async serveMedia() { return new Response('Finns inte', { status: 404 }); },
    async uploadGrant() { throw error('Inte i provet', 503, 'storage_test'); },
    async inspectMedia() { throw error('Inte i provet', 503, 'storage_test'); },
    invalidateIndex() {},
  };
  return storage;
}

/** Lägger en fil i lagret och i medieindexet under den logiska sökvägen (som en uppladdning). */
export async function seedMedia(storage, path, bytes, extra = {}) {
  const ext = mediaExtension(path), hash = sha(bytes), key = mediaKey(hash, ext);
  await storage.putImmutable(key, bytes, { sha256: hash, size: bytes.length, contentType: MEDIA_TYPES[ext] });
  await writeMediaIndexEntries({ [path]: { sha256: hash, expectedSha256: hash, bytes: bytes.length, status: 'ok', key, contentType: MEDIA_TYPES[ext], measuredBy: 'client', ...extra } }, { storage });
  return { sha256: hash, key };
}

/** Alla objekt i lagret som text (JSON) eller latin1 (bytes), för att leta efter en nyckel. */
export function everything(storage) {
  return [...storage.objects.entries()].map(([key, row]) => [key, row.text ?? row.bytes.toString('latin1')]);
}
