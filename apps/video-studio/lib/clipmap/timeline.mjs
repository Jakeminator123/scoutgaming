// Scenens sekvens → tidslinje i hela bildrutor (README §4, scenes/<id>.json). Webbläsarsäker och ren:
// ingen DOM, ingen klocka, inga fs-anrop. Scenen, exporten och förhandsvisningen läser samma tidslinje.
//
//   buildTimeline(scene, dealer) → { durationMs, fps, items, warnings, … }
//   clipAt(timeline, ms)         → { item, frame, mediaTimeSec, … } | null
//
// Regler:
// - scene.sequence har steg { slot, clip?, variant?, behaviour?, holdMs?, loops? }. `clip` är ett index
//   bland dealerns klipp i facket eller klippets `path`, och gäller före allt annat.
// - Fackvarianter (klippkartans `role`): varje klipp är 'standard' (förval) eller 'variant'. Utan `clip`
//   väljs ett standardklipp vars poskedja passar grannarna. `variant: <index|path>` väljer en variant
//   (index bland fackets varianter i dealerfilens ordning, eller sökväg); `behaviour: true` väljer en
//   variant deterministiskt (poskedjan först, sedan fröet = stegets index).
// - Ett fack utan klipp ger en varning och hoppas över.
// - En sökväg som hör till en annan dealer (prefix dealers/<id>/, t.ex. efter ett dealerbyte) löses
//   tyst per fack. Varningen "finns inte i facket" gäller bara sökvägar under tidslinjens egen dealer.
// - Allt räknas i hela bildrutor med 24 fps. Millisekunder är rutor · 1000 / 24 (inga avrundade ms).
// - holdMs fylls med idle.ready/: på ett vilofack loopar vilan exakt så länge (sista varvet kapas),
//   på ett annat fack spelas klippet först och sedan vilan i holdMs. Är vilans klipp en variant spelas
//   den en gång först och resten fylls med standardvilan.
// - Med scenens `idle: { variants: true }` blandas vilans varianter in i holdMs-utfyllnaden: ett
//   standardvarv (VARIANT_LEAD_LOOPS) och sedan en hel variant, så länge båda ryms; resten är
//   standardvilan. Varianten väljs med fröet = stegets index (seededIndex), aldrig samma variant två
//   gånger i rad. En variant kapas aldrig i utfyllnaden. Samma scen ger alltid samma tidslinje.
// - Varning när poskedjan bryts (VILA/REDO). Helscen (transition.scene/*) har ingen poskedja och får
//   fullScene: true; den ritas opak över allt (README §5).
// - Övergångsblandningen (TRANSITION_BLEND_FRAMES rutor) är bara metadata (`blendIn`): den flyttar
//   inga rutor och ändrar ingen längd. Helscen klipps hårt, utan blandning. frameAt() säger vad som
//   ritas: under blendIn tonas det nya klippet in över föregående klipps sista ruta (blendWeight).
import { CLIPMAP_FPS, slotById, isKnownSlot, clipPoses, clipMode, slotVariant } from './slots.mjs';
import { validateDealerSourceFit } from '../../../../packages/presentation/contracts/dealer-source-fit.mjs';
import { clipIdleBehaviour } from '../../../../packages/presentation/contracts/clip-naming.mjs';

export const TIMELINE_FPS = CLIPMAP_FPS;
export const IDLE_SLOT = 'idle.ready/';
/** Rutor som blandas vid ett klippbyte (metadata för kompositören, se blendIn). */
export const TRANSITION_BLEND_FRAMES = 3;
const DEFAULT_SEQUENCE = Object.freeze([Object.freeze({ slot: IDLE_SLOT })]);
const EPSILON = 1e-6;
/** Klippets roll i facket (klippkartans `role`): standard är förval, variant är ett beteende/en Variation. */
export const CLIP_ROLES = Object.freeze(['standard', 'variant']);
/** Standardvarv före varje inblandad variant i holdMs-vilan (scenens idle.variants). */
export const VARIANT_LEAD_LOOPS = 1;

