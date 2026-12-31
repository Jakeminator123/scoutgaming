// Dörren till figurmodellen: ladda en docka och ställ den i en pose. Den når aldrig spelarens sidor eller bordets klient,
// som bara spelar upp det som redan är bakat.
export { avlasare } from '../avlas.ts';
export { forScen } from '../glb.ts';
export { dealerlage, fotstod, lyftkurva } from './armbagslyft.ts';
export { loadFigure, poseOfFrame } from './figure-model.ts';
export { planeraSarg } from './sarg.ts';

export type { Figure, FigurePose } from './figure-model.ts';
export type { Riggroll } from './individuell.ts';
export type { Spar } from './spar.ts';
