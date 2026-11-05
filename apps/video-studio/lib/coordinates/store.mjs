// Läsning och skrivning av koordinatfiler, bara inom apps/video-studio/coordinates/<typ>/<id>.json.
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, writeFile, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { KINDS, KIND_NAMES, isValidId, validateCoordinate } from './validate.mjs';

const APP_NAME = 'scoutgaming-video-studio';
const error = (message, statusCode) => Object.assign(new Error(message), { statusCode });

/** Appmappen: VIDEO_STUDIO_ROOT, annars cwd eller cwd/apps/video-studio (Next körs i appmappen, proven i repots rot). */
export function studioRoot() {
  const candidates = [process.env.VIDEO_STUDIO_ROOT, process.cwd(), join(process.cwd(), 'apps', 'video-studio')].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (JSON.parse(readFileSync(join(candidate, 'package.json'), 'utf8')).name === APP_NAME) return resolve(candidate);
    } catch {}
  }
  throw error('Hittar inte apps/video-studio', 500);
}

function kindDirectory(kind, root) {
  if (!KIND_NAMES.includes(kind)) throw error('Okänd typ', 404);
  return join(resolve(root ?? studioRoot()), 'coordinates', KINDS[kind]);
}
/** Absolut sökväg för ett id; aldrig utanför typens mapp. */
export function coordinatePath(kind, id, { root } = {}) {
  if (!isValidId(id)) throw error('Ogiltigt id', 400);
  const directory = kindDirectory(kind, root);
  const file = resolve(directory, `${id}.json`);
  if (!file.startsWith(directory + sep)) throw error('Ogiltig sökväg', 400);
  return file;
}

export async function listCoordinates(kind, { root } = {}) {
  const directory = kindDirectory(kind, root);
  let names = [];
  try { names = await readdir(directory); } catch (cause) { if (cause.code !== 'ENOENT') throw cause; }
  const items = [];
  for (const name of names.filter(name => name.endsWith('.json')).sort()) {
    const id = name.slice(0, -5);
    if (!isValidId(id)) { items.push({ id, doc: null, error: 'Ogiltigt filnamn' }); continue; }
    try {
      const doc = JSON.parse(await readFile(join(directory, name), 'utf8'));
      if (doc?.id !== id) throw error('id stämmer inte med filnamnet', 422);
      validateCoordinate(kind, doc);
      items.push({ id, doc, error: null });
    } catch (cause) { items.push({ id, doc: null, error: cause.message }); }
  }
  return items;
}

export async function loadCoordinate(kind, id, { root } = {}) {
  const file = coordinatePath(kind, id, { root });
  let text;
  try { text = await readFile(file, 'utf8'); } catch (cause) {
    if (cause.code === 'ENOENT') throw error('Finns inte', 404);
    throw cause;
  }
  let doc;
  try { doc = JSON.parse(text); } catch { throw error('Ogiltig JSON', 422); }
  if (doc?.id !== id) throw error('id stämmer inte med filnamnet', 422);
  return validateCoordinate(kind, doc);
}

export function coordinateExists(kind, id, { root } = {}) {
  try { return existsSync(coordinatePath(kind, id, { root })); } catch { return false; }
}

/** Validerar och skriver formaterad JSON (två blanksteg, avslutande radbrytning) atomiskt. */
export async function saveCoordinate(kind, id, doc, { root } = {}) {
  const file = coordinatePath(kind, id, { root });
  if (doc?.id !== id) throw error('id i filen ska vara samma som i adressen', 400);
  validateCoordinate(kind, doc, kind === 'scene' ? { exists: (refKind, refId) => coordinateExists(refKind, refId, { root }) } : undefined);
  const text = JSON.stringify(doc, null, 2) + '\n';
  if (Buffer.byteLength(text) > 2_000_000) throw error('Filen är för stor', 413);
  await mkdir(kindDirectory(kind, root), { recursive: true });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  try { await writeFile(temporary, text, 'utf8'); await rename(temporary, file); }
  catch (cause) { await rm(temporary, { force: true }); throw cause; }
  return doc;
}

/** Alla typer på en gång (Översikten och Scen). Fel per fil följer med i stället för att fälla listan. */
export async function listAll({ root } = {}) {
  const entries = await Promise.all(KIND_NAMES.map(async kind => [kind, await listCoordinates(kind, { root })]));
  return Object.fromEntries(entries);
}
