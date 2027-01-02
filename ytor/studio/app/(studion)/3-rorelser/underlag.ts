// Kartan ur standard-1, och dealerns egna klipp och val över den. Bara servern: listan bär varje films avtryck, segment, kategori och
// mapp, och inget av det skickas vidare. Bara page.tsx i steg 3 och 4 läser filen, och prov/underlag.test.ts fäller den som gör det
// från webbläsaren.
import type { Tx } from '@scout/grund-databas';
import { type Kartfilm, lasDealernsFilmklipp, lasFilmdealers } from '@scout/innehall-filmklipp/lagring';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { KRAVDA, listansRad, STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Kartklipp, Klippkort, Klippuppgift, Schemarad } from '@scout/innehall-rorelsescheman/format';
import { vagen } from '@scout/innehall-rorelsescheman/kontroll';
import { lasDealernsRorelser } from '@scout/innehall-rorelsescheman/lagring';
import { lasDockansLista } from '@scout/innehall-scener/lagring';
import type { Dealerkarta, Kartdealer, Klipprad } from '../../../klippvalsrutter.ts';
import { graStudio } from '../../../texter/gra-studio.ts';
import { arHandling, byggKarta, type Kartrad, type Ruta } from './karta.ts';
import { filnamn } from './leden.ts';

/** En film som ingen har tolkat än, så den hör inte till någon ruta. */
export type UtanRuta = { readonly fran: string; readonly till: string; readonly ms: number };
export type Kartunderlag = { readonly rutor: readonly Ruta[]; readonly utanRuta: readonly UtanRuta[] };

const { bilderPerSekund, poser, rader } = LISTA;

// Listan ligger i koden, så kartan räknas en gång.
const UNDERLAGET: Kartunderlag = {
  rutor: byggKarta(STANDARD_1, { bilderPerSekund, metod: 'rorelse' }),
  utanRuta: rader.filter(({ handling }) => handling === undefined).map(({ fran, till, rutor }) =>
    ({ fran: poser[fran]!.ankare, till: poser[till]!.ankare, ms: Math.round(rutor * 1000 / bilderPerSekund) })),
};

export const kartunderlag = (): Kartunderlag => UNDERLAGET;

// Dealerns klipp och val -----------------------------------------------------------------------------------------------------

/** Den bakade filen för listans förval på varje väg. */
const FILERNA: ReadonlyMap<string, string> = new Map(UNDERLAGET.rutor.flatMap((ruta) => ruta.vagar.map((vag) => [vag.id, filnamn({ ruta, vag })])));

/** Det som kartan räknar med men som aldrig skickas vidare. `listrad` är null för ett klipp som inte står i listan. */
type Kalla = Pick<Klippuppgift, 'fran' | 'till' | 'rutor' | 'bilderPerSekund'> & Pick<Schemarad, 'hurOfta' | 'slutord'> & { readonly listrad: Schemarad | null };
/** `kallor` har en post per rad, i samma ordning. Bara `dealer` och `rader` får gå till webbläsaren. */
export type Serverkarta = Dealerkarta & { readonly kallor: readonly Kalla[] };

/** Dockans dealer först, utan henne när ingen lista är inlagd. Sedan filmdealrarna efter namn. */
export async function lasKartdealrar(tx: Tx): Promise<readonly Kartdealer[]> {
  const dockans = await lasDockansLista(tx);
  const filmdealrar = await lasFilmdealers(tx);
  return [
    ...(dockans ? [{ id: dockans.dealerId, namn: graStudio.dealrar.docka, slag: 'docka' as const }] : []),
    ...filmdealrar.map(({ id, namn }) => ({ id, namn, slag: 'film' as const })),
  ];
}

/** Det som gäller för dealern just nu, räknat som *Lägg ut* låser det. */
export async function lasDealerkarta(tx: Tx, dealer: Kartdealer): Promise<Serverkarta> {
  if (dealer.slag === 'film') return somKarta(dealer, await lasDealernsFilmklipp(tx, dealer.id));
  const dockans = await lasDockansLista(tx);
  return somKarta(dealer, dockans?.dealerId === dealer.id ? await lasDealernsRorelser(tx, dockans) : []);
}

const medAnkare = ({ fran, till }: Klippkort, uppgift: Pick<Klippuppgift, 'fran' | 'till'>): Pick<Schemarad, 'fran' | 'till'> =>
  ({ fran: { namn: fran, version: uppgift.fran.version }, till: { namn: till, version: uppgift.till.version } });
const kortnyckel = (kort: Klippkort): string => vagen({ ...kort, fran: { namn: kort.fran, version: '' }, till: { namn: kort.till, version: '' } });

