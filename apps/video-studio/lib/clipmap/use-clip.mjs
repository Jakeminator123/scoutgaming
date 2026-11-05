// "Använd" för ett hämtat dealerklipp: lägger klippet i dealerfilen (coordinates/dealers/<id>.json)
// under rätt fack, med variant och poser, via store.mjs saveCoordinate. Server only.
//
// - Facket och varianten kommer ur jobbets request.json (slot, input.fields.variant); dealern ur
//   fältet `dealer`. Poserna räknas ur klippkartan (variantPoses), aldrig ur filnamnet.
// - Mediefilen kopieras från workspace/media/generated/dealer-video/<sha>.mp4 till
//   workspace/media/dealers/<dealer>/clips/<klippnamn>.mp4 (clipFileName, t.ex. palma-man_pos3-iv).
//   Finns namnet redan med annat innehåll blir det en ny tagning (_2, _3 …); bytes lämnar aldrig workspace/.
// - sha256 och antal rutor mäts på den kopierade filen (measureFile, ffprobe med räknade paket).
// - workspace/media/index.json får posten direkt, så att studion visar klippet som importerat.
// - Samma jobb två gånger ger samma klipp (ingen dubblett).
// - En reaktion i vilan (receptets fält `reaction`, t.ex. settle.win) är ett beteende: klippet får
//   role: 'variant' och behaviour: true och blir aldrig standardvila (Jakob 2026-11-05: standardvilan
//   andas bara). Övriga klipp får ingen roll, alltså standard som förut. Gäller lokalt och på webben.
//
// På webben (lagret i Blob) är media oföränderliga per sha256: "kopian" är en post i medieindexet under
// klippnamnet som pekar på samma objekt (croupier/skapa/media/<sha>.mp4). Mätningen är serverns egen från
// hämtningen (download.json, mediabunny på exakt de byten). Dealerfilen sparas via lagret med sin etag
// (If-Match), som sparningen i scenen; ändrades den under tiden läses den om och klippet läggs till igen.
import { constants as fsConstants } from 'node:fs';
import { copyFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { StudioRunwayError, assertInside, ensureDir, fail, jobDir, mediaPath, workspaceLayout, writeAtomic } from '../runway/paths.mjs';
import { readJob } from '../runway/journal.mjs';
import { RECIPES, clipFileName, variantPoses } from '../runway/recipes.mjs';
import { readTools } from '../runway/tools.mjs';
import { measureFile, sha256File } from '../v3/measure.mjs';
import { loadCoordinate, readCoordinateEntry, saveCoordinate, saveCoordinateEntry, studioRoot } from '../coordinates/store.mjs';
import { readMediaIndex, writeMediaIndexEntries } from '../coordinates/media.mjs';
import { runsOnVercel } from '../platform.mjs';
import { getStorage } from '../storage/index.mjs';
import { mediaKey } from '../storage/keys.mjs';
import { createStoreJournal, fromStorage } from '../runway/space-web.mjs';
import { slotById } from './slots.mjs';

const MAX_TAKES = 50;
const USABLE_KINDS = new Set(['idle', 'shoe', 'deal', 'reveal']);
// En skrivning per dealerfil i taget i den här processen (två snabba klick ska inte tappa ett klipp).
const QUEUES = (globalThis[Symbol.for('scoutgaming.video-studio.use-clip')] ??= new Map());
function serial(key, fn) {
  const previous = QUEUES.get(key) ?? Promise.resolve();
  const run = previous.catch(() => {}).then(fn);
  QUEUES.set(key, run);
  return run.finally(() => { if (QUEUES.get(key) === run) QUEUES.delete(key); });
}

// Fel från store/validate har statusCode men är vanliga Error; routen visar bara StudioRunwayError.
const coordinateError = error => (error instanceof StudioRunwayError ? error
  : Number.isInteger(error?.statusCode) && error.statusCode < 500 ? new StudioRunwayError(`Dealerfilen: ${error.message}`, error.statusCode, 'use_clip_coordinate') : error);

/** Vad ett hämtat jobb ger för klipp: fack, variant, poser, dealer och namn. Ren; kastar med svensk text. */
export function clipPlanFor(job) {
  const request = job?.request;
  if (!request) fail('request.json är skadad.', 500, 'journal_corrupt');
  const recipe = RECIPES[request.recipe?.id];
  if (!recipe?.output?.dealerClip) fail('Bara dealerklipp (video till video eller bild till video) läggs i dealerfilen.', 409, 'use_clip_kind');
  if (!job.download?.media?.path) fail('Resultatet är inte hämtat ännu.', 409, 'use_not_ready');
  const slotId = request.slot?.id;
  if (!slotId || slotId === 'block') fail('Ett helt block hör inte till något fack. Dela upp det och planera om med facket valt.', 409, 'use_clip_block');
  const slot = slotById(slotId);
  if (!slot || !USABLE_KINDS.has(slot.kind)) fail(`Facket ${slotId} tas inte emot här.`, 409, 'use_clip_slot');
  const dealerId = request.input?.fields?.dealer;
  if (!dealerId) fail('Jobbet saknar dealerfil. Planera om med fältet Dealerfil ifyllt.', 409, 'use_clip_dealer');
  const variant = request.input?.fields?.variant || 'base';
  const poses = variantPoses(slotId, variant);
  if (!poses) fail(`Facket ${slot.label} har inte varianten ${variant}.`, 409, 'use_clip_variant');
  const name = clipFileName(dealerId, slotId, variant);
  if (!name) fail('Klippet kunde inte få ett namn ur klippkartan.', 409, 'use_clip_name');
  const behaviour = slot.kind === 'idle' && typeof request.input?.fields?.reaction === 'string' && request.input.fields.reaction !== '';
  return { recipe, slot, slotId, dealerId, variant: slot.variants.length ? variant : null, poses, name, ...(behaviour ? { role: 'variant', behaviour: true } : {}) };
}

async function copyAsTake(layout, source, sha256, dealerId, slotId, variant) {
  const folder = join(layout.media, 'dealers', dealerId, 'clips');
  assertInside(layout.media, folder);
  await ensureDir(folder);
  for (let take = 1; take <= MAX_TAKES; take += 1) {
    const path = `dealers/${dealerId}/clips/${clipFileName(dealerId, slotId, variant ?? 'base', take)}.mp4`;
    const target = join(layout.media, ...path.split('/'));
    assertInside(layout.media, target);
    try { await copyFile(source, target, fsConstants.COPYFILE_EXCL); return { path, target, created: true }; }
    catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      if ((await sha256File(target)) === sha256) return { path, target, created: false };
    }
  }
  fail(`För många tagningar av ${slotId} hos ${dealerId}.`, 409, 'use_clip_takes');
}

