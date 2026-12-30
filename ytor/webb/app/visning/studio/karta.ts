/** Stadierna i rundans ordning. */
export const STADIER = ['VILA', 'REDO', 'GIV', 'SPELARENS TUR', 'DEALERNS TUR', 'AVSLUT'] as const;
export type Stadium = (typeof STADIER)[number];

/** Där handen är när klippet börjar eller slutar: vila, vid skon, handbytet och insamlingen. */
export type Stalle = 'A1' | 'A2.3' | 'A2M' | 'S1';

/** En sak som dealern gör. Med finns: false är det ett hål i kartan. varianter räknas utöver förvalet. */
export type Klippkort = {
  stadium: Stadium;
  namn: string;
  fran: Stalle;
  till: Stalle;
  plats: number | 'dealer' | null;
  kort: number | null;
  finns: boolean;
  varianter: number;
};

/** Hur många klippkort som finns, per stadium. Ett stadium utan klippkort är inte med. */
export function summera(kort: readonly Klippkort[]): { stadium: Stadium; finns: number; av: number }[] {
  return STADIER.map((stadium) => {
    const alla = kort.filter((ett) => ett.stadium === stadium);
    return { stadium, finns: alla.filter((ett) => ett.finns).length, av: alla.length };
  }).filter(({ av }) => av > 0);
}

/** Givens rutnät: en rad per plats och dealern sist, och en ruta per kort. Ett hål är också en ruta. */
export function rutnat<T extends Klippkort>(kort: readonly T[]): { plats: number | 'dealer'; rutor: T[] }[] {
  const givar = kort.filter((ett) => ett.stadium === 'GIV');
  return ([1, 2, 3, 4, 5, 6, 7, 'dealer'] as const).map((plats) => ({
    plats,
    rutor: givar.filter((ett) => ett.plats === plats).toSorted((a, b) => (a.kort ?? 0) - (b.kort ?? 0)),
  }));
}

function mal({ plats, kort }: Klippkort): string | null {
  if (plats === 'dealer') return `DC${kort ?? 1}`;
  if (plats === null) return null;
  // Handen skrivs alltid ut, också den första. Exemplet har inga delade par.
  return kort === null ? `P${plats}` : `P${plats}H1C${kort}`;
}

/** Den läsbara raden: stadium, varifrån, mål och vart. Byggs alltid ur fälten. */
export function klipprad(kort: Klippkort): string {
  return `${kort.stadium} ${[kort.fran, mal(kort), kort.till].filter(Boolean).join('-')}`;
}
