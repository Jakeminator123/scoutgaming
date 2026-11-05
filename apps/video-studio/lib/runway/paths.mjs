// Workspace layout, job ids and safe paths for the Runway journal. Server only.
// Bytes only ever land under <studio>/workspace/ (gitignored; the repo is public).
import { randomBytes } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { StudioRunwayError, fail } from './errors.mjs';

export { StudioRunwayError, fail };

export function workspaceLayout(root, workspace = join(root, 'workspace')) {
  return Object.freeze({
    root, workspace,
    media: join(workspace, 'media'),
    generated: join(workspace, 'media', 'generated'),
    runway: join(workspace, 'runway'),
    coordinates: join(root, 'coordinates'),
    localConfig: join(root, 'studio.local.json'),
  });
}

// <yyyymmdd>-<hhmmss>-<recipe>-<6 hex>; the date part names the journal folder.
export const JOB_ID = /^(\d{4})(\d{2})(\d{2})-(\d{6})-([a-z][a-z0-9-]{1,39})-([a-f0-9]{6})$/;
const pad = (n, width = 2) => String(n).padStart(width, '0');

export function newJobId(recipeId, now = new Date(), random = () => randomBytes(3).toString('hex')) {
  const id = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}-${recipeId}-${random()}`;
  if (!JOB_ID.test(id)) fail('Kunde inte skapa jobb-id.', 500, 'studio_job_id');
  return id;
}

/** The job's folder, or a 400 for anything that is not an exact job id. */
export function jobDir(layout, jobId) {
  const match = typeof jobId === 'string' ? JOB_ID.exec(jobId) : null;
  if (!match) fail('Ogiltigt jobb-id.', 400, 'studio_job_id_invalid');
  const [, y, m, d] = match;
  const dir = resolve(layout.runway, `${y}-${m}-${d}`, jobId);
  assertInside(layout.runway, dir);
  return dir;
}

export function assertInside(base, target) {
  const rel = relative(resolve(base), resolve(target));
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) fail('Sökvägen ligger utanför arbetsytan.', 400, 'studio_path_outside');
  return target;
}

// A media path is relative to workspace/media with forward slashes: no empty, `.`,
// `..`, drive or control segments. The real path must still be inside (no links out).
const BAD_SEGMENT = /[\u0000-\u001f\u007f\\:*?"<>|]/;
/** Samma regel utan filsystem (webben): segmenten, eller 400 studio_ref_invalid. */
export function cleanMediaPath(value) {
  if (typeof value !== 'string' || !value || value.length > 400 || value.startsWith('/') || value.includes('\\')) fail('Ogiltig referens.', 400, 'studio_ref_invalid');
  const segments = value.split('/');
  if (segments.some(part => !part || part === '.' || part === '..' || part.trim() !== part || BAD_SEGMENT.test(part))) fail('Ogiltig referens.', 400, 'studio_ref_invalid');
  return segments;
}
export function mediaPath(layout, value) {
  const segments = cleanMediaPath(value);
  const file = resolve(layout.media, ...segments);
  assertInside(layout.media, file);
  let real;
  try { real = realpathSync(file); } catch { fail('Referensen finns inte.', 404, 'studio_ref_missing'); }
  let realBase;
  try { realBase = realpathSync(layout.media); } catch { fail('workspace/media saknas.', 404, 'studio_media_missing'); }
  assertInside(realBase, real);
  return { file: real, path: segments.join('/') };
}

export const toPosix = value => value.split(sep).join('/');

/** Write a file by replacing it atomically (temp file in the same folder, then rename). */
export async function writeAtomic(file, data) {
  const temp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(temp, data, { flag: 'wx' });
  for (let attempt = 0; ; attempt += 1) {
    try { await rename(temp, file); return; }
    catch (error) {
      // Windows can refuse a rename while a scanner briefly holds the target.
      if (attempt >= 4 || !['EPERM', 'EBUSY', 'EACCES'].includes(error?.code)) { await rm(temp, { force: true }); throw error; }
      await new Promise(done => setTimeout(done, 40 * (attempt + 1)));
    }
  }
}

export const jsonText = value => `${JSON.stringify(value, null, 2)}\n`;

export async function readJson(file) {
  let text;
  try { text = await readFile(file, 'utf8'); } catch (error) { if (error?.code === 'ENOENT') return null; throw error; }
  try { return JSON.parse(text); } catch { fail('En journalfil är skadad.', 500, 'studio_journal_corrupt'); }
}

export async function ensureDir(dir) { await mkdir(dir, { recursive: true }); return dir; }