/** Klippets roll: 'variant' bara när filen säger det, annars 'standard'. */
export const clipRole = clip => clip?.role === 'variant' ? 'variant' : 'standard';

/**
 * Vilans roller mot produkten (Jakob 2026-11-05): standardvilan andas bara och händerna ligger stilla;
 * beteendeklipp (blick, kliar huvudet, rör händerna, reaktioner) är `role: 'variant'` med `behaviour: true`
 * och aldrig standard. Varnar, ändrar inget:
 * - `idle-standard-behaviour`: ett standardklipp i vilan bär `behaviour`.
 * - `idle-behaviour-standard`: ett standardklipp i vilan heter som ett beteende (produktens
 *   clipIdleBehaviour i clip-naming.mjs, samma regel som Admins intag). Dealerns eget id räknas inte.
 */
export function idleRoleWarnings(dealer) {
  const warnings = [];
  for (const [index, clip] of (dealer?.clips ?? []).entries()) {
    if (clip?.slot !== IDLE_SLOT || clipRole(clip) !== 'standard') continue;
    const name = String(clip.path ?? '').split('/').at(-1);
    if (clip.behaviour !== undefined && clip.behaviour !== null && clip.behaviour !== false) {
      warn(warnings, 'idle-standard-behaviour', null, IDLE_SLOT, `Standardvilan har ett beteende: ${name} (clips[${index}]) har behaviour men är standard. Standardvilan ska bara andas; gör klippet till role: variant eller ta bort behaviour.`);
      continue;
    }
    const behaviour = clipIdleBehaviour(name, { path: clip.path ?? '', ignore: typeof dealer.id === 'string' ? [dealer.id] : [] });
    if (behaviour) warn(warnings, 'idle-behaviour-standard', null, IDLE_SLOT, `Beteendeklippet är standard: ${name} (clips[${index}]) heter som ett beteende (${behaviour}) men ligger som standardvila. Gör det till role: variant med behaviour: true; standardvilan ska bara andas.`);
  }
  return warnings;
}
const isVariant = row => clipRole(row.clip) === 'variant';
/** En vilovariant som kan blandas in mellan standardvarv: börjar och slutar i VILA (live och holdMs-vilan). */
const restsInVila = clip => { const poses = clipPoses(clip); return poses?.start === 'VILA' && poses?.end === 'VILA'; };

