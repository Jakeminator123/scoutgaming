// Reference candidates for the panel: entries of workspace/media/index.json and the
// files under workspace/media/generated/. Paths are relative to workspace/media.
// Server only. Nothing is hashed here; the plan hashes what it actually uses.
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { mediaPath } from './paths.mjs';
import { COORDINATE_ID } from './recipes.mjs';

/** Ids of the coordinate files a recipe can read card targets from. */
export async function listCoordinateIds(layout) {
  const out = {};
  for (const dir of ['tables', 'dealers']) {
    let names = [];
    try { names = await readdir(join(layout.coordinates, dir)); } catch { names = []; }
    out[dir] = names.filter(name => name.endsWith('.json')).map(name => name.slice(0, -5)).filter(id => COORDINATE_ID.test(id)).sort();
  }
  return out;
}

const BY_EXTENSION = Object.freeze({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', mp4: 'video/mp4', mp3: 'audio/mpeg', wav: 'audio/wav' });
export const contentTypeOfName = name => BY_EXTENSION[String(name).toLowerCase().split('.').pop()] ?? null;
const MAX_ITEMS = 2000;

// The import script owns index.json's format; accept the shapes it may reasonably have:
// {files|entries|items: [ {path,...} ] | { "<path>": {...} }}, a top-level array or map.
function indexRows(json) {
  const container = json?.files ?? json?.entries ?? json?.items ?? json?.media ?? json;
  if (Array.isArray(container)) return container.map(row => [row?.path ?? row?.file ?? row?.name, row]);
  if (container && typeof container === 'object') return Object.entries(container).map(([key, row]) => [typeof row?.path === 'string' ? row.path : key, row]);
  return [];
}

async function walk(dir, base, out, depth = 0) {
  if (depth > 4 || out.length >= MAX_ITEMS) return;
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (out.length >= MAX_ITEMS) return;
    const rel = `${base}/${entry.name}`;
    if (entry.isDirectory()) await walk(join(dir, entry.name), rel, out, depth + 1);
    else if (entry.isFile() && contentTypeOfName(entry.name)) out.push(rel);
  }
}

export async function listReferences(layout) {
  const seen = new Map();
  const add = async (path, origin, row = {}) => {
    if (typeof path !== 'string' || seen.has(path) || !contentTypeOfName(path)) return;
    let file;
    try { ({ file } = mediaPath(layout, path)); } catch { return; }
    let info;
    try { info = await stat(file); } catch { return; }
    if (!info.isFile()) return;
    seen.set(path, {
      path, origin, contentType: contentTypeOfName(path), bytes: info.size,
      width: Number.isSafeInteger(row?.width) ? row.width : null, height: Number.isSafeInteger(row?.height) ? row.height : null,
      sha256: typeof row?.sha256 === 'string' && /^[a-f0-9]{64}$/.test(row.sha256) ? row.sha256 : null,
    });
  };
  try {
    const json = JSON.parse(await readFile(join(layout.media, 'index.json'), 'utf8'));
    for (const [path, row] of indexRows(json).slice(0, MAX_ITEMS)) await add(path, 'index', row);
  } catch { /* no index yet: generated files only */ }
  const generated = [];
  await walk(layout.generated, 'generated', generated);
  for (const path of generated) await add(path, path.startsWith('generated/guides/') ? 'guide' : 'generated');
  return [...seen.values()].sort((a, b) => a.path.localeCompare(b.path));
}
