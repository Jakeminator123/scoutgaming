// Den lokala arbetsytan för Runway-jobben (utan VERCEL): journalen i workspace/runway/<datum>/<jobb>/,
// media i workspace/media/ och ffmpeg/ffprobe ur studio.local.json. Samma filer och regler som studion
// alltid har haft; lib/runway/jobs.mjs äger flödet och anropar bara gränssnittet nedan (det delas med
// space-web.mjs). Server only.
//
// Ett medium ("handle") här är {file, contentType?}: en fil på disk som ffmpeg och ffprobe kan läsa.
import { constants as fsConstants } from 'node:fs';
import { copyFile, mkdir, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { RunwayError } from '../../../studio/lib/runway-client.mjs';
import { readRunwayKey } from '../env.mjs';
import { EXTENSION, factsFromProbe, ffprobeJson, measureFile, sha256Bytes, sha256File, sniffContentType } from '../v3/measure.mjs';
import { FILES, listJobDirs, readJob } from './journal.mjs';
import { StudioRunwayError, assertInside, ensureDir, fail, jobDir, jsonText, mediaPath, readJson, writeAtomic } from './paths.mjs';
import { listCoordinateIds, listReferences } from './references.mjs';
import { drawGuide, fitImage, maskImage, readTools } from './tools.mjs';

const MAX_OUTPUT_BYTES = 1024 * 1024 * 1024;

async function copyIfAbsent(source, target, sha256) {
  try { await copyFile(source, target, fsConstants.COPYFILE_EXCL); }
  catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    if ((await sha256File(target)) !== sha256) fail('En fil med samma namn men annat innehåll finns redan.', 409, 'media_conflict');
  }
}

async function readHead(file) {
  const handle = await open(file, 'r');
  try { const buffer = Buffer.alloc(64); const { bytesRead } = await handle.read(buffer, 0, 64, 0); return buffer.subarray(0, bytesRead); }
  finally { await handle.close(); }
}

/** ffmpeg och ffprobe ger egna fel; routen ska bara visa studions. */
export function toolFailure(error) {
  if (error instanceof StudioRunwayError || error instanceof RunwayError) return error;
  if (/_missing$/.test(error?.code ?? '')) return new StudioRunwayError(error.message, 503, error.code);
  if (error?.code === 'tool_failed') return new StudioRunwayError('ffmpeg eller ffprobe kunde inte behandla filen.', 422, 'tool_failed');
  return error;
}
const tooling = async promise => { try { return await promise; } catch (error) { throw toolFailure(error); } };

// Cross-process claim for submit.json changes: an atomic mkdir, held only for local file work.
async function claim(dir, fn) {
  const lock = join(dir, 'submit.lock');
  try { await mkdir(lock); }
  catch (error) {
    if (error?.code !== 'EEXIST') throw error;
    const info = await stat(lock).catch(() => null);
    if (!info || Date.now() - info.mtimeMs < 120_000) fail('Jobbet hanteras redan. Försök igen om en stund.', 409, 'job_busy');
    await rm(lock, { recursive: true, force: true });
    await mkdir(lock);
  }
  try { return await fn(); } finally { await rm(lock, { recursive: true, force: true }); }
}