/** Deterministiskt tal i [0, 1) ur frö och salt (heltalshash; ingen Math.random, ingen klocka). */
export function seededUnit(seed, salt = 0) {
  let h = Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((salt | 0) + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d); h ^= h >>> 15; h = Math.imul(h, 0x846ca68b); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/** Index i [0, count) ur frö och salt; -1 när count är 0. */
export const seededIndex = (seed, salt, count) => count > 0 ? Math.floor(seededUnit(seed, salt) * count) : -1;

/**
 * Vilans ordning live (scenen utan fast klocka): standardklippen i tur och ordning, och med varianter
 * i facket en variant efter var `standardLoops`:e standardvarv, i dealerfilens ordning. Som i
 * holdMs-vilan blandas bara varianter som börjar och slutar i VILA in. Varje standardklipp och varje
 * variant spelas minst en gång per rotation. Utan roller blir det alla vilans klipp i tur och ordning.
 */
export function idleRotation(clips, { standardLoops = 3 } = {}) {
  const idle = (clips ?? []).filter(clip => clip?.slot === IDLE_SLOT);
  const standard = idle.filter(clip => clipRole(clip) === 'standard');
  if (!standard.length) return idle;
  const variants = idle.filter(clip => clipRole(clip) === 'variant' && restsInVila(clip));
  if (!variants.length) return standard;
  const loops = Math.max(1, Math.floor(standardLoops)), rounds = Math.max(variants.length, Math.ceil(standard.length / loops));
  let next = 0;
  return Array.from({ length: rounds }, (_, round) => [...Array.from({ length: loops }, () => standard[next++ % standard.length]), variants[round % variants.length]]).flat();
}

/** Rutor → millisekunder på tidslinjens rutnät. */
export const frameToMs = (frame, fps = TIMELINE_FPS) => frame * 1000 / fps;
/** Millisekunder → rutan som visas då (golv, med marginal för flyttalsfel). */
export const msToFrame = (ms, fps = TIMELINE_FPS) => Math.floor(ms * fps / 1000 + EPSILON);
/** Längd i ms → hela rutor (närmaste, minst 1). */
const holdFrames = (ms, fps) => Math.max(1, Math.round(ms * fps / 1000));

const warn = (warnings, code, index, slot, message) => { warnings.push({ code, index, slot: slot ?? null, message }); };

/** Klippets längd i tidslinjens rutor. Ett klipp med annan fps räknas om till 24 fps. */
function clipFrames(clip, framesFor) {
  const frames = Number.isSafeInteger(clip.frames) && clip.frames > 0 ? clip.frames : framesFor?.(clip.path) ?? null;
  if (!Number.isSafeInteger(frames) || frames <= 0) return { frames: null };
  if (Number.isFinite(clip.fps) && clip.fps > 0 && clip.fps !== TIMELINE_FPS) {
    return { frames: Math.max(1, Math.round(frames * TIMELINE_FPS / clip.fps)), converted: true };
  }
  return { frames };
}

function slotClips(dealer, slot) {
  return (dealer.clips ?? []).map((clip, index) => ({ clip, index })).filter(row => row.clip?.slot === slot);
}

const hasValue = value => value !== undefined && value !== null;
const byRef = (rows, ref) => typeof ref === 'string' ? rows.find(row => row.clip.path === ref)
  : Number.isInteger(ref) && ref >= 0 ? rows[ref] : undefined;

/** Kandidaterna för ett steg: `clip`, annars `variant`/`behaviour` bland varianterna, annars standardklippen. */
function candidates(rows, entry) {
  if (hasValue(entry.clip)) { const row = byRef(rows, entry.clip); if (row) return [row]; }
  const variants = rows.filter(isVariant);
  if (hasValue(entry.variant)) { const row = byRef(variants, entry.variant); if (row) return [row]; if (variants.length) return variants; }
  if (entry.behaviour === true && variants.length) return variants;
  const standard = rows.filter(row => !isVariant(row));
  return standard.length ? standard : rows;
}

// Poser som nästa steg kan börja i: det angivna klippets start, annars alla kandidaters starter.
function nextStarts(dealer, entry) {
  if (!entry || slotById(entry.slot)?.fullScene) return null;
  // Samma kandidater som pick(): ett angivet klipp som saknas faller tillbaka till varianter/standard.
  const rows = slotClips(dealer, entry.slot);
  const starts = new Set(candidates(rows, entry).map(row => clipPoses(row.clip)?.start).filter(Boolean));
  return starts.size ? starts : null;
}

const poseScore = (row, prevEnd, after) => {
  const poses = clipPoses(row.clip);
  return (prevEnd && poses?.start === prevEnd ? 2 : 0) + (after && poses && after.has(poses.end) ? 1 : 0) + (row.clip.confirmed === false ? 0 : 0.5);
};
function best(rows, prevEnd, after) {
  let top = rows[0], topScore = -Infinity;
  for (const row of rows) { const score = poseScore(row, prevEnd, after); if (score > topScore) { top = row; topScore = score; } }
  return top;
}
/** En variant med fröet: bland dem som håller poskedjan bäst, aldrig samma som `avoid` när det finns fler. */
function seededVariant(rows, seed, salt, prevEnd, after, avoid) {
  const top = Math.max(...rows.map(row => poseScore(row, prevEnd, after)));
  const fitting = rows.filter(row => poseScore(row, prevEnd, after) === top);
  let index = seededIndex(seed, salt, fitting.length);
  if (fitting.length > 1 && fitting[index].clip.path === avoid) index = (index + 1) % fitting.length;
  return fitting[index];
}

/** Dealern som sökvägen hör till (dealers/<id>/…), annars null. */
const pathDealer = ref => typeof ref === 'string' ? /^dealers\/([^/]+)\//.exec(ref)?.[1] ?? null : null;
/** En sökväg under en annan dealer än `own`: löses tyst per fack. */
const foreignRef = (ref, own) => Boolean(own) && pathDealer(ref) !== null && pathDealer(ref) !== own;

function pick(rows, entry, index, prevEnd, after, warnings, avoid = null, own = null) {
  if (hasValue(entry.clip)) {
    const row = byRef(rows, entry.clip);
    if (row) return row;
    if (!foreignRef(entry.clip, own)) warn(warnings, 'clip-missing', index, entry.slot, `Steg ${index + 1}: klippet ${JSON.stringify(entry.clip)} finns inte i facket ${entry.slot}; ett annat klipp valdes.`);
  }
  const variants = rows.filter(isVariant), standard = rows.filter(row => !isVariant(row));
  if (hasValue(entry.variant)) {
    const row = byRef(variants, entry.variant);
    if (row) return row;
    if (variants.length) {
      if (!foreignRef(entry.variant, own)) warn(warnings, 'variant-missing', index, entry.slot, `Steg ${index + 1}: varianten ${JSON.stringify(entry.variant)} finns inte i facket ${entry.slot}; en annan variant valdes.`);
      return seededVariant(variants, index, 0, prevEnd, after, avoid);
    }
  }
  if (hasValue(entry.variant) || entry.behaviour === true) {
    if (variants.length) return seededVariant(variants, index, 0, prevEnd, after, avoid);
    warn(warnings, 'variant-none', index, entry.slot, `Steg ${index + 1}: facket ${entry.slot} har ingen variant; standardklippet valdes.`);
  }
  return best(standard.length ? standard : rows, prevEnd, after);
}

function sourceFitOf(clip, index, warnings) {
  if (clip.sourceFit === undefined || clip.sourceFit === null) return null;
  try { return validateDealerSourceFit(clip.sourceFit); } catch {
    warn(warnings, 'source-fit-invalid', index, clip.slot, `Steg ${index + 1}: ogiltig klippassning i ${clip.path}; klippet ritas utan.`);
    return null;
  }
}

/**
 * Bygger tidslinjen för en scen och en dealer.
 * @param {object} scene  scenfilen (README §4); `sequence`, `idle` och `export.fps` läses
 * @param {object} dealer dealerfilen (README §4)
 * @param {{framesFor?: (path: string) => number | null | undefined}} [options] rutor när klippet saknar `frames`
 */
export function buildTimeline(scene, dealer, { framesFor } = {}) {
  const fps = TIMELINE_FPS, warnings = [], items = [];
  if (!dealer || !Array.isArray(dealer.clips)) {
    warn(warnings, 'no-dealer', null, null, 'Scenen har ingen dealer med klipp.');
    return { durationMs: 0, durationFrames: 0, fps, blendFrames: TRANSITION_BLEND_FRAMES, items, warnings };
  }
  if (dealer.plane?.fps !== undefined && dealer.plane.fps !== fps) {
    warn(warnings, 'dealer-fps', null, null, `Dealerplanet har ${dealer.plane.fps} fps; tidslinjen räknar 24 fps.`);
  }
  if (scene?.export?.fps !== undefined && scene.export.fps !== fps) {
    warn(warnings, 'export-fps', null, null, `Exporten anger ${scene.export.fps} fps; tidslinjen räknar 24 fps.`);
  }
  warnings.push(...idleRoleWarnings(dealer));
  const own = typeof dealer.id === 'string' && dealer.id ? dealer.id : typeof scene?.dealer === 'string' ? scene.dealer : null;
  const sequence = Array.isArray(scene?.sequence) && scene.sequence.length ? scene.sequence : DEFAULT_SEQUENCE;
  const mixVariants = scene?.idle?.variants === true;
  let frame = 0, lastVariant = null;

  const push = (row, step, { loops = 1, totalFrames = null, hold = false } = {}) => {
    const { clip, index: clipIndex } = row, slot = slotById(clip.slot);
    const length = clipFrames(clip, framesFor);
    if (!length.frames) {
      warn(warnings, 'frames-unknown', step, clip.slot, `Steg ${step + 1}: antal rutor saknas för ${clip.path}; steget hoppas över.`);
      return false;
    }
    if (length.converted) warn(warnings, 'clip-fps', step, clip.slot, `Steg ${step + 1}: ${clip.path} har ${clip.fps} fps och räknas om till ${length.frames} rutor i 24 fps.`);
    const itemFrames = totalFrames ?? length.frames * loops;
    const poses = slot?.fullScene ? null : clipPoses(clip);
    const previous = items.at(-1);
    const chainBreak = previous && poses && previous.poses && previous.poses.end !== poses.start ? { from: previous.poses.end, to: poses.start } : null;
    if (chainBreak) {
      warn(warnings, 'pose-chain', step, clip.slot,
        `Steg ${step + 1}: poskedjan bryts, ${previous.label} slutar i ${previous.poses.end} men ${slot?.label ?? clip.slot} börjar i ${poses.start}.`);
    }
    if (poses && poses.start !== poses.end && itemFrames > length.frames) {
      warn(warnings, 'pose-loop', step, clip.slot, `Steg ${step + 1}: ${slot?.label ?? clip.slot} loopas men börjar i ${poses.start} och slutar i ${poses.end}.`);
    }
    const blend = previous && !previous.fullScene && !slot?.fullScene ? Math.min(TRANSITION_BLEND_FRAMES, itemFrames, previous.endFrame - previous.startFrame) : 0;
    items.push({
      index: items.length, step, slot: clip.slot, label: slot?.label ?? clip.slot,
      path: clip.path, sha256: clip.sha256, clipIndex,
      startMs: frameToMs(frame, fps), endMs: frameToMs(frame + itemFrames, fps),
      startFrame: frame, endFrame: frame + itemFrames,
      /** Klippets egna rutor (mediefilen). Ett loopat eller kapat steg har itemFrames ≠ frames. */
      frames: length.frames, itemFrames, loops: Math.ceil(itemFrames / length.frames), hold,
      sourceFit: sourceFitOf(clip, step, warnings), fullScene: Boolean(slot?.fullScene),
      hasAudio: clip.hasAudio ?? null, mode: clipMode(clip), poses: poses && { ...poses },
      /** Varianten (base, i, v, iv) som poskedjan ger i facket; null för fack utan varianter. */
      variant: slot?.variants?.length ? slotVariant(clip.slot, poses) : null,
      /** Klippets roll i facket (klippkartans role): standard eller variant (beteende). */
      role: clipRole(clip),
      /** Poskedjan bryts mot föregående klipp: det slutade i `from`, det här börjar i `to`. */
      chainBreak,
      confirmed: clip.confirmed ?? null,
      blendIn: blend ? { frames: blend, fromIndex: previous.index, mode: 'crossfade' } : null,
    });
    frame += itemFrames;
    if (clipRole(clip) === 'variant') lastVariant = clip.path;
    return true;
  };

  // holdMs-vilan: `total` rutor ur idle.ready/. Standardklippet (`standardRow`, annars valt efter
  // poskedjan) loopas; med scenens idle.variants blandas hela varianter in efter ett standardvarv.
  const fillHold = (step, total, standardRow = null) => {
    const idle = slotClips(dealer, IDLE_SLOT);
    const next = nextStarts(dealer, sequence[step + 1]);
    const base = standardRow ?? pick(idle, {}, step, items.at(-1)?.poses?.end ?? null, next, warnings);
    const baseFrames = clipFrames(base.clip, framesFor).frames;
    let left = total, salt = 1;
    const variants = mixVariants && baseFrames ? idle.filter(row => isVariant(row) && row !== base && clipFrames(row.clip, framesFor).frames
      && restsInVila(row.clip)) : [];
    const lead = baseFrames * VARIANT_LEAD_LOOPS;
    while (variants.length) {
      const fitting = variants.filter(row => lead + clipFrames(row.clip, framesFor).frames <= left);
      if (!fitting.length) break;
      let index = seededIndex(step, salt++, fitting.length);
      if (fitting.length > 1 && fitting[index].clip.path === lastVariant) index = (index + 1) % fitting.length;
      const row = fitting[index], rowFrames = clipFrames(row.clip, framesFor).frames;
      push(base, step, { totalFrames: lead, hold: true });
      push(row, step, { totalFrames: rowFrames, hold: true });
      left -= lead + rowFrames;
    }
    if (left > 0) push(base, step, { totalFrames: left, hold: true });
  };

  sequence.forEach((entry, step) => {
    const slotId = entry?.slot;
    if (typeof slotId !== 'string' || !slotId) { warn(warnings, 'slot-missing', step, null, `Steg ${step + 1}: fack saknas.`); return; }
    if (!isKnownSlot(slotId)) warn(warnings, 'slot-unknown', step, slotId, `Steg ${step + 1}: ${slotId} finns inte i klippkartan.`);
    const rows = slotClips(dealer, slotId);
    if (!rows.length) { warn(warnings, 'slot-empty', step, slotId, `Steg ${step + 1}: dealern saknar klipp i ${slotId}; steget hoppas över.`); return; }
    const hasHold = entry.holdMs !== undefined && entry.holdMs !== null;
    if (hasHold && !(Number.isFinite(entry.holdMs) && entry.holdMs > 0)) warn(warnings, 'hold-invalid', step, slotId, `Steg ${step + 1}: holdMs ska vara ett positivt tal.`);
    const holdMs = hasHold && Number.isFinite(entry.holdMs) && entry.holdMs > 0 ? entry.holdMs : null;
    let loops = 1;
    if (entry.loops !== undefined && entry.loops !== null) {
      if (Number.isSafeInteger(entry.loops) && entry.loops >= 1) loops = entry.loops;
      else warn(warnings, 'loops-invalid', step, slotId, `Steg ${step + 1}: loops ska vara ett heltal ≥ 1.`);
    }
    const isIdle = slotId === IDLE_SLOT;
    const following = holdMs && !isIdle ? new Set(['VILA']) : nextStarts(dealer, sequence[step + 1]);
    const row = pick(rows, entry, step, items.at(-1)?.poses?.end ?? null, following, warnings, lastVariant, own);
    if (isIdle && holdMs) {
      if (entry.loops !== undefined) warn(warnings, 'loops-ignored', step, slotId, `Steg ${step + 1}: holdMs styr vilans längd; loops används inte.`);
      const total = holdFrames(holdMs, fps);
      if (!isVariant(row)) { fillHold(step, total, row); return; }
      // En vald variant spelas en gång, och resten av holdMs fylls med standardvilan.
      const length = clipFrames(row.clip, framesFor).frames;
      if (length && length > total) warn(warnings, 'variant-cut', step, slotId, `Steg ${step + 1}: holdMs är kortare än varianten ${row.clip.path}; den kapas och slutar inte i sin pose.`);
      if (!push(row, step, { totalFrames: length ? Math.min(length, total) : null, hold: true }) || length >= total) return;
      fillHold(step, total - length);
      return;
    }
    push(row, step, { loops });
    if (holdMs) {
      const idle = slotClips(dealer, IDLE_SLOT);
      if (!idle.length) { warn(warnings, 'hold-without-idle', step, slotId, `Steg ${step + 1}: holdMs kräver ett klipp i ${IDLE_SLOT}; vilan hoppas över.`); return; }
      fillHold(step, holdFrames(holdMs, fps));
    }
  });
  return { durationMs: frameToMs(frame, fps), durationFrames: frame, fps, blendFrames: TRANSITION_BLEND_FRAMES, items, warnings };
}

/**
 * Rutan som visas vid tidslinjens ruta `frame` (heltal). Halvöppet: [0, durationFrames).
 * `frame` i svaret är rutan i klippets mediefil (loopar räknade), `mediaTimeSec` = frame / fps,
 * samma rutnät som sourceFitFrame i dealer-source-fit.mjs.
 */
export function clipAtFrame(timeline, frame) {
  const items = timeline?.items;
  if (!items?.length || !Number.isSafeInteger(frame) || frame < 0) return null;
  const total = timeline.durationFrames ?? items.at(-1).endFrame;
  if (frame >= total) return null;
  let low = 0, high = items.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (items[mid].startFrame <= frame) low = mid; else high = mid - 1;
  }
  const item = items[low];
  if (frame < item.startFrame || frame >= item.endFrame) return null;
  const itemFrame = frame - item.startFrame, media = itemFrame % item.frames;
  const fps = timeline.fps ?? TIMELINE_FPS;
  return { item, frame: media, mediaTimeSec: media / fps, timelineFrame: frame, itemFrame, loop: Math.floor(itemFrame / item.frames) };
}

