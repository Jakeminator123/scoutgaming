// Klippassning as a status with plain words: what the clip's saved fit says, how far the clip is moved to sit
// in the dealer's frame (the frame the deal clips, landings and cards live in) and what to do. Missing or
// deviating fits are warnings, never blocks: a clip without a usable fit plays in its own frame. Browser-safe;
// used by the clip map, the upload assistant and reports.
import { sourceFitFitsTiming } from './dealer-source-fit.mjs';
import { isSceneTransitionEvent } from './scene-transitions.mjs';

/** A fit this far from the dealer's frame is reported as a deviation: 2.5 % in scale or 20 plane pixels. The scale
 * equals the measurement's dead zone (FIT_DEAD_ZONE in clip-fit-measure): below it is noise and never warns. */
export const CLIP_FIT_DEVIATION = Object.freeze({ scale: 0.025, shiftPx: 20 });
export const CLIP_FIT_STATES = Object.freeze(['not-applicable', 'missing', 'stale', 'deviating', 'ok']);

/** Only blackjack rest, action and silent gesture clips are measured; whole-scene, roulette, speech and audio are not. */
export function clipFitEligible(metadata) {
  if (!metadata || typeof metadata !== 'object' || metadata.archived) return false;
  if (metadata.game === 'roulette' || metadata.mediaType !== undefined || typeof metadata.eventId !== 'string' || metadata.eventId.startsWith('roulette.')) return false;
  if (isSceneTransitionEvent(metadata.eventId)) return false;
  return ['idle', 'action'].includes(metadata.kind) || (metadata.kind === 'speech' && metadata.silentGesture === true);
}

/** How far the clip's pixels are moved into the frame: per presented segment the scale change and the displacement at the plane centre. */
export function clipFitDeviation(fit) {
  const cx = fit.plane.width / 2, cy = fit.plane.height / 2;
  const segments = fit.fits.map(([s, tx, ty], index) => {
    const dx = (s - 1) * cx + tx, dy = (s - 1) * cy + ty;
    return { from: index === 0 ? 0 : fit.cuts[index - 1], to: index < fit.cuts.length ? fit.cuts[index] - 1 : null, s, tx, ty, shiftPx: Math.round(Math.hypot(dx, dy)), dx: Math.round(dx), dy: Math.round(dy), presented: index > 0 || fit.lead === 0 || fit.cuts.length === 0 };
  });
  const presented = segments.filter(row => row.presented);
  return { scale: Math.max(...presented.map(row => Math.abs(row.s - 1))), shiftPx: Math.max(...presented.map(row => row.shiftPx)), segments };
}

const percent = value => `${value >= 0 ? '+' : '−'}${Math.round(Math.abs(value) * 1000) / 10} %`;
const direction = (dx, dy) => {
  const parts = [];
  if (Math.abs(dy) >= 2) parts.push(dy < 0 ? 'uppåt' : 'nedåt');
  if (Math.abs(dx) >= 2) parts.push(dx < 0 ? 'åt vänster' : 'åt höger');
  return parts.join(' och ') || 'på plats';
};

/**
 * One reading of a clip's fit. `video` is a registry entry ({classification, mediaTiming}). States: not-applicable,
 * missing, stale (measured on another frame grid than the clip's server timing, so the game ignores it),
 * deviating (the clip is visibly moved or scaled into the dealer's frame) and ok. The base loop defines the
 * frame's origin for every other clip; its own fit is the frame, so `isBase` reads as ok.
 */
export function describeClipFit(video, { isBase = false } = {}) {
  const metadata = video?.classification;
  if (!clipFitEligible(metadata)) return { state: 'not-applicable', verified: false, summary: 'Ingen passning: klippet ritas som det är.' };
  const fit = metadata.sourceFit, timing = video.mediaTiming?.video;
  if (!fit) return { state: 'missing', verified: false, summary: 'Passning saknas',
    warning: 'Passningen är inte mätt: klippet ritas i sin egen ram utan korrigering mot dealerns basloop.',
    advice: 'Mät passningen. Den mäts automatiskt efter uppladdning; Mät om gör det igen.' };
  const verified = Boolean(timing && Number.isFinite(timing.fps) && Number.isSafeInteger(timing.frameCount));
  if (verified && !sourceFitFitsTiming(fit, timing)) return { state: 'stale', verified, summary: 'Passningen stämmer inte med klippets rutor',
    warning: `Passningen är mätt på ett annat rutnät (${fit.plane.fps} fps, ${fit.cuts.length} klippningar, ${fit.lead} startrutor) än klippets servermätta ${timing.fps} fps och ${timing.frameCount} rutor. Spelet ritar klippet utan passning tills den mäts om.`,
    advice: 'Mät om passningen.' };
  const detail = `${fit.cuts.length ? `${fit.cuts.length} ${fit.cuts.length === 1 ? 'klippning' : 'klippningar'}` : 'inga klippningar'}${fit.lead ? `, ${fit.lead} ${fit.lead === 1 ? 'startruta hoppas' : 'startrutor hoppas'} över` : ''}`;
  const deviation = clipFitDeviation(fit);
  if (isBase) return { state: 'ok', verified, deviation, summary: `Basloop · ramen för dealerns passningar · ${detail}${verified ? '' : ' · speltid ej mätt'}` };
  const worst = deviation.segments.filter(row => row.presented).reduce((best, row) => !best || row.shiftPx > best.shiftPx || row.shiftPx === best.shiftPx && Math.abs(row.s - 1) > Math.abs(best.s - 1) ? row : best, null);
  if (deviation.scale > CLIP_FIT_DEVIATION.scale || deviation.shiftPx > CLIP_FIT_DEVIATION.shiftPx) return { state: 'deviating', verified, deviation,
    summary: `Avviker från dealerns ram: skala ${percent(worst.s - 1)}, ${worst.shiftPx} px ${direction(worst.dx, worst.dy)}`,
    warning: `Klippets kameraram avviker från dealerns ram${worst.from ? ` från ruta ${worst.from}` : ''}: skala ${percent(worst.s - 1)} och ${worst.shiftPx} px förskjutning ${direction(worst.dx, worst.dy)} (${detail}). Passningen korrigerar dealerns pixlar i spelet; landningar och kort flyttas inte.`,
    advice: 'Kontrollera skarven i Provspel. Är avvikelsen oväntad: filma eller generera om klippet i dealerns ram, annars behövs ingen åtgärd.' };
  return { state: 'ok', verified, deviation, summary: `Passning uppmätt · ${detail}${verified ? '' : ' · speltid ej mätt'}` };
}

/** The dealer's eligible clips whose fit is missing or stale, in registry order. */
export function clipsNeedingFit(videos, dealerId) {
  return (videos ?? []).filter(video => video?.classification?.dealerId === dealerId && !video.classification.archived && !video.deletion && !video.retainedBank && !video.familyId
    && ['missing', 'stale'].includes(describeClipFit(video).state));
}