export function createLocalSpace({ layout, tools, keyProvider }) {
  const getTools = () => tools ?? readTools(layout.localConfig);
  const getKey = keyProvider ?? (() => readRunwayKey({ appDir: layout.root }));
  const dirOf = jobId => jobDir(layout, jobId);

  return Object.freeze({
    mode: 'local',
    storage: undefined,
    root: layout.root,
    sendingGraceMs: 0,
    key: () => getKey(),
    keyMissingText: 'RUNWAY_API_KEY saknas (miljön, apps/video-studio/.env.local eller huvudcheckoutens .env.local).',
    toolFailure,
    journalLabel(jobId) {
      const [, y, m, d] = /^(\d{4})(\d{2})(\d{2})/.exec(jobId);
      return `workspace/runway/${y}-${m}-${d}/${jobId}/`;
    },
    resultFile: path => `workspace/media/${path}`,
    tools() { const t = getTools(); return { ffmpeg: Boolean(t.ffmpeg), ffprobe: Boolean(t.ffprobe) }; },
    maxOutputBytes: () => MAX_OUTPUT_BYTES,

    // --- Journal ---------------------------------------------------------------------------
    readJob: jobId => readJob(dirOf(jobId)),
    async listJobs() { return (await listJobDirs(layout)).map(({ jobId }) => ({ jobId })); },
    async beginPlan(jobId) {
      const dir = dirOf(jobId);
      await ensureDir(dirname(dir));
      try { await mkdir(dir); } catch (error) { if (error?.code === 'EEXIST') fail('Jobb-id finns redan; försök igen.', 409, 'job_exists'); throw error; }
      return { jobId, dir };
    },
    async abortPlan(ctx) { await rm(ctx.dir, { recursive: true, force: true }); },
    async writeRequest(ctx, text) { await writeFile(join(ctx.dir, FILES.request), text, { flag: 'wx' }); },
    /** submit.json i läget "sending", bara om filen fortfarande har det skick som jobbet lästes med. */
    async claimSubmit(jobId, job, sending, resubmittable) {
      const dir = dirOf(jobId), submitFile = join(dir, FILES.submit);
      let attempts = [];
      await claim(dir, async () => {
        const current = await readJson(submitFile);
        if ((current?.status ?? null) !== (job.submit?.status ?? null) || (current && !resubmittable.has(current.status))) fail('Jobbet ändrades under tiden. Ladda om.', 409, 'submit_changed');
        if (current) { const { attempts: older = [], ...last } = current; attempts = [...older, last]; }
        const text = jsonText(sending(attempts));
        if (current) await writeAtomic(submitFile, text); else await writeFile(submitFile, text, { flag: 'wx' });
      });
      return { attempts };
    },
    async finishSubmit(jobId, _claim, outcome) { await writeAtomic(join(dirOf(jobId), FILES.submit), jsonText(outcome)); },
    async linkSubmit(jobId, change) {
      const dir = dirOf(jobId), submitFile = join(dir, FILES.submit);
      await claim(dir, async () => { await writeAtomic(submitFile, jsonText(change(await readJson(submitFile)))); });
    },
    async writeTask(jobId, _job, task) { await writeAtomic(join(dirOf(jobId), FILES.task), jsonText(task)); },
    async writeManifest(jobId, manifest) { await writeAtomic(join(dirOf(jobId), FILES.manifest), jsonText(manifest)); },
    async writeDownload(jobId, record) { await writeAtomic(join(dirOf(jobId), FILES.download), jsonText(record)); },

    // --- Media -------------------------------------------------------------------------------
    /** En referens i workspace/media: sökvägsskydd, storlek, typ ur de första byten och (på begäran) sha256. */
    async inspectReference(path) {
      const { file, path: clean } = mediaPath(layout, path);
      const info = await stat(file);
      if (!info.isFile() || info.size < 16) fail(`Referensen är ingen giltig fil: ${clean}`, 422, 'plan_reference_file');
      return { path: clean, size: info.size, contentType: sniffContentType(await readHead(file)), sha256: () => sha256File(file), handle: { file } };
    },
    refHandle: ref => ({ file: mediaPath(layout, ref.path).file, contentType: ref.contentType }),
    probe: async (handle, contentType = handle.contentType) => factsFromProbe(await tooling(ffprobeJson(handle.file, getTools())), contentType),
    async loadVerified(ref) {
      const { file } = mediaPath(layout, ref.path);
      const bytes = await readFile(file);
      if (bytes.length !== ref.bytes || sha256Bytes(bytes) !== ref.sha256 || sniffContentType(bytes) !== ref.contentType) {
        fail(`Referensen ${ref.path} har ändrats sedan planeringen. Planera om.`, 409, 'submit_reference_changed');
      }
      return bytes;
    },
    async drawGuide(ctx, as, { source, size, canvas, boxes }) {
      const file = join(ctx.dir, `guide-${as}.png`);
      await tooling(drawGuide(getTools().ffmpeg, { source: source?.file ?? null, size, canvas, boxes }, file));
      return { file, contentType: 'image/png' };
    },
    async fitImage(jobId, handle, size) {
      const file = join(dirOf(jobId), 'output.fit.png');
      await tooling(fitImage(getTools().ffmpeg, handle.file, file, size));
      return { file, contentType: 'image/png' };
    },
    async maskImage(jobId, handle, options) {
      const file = join(dirOf(jobId), 'output.masked.png');
      const result = await tooling(maskImage(getTools().ffmpeg, handle.file, file, options));
      return { handle: { file, contentType: 'image/png' }, result };
    },
    async measure(handle) { return { ...(await tooling(measureFile(handle.file, getTools()))), measuredBy: 'ffprobe' }; },
    async hashOf(handle) {
      return { sha256: await sha256File(handle.file), size: (await stat(handle.file)).size, contentType: sniffContentType(await readHead(handle.file)) };
    },
    /** Kopierar mediet till workspace/media/generated/<mapp>/<sha>.<ext> (aldrig över en annan fil) och ger sökvägen. */
    async publish(folder, handle, { sha256, contentType }) {
      const ext = EXTENSION[contentType];
      const target = join(layout.generated, folder, `${sha256}.${ext}`);
      await ensureDir(dirname(target));
      await copyIfAbsent(handle.file, target, sha256);
      return { path: `generated/${folder}/${sha256}.${ext}`, handle: { file: target, contentType } };
    },
    /** Lokalt ligger V3-manifestet bredvid filen; mätningen står i download.json. */
    async finishPublish(published, { manifest = null } = {}) {
      if (manifest) await writeAtomic(`${published.handle.file}.v3.json`, jsonText(manifest));
    },
    async readRawOutput(jobId) {
      const dir = dirOf(jobId);
      let line;
      try { line = (await readFile(join(dir, FILES.outputSha), 'utf8')).trim(); } catch { return null; }
      const match = /^([a-f0-9]{64}) {2}(output\.(png|jpg|webp|mp4|webm))$/.exec(line);
      if (!match) return null;
      const file = join(dir, match[2]);
      try {
        const info = await stat(file);
        if ((await sha256File(file)) !== match[1]) return null;
        return { name: match[2], file, sha256: match[1], bytes: info.size, contentType: sniffContentType(await readHead(file)) };
      } catch { return null; }
    },
    async saveRawOutput(jobId, bytes, contentType) {
      const dir = dirOf(jobId);
      const name = `output.${EXTENSION[contentType]}`, sha256 = sha256Bytes(bytes);
      await writeAtomic(join(dir, name), bytes);
      await writeAtomic(join(dir, FILES.outputSha), `${sha256}  ${name}\n`);
      return { name, file: join(dir, name), sha256, bytes: bytes.length, contentType };
    },
    /** Ett nytt koordinatutkast i coordinates/<mapp>/<id>.json; skriver aldrig över. */
    async writeDraft(folder, id, draft) {
      const file = join(layout.coordinates, folder, `${id}.json`);
      assertInside(layout.coordinates, file);
      await ensureDir(dirname(file));
      try { await writeFile(file, jsonText(draft), { flag: 'wx' }); }
      catch (error) { if (error?.code === 'EEXIST') fail(`Utkastet finns redan: coordinates/${folder}/${id}.json`, 409, 'use_exists'); throw error; }
    },
    references: async () => ({ references: await listReferences(layout), coordinates: await listCoordinateIds(layout) }),
  });
}
