// Kartan ur standard-1, och dealerns egna klipp och val över den. Bara servern: listan bär varje films avtryck, segment, kategori och
// mapp, och inget av det skickas vidare. Bara page.tsx i steg 3 och 4 läser filen, och prov/underlag.test.ts fäller den som gör det
// från webbläsaren.
import type { Las, Tx } from '@scout/grund-databas';
import { lasBestallningar, lasJobb, lasPayload } from '@scout/grund-jobb';
import { bakmal, lasBakjobb } from '@scout/innehall-dockor/bakjobb';
import { lasBakade } from '@scout/innehall-dockor/lagring';
import { type Kartfilm, lasDealernsFilmklipp, lasFilmdealers } from '@scout/innehall-filmklipp/lagring';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { FORSTA_RADERNA, KRAVDA, listansRad, STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Kartklipp, Klippkort, Klippuppgift, Kortrad, Schemarad, Valfalt, Valrad } from '@scout/innehall-rorelsescheman/format';
import { arUppgift, passar, uppgiftnyckel, vagen } from '@scout/innehall-rorelsescheman/kontroll';
import { kortkravet, lasDealernsRorelser, lasKlippval } from '@scout/innehall-rorelsescheman/lagring';
import { lasDockansLista } from '@scout/innehall-scener/lagring';
import { arSlut, jobbuppgift, type Jobbuppgift } from '../../../delar/jobblage.ts';
import { klippnyckeln } from '../../../delar/klippforsok.ts';
import type { Dealerkarta, Kartdealer, Klipprad } from '../../../klippvalsrutter.ts';
import { graStudio } from '../../../texter/gra-studio.ts';
import type { Klippflytt } from './flytt.ts';
import { haletsKort } from './halets-kort.ts';
import { arHandling, byggKarta, type Kartrad, kortnyckel, type Ruta } from './karta.ts';
import { filnamn, VILANS_FIL } from './leden.ts';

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
 * En egen docka på kartan. `telefon` är filen som visas, och null innan hon har en version. `vila` är filen med hennes vila, och null
 * tills den är färdig: utan den går inget att spela. `fardiga` är antalet rörelser som är färdiga för versionen.
 */
export type Egendocka = { readonly harDocka: boolean; readonly telefon: string | null; readonly vila: string | null; readonly fardiga: number };
/**
 * `kallor` har en post per rad, i samma ordning. `sparade` är nycklarna till korten där dealern har en rad, direktiv eller val.
 * `klippen` är det som lagringen svarade, till `flyttmal`. Bara `dealer`, `rader` och `skrivna` får gå till webbläsaren. `egen` finns
 * bara för en egen docka.
 */
