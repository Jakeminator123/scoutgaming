// Panorering i förhandsvisningen (README §6 och §7): bakgrundsfilens `pan` har exakt spelets form
// (experience.pan, packages/presentation/contracts/background-pan.mjs) och ritas med spelets geometri,
// så att bilden flyttas och förstoras som i spelet. Som i spelet följer bordsplanet (bord, stol, kortplatser och dealer)
// med panoreringens djup av bakgrundens förflyttning (geometry.js sceneShift; utan djup lika långt, scenstandardens
// nya panoreringar 0,6): 2,5D-parallax mot bakgrunden, där boden är målad i bakgrundsbilden (scene-standard.mjs).
// Export och fast tid ritar alltid mitten (lookX = 0), så samma scen ger samma bildrutor.
import { backgroundRect, backgroundTravel, sceneShift } from '../../../packages/presentation/compositor/geometry.js';
import { sceneDims } from './geometry.mjs';

const cover = layout => ({ layout, backgroundFit: 'cover' });

/** Bakgrundsfilens panorering när den gäller: fotobakgrund och påslagen. */
export function activePan(background) {
  return background?.renderer === 'image' && background.pan?.enabled ? background.pan : null;
}

/** Scenpixlar som bilden flyttas vid fullt utslag (|look| = 1). */
export function panTravel(frame, layout, pan) {
  const dims = sceneDims(layout);
  return backgroundTravel(backgroundRect(cover(layout), frame, dims, null), dims, layout, pan);
}

/** Scenpixlar [x, y] som bordsplanet står förskjutet vid blicken: spelets sceneShift, alltså bakgrundens förflyttning gånger djupet. */
export function scenePanShift(frame, layout, pan, look = { lookX: 0, lookY: 0 }) {
  if (!pan?.enabled) return [0, 0];
  return sceneShift(cover(layout), frame, sceneDims(layout), { pan, lookX: look.lookX, lookY: look.lookY });
}

/** Transformen i bakgrundsramens egna pixlar (bakgrundens viewBox) som ritar bilden där spelet ritar den. Null utan panorering. */
export function panTransform(frame, layout, pan, look = { lookX: 0, lookY: 0 }) {
  if (!pan?.enabled) return null;
  const dims = sceneDims(layout);
  const base = backgroundRect(cover(layout), frame, dims, null);
  const moved = backgroundRect(cover(layout), frame, dims, { pan, lookX: look.lookX, lookY: look.lookY });
  const x = (moved[0] - base[0]) * frame.width / base[2], y = (moved[1] - base[1]) * frame.height / base[3], scale = moved[2] / base[2];
  return { x, y, scale, transform: `translate(${x} ${y}) scale(${scale})` };
}
