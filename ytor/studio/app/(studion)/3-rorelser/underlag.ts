// Kartan ur standard-1, och dealerns egna klipp och val över den. Bara servern: listan bär varje films avtryck, segment, kategori och
// mapp, och inget av det skickas vidare. Bara page.tsx i steg 3 och 4 läser filen, och prov/underlag.test.ts fäller den som gör det
// från webbläsaren.
import type { Tx } from '@scout/grund-databas';
import { type Kartfilm, lasDealernsFilmklipp, lasFilmdealers } from '@scout/innehall-filmklipp/lagring';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { FORSTA_RADERNA, KRAVDA, listansRad, STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Kartklipp, Klippkort, Klippuppgift, Kortrad, Schemarad, Valfalt, Valrad } from '@scout/innehall-rorelsescheman/format';
import { arUppgift, passar, uppgiftnyckel, vagen } from '@scout/innehall-rorelsescheman/kontroll';
import { kortkravet, lasDealernsRorelser, lasKlippval } from '@scout/innehall-rorelsescheman/lagring';
import { lasDockansLista } from '@scout/innehall-scener/lagring';
import { klippnyckeln } from '../../../delar/klippforsok.ts';
import type { Dealerkarta, Kartdealer, Klipprad } from '../../../klippvalsrutter.ts';
import { graStudio } from '../../../texter/gra-studio.ts';
import type { Klippflytt } from './flytt.ts';
import { haletsKort } from './halets-kort.ts';
import { arHandling, byggKarta, type Kartrad, kortnyckel, type Ruta } from './karta.ts';
import { filnamn } from './leden.ts';

/** En film som ingen har tolkat än, så den hör inte till någon ruta. */
export type UtanRuta = { readonly fran: string; readonly till: string; readonly ms: number };
export type Kartunderlag = {
  readonly rutor: readonly Ruta[]; readonly utanRuta: readonly UtanRuta[];
  /** Direktiven som dealern har sparade, också de tömda: deras revision behövs till nästa ändring. Tom utan dealer. */
  readonly skrivna: readonly Kortrad[];
};

const { bilderPerSekund, poser, rader } = LISTA;

const LISTORNA = { forsta: FORSTA_RADERNA, listan: STANDARD_1 };
/** Rutan med ankarna för sitt fasta kort. Bara namnen: en version stannar på servern. */
function medFast(ruta: Ruta): Ruta {
  const kort = haletsKort(ruta, LISTORNA);
  return kort ? { ...ruta, fast: { fran: kort.fran, till: kort.till } } : ruta;
}

// Listan ligger i koden, så kartan räknas en gång.
const UNDERLAGET: Kartunderlag = {
  rutor: byggKarta(STANDARD_1, { bilderPerSekund, metod: 'rorelse' }).map(medFast),
  utanRuta: rader.filter(({ handling }) => handling === undefined).map(({ fran, till, rutor }) =>
    ({ fran: poser[fran]!.ankare, till: poser[till]!.ankare, ms: Math.round(rutor * 1000 / bilderPerSekund) })),
  skrivna: [],
};

export const kartunderlag = (): Kartunderlag => UNDERLAGET;

// Dealerns klipp och val -----------------------------------------------------------------------------------------------------

/** Den bakade filen för listans förval på varje väg. */
const FILERNA: ReadonlyMap<string, string> = new Map(UNDERLAGET.rutor.flatMap((ruta) => ruta.vagar.map((vag) => [vag.id, filnamn({ ruta, vag })])));

/** Det som kartan räknar med men som aldrig skickas vidare. `listrad` är null för ett klipp som inte står i listan. */
type Kalla = Pick<Klippuppgift, 'fran' | 'till' | 'rutor' | 'bilderPerSekund'> & Pick<Schemarad, 'hurOfta' | 'slutord'> & { readonly listrad: Schemarad | null };
/**
 * `kallor` har en post per rad, i samma ordning. `sparade` är nycklarna till korten där dealern har en rad, direktiv eller val.
 * `klippen` är det som lagringen svarade, till `flyttmal`. Bara `dealer`, `rader` och `skrivna` får gå till webbläsaren.
 */
export type Serverkarta = Dealerkarta & {
  readonly kallor: readonly Kalla[]; readonly skrivna: readonly Kortrad[]; readonly sparade: ReadonlySet<string>; readonly klippen: readonly Kartklipp[];
};
/** Det som `lasKlippval` svarar. */
type Sparat = { readonly kort: readonly Kortrad[]; readonly val: readonly Valrad[] };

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
  const sparat = await lasKlippval(tx, dealer.id);
  if (dealer.slag === 'film') return somKarta(dealer, await lasDealernsFilmklipp(tx, dealer.id), sparat);
  const dockans = await lasDockansLista(tx);
  return somKarta(dealer, dockans?.dealerId === dealer.id ? await lasDealernsRorelser(tx, dockans) : [], sparat);
}