async function indexClip(layout, path, measured, coordinate) {
  const file = join(layout.media, 'index.json');
  let index;
  try { index = JSON.parse(await readFile(file, 'utf8')); } catch { return false; }
  if (!index || typeof index !== 'object' || !index.files || typeof index.files !== 'object') return false;
  const video = measured.video ?? {};
  index.files[path] = {
    sha256: measured.sha256, expectedSha256: measured.sha256, bytes: measured.size, width: measured.width ?? null, height: measured.height ?? null,
    fps: video.fps ?? null, frames: video.frames ?? null, durationSec: video.durationMs ? video.durationMs / 1000 : null,
    source: null, status: 'ok', coordinates: [coordinate],
  };
  await writeAtomic(file, `${JSON.stringify(index, null, 2)}\n`);
  return true;
}

/** Webben: indexposten under klippnamnet, dealerfilen via lagret med etag. Inga bytes kopieras. */
async function useDealerClipWeb(jobId, { root, storage, now }) {
  jobDir(workspaceLayout(root), jobId);
  const job = await createStoreJournal(storage).readJob(jobId);
  if (!job) fail('Jobbet finns inte.', 404, 'job_missing');
  const plan = clipPlanFor(job);
  const media = job.download.media;
  const video = media.video;
  const frames = video?.frames;
  if (!Number.isSafeInteger(frames) || frames <= 0) fail('Antalet rutor kunde inte mätas.', 422, 'use_clip_frames');
  if (!/\.mp4$/.test(media.path) || media.contentType !== 'video/mp4') fail('Bara MP4-klipp läggs i dealerfilen.', 409, 'use_clip_type');
  const key = mediaKey(media.sha256, 'mp4');
  const stored = await storage.headMedia(key).catch(error => { throw fromStorage(error); });
  if (!stored || stored.size !== media.bytes) fail('Klippets fil saknas i lagret. Hämta jobbet igen.', 409, 'use_clip_missing');
  return serial(plan.dealerId, async () => {
    for (let attempt = 0; ; attempt += 1) {
      let entry;
      try { entry = await readCoordinateEntry('dealer', plan.dealerId, { root, storage }); } catch (error) { throw coordinateError(error); }
      let doc = entry.doc;
      const files = (await readMediaIndex({ storage }))?.files ?? {};
      // Första tagningen vars namn är ledigt eller redan bär just det här klippet (i indexet och i dealerfilen).
      let path = null;
      for (let take = 1; take <= MAX_TAKES && !path; take += 1) {
        const candidate = `dealers/${plan.dealerId}/clips/${clipFileName(plan.dealerId, plan.slotId, plan.variant ?? 'base', take)}.mp4`;
        const indexed = Object.hasOwn(files, candidate) ? files[candidate] : null;
        const indexedOther = Boolean(indexed?.sha256) && indexed.sha256 !== media.sha256;
        const docOther = doc.clips.some(clip => clip.path === candidate && clip.sha256 !== media.sha256);
        if (!indexedOther && !docOther) path = candidate;
      }
      if (!path) fail(`För många tagningar av ${plan.slotId} hos ${plan.dealerId}.`, 409, 'use_clip_takes');
      const existing = doc.clips.findIndex(clip => clip.path === path && clip.sha256 === media.sha256);
      const clipIndex = existing >= 0 ? existing : doc.clips.length;
      if (existing < 0) {
        const clip = {
          slot: plan.slotId, path, sha256: media.sha256, frames, fps: video.fps ?? null, durationMs: video.durationMs ?? null, hasAudio: Boolean(video.hasAudio),
          width: media.width ?? null, height: media.height ?? null, variant: plan.variant, poses: { ...plan.poses },
          ...(plan.behaviour ? { role: plan.role, behaviour: true } : {}),
          confirmed: false, sourceFit: null,
          runway: { jobId, recipe: plan.recipe.id, requestSha256: job.requestSha256, usedAt: now().toISOString() },
        };
        try { ({ doc } = await saveCoordinateEntry('dealer', plan.dealerId, { ...doc, clips: [...doc.clips, clip] }, { root, storage, ifMatch: entry.etag })); }
        catch (error) { if (error?.statusCode === 409 && attempt < 2) continue; throw coordinateError(fromStorage(error)); }
      }
      await writeMediaIndexEntries(current => {
        const previous = Object.hasOwn(current, path) ? current[path] : null;
        if (previous?.status === 'ok' && previous.sha256 === media.sha256) return {};
        if (previous?.sha256 && previous.sha256 !== media.sha256) fail('Klippnamnet pekar redan på ett annat klipp i lagret. Försök igen.', 409, 'use_clip_conflict');
        return { [path]: {
          sha256: media.sha256, expectedSha256: media.sha256, bytes: media.bytes, width: media.width ?? null, height: media.height ?? null,
          fps: video.fps ?? null, frames, durationSec: video.durationMs ? video.durationMs / 1000 : null, hasAudio: Boolean(video.hasAudio),
          measuredBy: media.measuredBy ?? 'mediabunny', source: null, status: 'ok', coordinates: [`dealers/${plan.dealerId}#clips[${clipIndex}]`],
          contentType: 'video/mp4', key, runway: { jobId }, uploadedAt: now().toISOString(),
        } };
      }, { storage, now }).catch(error => { throw fromStorage(error); });
      return {
        id: plan.dealerId, file: `coordinates/dealers/${plan.dealerId}.json`, kind: 'dealer', slot: plan.slotId, path, clipIndex,
        variant: plan.variant, poses: plan.poses, ...(plan.behaviour ? { role: plan.role, behaviour: true } : {}), sha256: media.sha256, frames, added: existing < 0,
      };
    }
  });
}

