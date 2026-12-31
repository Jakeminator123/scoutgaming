// Maskens kurva åt båda hållen. Friläggningen och handens flytt delar den. Ingen dörr.

/** Kurvan som medMask i visning/scen3d/filmyta.ts läser masken genom: smoothstep(0.02, 0.98). Ändras den ändras den här. */
const [KURVA_FRAN, KURVA_TILL] = [0.02, 0.98];

/** Täckningen, 0 till 1, som ytan läser ur maskens värde, 0 till 255. */
export function tackningUr(mask: number): number {
  const t = Math.min(1, Math.max(0, (mask / 255 - KURVA_FRAN) / (KURVA_TILL - KURVA_FRAN)));
  return t * t * (3 - 2 * t);
}

/** Maskens värde, 0 till 255, för en täckning från 0 till 1. */
export function maskUr(tackning: number): number {
  if (tackning <= 0) return 0;
  if (tackning >= 1) return 255;
  const baklanges = 0.5 - Math.sin(Math.asin(1 - 2 * tackning) / 3);
  return Math.round((KURVA_FRAN + (KURVA_TILL - KURVA_FRAN) * baklanges) * 255);
}

/** Den ljusaste färg, 0 till 255, som ryms i täckningen när ytan har läst maskens värde. */
export const ljusastFarg = (mask: number): number => Math.floor(tackningUr(mask) * 255 + 1e-6);

/** Maskens värde för varje täckning, 0 till 255, och den ljusaste färg som ryms i täckningen när ytan har läst masken. */
export function maskkurvan(): { readonly mask: Uint8Array; readonly tak: Uint8Array } {
  const mask = Uint8Array.from({ length: 256 }, (_, i) => maskUr(i / 255));
  return { mask, tak: mask.map(ljusastFarg) };
}