const medAnkare = ({ fran, till }: Klippkort, uppgift: Pick<Klippuppgift, 'fran' | 'till'>): Pick<Schemarad, 'fran' | 'till'> =>
  ({ fran: { namn: fran, version: uppgift.fran.version }, till: { namn: till, version: uppgift.till.version } });
/** Fälten på en variant. Null i texten och stämningen betyder kortets. */
const variantfalten = (rad: Valrad | null): Valfalt => ({
  hurOfta: rad?.hurOfta ?? null, slutord: rad?.slutord ?? null, styrs: rad?.styrs ?? false, beskrivning: rad?.beskrivning ?? null, stamning: rad?.stamning ?? null,
});

/**
 * Raderna ur det som lagringen svarade. Ett klipp utan plats, och ett med en handling som spelet inte har, är inte med: det har
 * ingen ruta att stå i, och sidan ska gå att öppna ändå. Klippen på ett kort numreras i lagringens ordning, som inte följer valen.
 */
export function somKarta(dealer: Kartdealer, klippen: readonly Kartklipp[], sparat: Sparat = { kort: [], val: [] }): Serverkarta {
  const antal = new Map<string, number>();
  const par = klippen.flatMap(({ klipp, uppgift, kort, granskning, val, listans, rad }): { rad: Klipprad; kalla: Kalla }[] => {
    if (!kort || !arHandling(kort.handling)) return [];
    const nyckel = kortnyckel(kort);
    const nr = (antal.get(nyckel) ?? 0) + 1;
    antal.set(nyckel, nr);
    // En egen rörelse kan vara en kopia av listans, så bara det som står i listan söks där.
    const listrad = dealer.slag === 'docka' && listans !== null ? listansRad(uppgift) : null;
    const { fran, till, rutor, bilderPerSekund: takt } = uppgift;
    const variant = val === 'variant' ? variantfalten(rad) : null;
    return [{
      rad: {
        klipp, kort, namn: `Klipp ${nr}`, granskning, val, listans,
        // Säger raden förval eller variant fast klippet inte spelas, har ägaren inte valt bort det.
        valt: listans !== null || val !== 'bortvald' || rad?.val === 'bortvald',
        revision: rad?.revision ?? null,
        // Filen hör till klippets egen väg i listan, också när klippet är flyttat.
        fil: listrad?.val === 'forval' ? FILERNA.get(vagen(listrad)) ?? null : null,
        ...(variant && { variant }),
        film: null,
      },
      kalla: { fran, till, rutor, bilderPerSekund: takt, listrad, hurOfta: variant?.hurOfta ?? null, slutord: variant?.slutord ?? null },
    }];
  });
  return {
    dealer, rader: par.map(({ rad }) => rad), kallor: par.map(({ kalla }) => kalla), skrivna: sparat.kort.filter(({ kort }) => arHandling(kort.handling)), klippen,
    sparade: new Set([...sparat.kort, ...sparat.val].flatMap(({ kort }) => (kort ? [kortnyckel(kort)] : []))),
  };
}

const LISTANS_VAGAR: ReadonlySet<string> = new Set(STANDARD_1.map(vagen));
const ANKARNAMN: ReadonlySet<string> = new Set(STANDARD_1.flatMap(({ fran, till }) => [fran.namn, till.namn]));
/** Tar servern emot ett direktiv på kortet? Samma regel som `arKant` i innehall/rorelsescheman/lagring.ts. */
const tasEmot = (kort: Klippkort, sparade: ReadonlySet<string>): boolean => LISTANS_VAGAR.has(kortnyckel(kort)) ||
  (arUppgift(kort) && ANKARNAMN.has(kort.fran) && ANKARNAMN.has(kort.till)) || sparade.has(kortnyckel(kort));

/**
 * Kartan för en dealer. Null ger standardlistan, utan något att välja. För dockan står hela listan kvar, och klippen som är inlagda
 * bär sin rad. En filmdealer har bara sina egna klipp.
 */
