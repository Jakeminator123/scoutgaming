import { studio } from '../../../texter/visning/studio.ts';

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
export function rutnat(kort: readonly Klippkort[]): { plats: number | 'dealer'; rutor: Klippkort[] }[] {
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

// Exemplet. Vilka klipp som ska finnas är inte bestämt, så inget av det här är en beställning.
const PLATSER = [1, 2, 3, 4, 5, 6, 7];
const GIVNA = [1, 2, 3, 4, 5];
const { namn } = studio.karta;

const giv = (plats: number | 'dealer', kort: number, finns: boolean, varianter: number): Klippkort => ({
  stadium: 'GIV',
  namn: plats === 'dealer' ? namn.givDealer(kort) : namn.giv(kort, plats),
  fran: 'A2M',
  till: 'A2M',
  plats,
  kort,
  finns,
  varianter,
});
const ovrigt = (
  stadium: Stadium,
  kortnamn: string,
  fran: Stalle,
  till: Stalle,
  { plats = null, kort = null, finns = true, varianter = 0 }: Partial<Klippkort> = {},
): Klippkort => ({ stadium, namn: kortnamn, fran, till, plats, kort, finns, varianter });

export const exempelkort: readonly Klippkort[] = [
  ovrigt('VILA', namn.vantar, 'A1', 'A1', { varianter: 3 }),
  ovrigt('VILA', namn.serSigOm, 'A1', 'A1', { varianter: 2 }),
  ovrigt('VILA', namn.nickar, 'A1', 'A1', { finns: false }),
  ovrigt('REDO', namn.tillSkon, 'A1', 'A2.3'),
  ovrigt('REDO', namn.franSkon, 'A2.3', 'A1'),
  ...PLATSER.flatMap((plats) =>
    GIVNA.map((kort) => giv(plats, kort, kort < 5 && !(plats === 6 && kort === 4), kort === 1 && plats % 3 === 1 ? 2 : 0)),
  ),
  ...GIVNA.map((kort) => giv('dealer', kort, kort < 4, 0)),
  ...PLATSER.map((plats) => ovrigt('SPELARENS TUR', namn.pekar(plats), 'A1', 'A1', { plats, finns: plats !== 7 })),
  ovrigt('DEALERNS TUR', namn.vander, 'A1', 'A1', { plats: 'dealer', kort: 2, varianter: 1 }),
  ...PLATSER.map((plats) => ovrigt('AVSLUT', namn.betalar(plats), 'A1', 'A1', { plats, finns: plats < 6 })),
  ovrigt('AVSLUT', namn.samlarIn, 'S1', 'A1'),
];
