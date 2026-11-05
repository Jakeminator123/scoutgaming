// Arbetsytan för Runway-jobben på webben (VERCEL satt): journalen och media i studions privata lager
// (SkapaStorage, lib/storage) och mätning med sharp och mediabunny (web-media.mjs) i stället för ffmpeg.
// Samma gränssnitt som space-local.mjs; lib/runway/jobs.mjs äger flödet. Server only.
//
// Journalen: croupier/skapa/runway/<ÅÅÅÅ-MM-DD>/<jobb>/{request,submit,task,download,output}.json och
// manifest.v3.json. request.json skapas exklusivt (allowOverwrite: false) och skrivs aldrig igen; dess
// sha256 räknas på texten som ligger i lagret. submit.json skapas exklusivt i läget "sending" och ändras
// sedan bara villkorat (If-Match). Mellan två instanser är "sending" ett pågående anrop i sendingGraceMs
// (funktionens maxDuration med marginal); därefter läses det som okänt utfall, aldrig som obetalt.
//
// Media: allt läggs som oföränderliga objekt croupier/skapa/media/<sha256>.<ext>. Resultat och kortmålsbilder
// får en post i medieindexet under generated/<typ>/<sha>.<ext> med serverns mätning (measuredBy sharp eller
// mediabunny). Ett medium ("handle") här är {data: Buffer, contentType}.
import { randomUUID } from 'node:crypto';
import { RunwayError } from '../../../studio/lib/runway-client.mjs';
import { readRunwayKey } from '../env.mjs';
import { coordinateExists, sameEtag } from '../coordinates/store.mjs';
import { readMediaIndex, writeMediaIndexEntries } from '../coordinates/media.mjs';
import { kindFromSegment } from '../coordinates/validate.mjs';
import { EXTENSION, sha256Bytes, sniffContentType } from '../v3/measure.mjs';
import { COORDINATES_PREFIX, MAX_MEDIA_BYTES, MEDIA_TYPES, RUNWAY_PREFIX, coordinateKey, maxMediaBytes, mediaExtension, mediaKey, parseKey, runwayKey } from '../storage/keys.mjs';
import { FILES } from './journal.mjs';
import { JOB_ID, StudioRunwayError, cleanMediaPath, fail, jsonText } from './paths.mjs';
import { contentTypeOfName, listCoordinateIds } from './references.mjs';
import { drawGuideBytes, fitImageBytes, maskImageBytes, measureBytes, probeBytes } from './web-media.mjs';

// Submit-routens maxDuration (300 s) med marginal: så länge kan ett "sending" i en annan instans vara på väg.
export const SENDING_GRACE_MS = 330_000;
const SHA256 = /^[0-9a-f]{64}$/;
const RAW_FILE = 'output.json';
const IMMUTABLE = new Set([FILES.request, FILES.download, FILES.manifest, RAW_FILE]);
const JOURNAL_FILES = [FILES.request, FILES.submit, FILES.task, FILES.download, RAW_FILE];
const CACHE_LIMIT = 2000;
const MAX_ITEMS = 2000;

/** Lagrets fel (vanliga Error med statusCode) blir studions, så att routen visar texten. */
export function fromStorage(error) {
  if (error instanceof StudioRunwayError || error instanceof RunwayError) return error;
  const status = Number.isInteger(error?.statusCode) ? error.statusCode : null;
  if (status && status >= 400 && status < 600 && typeof error.message === 'string') return new StudioRunwayError(error.message, status, error.code ?? 'storage_error');
  return error;
}
const guarded = async promise => { try { return await promise; } catch (error) { throw fromStorage(error); } };
const isConflict = error => error?.statusCode === 409;

export function toolFailure(error) {
  if (error instanceof StudioRunwayError || error instanceof RunwayError) return error;
  if (error?.code === 'tool_failed' || error?.code === 'mask_color') return new StudioRunwayError(`Servern kunde inte behandla filen: ${error.message}`, 422, 'tool_failed');
  return fromStorage(error);
}
const tooling = async promise => { try { return await promise; } catch (error) { throw toolFailure(error); } };

const checkJobId = jobId => { if (typeof jobId !== 'string' || !JOB_ID.test(jobId)) fail('Ogiltigt jobb-id.', 400, 'studio_job_id_invalid'); return jobId; };

