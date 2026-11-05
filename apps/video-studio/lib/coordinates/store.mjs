// Koordinatfilerna. Repots apps/video-studio/coordinates/<typ>/<id>.json är skrivskyddade
// standardvärden; lagret (lib/storage) bär sparade ändringar. Lokalt är lagret samma mapp, så studion
// läser och skriver repots filer som förut. På Vercel ligger sparade filer i privat Blob under
// croupier/skapa/coordinates/: en listning är unionen där lagret vinner per id, och en sparning kräver
// klientens etag (If-Match). Har filen ändrats sedan dess blir det 409; inget skrivs över i tysthet.
import { existsSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { KINDS, KIND_NAMES, isValidId, validateCoordinate } from './validate.mjs';
import { studioRoot } from '../platform.mjs';
import { getStorage } from '../storage/index.mjs';
import { COORDINATES_PREFIX, coordinateKey, parseKey } from '../storage/keys.mjs';
import { jsonText, textEtag } from '../storage/local.mjs';

export { studioRoot };
const MAX_BYTES = 2_000_000;
const error = (message, statusCode, code) => Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });
const conflict = () => error('Filen har ändrats sedan du läste den. Ladda om sidan och gör ändringen igen.', 409, 'coordinate_conflict');
const storageOf = ({ root, storage } = {}) => storage ?? getStorage({ root });
// Blob ger etag med eller utan citattecken beroende på anrop (ETag-huvudet vid läsning, JSON vid skrivning).
const bareEtag = value => (typeof value === 'string' ? value.trim().replace(/^W\//, '').replace(/^"(.*)"$/, '$1') : null);
export const sameEtag = (a, b) => Boolean(bareEtag(a)) && bareEtag(a) === bareEtag(b);

function kindDirectory(kind, root) {
  if (!KIND_NAMES.includes(kind)) throw error('Okänd typ', 404);
  return join(resolve(root ?? studioRoot()), 'coordinates', KINDS[kind]);
}
/** Absolut sökväg i repots coordinates/ för ett id; aldrig utanför typens mapp. */
export function coordinatePath(kind, id, { root } = {}) {
  if (!isValidId(id)) throw error('Ogiltigt id', 400);
  const directory = kindDirectory(kind, root);
  const file = resolve(directory, `${id}.json`);
  if (!file.startsWith(directory + sep)) throw error('Ogiltig sökväg', 400);
  return file;
}

function checked(kind, id, entry) {
  if (!entry) throw error('Finns inte', 404);
  if (entry.invalid) throw error('Ogiltig JSON', 422);
  if (entry.value?.id !== id) throw error('id stämmer inte med filnamnet', 422);
  return validateCoordinate(kind, entry.value);
}

/** Rå post utan validering: lagret först (bara på Vercel), sedan repots fil. {value, invalid, etag, source} eller null. */
export async function readCoordinateRaw(kind, id, options = {}) {
  const file = coordinatePath(kind, id, options);
  const storage = storageOf(options);
  if (!storage.sharesDefaults) {
    const stored = await storage.readJson(coordinateKey(kind, id));
    if (stored) return { value: stored.value, invalid: stored.invalid, etag: stored.etag, source: 'store' };
  }
  let text;
  try { text = await readFile(file, 'utf8'); } catch (cause) { if (cause.code === 'ENOENT') return null; throw cause; }
  let value, invalid = false;
  try { value = JSON.parse(text); } catch { invalid = true; }
  return { value, invalid, etag: textEtag(text), source: 'repo' };
}

/** En validerad fil med etag och källa ('repo' eller 'store'). */
export async function readCoordinateEntry(kind, id, options = {}) {
  const entry = await readCoordinateRaw(kind, id, options);
  return { doc: checked(kind, id, entry), etag: entry.etag, source: entry.source };
}

export async function loadCoordinate(kind, id, options = {}) {
  return (await readCoordinateEntry(kind, id, options)).doc;
}

/** Bara repots fil (synkront); scenens delkontroll lokalt. */
export function coordinateExists(kind, id, { root } = {}) {
  try { return existsSync(coordinatePath(kind, id, { root })); } catch { return false; }
}

async function repoItems(kind, root) {
  const directory = kindDirectory(kind, root);
  let names = [];
  try { names = await readdir(directory); } catch (cause) { if (cause.code !== 'ENOENT') throw cause; }
  const items = [];
  for (const name of names.filter(name => name.endsWith('.json')).sort()) {
    const id = name.slice(0, -5);
    if (!isValidId(id)) { items.push({ id, doc: null, error: 'Ogiltigt filnamn', etag: null, source: 'repo' }); continue; }
    let text = null;
    try {
      text = await readFile(join(directory, name), 'utf8');
      const doc = checked(kind, id, (() => { try { return { value: JSON.parse(text), invalid: false }; } catch { return { invalid: true }; } })());
      items.push({ id, doc, error: null, etag: textEtag(text), source: 'repo' });
    } catch (cause) { items.push({ id, doc: null, error: cause.message, etag: text === null ? null : textEtag(text), source: 'repo' }); }
  }
  return items;
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const index = next++; out[index] = await fn(items[index]); }
  }));
  return out;
}

