// När en punkt i en rgb24-ruta räknas som grön. Delas av frilagg.ts och matning.ts, och är ingen dörr.

/** `i` är platsen för punktens röda tal. */
export function arGron(ruta: Uint8Array, i: number): boolean {
  const gront = ruta[i + 1] ?? 0;
  const annat = Math.max(ruta[i] ?? 0, ruta[i + 2] ?? 0);
  return gront > 50 && gront - annat > 30 && gront > 1.3 * annat;
}