/**
 * Raderna ur det som lagringen svarade. Ett klipp utan plats, och ett med en handling som spelet inte har, är inte med: det har
 * ingen ruta att stå i, och sidan ska gå att öppna ändå. Klippen på ett kort numreras i lagringens ordning, som inte följer valen.
 */
export function somKarta(dealer: Kartdealer, klippen: readonly Kartklipp[]): Serverkarta {
  const antal = new Map<string, number>();
  const par = klippen.flatMap(({ klipp, uppgift, kort, granskning, val, listans, rad }): { rad: Klipprad; kalla: Kalla }[] => {
    if (!kort || !arHandling(kort.handling)) return [];
    const nyckel = kortnyckel(kort);
    const nr = (antal.get(nyckel) ?? 0) + 1;
    antal.set(nyckel, nr);
    // En egen rörelse kan vara en kopia av listans, så bara det som står i listan söks där.
    const listrad = dealer.slag === 'docka' && listans !== null ? listansRad(uppgift) : null;
    const { fran, till, rutor, bilderPerSekund: takt } = uppgift;
    const variant = val === 'variant' ? rad : null;
    return [{
      rad: {
        klipp, kort, namn: `Klipp ${nr}`, granskning, val, listans,
        // Säger raden förval eller variant fast klippet inte spelas, har ägaren inte valt bort det.
        valt: listans !== null || val !== 'bortvald' || rad?.val === 'bortvald',
        revision: rad?.revision ?? null,
        // Filen hör till klippets egen väg i listan, också när klippet är flyttat.
        fil: listrad?.val === 'forval' ? FILERNA.get(vagen(listrad)) ?? null : null,
        film: null,
      },
      kalla: { fran, till, rutor, bilderPerSekund: takt, listrad, hurOfta: variant?.hurOfta ?? null, slutord: variant?.slutord ?? null },
    }];
  });
  return { dealer, rader: par.map(({ rad }) => rad), kallor: par.map(({ kalla }) => kalla) };
}

/**
 * Kartan för en dealer. Null ger standardlistan, utan något att välja. För dockan står hela listan kvar, och klippen som är inlagda
 * bär sin rad. En filmdealer har bara sina egna klipp.
 */
export function kartanFor(karta: Serverkarta | null): Kartunderlag {
  if (!karta) return UNDERLAGET;
  const { dealer, rader: inlagda, kallor } = karta;
  const perListrad = new Map<Schemarad, Kartrad>();
  const egna: Kartrad[] = [];
  for (const [nr, rad] of inlagda.entries()) {
    const { listrad, fran, till, rutor, bilderPerSekund: takt, hurOfta, slutord } = kallor[nr]!;
    const { handling, mal } = rad.kort;
    const mitt: Kartrad = {
      niva: 1, kedja: [], beskrivning: null, stamning: null, styrs: false, ...listrad,
      handling, mal, ...medAnkare(rad.kort, { fran, till }), rutor, kravs: KRAVDA.has(handling), val: rad.val, hurOfta, slutord, rad, bilderPerSekund: takt,
    };
    if (listrad && !perListrad.has(listrad)) perListrad.set(listrad, mitt);
    else egna.push(mitt);
  }
  if (dealer.slag === 'film') return { rutor: byggKarta(egna, { bilderPerSekund, metod: 'film' }), utanRuta: [] };
  // Har dealern ett eget förval på ett kort som listan inte är inlagd för, är det hennes som spelas.
  const egnaForval = new Set([...perListrad.values(), ...egna].filter(({ val }) => val === 'forval').map(vagen));
  const listan = STANDARD_1.map((rad): Kartrad =>
    perListrad.get(rad) ?? (rad.val === 'forval' && egnaForval.has(vagen(rad)) ? { ...rad, val: 'bortvald' } : rad));
  return { rutor: byggKarta([...listan, ...egna], { bilderPerSekund, metod: 'rorelse' }), utanRuta: UNDERLAGET.utanRuta };
}

/**
 * En filmdealers karta med filmernas vägar i lagret. **Bara page.tsx i steg 3 ropar på den**, med svaret från `lasDealernsKartfilmer`:
 * där är också ogranskade och underkända klipp med, och steg 4 skickar raderna ur samma `lasDealerkarta` till webbläsaren.
 */
export function medFilmerna(karta: Serverkarta, filmerna: readonly Kartfilm[]): Serverkarta {
  const perKlipp = new Map(filmerna.map(({ id, dealer: _dealer, version: _version, ...film }) => [id, film]));
  return { ...karta, rader: karta.rader.map((rad) => ({ ...rad, film: rad.klipp.slag === 'film' ? perKlipp.get(rad.klipp.id) ?? null : null })) };
}