/**
 * Lägger jobbets klipp i dealerfilen. Returnerar { id, file, kind: 'dealer', slot, path, clipIndex, variant, poses, sha256, frames, added }.
 * `measure` kan bytas i prov (standard: measureFile med ffprobe ur studio.local.json). Med lagret i Blob
 * (standard på Vercel, `storage` i prov) gäller webbens väg ovan.
 */
export async function useDealerClip(jobId, { root = studioRoot(), workspace, measure, now = () => new Date(), env = process.env, storage = runsOnVercel(env) ? getStorage({ env }) : null } = {}) {
  if (storage?.mode === 'blob') return useDealerClipWeb(jobId, { root, storage, now });
  const layout = workspaceLayout(root, workspace);
  const job = await readJob(jobDir(layout, jobId));
  if (!job) fail('Jobbet finns inte.', 404, 'job_missing');
  const plan = clipPlanFor(job);
  const measureClip = measure ?? (file => measureFile(file, readTools(layout.localConfig)).then(result => result.measured));
  return serial(plan.dealerId, async () => {
    let doc;
    try { doc = await loadCoordinate('dealer', plan.dealerId, { root }); } catch (error) { throw coordinateError(error); }
    const { file: source } = mediaPath(layout, job.download.media.path);
    const sourceSha = await sha256File(source);
    const { path, target, created } = await copyAsTake(layout, source, sourceSha, plan.dealerId, plan.slotId, plan.variant);
    // Misslyckas mätningen eller sparandet tas en kopia som just skapades bort igen.
    const undo = async error => { if (created) await rm(target, { force: true }).catch(() => {}); throw error; };
    let measured;
    try { measured = await measureClip(target); }
    catch (error) { await undo(new StudioRunwayError(/_missing$/.test(error?.code ?? '') ? 'ffprobe saknas i studio.local.json; antal rutor kan inte mätas.' : 'Klippet kunde inte mätas med ffprobe.', 503, 'use_clip_measure')); }
    const frames = measured?.video?.frames;
    if (measured?.sha256 !== sourceSha) await undo(new StudioRunwayError('Kopian har inte källans sha256.', 500, 'use_clip_sha'));
    if (!Number.isSafeInteger(frames) || frames <= 0) await undo(new StudioRunwayError('Antalet rutor kunde inte mätas.', 422, 'use_clip_frames'));
    const existing = doc.clips.findIndex(clip => clip.path === path && clip.sha256 === measured.sha256);
    const clipIndex = existing >= 0 ? existing : doc.clips.length;
    if (existing < 0) {
      const video = measured.video;
      const clip = {
        slot: plan.slotId, path, sha256: measured.sha256, frames, fps: video.fps ?? null, durationMs: video.durationMs ?? null, hasAudio: Boolean(video.hasAudio),
        width: measured.width ?? null, height: measured.height ?? null, variant: plan.variant, poses: { ...plan.poses },
        ...(plan.behaviour ? { role: plan.role, behaviour: true } : {}),
        confirmed: false, sourceFit: null,
        runway: { jobId, recipe: plan.recipe.id, requestSha256: job.requestSha256, usedAt: now().toISOString() },
      };
      try { doc = await saveCoordinate('dealer', plan.dealerId, { ...doc, clips: [...doc.clips, clip] }, { root }); }
      catch (error) { await undo(coordinateError(error)); }
    }
    await indexClip(layout, path, measured, `dealers/${plan.dealerId}#clips[${clipIndex}]`).catch(() => false);
    return {
      id: plan.dealerId, file: `coordinates/dealers/${plan.dealerId}.json`, kind: 'dealer', slot: plan.slotId, path, clipIndex,
      variant: plan.variant, poses: plan.poses, ...(plan.behaviour ? { role: plan.role, behaviour: true } : {}), sha256: measured.sha256, frames, added: existing < 0,
    };
  });
}
