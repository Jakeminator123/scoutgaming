export type Chroma = { threshold: number; softness: number; propCut?: { x: number; y: number } };
export function keyAlpha(r: number, g: number, b: number, chroma: Chroma): number;
export function keyPixels<T extends Uint8ClampedArray | Uint8Array>(data: T, width: number, height: number, chroma: Chroma, place?: { origin?: { x: number; y: number }; scale?: number; plane?: { width: number; height: number } }): T;
