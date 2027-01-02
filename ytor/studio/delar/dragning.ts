// Att dra en rad i sidled med musen. Ett finger och en styrplatta rullar raden av sig själva. Ren kod.

/** Så många punkter flyttar sig musen innan det är ett drag och inte ett tryck. */
export const DRAGET = 6;

/**
 * Där raden stannar när man släpper: nästa stopp åt hållet man drog, eller det närmaste när man nästan inte drog. `stopp` är radens lägen
 * i ordning, `nu` är var den är, och `flyttat` är hur långt den har gått sedan man tog tag i den.
 */
export function stoppet(stopp: readonly number[], nu: number, flyttat: number): number {
  const narmast = stopp.reduce((basta, ett) => (Math.abs(ett - nu) < Math.abs(basta - nu) ? ett : basta), stopp[0] ?? 0);
  if (Math.abs(flyttat) < DRAGET) return narmast;
  return (flyttat > 0 ? stopp.find((ett) => ett >= nu) : stopp.findLast((ett) => ett <= nu)) ?? narmast;
}