/** Klippet vid tiden `ms` på scenens klocka. Utanför [0, durationMs) ger null. */
export function clipAt(timeline, ms) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  return clipAtFrame(timeline, msToFrame(ms, timeline?.fps ?? TIMELINE_FPS));
}

/**
 * Det nya klippets vikt i övertoningens ruta `itemFrame` (0-baserad) av `blendFrames`:
 * (k + 1) / (blendFrames + 1), alltså 1/4, 2/4, 3/4 för tre rutor och 1 från ruta 3. Föregående
 * klipps sista ruta får 1 − vikten. Utan blandning, eller efter den, är vikten 1.
 */
export function blendWeight(itemFrame, blendFrames) {
  if (!Number.isSafeInteger(blendFrames) || blendFrames <= 0 || !Number.isSafeInteger(itemFrame) || itemFrame < 0 || itemFrame >= blendFrames) return 1;
  return (itemFrame + 1) / (blendFrames + 1);
}

/**
 * Det som ritas vid tidslinjens ruta: som clipAtFrame, plus `blend` under det nya klippets
 * blendIn-rutor: { from, fromFrame, weight }. `from` är föregående klipp, `fromFrame` dess sista
 * ruta i mediefilen (den hålls still), `weight` det nya klippets vikt (blendWeight). Samma ruta ger
 * alltid samma svar, så fast klocka och export ritar exakt samma bild. Helscen har ingen blendIn.
 */
export function frameAt(timeline, frame) {
  const hit = clipAtFrame(timeline, frame);
  if (!hit) return null;
  const blendIn = hit.item.blendIn, from = blendIn ? timeline.items[blendIn.fromIndex] : null;
  if (!blendIn || !from || hit.itemFrame >= blendIn.frames) return { ...hit, blend: null };
  return { ...hit, blend: { from, fromFrame: (from.itemFrames - 1) % from.frames, weight: blendWeight(hit.itemFrame, blendIn.frames) } };
}

/** frameAt vid tiden `ms`. */
export function frameAtMs(timeline, ms) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  return frameAt(timeline, msToFrame(ms, timeline?.fps ?? TIMELINE_FPS));
}