/** Alla filer av en typ. Fel per fil följer med i stället för att fälla listan. På Vercel vinner lagret per id. */
export async function listCoordinates(kind, options = {}) {
  const items = await repoItems(kind, options.root);
  const storage = storageOf(options);
  if (storage.sharesDefaults) return items;
  const keys = await storage.list(`${COORDINATES_PREFIX}${KINDS[kind]}/`);
  const stored = await mapLimit(keys, 8, async ({ key }) => {
    const { id } = parseKey(key);
    try {
      const entry = await storage.readJson(key);
      if (!entry) return null;
      try { return { id, doc: checked(kind, id, entry), error: null, etag: entry.etag, source: 'store' }; }
      catch (cause) { return { id, doc: null, error: cause.message, etag: entry.etag, source: 'store' }; }
    } catch (cause) { return { id, doc: null, error: cause?.statusCode === 503 ? 'Lagret kunde inte läsas' : cause.message, etag: null, source: 'store' }; }
  });
  const byId = new Map(items.map(item => [item.id, item]));
  for (const item of stored) if (item) byId.set(item.id, item);
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Id:n som finns (repots filnamn och lagrets nycklar), utan att läsa filerna. */
async function coordinateIds(kind, options) {
  const ids = new Set((await repoItems(kind, options.root)).map(item => item.id));
  const storage = storageOf(options);
  if (!storage.sharesDefaults) for (const { key } of await storage.list(`${COORDINATES_PREFIX}${KINDS[kind]}/`)) ids.add(parseKey(key).id);
  return ids;
}

/**
 * Validerar och sparar. Lokalt skrivs repots fil atomiskt (som i dag); skickar klienten sin etag
 * prövas den. På Vercel krävs etagen: en fil som bara finns i repot skapas i lagret (create), en
 * fil i lagret skrivs bara över i exakt den versionen (ifMatch). Returnerar {doc, etag}.
 */
export async function saveCoordinateEntry(kind, id, doc, options = {}) {
  coordinatePath(kind, id, options);
  if (doc?.id !== id) throw error('id i filen ska vara samma som i adressen', 400);
  const storage = storageOf(options), ifMatch = typeof options.ifMatch === 'string' && options.ifMatch ? options.ifMatch : null;
  let exists;
  if (kind === 'scene') {
    if (storage.sharesDefaults) exists = (refKind, refId) => coordinateExists(refKind, refId, options);
    else {
      const known = Object.fromEntries(await Promise.all(['background', 'table', 'chair', 'dealer'].map(async ref => [ref, await coordinateIds(ref, options)])));
      exists = (refKind, refId) => Boolean(known[refKind]?.has(refId));
    }
  }
  validateCoordinate(kind, doc, kind === 'scene' ? { exists } : undefined);
  if (Buffer.byteLength(jsonText(doc)) > MAX_BYTES) throw error('Filen är för stor', 413);
  const key = coordinateKey(kind, id);
  if (storage.sharesDefaults) {
    const { etag } = await storage.writeJson(key, doc, ifMatch ? { ifMatch } : {});
    return { doc, etag };
  }
  if (!ifMatch) throw error('Ladda om sidan: sparningen saknar filens version (If-Match).', 428, 'coordinate_precondition_required');
  const current = await readCoordinateRaw(kind, id, { ...options, storage });
  if (!current || !sameEtag(current.etag, ifMatch)) throw conflict();
  const { etag } = await storage.writeJson(key, doc, current.source === 'repo' ? { create: true } : { ifMatch: current.etag });
  return { doc, etag };
}

/** Som saveCoordinateEntry men returnerar bara dokumentet. */
export async function saveCoordinate(kind, id, doc, options = {}) {
  return (await saveCoordinateEntry(kind, id, doc, options)).doc;
}

/** Alla typer på en gång (Översikten och Scen). */
export async function listAll(options = {}) {
  const entries = await Promise.all(KIND_NAMES.map(async kind => [kind, await listCoordinates(kind, options)]));
  return Object.fromEntries(entries);
}