/** Journalen i lagret. Delas av jobben och "Använd" för dealerklipp (lib/clipmap/use-clip.mjs). */
export function createStoreJournal(storage) {
  // Filer som aldrig ändras när de väl finns, och senast lästa version av de andra (per etag).
  const cache = new Map();
  const remember = (key, entry) => {
    cache.set(key, entry);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
  };

  async function readFile(jobId, name, etagHint) {
    const key = runwayKey(jobId, name);
    const cached = cache.get(key);
    if (cached && (IMMUTABLE.has(name) || (etagHint && sameEtag(cached.etag, etagHint)))) return cached;
    const entry = await guarded(storage.readJson(key));
    if (entry) remember(key, entry); else cache.delete(key);
    return entry;
  }
  const valueOf = entry => (entry && !entry.invalid ? entry.value : null);

  /** Jobbet som lokalt (journal.mjs readJob), plus versions (etag per fil) och raw (output.json). `hint`: filerna i en listning. */
  async function readJob(jobId, hint = null) {
    checkJobId(jobId);
    const [request, submit, task, download, raw] = await Promise.all(JOURNAL_FILES.map(name => (hint && !hint.has(name) ? null : readFile(jobId, name, hint?.get(name)))));
    if (!request) return null;
    const requestText = typeof request.text === 'string' ? request.text : jsonText(request.value);
    return {
      request: valueOf(request), requestText, requestSha256: sha256Bytes(Buffer.from(requestText, 'utf8')),
      submit: valueOf(submit), task: valueOf(task), download: valueOf(download), raw: valueOf(raw),
      versions: { submit: submit?.etag ?? null, task: task?.etag ?? null, download: download?.etag ?? null, raw: raw?.etag ?? null },
    };
  }

  async function listJobs() {
    const rows = await guarded(storage.list(RUNWAY_PREFIX));
    const jobs = new Map();
    for (const { key, etag } of rows) {
      const parsed = parseKey(key);
      if (parsed?.type !== 'runway') continue;
      if (!jobs.has(parsed.jobId)) jobs.set(parsed.jobId, new Map());
      jobs.get(parsed.jobId).set(parsed.file, etag ?? null);
    }
    return [...jobs.entries()].filter(([, files]) => files.has(FILES.request)).sort((a, b) => b[0].localeCompare(a[0])).map(([jobId, hint]) => ({ jobId, hint }));
  }

  /** Skriv en journalfil: create (bara om den saknas) eller ifMatch. Ger {etag} eller kastar (409 vid krock). */
  async function write(jobId, name, value, condition) {
    const key = runwayKey(jobId, name);
    const result = await storage.writeJson(key, value, condition);
    cache.delete(key);
    return result;
  }
  const readFresh = async (jobId, name) => {
    const key = runwayKey(jobId, name);
    cache.delete(key);
    return guarded(storage.readJson(key));
  };

  return Object.freeze({ readJob, listJobs, write, readFresh });
}

