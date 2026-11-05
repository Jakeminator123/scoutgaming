// Mediafiler under apps/video-studio/workspace/media (gitignorerat). Bara servern läser här.
import { readFile, realpath } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { isSafeMediaPath } from './validate.mjs';
import { studioRoot } from './store.mjs';

export const CONTENT_TYPES = Object.freeze({
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.json': 'application/json', '.gltf': 'model/gltf+json', '.glb': 'model/gltf-binary', '.bin': 'application/octet-stream',
});
export function contentTypeFor(path) { return CONTENT_TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream'; }

export function mediaBase(root) { return join(resolve(root ?? studioRoot()), 'workspace', 'media'); }

/** Sökvägsskydd: avvisar '..', bakåtsnedstreck, absoluta sökvägar, dolda delar och allt utanför basen. */
export function resolveMediaPath(relative, { root } = {}) {
  if (!isSafeMediaPath(relative)) return null;
  const base = mediaBase(root);
  const file = resolve(base, ...relative.split('/'));
  return file.startsWith(base + sep) ? file : null;
}

/** Som resolveMediaPath, men följer också länkar och kräver att målet ligger kvar i basen. */
export async function resolveExistingMediaPath(relative, { root } = {}) {
  const file = resolveMediaPath(relative, { root });
  if (!file) return null;
  try {
    const [real, base] = await Promise.all([realpath(file), realpath(mediaBase(root))]);
    return real.startsWith(base + sep) ? real : null;
  } catch { return null; }
}

/** Range-huvudet "bytes=a-b" → {start, end} eller null (hela filen) eller 'invalid'. Bara ett intervall. */
export function parseRange(header, size) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || (!match[1] && !match[2])) return 'invalid';
  let start, end;
  if (!match[1]) { const suffix = Number(match[2]); if (!suffix) return 'invalid'; start = Math.max(0, size - suffix); end = size - 1; }
  else { start = Number(match[1]); end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1; }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) return 'invalid';
  return { start, end };
}

export async function readMediaIndex({ root } = {}) {
  try { return JSON.parse(await readFile(join(mediaBase(root), 'index.json'), 'utf8')); }
  catch { return null; }
}