export type Serverkarta = Dealerkarta & {
  readonly kallor: readonly Kalla[]; readonly skrivna: readonly Kortrad[]; readonly sparade: ReadonlySet<string>; readonly klippen: readonly Kartklipp[];
  readonly egen?: Egendocka;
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

/** Hur många beställningar som läses åt gången. Fler än så ger lagringen inte i ett svar. */
const SIDA = 100;

/**
 * Jobbet som gör, eller senast skulle ha gjort, var och en av rörelserna för dockans version. Först det som pågår, sedan den nyaste
 * beställningen för rörelsen. Beställningarna läses en sida i taget, och bara tills varje sökt rörelse har ett jobb. `iListan` är de
 * sökta som står i listan: ett jobb för hela listan gör bara dem, aldrig dealerns egna.
 */
async function lasGorandet(
  db: Las, { dealerId, version }: { dealerId: string; version: number }, sokta: ReadonlySet<string>, iListan: ReadonlySet<string>,
): Promise<ReadonlyMap<string, Jobbuppgift>> {
  const hittade = new Map<string, Jobbuppgift>();
  if (sokta.size === 0) return hittade;
  for (const jobb of await lasJobb(db, { typ: 'baka-rorelser', mal: bakmal({ dealer: dealerId, version }) })) {
    if (arSlut(jobb.lage)) continue;
    const valda = lasBakjobb(await lasPayload(db, jobb.id))?.rorelser ?? [];
    // Ett jobb utan valda rörelser gör hela listan. Ett eget klipp görs bara av ett jobb som nämner det.
    for (const id of valda.length > 0 ? valda : iListan) if (sokta.has(id)) hittade.set(id, jobbuppgift(jobb));
  }
  let foreNummer: number | undefined;
  while (hittade.size < sokta.size) {
    const sidan = await lasBestallningar(db, { dealerId, hogst: SIDA, ...(foreNummer !== undefined && { foreNummer }) });
    for (const { recept, jobb } of sidan) {
      const { rorelse, version: dockans } = recept as { rorelse?: unknown; version?: unknown };
      const senaste = jobb.at(-1);
      if (typeof rorelse === 'string' && dockans === version && senaste && sokta.has(rorelse) && !hittade.has(rorelse)) hittade.set(rorelse, jobbuppgift(senaste));
    }
    if (sidan.length < SIDA) break;
    foreNummer = Number(sidan.at(-1)!.nummer);
  }
  return hittade;
}

/** Det som en egen docka har färdigt: filen för varje rörelse, och jobben för dem som inte är det. */
type Eget = { readonly filer: ReadonlyMap<string, string>; readonly jobb: ReadonlyMap<string, Jobbuppgift>; readonly telefon: string | null; readonly harDocka: boolean };
const rorelsenyckel = ({ id, version }: { id: string; version: number }): string => `${id} ${version}`;

/**
 * Det som gäller för dealern just nu, räknat som *Lägg ut* låser det. `egen` är en egen docka, som `lasDockor` svarar: hon har samma
 * lista som Scouts docka, med sina egna rörelser över, och varje klipp spelas ur filen som är gjord för hennes senaste version.
 */
export async function lasDealerkarta(tx: Tx, dealer: Kartdealer, egen?: { readonly version: number | null; readonly telefon: string | null }): Promise<Serverkarta> {
  const sparat = await lasKlippval(tx, dealer.id);
  if (dealer.slag === 'film') return somKarta(dealer, await lasDealernsFilmklipp(tx, dealer.id), sparat);
  const dockans = await lasDockansLista(tx);
  if (!dockans) return somKarta(dealer, [], sparat);
  if (!egen) return somKarta(dealer, dockans.dealerId === dealer.id ? await lasDealernsRorelser(tx, dockans) : [], sparat);

  const klippen = await lasDealernsRorelser(tx, { dealerId: dealer.id, lista: dockans.lista });
  const { version, telefon } = egen;
  if (version === null) return somKarta(dealer, klippen, sparat, { filer: new Map(), jobb: new Map(), telefon, harDocka: false });
  const filer = new Map((await lasBakade(tx, { dealerId: dealer.id, version })).rader.map((rad) => [rorelsenyckel(rad), rad.filId]));
  const ogjorda = klippen.filter(({ klipp }) => klipp.slag === 'rorelse' && !filer.has(rorelsenyckel(klipp)));
  const ids = (de: typeof ogjorda): ReadonlySet<string> => new Set(de.map(({ klipp }) => klipp.id));
  const jobb = await lasGorandet(tx, { dealerId: dealer.id, version }, ids(ogjorda), ids(ogjorda.filter(({ listans }) => listans !== null)));
  return somKarta(dealer, klippen, sparat, { filer, jobb, telefon, harDocka: true });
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
export function somKarta(dealer: Kartdealer, klippen: readonly Kartklipp[], sparat: Sparat = { kort: [], val: [] }, eget?: Eget): Serverkarta {
  const antal = new Map<string, number>();
  let vila: string | null = null;
  const par = klippen.flatMap(({ klipp, uppgift, kort, granskning, val, listans, rad }): { rad: Klipprad; kalla: Kalla }[] => {
    if (!kort || !arHandling(kort.handling)) return [];
    const nyckel = kortnyckel(kort);
    const nr = (antal.get(nyckel) ?? 0) + 1;
    antal.set(nyckel, nr);
    // På rörelsens id: en rörelse vars film är utbytt är inte listans, fast den ligger på samma kort. Bara det som står i den låsta
    // listan söks.
    const listrad = dealer.slag === 'docka' && listans !== null ? listansRad(klipp.id) : null;
    const { fran, till, rutor, bilderPerSekund: takt } = uppgift;
    const variant = val === 'variant' ? variantfalten(rad) : null;
    // Filen hör till klippets egen väg i listan, också när klippet är flyttat.
    const listfil = listrad?.val === 'forval' ? FILERNA.get(vagen(listrad)) ?? null : null;
    // En egen docka har en fil per rörelse, och bara för den som är färdig för henne.
    const fil = eget ? (klipp.slag === 'rorelse' ? eget.filer.get(rorelsenyckel(klipp)) ?? null : null) : listfil;
    if (listfil === VILANS_FIL) vila ??= fil;
    return [{
      rad: {
        klipp, kort, namn: `Klipp ${nr}`, granskning, val, listans,
        // Säger raden förval eller variant fast klippet inte spelas, har ägaren inte valt bort det.
        valt: listans !== null || val !== 'bortvald' || rad?.val === 'bortvald',
        revision: rad?.revision ?? null, fil,
        ...(variant && { variant }),
        film: null,
        ...(eget?.harDocka && fil === null && klipp.slag === 'rorelse' && { ofardig: { jobb: eget.jobb.get(klipp.id) ?? null } }),
      },
      kalla: { fran, till, rutor, bilderPerSekund: takt, listrad, hurOfta: variant?.hurOfta ?? null, slutord: variant?.slutord ?? null },
    }];
  });
  return {
    dealer, rader: par.map(({ rad }) => rad), kallor: par.map(({ kalla }) => kalla), skrivna: sparat.kort.filter(({ kort }) => arHandling(kort.handling)), klippen,
    sparade: new Set([...sparat.kort, ...sparat.val].flatMap(({ kort }) => (kort ? [kortnyckel(kort)] : []))),
    ...(eget && { egen: { harDocka: eget.harDocka, telefon: eget.telefon, vila, fardiga: eget.filer.size } }),
  };
}

const LISTANS_VAGAR: ReadonlySet<string> = new Set(STANDARD_1.map(vagen));
const ANKARNAMN: ReadonlySet<string> = new Set(STANDARD_1.flatMap(({ fran, till }) => [fran.namn, till.namn]));
/** Finns kortet i spelet, så att servern tar emot ett direktiv eller en beställning där? Samma regel som `arKant` i innehall/rorelsescheman/lagring.ts. */
export const tasEmot = (kort: Klippkort, sparade: ReadonlySet<string>): boolean => LISTANS_VAGAR.has(kortnyckel(kort)) ||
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
 * servern inte tar emot lyser inte. Ett klipp som ingen har granskat, eller som servern nekar på varje kort, står inte med. Dit hör
 * en egen dockas egna rörelse som inte är färdig för henne: `PUT /api/klippval` nekar den som förval och variant.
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
  const { klippen, sparade, rader } = karta;
  const ogjorda = new Set(rader.flatMap((rad) => (rad.ofardig && rad.listans === null ? [klippnyckeln(rad)] : [])));
  const perKort = Map.groupBy(klippen.filter(({ kort }) => kort !== null), ({ kort }) => kortnyckel(kort!));
  const perMal = Map.groupBy(rutor, ({ mal }) => malet(mal));
  return klippen.flatMap(({ klipp, uppgift, kort, granskning, garAttValja }): Klippflytt[] => {
    if (!kort || !arHandling(kort.handling) || granskning === 'ny' || !garAttValja || ogjorda.has(klippnyckeln({ klipp }))) return [];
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