export function createWebSpace({ layout, storage, env = process.env, keyProvider, now = () => new Date() }) {
  if (!storage || storage.mode !== 'blob') throw new Error('Webbens arbetsyta kräver lagret i Blob.');
  const journal = createStoreJournal(storage);
  // På webben bara processens miljö (Vercel): ingen fil och ingen git-uppslagning.
  const getKey = keyProvider ?? (() => readRunwayKey({ env, appDir: layout.root, envOnly: true }));
  const stamp = () => now().toISOString();

  async function indexFiles() {
    const index = await readMediaIndex({ storage });
    return index?.files && typeof index.files === 'object' ? index.files : {};
  }
  const recordFor = (path, entry) => {
    const ext = mediaExtension(path);
    if (!ext || !entry || entry.status !== 'ok' || !SHA256.test(entry.sha256 ?? '') || !Number.isSafeInteger(entry.bytes) || entry.bytes < 1) return null;
    const key = mediaKey(entry.sha256, ext);
    if (entry.key !== undefined && entry.key !== key) return null;
    return { key, sha256: entry.sha256, size: entry.bytes, contentType: MEDIA_TYPES[ext] };
  };
  /** Exakt de planerade byten (oföränderliga per sha256), och bara om sökvägen fortfarande pekar på dem. */
  async function loadVerified(ref) {
    const changed = () => fail(`Referensen ${ref.path} har ändrats sedan planeringen. Planera om.`, 409, 'submit_reference_changed');
    const ext = mediaExtension(ref.path);
    if (!ext || !SHA256.test(ref.sha256 ?? '') || !Number.isSafeInteger(ref.bytes)) changed();
    const entry = (await indexFiles())[ref.path];
    if (!entry || entry.status !== 'ok' || entry.sha256 !== ref.sha256) changed();
    const data = await readBytes({ key: mediaKey(ref.sha256, ext), sha256: ref.sha256, size: ref.bytes, contentType: MEDIA_TYPES[ext] }, changed);
    if (sniffContentType(data) !== ref.contentType) changed();
    return data;
  }
  async function readBytes(record, missing) {
    try { return await storage.readMedia(record); }
    catch (error) { if (error?.statusCode === 404) missing(); throw fromStorage(error); }
  }

  /** Lägger posten i medieindexet om sökvägen saknas där (sökvägen bär sha256, så en befintlig post är samma fil). */
  async function indexEntry(path, entry) {
    await guarded(writeMediaIndexEntries(files => {
      const previous = Object.hasOwn(files, path) ? files[path] : null;
      if (previous?.status === 'ok' && previous.sha256 === entry.sha256) return {};
      if (previous?.status === 'ok' && previous.sha256 && previous.sha256 !== entry.sha256) {
        throw Object.assign(new Error('Sökvägen pekar redan på en annan fil i lagret.'), { statusCode: 409, code: 'media_conflict' });
      }
      return { [path]: entry };
    }, { storage, now }));
  }

  return Object.freeze({
    mode: 'web',
    storage,
    root: layout.root,
    sendingGraceMs: SENDING_GRACE_MS,
    key: () => getKey(),
    keyMissingText: 'RUNWAY_API_KEY saknas i tjänstens miljö (Vercel, tjänsten skapa).',
    toolFailure,
    journalLabel(jobId) {
      const [, y, m, d] = /^(\d{4})(\d{2})(\d{2})/.exec(jobId);
      return `${RUNWAY_PREFIX}${y}-${m}-${d}/${jobId}/`;
    },
    resultFile: path => path,
    tools: () => null,
    maxOutputBytes: video => (video ? MAX_MEDIA_BYTES.video : MAX_MEDIA_BYTES.image),

    // --- Journal ---------------------------------------------------------------------------
    readJob: (jobId, hint) => journal.readJob(jobId, hint),
    listJobs: () => journal.listJobs(),
    async beginPlan(jobId) { return { jobId: checkJobId(jobId) }; },
    async abortPlan() { /* Inget är skrivet förrän request.json; kortmålsbilder är oföränderliga media. */ },
    async writeRequest(ctx, text) {
      try { await journal.write(ctx.jobId, FILES.request, JSON.parse(text), { create: true }); }
      catch (error) { if (isConflict(error)) fail('Jobb-id finns redan; försök igen.', 409, 'job_exists'); throw fromStorage(error); }
    },
    async claimSubmit(jobId, job, sending, resubmittable) {
      const current = await journal.readFresh(jobId, FILES.submit);
      const status = current && !current.invalid ? current.value?.status ?? null : current ? 'corrupt' : null;
      if (status !== (job.submit?.status ?? null) || (current && !resubmittable.has(status))) fail('Jobbet ändrades under tiden. Ladda om.', 409, 'submit_changed');
      let attempts = [];
      if (current) { const { attempts: older = [], claimId: _old, ...last } = current.value; attempts = [...older, last]; }
      const claimId = randomUUID();
      const value = { ...sending(attempts), claimId };
      try {
        const written = await journal.write(jobId, FILES.submit, value, current ? { ifMatch: current.etag } : { create: true });
        return { attempts, etag: written.etag, claimId };
      } catch (error) {
        if (!isConflict(error)) throw fromStorage(error);
        // Svaret kan ha gått förlorat fast skrivningen gick igenom: är filen vår är anspråket vårt.
        const after = await journal.readFresh(jobId, FILES.submit).catch(() => null);
        if (after?.value?.claimId === claimId && after.value.status === 'sending') return { attempts, etag: after.etag, claimId };
        fail('Jobbet skickas eller ändrades just nu från ett annat håll. Ladda om.', 409, 'submit_changed');
      }
    },
    // Utfallet skrivs bara över vårt eget "sending" (claimId), villkorat med etagen som lagret just gav vid läsning.
    async finishSubmit(jobId, claim, outcome) {
      const current = await journal.readFresh(jobId, FILES.submit);
      if (!current || current.invalid || current.value?.claimId !== claim.claimId) fail('Jobbet ändrades under tiden. Ladda om.', 409, 'submit_changed');
      try { await journal.write(jobId, FILES.submit, outcome, { ifMatch: current.etag }); }
      catch (error) { throw fromStorage(error); }
    },
    async linkSubmit(jobId, change) {
      const current = await journal.readFresh(jobId, FILES.submit);
      const next = change(current && !current.invalid ? current.value : null);
      try { await journal.write(jobId, FILES.submit, next, { ifMatch: current.etag }); }
      catch (error) { if (isConflict(error)) fail('Jobbet ändrades under tiden. Ladda om.', 409, 'link_task_changed'); throw fromStorage(error); }
    },
    async writeTask(jobId, job, task) {
      // En annan instans kan just ha pollat: dess task.json är lika färsk, så en krock lämnas.
      try { await journal.write(jobId, FILES.task, task, job.versions?.task ? { ifMatch: job.versions.task } : { create: true }); }
      catch (error) { if (!isConflict(error)) throw fromStorage(error); }
    },
    async writeManifest(jobId, manifest) {
      try { await journal.write(jobId, FILES.manifest, manifest, { create: true }); }
      catch (error) { if (!isConflict(error)) throw fromStorage(error); }
    },
    async writeDownload(jobId, record) {
      try { await journal.write(jobId, FILES.download, record, { create: true }); }
      catch (error) { if (!isConflict(error)) throw fromStorage(error); }
    },

    // --- Media -------------------------------------------------------------------------------
    /** En referens ur medieindexet: posten ger sha256 och storlek, byten hämtas och kontrolleras av lagret. */
    async inspectReference(path) {
      const clean = cleanMediaPath(path).join('/');
      const missing = () => fail(`Referensen finns inte i lagret: ${clean}`, 404, 'studio_ref_missing');
      const record = recordFor(clean, (await indexFiles())[clean]);
      if (!record) missing();
      if (record.size < 16) fail(`Referensen är ingen giltig fil: ${clean}`, 422, 'plan_reference_file');
      if (record.size > maxMediaBytes(record.contentType)) fail(`Referensen är för stor: ${clean}`, 413, 'plan_reference_size');
      const data = await readBytes(record, missing);
      const contentType = sniffContentType(data);
      return { path: clean, size: data.length, contentType, sha256: async () => record.sha256, handle: { data, contentType } };
    },
    async refHandle(ref) { return { data: await loadVerified(ref), contentType: ref.contentType }; },
    probe: (handle, contentType = handle.contentType) => tooling(probeBytes(handle.data, contentType)),
    loadVerified,
    async drawGuide(_ctx, _as, { source, size, canvas, boxes }) {
      return { data: await tooling(drawGuideBytes({ source: source?.data ?? null, size, canvas, boxes })), contentType: 'image/png' };
    },
    async fitImage(_jobId, handle, size) { return { data: await tooling(fitImageBytes(handle.data, size)), contentType: 'image/png' }; },
    async maskImage(_jobId, handle, options) {
      const { bytes, result } = await tooling(maskImageBytes(handle.data, options));
      return { handle: { data: bytes, contentType: 'image/png' }, result };
    },
    measure: handle => tooling(measureBytes(handle.data)),
    async hashOf(handle) { return { sha256: sha256Bytes(handle.data), size: handle.data.length, contentType: sniffContentType(handle.data) }; },
    async publish(folder, handle, { sha256, contentType }) {
      const ext = EXTENSION[contentType];
      if (!ext || !MEDIA_TYPES[ext]) fail('Filtypen kan inte sparas i lagret.', 422, 'download_type');
      const key = mediaKey(sha256, ext);
      if (handle.data.length > maxMediaBytes(MEDIA_TYPES[ext])) fail('Filen är större än lagret tar emot.', 413, 'media_too_large');
      await guarded(storage.putImmutable(key, handle.data, { sha256, size: handle.data.length, contentType: MEDIA_TYPES[ext] }));
      return { path: `generated/${folder}/${sha256}.${ext}`, key, handle };
    },
    /** Medieindexets post med serverns mätning; V3-manifestet ligger i journalen (manifest.v3.json). */
    async finishPublish(published, { measured, facts = null, measuredBy, jobId = null } = {}) {
      const video = measured.video ?? null;
      const seconds = video?.durationMs ? video.durationMs / 1000 : facts?.seconds ?? null;
      await indexEntry(published.path, {
        sha256: measured.sha256, expectedSha256: measured.sha256, bytes: measured.size, width: measured.width ?? null, height: measured.height ?? null,
        fps: video?.fps ?? null, frames: video?.frames ?? null, durationSec: seconds === null ? null : Math.round(seconds * 1000) / 1000,
        hasAudio: video ? Boolean(video.hasAudio) : null, measuredBy, source: null, status: 'ok', coordinates: [],
        contentType: MEDIA_TYPES[mediaExtension(published.path)], key: published.key, ...(jobId ? { runway: { jobId } } : {}), uploadedAt: stamp(),
      });
    },
    async readRawOutput(jobId, job) {
      const raw = job?.raw;
      const ext = raw ? EXTENSION[raw.contentType] : null;
      if (!raw || !ext || !SHA256.test(raw.sha256 ?? '') || !Number.isSafeInteger(raw.bytes)) return null;
      try {
        const data = await storage.readMedia({ key: mediaKey(raw.sha256, ext), sha256: raw.sha256, size: raw.bytes, contentType: MEDIA_TYPES[ext] });
        return { name: raw.name, sha256: raw.sha256, bytes: raw.bytes, contentType: raw.contentType, data };
      } catch (error) { if (error?.statusCode === 404 || error?.statusCode === 409) return null; throw fromStorage(error); }
    },
    async saveRawOutput(jobId, bytes, contentType) {
      const ext = EXTENSION[contentType], sha256 = sha256Bytes(bytes);
      if (!ext || !MEDIA_TYPES[ext]) fail('Runway levererade en oväntad filtyp.', 502, 'download_type');
      await guarded(storage.putImmutable(mediaKey(sha256, ext), bytes, { sha256, size: bytes.length, contentType: MEDIA_TYPES[ext] }));
      const record = { name: `output.${ext}`, sha256, bytes: bytes.length, contentType, key: mediaKey(sha256, ext), savedAt: stamp() };
      try { await journal.write(jobId, RAW_FILE, record, { create: true }); }
      catch (error) { if (!isConflict(error)) throw fromStorage(error); }
      return { ...record, data: bytes };
    },
    /** Ett nytt koordinatutkast i lagret; aldrig över en befintlig fil (lagrets eller repots). */
    async writeDraft(folder, id, draft) {
      const exists = () => fail(`Utkastet finns redan: coordinates/${folder}/${id}.json`, 409, 'use_exists');
      if (coordinateExists(kindFromSegment(folder), id, { root: layout.root })) exists();
      try { await storage.writeJson(coordinateKey(folder, id), draft, { create: true }); }
      catch (error) { if (isConflict(error)) exists(); throw fromStorage(error); }
    },
    /** Referenser ur medieindexet (även generated/) och koordinatfilernas id:n (repots och lagrets). */
    async references() {
      const files = await indexFiles();
      const references = [];
      for (const [path, entry] of Object.entries(files).slice(0, MAX_ITEMS)) {
        const contentType = contentTypeOfName(path);
        if (!contentType || !recordFor(path, entry)) continue;
        references.push({
          path, origin: path.startsWith('generated/guides/') ? 'guide' : path.startsWith('generated/') ? 'generated' : 'index', contentType, bytes: entry.bytes,
          width: Number.isSafeInteger(entry.width) ? entry.width : null, height: Number.isSafeInteger(entry.height) ? entry.height : null, sha256: entry.sha256,
        });
      }
      const coordinates = await listCoordinateIds(layout);
      for (const dir of ['tables', 'dealers']) {
        const ids = new Set(coordinates[dir]);
        for (const { key } of await guarded(storage.list(`${COORDINATES_PREFIX}${dir}/`))) { const parsed = parseKey(key); if (parsed?.type === 'coordinate') ids.add(parsed.id); }
        coordinates[dir] = [...ids].sort();
      }
      return { references: references.sort((a, b) => a.path.localeCompare(b.path)), coordinates };
    },
  });
}
