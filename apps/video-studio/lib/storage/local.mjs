// Lokala lagret (utan VERCEL): samma filer som studion alltid har använt. Koordinatfilerna är repots
// coordinates/<typ>/<id>.json (lagret och standardvärdena är samma mapp), medieindexet är
// workspace/media/index.json och media läses med sin logiska sökväg under workspace/media/.
// Oföränderliga uppladdningar och klienttokens finns bara i Blob; lokalt importeras media med
// npm run media:import. Server only.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { writeAtomic } from '../runway/paths.mjs';
import { serveLocalMedia } from '../coordinates/media.mjs';
import { COORDINATES_PREFIX, parseKey } from './keys.mjs';

const MAX_JSON = 8 * 1024 * 1024;
const error = (message, statusCode, code) => Object.assign(new Error(message), { statusCode, code });
const conflict = () => error('Filen har ändrats sedan du läste den. Ladda om sidan och gör ändringen igen.', 409, 'storage_conflict');
const webOnly = () => error('Uppladdning till lagret finns bara på webben. Lokalt läggs media i workspace/media med npm run media:import.', 503, 'storage_local_upload');

/** Etag för en JSON-text: dess sha256. Samma värde för repots standardfiler och det lokala lagret. */
export const textEtag = text => `"sha256-${createHash('sha256').update(text).digest('hex')}"`;
export const jsonText = value => `${JSON.stringify(value, null, 2)}\n`;

export function createLocalStorage({ root }) {
  root = resolve(root);
  const inside = (base, file) => (file.startsWith(base + sep) ? file : null);

  /** Nyckel → fil i appmappen; bara studions egna nyckeltyper. */
  function fileFor(key) {
    const parsed = parseKey(key);
    if (parsed?.type === 'coordinate') return inside(join(root, 'coordinates'), resolve(root, 'coordinates', parsed.folder, `${parsed.id}.json`));
    if (parsed?.type === 'media-index') return join(root, 'workspace', 'media', 'index.json');
    if (parsed?.type === 'runway') return inside(join(root, 'workspace', 'runway'), resolve(root, 'workspace', 'runway', parsed.date, parsed.jobId, parsed.file));
    return null;
  }
  const fileOrFail = key => fileFor(key) ?? (() => { throw error('Ogiltig nyckel', 400, 'storage_key_invalid'); })();

  async function readText(file) {
    try { return await readFile(file, 'utf8'); } catch (cause) { if (cause?.code === 'ENOENT') return null; throw cause; }
  }

  async function readJson(key) {
    const text = await readText(fileOrFail(key));
    if (text === null) return null;
    if (Buffer.byteLength(text) > MAX_JSON) throw error('Filen är för stor', 413, 'storage_too_large');
    let value, invalid = false;
    try { value = JSON.parse(text); } catch { invalid = true; }
    return { value, etag: textEtag(text), invalid, text };
  }

  /** create: bara om filen saknas. ifMatch: bara om filen har den etagen. Annars skrivs den över (som i dag). */
  async function writeJson(key, value, { ifMatch, create } = {}) {
    const file = fileOrFail(key), text = jsonText(value);
    await mkdir(dirname(file), { recursive: true });
    if (create) {
      try { await writeFile(file, text, { flag: 'wx' }); } catch (cause) { if (cause?.code === 'EEXIST') throw conflict(); throw cause; }
      return { etag: textEtag(text) };
    }
    if (ifMatch) {
      const current = await readText(file);
      if (current === null || textEtag(current) !== ifMatch) throw conflict();
    }
    await writeAtomic(file, text);
    return { etag: textEtag(text) };
  }

  async function list(prefix) {
    if (typeof prefix !== 'string' || !prefix.startsWith(COORDINATES_PREFIX) || !prefix.endsWith('/')) throw error('Ogiltigt prefix', 400, 'storage_key_invalid');
    const folder = prefix.slice(COORDINATES_PREFIX.length, -1);
    let names = [];
    try { names = await readdir(join(root, 'coordinates', folder)); } catch (cause) { if (cause?.code !== 'ENOENT') throw cause; }
    return names.map(name => `${prefix}${name}`).filter(key => parseKey(key)?.type === 'coordinate').sort().map(key => ({ key, size: null, etag: null }));
  }

  return Object.freeze({
    mode: 'local',
    /** Lokalt är lagret och repots standardvärden samma mapp. */
    sharesDefaults: true,
    root, readJson, writeJson, list,
    serveMedia: (request, path, { head = false } = {}) => serveLocalMedia(request, path, { root, head }),
    async putImmutable() { throw webOnly(); },
    async headMedia() { throw webOnly(); },
    async uploadGrant() { throw webOnly(); },
    async inspectMedia() { throw webOnly(); },
    async readMedia() { throw webOnly(); },
    invalidateIndex() {},
  });
}
