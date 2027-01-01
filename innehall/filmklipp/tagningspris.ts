// Priset på en tagning och summan av flera. Bara hela tal, i valutans minsta enhet. Det som inte går att räkna är null, aldrig 0.

/** Ett läst listpris. `krediterPerTioSekunder` är tio sekunder, så att priset per sekund får ha en decimal. `last` är dagen det lästes. */
export type Sekundpris = { readonly krediterPerTioSekunder: number; readonly centPerKredit: number; readonly valuta: string; readonly last: string };
/** `minsta` är i valutans minsta enhet, som cent. */
export type Belopp = { readonly minsta: number; readonly valuta: string };

const helt = (v: number): boolean => Number.isSafeInteger(v) && v >= 0;

/** Priset för en tagning. Krediterna avrundas uppåt för varje tagning, för varje film betalas för sig. */
export function prisFor(sekunder: number, pris: Sekundpris | null): (Belopp & { readonly krediter: number }) | null {
  if (pris === null || ![sekunder, pris.krediterPerTioSekunder, pris.centPerKredit].every(helt)) return null;
  const tiondelar = sekunder * pris.krediterPerTioSekunder;
  const krediter = Math.ceil(tiondelar / 10);
  const minsta = krediter * pris.centPerKredit;
  return [tiondelar, minsta].every(helt) ? { krediter, minsta, valuta: pris.valuta } : null;
}

/** Summan av raderna. Null för en tom lista, när en rad saknar pris och när raderna har olika valuta. */
export function summera(priser: readonly (Belopp | null)[]): Belopp | null {
  const valuta = priser[0]?.valuta;
  let minsta = 0;
  for (const pris of priser) {
    if (pris === null || pris.valuta !== valuta || !helt(pris.minsta)) return null;
    minsta += pris.minsta;
  }
  return valuta !== undefined && helt(minsta) ? { minsta, valuta } : null;
}
