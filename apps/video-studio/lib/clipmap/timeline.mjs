// Scenens sekvens → tidslinje i hela bildrutor (README §4, scenes/<id>.json). Webbläsarsäker och ren:
// ingen DOM, ingen klocka, inga fs-anrop. Scenen, exporten och förhandsvisningen läser samma tidslinje.
//
//   buildTimeline(scene, dealer) → { durationMs, fps, items, warnings, … }
//   clipAt(timeline, ms)         → { item, frame, mediaTimeSec, … } | null
//
// Regler:
// - scene.sequence har steg { slot, clip?, holdMs?, loops? }. `clip` är ett index bland dealerns klipp
//   i facket eller klippets `path`. Utan `clip` väljs det första klipp vars poskedja passar grannarna.
// - Ett fack utan klipp ger en varning och hoppas över.
// - Allt räknas i hela bildrutor med 24 fps. Millisekunder är rutor · 1000 / 24 (inga avrundade ms).
// - holdMs fylls med idle.ready/: på ett vilofack loopar vilan exakt så länge (sista varvet kapas),
//   på ett annat fack spelas klippet först och sedan vilan i holdMs.
// - Varning när poskedjan bryts (VILA/REDO). Helscen (transition.scene/*) har ingen poskedja och får
//   fullScene: true; den ritas opak över allt (README §5).
// - Övergångsblandningen (TRANSITION_BLEND_FRAMES rutor) är bara metadata (`blendIn`): den flyttar
//   inga rutor och ändrar ingen längd. Helscen klipps hårt, utan blandning. frameAt() säger vad som
//   ritas: under blendIn tonas det nya klippet in över föregående klipps sista ruta (blendWeight).
import { CLIPMAP_FPS, slotById, isKnownSlot, clipPoses, clipMode, slotVariant } from './slots.mjs';
import { validateDealerSourceFit } from '../../../../packages/presentation/contracts/dealer-source-fit.mjs';

export const TIMELINE_FPS = CLIPMAP_FPS;
export const IDLE_SLOT = 'idle.ready/';
/** Rutor som blandas vid ett klippbyte (metadata för kompositören, se blendIn). */
export const TRANSITION_BLEND_FRAMES = 3;
const DEFAULT_SEQUENCE = Object.freeze([Object.freeze({ slot: IDLE_SLOT })]);
const EPSILON = 1e-6;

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

// Poser som nästa steg kan börja i: det angivna klippets start, annars alla kandidaters starter.
function nextStarts(dealer, entry) {
  if (!entry || slotById(entry.slot)?.fullScene) return null;
  const rows = slotClips(dealer, entry.slot);
  const chosen = typeof entry.clip === 'string' ? rows.filter(row => row.clip.path === entry.clip)
    : Number.isInteger(entry.clip) ? rows.slice(entry.clip, entry.clip + 1) : rows;
  const starts = new Set(chosen.map(row => clipPoses(row.clip)?.start).filter(Boolean));
  return starts.size ? starts : null;
}

function pick(rows, entry, index, prevEnd, after, warnings) {
  if (entry.clip !== undefined && entry.clip !== null) {
    const row = typeof entry.clip === 'string' ? rows.find(candidate => candidate.clip.path === entry.clip)
      : Number.isInteger(entry.clip) ? rows[entry.clip] : undefined;
    if (row) return row;
    warn(warnings, 'clip-missing', index, entry.slot, `Steg ${index + 1}: klippet ${JSON.stringify(entry.clip)} finns inte i facket ${entry.slot}; ett annat klipp valdes.`);
  }
  let best = rows[0], bestScore = -Infinity;
  for (const row of rows) {
    const poses = clipPoses(row.clip);
    const score = (prevEnd && poses?.start === prevEnd ? 2 : 0) + (after && poses && after.has(poses.end) ? 1 : 0)
      + (row.clip.confirmed === false ? 0 : 0.5);
    if (score > bestScore) { best = row; bestScore = score; }
  }
  return best;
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
 * @param {object} scene  scenfilen (README §4); bara `sequence` läses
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
  const sequence = Array.isArray(scene?.sequence) && scene.sequence.length ? scene.sequence : DEFAULT_SEQUENCE;
  let frame = 0;

  const push = (row, step, { loops = 1, totalFrames = null, hold = false } = {}) => {
    const { clip, index: clipIndex } = row, slot = slotById(clip.slot);
    const length = clipFrames(clip, framesFor);
    if (!length.frames) {
      warn(warnings, 'frames-unknown', step, clip.slot, `Steg ${step + 1}: antal rutor saknas för ${clip.path}; steget hoppas över.`);
      return;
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
      /** Poskedjan bryts mot föregående klipp: det slutade i `from`, det här börjar i `to`. */
      chainBreak,
      confirmed: clip.confirmed ?? null,
      blendIn: blend ? { frames: blend, fromIndex: previous.index, mode: 'crossfade' } : null,
    });
    frame += itemFrames;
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
    const row = pick(rows, entry, step, items.at(-1)?.poses?.end ?? null, following, warnings);
    if (isIdle && holdMs) {
      if (entry.loops !== undefined) warn(warnings, 'loops-ignored', step, slotId, `Steg ${step + 1}: holdMs styr vilans längd; loops används inte.`);
      push(row, step, { totalFrames: holdFrames(holdMs, fps), hold: true });
      return;
    }
    push(row, step, { loops });
    if (holdMs) {
      const idle = slotClips(dealer, IDLE_SLOT);
      if (!idle.length) { warn(warnings, 'hold-without-idle', step, slotId, `Steg ${step + 1}: holdMs kräver ett klipp i ${IDLE_SLOT}; vilan hoppas över.`); return; }
      push(pick(idle, {}, step, items.at(-1)?.poses?.end ?? null, nextStarts(dealer, sequence[step + 1]), warnings), step,
        { totalFrames: holdFrames(holdMs, fps), hold: true });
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
