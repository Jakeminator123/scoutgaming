// Snabbjobbets klippassning (steget klippkarta i kinds/snabb.mjs): varje vilo-, hand- och gestklipp i leveransen mäts
// mot grundloopen med spelmotorns egen mätning (measureClipFitFiles, samma som Admins Mät passning via
// POST /api/studio-clip-fit), på leveransens filer här i workern. Resultatet blir passning.json i jobbets mapp, och
// importen (apps/studio/lib/dealers/snabb-import.mjs) sparar varje passning som håller mot klippets servermätta rutor.
// Ett klipp som inte går att mäta (fel, eller inget avsnitt mätbart) står i omatta och får ingen passning; Admin visar
// det som inte mätt.
// Mätningen görs mot grundloopen i dealerns ram (frame): identitet när grundloopen ligger på filmbankens bordskant, annars
// den lodräta rest som steget klippkarta ger (leverans.mjs leveransRam). Grundloopen får då ramen som sin passning och
// varje klipp komponeras med den (clipFitFromSegments), så hela dealern hamnar på filmbankens rad.
// Rimlighetsgränser (PASSNING_GRANS): klippen görs ur samma referensbild som grundloopen, så en verklig omramning är liten.
// Ett mätt segment med skala utanför 0,95–1,05 eller förskjutning över 40 px är en felmätning (till exempel håret som ger
// huvudbredd 423–526 px inom samma klipp, eller en hjässa i bildkanten): klippet blir inte mätt i stället för att en
// sådan passning sparas, och Admin visar det som inte mätt.
import { measureClipFitFiles, probeVideo } from '../../../../../packages/presentation/server/clip-fit-measurement.mjs';
import { IDENTITY_FIT } from '../../../../../packages/presentation/contracts/clip-fit-measure.mjs';
import { SNABB_PASSNING_SCHEMA, snabbPassningTargets } from '../../../../../apps/studio/lib/dealers/snabb-import-plan.mjs';

/** Ett eget mätt segment (inte ärvt eller oförändrat) utanför de här gränserna gör klippet omätt. */
export const PASSNING_GRANS = Object.freeze({ skala: [0.95, 1.05], px: 40 });
const rimlig = row => !row.fit || row.inherited || / oförändrad$/.test(String(row.source ?? ''))
  || (row.fit.s >= PASSNING_GRANS.skala[0] && row.fit.s <= PASSNING_GRANS.skala[1] && Math.abs(row.fit.tx) <= PASSNING_GRANS.px && Math.abs(row.fit.ty) <= PASSNING_GRANS.px);

const code = error => (typeof error?.code === 'string' && /^[a-z][a-z0-9_]{0,79}$/.test(error.code) ? error.code : 'clip_fit_failed');

/**
 * plan: planSnabbImport för leveransen. pathOf(rel): klippets lokala fil. Svarar med passning.json
 * ({schema, namn, bas:{key, sha256}, klipp:[{key, sha256, sourceFit, asBase, cuts, lead}], omatta:[{key, code}], varningar})
 * eller null när grundloopen saknas. Ett klipp som inte kan mätas stoppar aldrig de andra; avbrytning gör det.
 */
export async function matPassning({ plan, pathOf, frame = IDENTITY_FIT, ffmpeg = 'ffmpeg', ffprobe = 'ffprobe', signal, log = () => {}, measure = measureClipFitFiles, probe = probeVideo } = {}) {
  const ram = { s: Number(frame?.s ?? 1), tx: Number(frame?.tx ?? 0), ty: Number(frame?.ty ?? 0) };
  if (!(ram.s > 0) || ![ram.tx, ram.ty].every(Number.isFinite)) throw new TypeError('matPassning: ogiltig ram');
  const { base, targets } = snabbPassningTargets(plan);
  if (!base) return null;
  const byKey = new Map(targets.map(target => [target.key, target]));
  const reference = byKey.get(base);
  const timings = new Map();
  // Klippkartans rutantal och fps; fps ur filen när klippkartan saknar den. Mätningen nekar själv ett rutantal som inte stämmer.
  const timingOf = async target => {
    if (!timings.has(target.key)) {
      const fps = Number.isFinite(target.fps) && target.fps > 0 ? target.fps : (await probe(pathOf(target.rel), { ffprobe, signal })).fps;
      timings.set(target.key, { fps, frameCount: target.frames });
    }
    return timings.get(target.key);
  };
  const klipp = [], omatta = [], varningar = [];
  // Samma bytes och samma mätvillkor ger samma mätning (de tysta gesterna delar ofta en fil).
  const cache = new Map();
  for (const target of targets) {
    signal?.throwIfAborted?.();
    const c = target.classification;
    const sameKey = JSON.stringify([target.sha256, target.isReference, c.kind, c.startPose ?? null, c.endPose ?? null, c.eventId, c.situation ?? '', target.siblings]);
    try {
      let measured = cache.get(sameKey);
      if (!measured) {
        const siblings = [];
        for (const key of target.siblings) {
          const row = byKey.get(key);
          siblings.push({ label: row.classification.label, metadata: row.classification, timing: await timingOf(row), path: pathOf(row.rel) });
        }
        measured = await measure({ clipPath: pathOf(target.rel), referencePath: pathOf(reference.rel), frame: { ...ram }, siblings, ffmpeg, ffprobe, signal, log,
          clip: { metadata: c, timing: await timingOf(target), isReference: target.isReference } });
        cache.set(sameKey, measured);
      }
      for (const text of measured.warnings ?? []) varningar.push(`${target.rel}: ${String(text).slice(0, 200)}`);
      // Inget avsnitt gick att mäta (till exempel ett REDO-klipp utan syskon som delar dess ruta): mätningen gav bara
      // "oförändrad". Det är ingen uppmätt passning, så klippet lämnas utan (Admin visar det som inte mätt).
      if (!measured.asBase && (measured.segments ?? []).length && measured.segments.every(row => / oförändrad$/.test(String(row.source ?? '')))) {
        omatta.push({ key: target.key, code: 'clip_fit_unmeasurable' });
        continue;
      }
      if (!measured.asBase && !(measured.segments ?? []).every(rimlig)) {
        omatta.push({ key: target.key, code: 'clip_fit_implausible' });
        varningar.push(`${target.rel}: mätt skala eller förskjutning utanför ${PASSNING_GRANS.skala.join('–')} och ± ${PASSNING_GRANS.px} px; inte mätt`);
        continue;
      }
      klipp.push({ key: target.key, sha256: target.sha256, sourceFit: measured.sourceFit, asBase: measured.asBase, cuts: measured.cuts, lead: measured.lead });
    } catch (error) {
      if (signal?.aborted) throw error;
      omatta.push({ key: target.key, code: code(error) });
    }
  }
  return { schema: SNABB_PASSNING_SCHEMA, namn: plan.dealer.id, bas: { key: reference.key, sha256: reference.sha256 }, ram, klipp, omatta, varningar: varningar.slice(0, 80) };
}