export function kartanFor(karta: Serverkarta | null): Kartunderlag {
  if (!karta) return UNDERLAGET;
  const { dealer, rader: inlagda, kallor, skrivna, sparade } = karta;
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
  const fardig = (ruta: Ruta): Ruta => medFast({
    ...ruta, vagar: ruta.vagar.map((vag) => (tasEmot({ handling: ruta.handling, mal: ruta.mal, fran: vag.fran, till: vag.till }, sparade) ? vag : { ...vag, last: true })),
  });
  if (dealer.slag === 'film') return { rutor: byggKarta(egna, { bilderPerSekund, metod: 'film' }).map(fardig), utanRuta: [], skrivna };
  // Har dealern ett eget förval på ett kort som listan inte är inlagd för, är det hennes som spelas.
  const egnaForval = new Set([...perListrad.values(), ...egna].filter(({ val }) => val === 'forval').map(vagen));
  const listan = STANDARD_1.map((rad): Kartrad =>
    perListrad.get(rad) ?? (rad.val === 'forval' && egnaForval.has(vagen(rad)) ? { ...rad, val: 'bortvald' } : rad));
  return { rutor: byggKarta([...listan, ...egna], { bilderPerSekund, metod: 'rorelse' }).map(fardig), utanRuta: UNDERLAGET.utanRuta, skrivna };
}

// Var ett klipp får ligga ------------------------------------------------------------------------------------------------------

/** Målets nyckel, räknad som i regeln: ett fält som saknas är inte samma sak som hand 1. */
const malet = (mal: Klippkort['mal']): string => uppgiftnyckel({ handling: '', mal });

/**
 * För varje klipp som går att välja: rutorna där det passar, och varför det inte passar på de andra. Kortet på en ruta är rutans
 * handling och mål med klippets egna ankare, och regeln är `passar` med `kortkravet`, samma som när flytten sparas. Ett kort som
 * servern inte tar emot lyser inte. Ett klipp som ingen har granskat, eller som servern nekar på varje kort, står inte med.
 *
 * Regeln kräver alltid klippets eget mål, så bara rutorna med det målet räknas, och de andra har beskedet `fel_mal` utan att
 * prövas: annars hade varje omläsning prövat varje klipp mot varje ruta. prov/flytt.test.ts räknar alla par med regeln själv, och
 * faller den dag den släpper igenom ett annat mål.
 *
 * Bara rutornas id, ankarnas namn och beskeden går till webbläsaren. `annars` gäller rutorna med ett annat mål, och `hinder` har
 * hela listan för dem med samma mål.
 */
export function flyttmal(karta: Serverkarta | null, rutor: readonly Ruta[]): readonly Klippflytt[] {
  if (!karta) return [];
  const { klippen, sparade } = karta;
  const perKort = Map.groupBy(klippen.filter(({ kort }) => kort !== null), ({ kort }) => kortnyckel(kort!));
  const perMal = Map.groupBy(rutor, ({ mal }) => malet(mal));
  return klippen.flatMap(({ klipp, uppgift, kort, granskning, garAttValja }): Klippflytt[] => {
    if (!kort || !arHandling(kort.handling) || granskning === 'ny' || !garAttValja) return [];
    const [fran, till] = [uppgift.fran.namn, uppgift.till.namn];
    const ligger = perMal.get(malet(kort.mal))?.find(({ handling }) => handling === kort.handling)?.id ?? null;
    const medMalet = (perMal.get(malet(uppgift.mal)) ?? []).filter(({ id }) => id !== ligger);
    const svar = medMalet.map(({ id, handling, mal }) => {
      const malkort: Klippkort = { handling, mal, fran, till };
      const fel = passar(uppgift, kortkravet(malkort, klipp, perKort.get(kortnyckel(malkort)) ?? []));
      // Kortet finns inte hos servern: ankarna är inte listans, och dealern har inget sparat där.
      return { id, besked: fel.length === 0 && !tasEmot(malkort, sparade) ? (['fel_ankare'] as const) : fel };
    });
    const andraMal = rutor.length - medMalet.length - (ligger === null ? 0 : 1);
    return [{
      klipp: klippnyckeln({ klipp }), fran, till, ligger, passar: svar.filter(({ besked }) => besked.length === 0).map(({ id }) => id),
      annars: andraMal > 0 ? ['fel_mal'] : [], hinder: Object.fromEntries(svar.filter(({ besked }) => besked.length > 0).map(({ id, besked }) => [id, besked])),
    }];
  });
}

/**
 * En filmdealers karta med filmernas vägar i lagret. **Bara page.tsx i steg 3 ropar på den**, med svaret från `lasDealernsKartfilmer`:
 * där är också ogranskade och underkända klipp med, och steg 4 skickar raderna ur samma `lasDealerkarta` till webbläsaren.
 */
export function medFilmerna(karta: Serverkarta, filmerna: readonly Kartfilm[]): Serverkarta {
  const perKlipp = new Map(filmerna.map(({ id, dealer: _dealer, version: _version, ...film }) => [id, film]));
  return { ...karta, rader: karta.rader.map((rad) => ({ ...rad, film: rad.klipp.slag === 'film' ? perKlipp.get(rad.klipp.id) ?? null : null })) };
}
