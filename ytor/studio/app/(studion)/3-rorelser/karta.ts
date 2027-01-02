// Kartan över klippen, räknad ur kontraktet och en lista med lägen. Ren kod som når webbläsaren, så här läses aldrig
// paketets lista eller standard-1.
import type { Klippkort, Klippmal, Klippval, Schemarad } from '@scout/innehall-rorelsescheman/format';
import { vagen } from '@scout/innehall-rorelsescheman/kontroll';
import { lasbarRad } from '@scout/innehall-rorelsescheman/lasbar-rad';
import { HANDLINGAR, type Handling, type Stadium } from '@scout/spel-blackjack/kontrakt/handlingar';
import type { Klipprad } from '../../../klippvalsrutter.ts';

export type Metod = 'rorelse' | 'film';
/** Bilderna `forsta` till `sista` i filmen, räknade från 1. `film` är filmens nummer i just det här klippet, också från 1. */
export type Tagningsbit = { readonly film: number; readonly fran: string; readonly till: string; readonly forsta: number; readonly sista: number };
export type Klipp = {
  readonly id: string; readonly val: Klippval; readonly hurOfta: Schemarad['hurOfta']; readonly slutord: string | null;
  readonly niva: Schemarad['niva']; readonly ms: number; readonly metod: Metod; readonly tagning: readonly Tagningsbit[];
  /** Klippet hos dealern, med hennes val. Utan den är klippet inte inlagt, och då går det inte att välja. */
  readonly rad?: Klipprad;
};
/** Det som kartan byggs av. Ett klipp som är inlagt hos en dealer bär hennes rad, och har sin egen takt. */
export type Kartrad = Schemarad & { readonly rad?: Klipprad; readonly bilderPerSekund?: number };
/** En väg är ett klippkort. Förvalet först, sedan varianterna, sist de bortvalda. */
export type Vag = {
  readonly id: string; readonly fran: string; readonly till: string; readonly klipp: readonly Klipp[];
  /** Servern tar inte emot något skrivet på kortet: listan har inte ankarna, och dealern har inget sparat där. */
  readonly last?: true;
};
/** En ruta är ett mål. */
export type Ruta = {
  readonly id: string; readonly stadium: Stadium; readonly handling: Handling; readonly mal: Klippmal;
  readonly kravs: boolean; readonly vagar: readonly Vag[];
  /** Ankarna på rutans fasta kort, där ett hål får sitt direktiv. Saknas när listan inte säger var handlingen börjar och slutar. */
  readonly fast?: Pick<Klippkort, 'fran' | 'till'>;
};
/** `hogstaNiva` betyder upp till och med. Null är alla, också det som är parkerat. */
export type Urval = { readonly bara: 'kravs' | 'allt'; readonly hogstaNiva: number | null };
export type Lage = 'finns' | 'bortvald' | 'saknas';
export type Halskal = 'kravs' | 'reserv' | 'bortvald' | 'utan-forval' | 'hogre-niva';
export type Stadiesumma = { readonly stadium: Stadium; readonly finns: number; readonly av: number };
export type Rutnat = {
  readonly kolumner: readonly number[];
  readonly rader: readonly { readonly plats: number | null; readonly rutor: readonly (Ruta | null)[] }[];
};

/** I rundans ordning, samma som i kontraktet. */
export const STADIER: readonly Stadium[] = [...new Set(Object.values(HANDLINGAR).map(({ stadium }) => stadium))];

const PARKERAD = 4;
const PLATSER = [1, 2, 3, 4, 5, 6, 7];
const KORT = [1, 2, 3, 4, 5, 6, 7];
const NYA_HANDER = [2, 3, 4];
/** Händerna som en delning kan ta kortet från, utom den närmast före den nya. */
const ANDRA_KALLOR = (hand: number): readonly number[] => Array.from({ length: hand - 2 }, (_, i) => i + 1);
const UTAN_MAL: readonly Klippmal[] = [{}];
const VARJE_PLATS: readonly Klippmal[] = PLATSER.map((plats) => ({ plats }));
const UT_OCH_IN: readonly Klippmal[] = PLATSER.flatMap((plats) => [{ plats, riktning: 'ut' as const }, { plats, riktning: 'in' as const }]);

/**
 * Målen som spelet kan behöva. Hål syns bara för att de står här och inte räknas ur listan. Kort 1 i en ny hand läggs av
 * delningen. En tom rad får bara de rutor som listan har: hemvägen ingår i given. Delningarna från en annan hand än den närmast
 * före står sist i sitt led. De krävs aldrig.
 */
const MALEN: Readonly<Record<Handling, readonly Klippmal[]>> = {
  vila: UTAN_MAL,
  svep: UTAN_MAL,
  'till-skon': UTAN_MAL,
  'fran-skon': UTAN_MAL,
  'vanta-vid-skon': UTAN_MAL,
  'dra-kort': UTAN_MAL,
  'ge-kort': [
    ...PLATSER.flatMap((plats) => KORT.map((kort) => ({ plats, hand: 1, kort }))),
    ...KORT.map((kort) => ({ kort })),
    ...NYA_HANDER.flatMap((hand) => PLATSER.flatMap((plats) => KORT.slice(1).map((kort) => ({ plats, hand, kort })))),
  ],
  titta: UTAN_MAL,
  'hand-hem': [],
  'ratta-kort': [],
  dela: [
    ...PLATSER.flatMap((plats) => NYA_HANDER.map((hand) => ({ plats, hand }))),
    ...PLATSER.flatMap((plats) => NYA_HANDER.flatMap((hand) => ANDRA_KALLOR(hand).map((franHand) => ({ plats, hand, franHand })))),
  ],
  peka: VARJE_PLATS,
  'vand-kort': UTAN_MAL,
  'erbjud-forsakring': UTAN_MAL,
  forsakring: UT_OCH_IN,
  marker: UT_OCH_IN,
  'samla-in': [...UTAN_MAL, ...VARJE_PLATS],
};

/** Läsbart, och utan tecken som stör i ett attribut: `ge-kort.p2.h1.k3`, och `dela.p2.h3.f1` när kortet tas från hand 1. */
const rutans = (handling: string, { plats, hand, kort, riktning, franHand }: Klippmal): string =>
  [handling, plats && `p${plats}`, hand && `h${hand}`, kort && `k${kort}`, riktning, franHand && `f${franHand}`].filter(Boolean).join('.');

/** Efter plats, sedan hand, kort och källhand. Listan har sin egen ordning. */
const ordna = (a: Klippmal, b: Klippmal): number =>
  (a.plats ?? 0) - (b.plats ?? 0) || (a.hand ?? 0) - (b.hand ?? 0) || (a.kort ?? 0) - (b.kort ?? 0) || (a.franHand ?? 0) - (b.franHand ?? 0);

/** Kortets nyckel, densamma som vägens id. */
export const kortnyckel = (kort: Klippkort): string => vagen({ ...kort, fran: { namn: kort.fran, version: '' }, till: { namn: kort.till, version: '' } });
export const arHandling = (namn: string): namn is Handling => Object.hasOwn(HANDLINGAR, namn);
const ORDNING: Readonly<Record<Klippval, number>> = { forval: 0, variant: 1, bortvald: 2 };

function tagningen({ kedja }: Schemarad): Tagningsbit[] {
  const filmer = [...new Set(kedja.map(({ avtryck }) => avtryck))];
  return kedja.map(({ avtryck, start, rutor, fran, till }) =>
    ({ film: filmer.indexOf(avtryck) + 1, fran: fran.namn, till: till.namn, forsta: start + 1, sista: start + rutor }));
}

/**
 * Varje ruta som spelet kan behöva, och en egen ruta för varje mål i listan som inte står i tabellen, så att inget klipp
 * försvinner. En handling som kontraktet inte har nekas: den har inget stadium att stå i.
 */
export function byggKarta(rader: readonly Kartrad[], { bilderPerSekund, metod }: { bilderPerSekund: number; metod: Metod }): readonly Ruta[] {
  const okand = rader.find(({ handling }) => !arHandling(handling));
  if (okand) throw new RangeError('En rad i listan har en handling som spelet inte har.');
  const perRuta = Map.groupBy(rader, ({ handling, mal }) => rutans(handling, mal));

  const vagarna = (id: string): Vag[] => [...Map.groupBy(perRuta.get(id) ?? [], vagen)].map(([vag, pa]) => ({
    id: vag,
    fran: pa[0]!.fran.namn,
    till: pa[0]!.till.namn,
    klipp: pa.map((rad, nr): Klipp => ({
      id: `${vag}#${nr + 1}`, val: rad.val, hurOfta: rad.hurOfta, slutord: rad.slutord, niva: rad.niva,
      ms: Math.round(rad.rutor * 1000 / (rad.bilderPerSekund ?? bilderPerSekund)), metod, tagning: tagningen(rad),
      ...(rad.rad && { rad: rad.rad }),
    })).toSorted((a, b) => ORDNING[a.val] - ORDNING[b.val]),
  }));

  return (Object.keys(HANDLINGAR) as Handling[]).flatMap((handling) => {
    const { stadium, kravs } = HANDLINGAR[handling];
    const rutan = (mal: Klippmal, iTabellen: boolean): Ruta => {
      const id = rutans(handling, mal);
      return { id, stadium, handling, mal, kravs: iTabellen && kravs && (mal.hand ?? 1) === 1, vagar: vagarna(id) };
    };
    const tabellen = MALEN[handling].map((mal) => rutan(mal, true));
    const redan = new Set(tabellen.map(({ id }) => id));
    const egna = [...perRuta].filter(([id, [rad]]) => rad!.handling === handling && !redan.has(id)).map(([, [rad]]) => rad!.mal);
    return [...tabellen, ...egna.toSorted(ordna).map((mal) => rutan(mal, false))];
  });
}

/** Nivån stryker aldrig en ruta. Den gör den till ett hål. */
export const iUrvalet = (rutor: readonly Ruta[], { bara }: Urval): readonly Ruta[] => (bara === 'allt' ? rutor : rutor.filter(({ kravs }) => kravs));

/** Är rörelsen inte färdig för dealerns egen docka? Då går klippet inte att spela. */
export const arOgjort = ({ rad }: Klipp): boolean => rad?.ofardig !== undefined;
/** Ett eget klipp som inte är färdigt går varken att granska eller att välja. Listans går att välja som förut. */
export const arEgetOgjort = (klipp: Klipp): boolean => arOgjort(klipp) && klipp.rad?.listans === null;
/** Har ingen tagit ställning till klippet? Ett eget som inte är färdigt finns inget att ta ställning till än. */
export const arNytt = (klipp: Klipp): boolean => klipp.rad?.granskning === 'ny' && !arEgetOgjort(klipp);
/** Går klippet att spela som det är? Listans klipp spelas ur vägens fil, och ett eget måste ha en egen. En film har den i `film`. */
export const harFil = ({ rad }: Klipp): boolean => !rad || rad.fil !== null || Boolean(rad.film);
/** Har klippet en rörelse att visa, och är det inte bortvalt? Ett som inte är inlagt är listans, och räknas bara som förval. */
const garAttVisa = ({ val, rad }: Klipp): boolean => (rad ? rad.fil !== null && val !== 'bortvald' : val === 'forval');
export const harRorelse = ({ klipp }: Vag): boolean => klipp.some(garAttVisa);
/** Klippet som spelas när bara vägen är vald. Är inget kvar att visa är det kortets första som har en fil. */
export const vagensKlipp = ({ klipp }: Vag): Klipp | null => klipp.find(garAttVisa) ?? klipp.find(harFil) ?? null;
/** Dealerns egna vägar till rutan, om hon har några. Annars alla. */
export function dealernsVagar(vagar: readonly Vag[]): readonly Vag[] {
  const hennes = vagar.filter(({ klipp }) => klipp.some(({ rad }) => rad));
  return hennes.length > 0 ? hennes : vagar;
}
/** Någon har sagt nej till klippet. Ett som väntar på granskning, eller på ett val, är inte bortvalt fast det inte spelas. */
const arBortvalt = ({ val, rad }: Klipp): boolean => val === 'bortvald' && (!rad || rad.valt || rad.granskning === 'underkand');

/**
 * Null när rutan finns: då har den ett förval inom nivån. `bortvald` är när varje klipp är bortvalt, och `utan-forval` när rutan har
 * en variant eller något att ta ställning till. Har dealern klipp på rutan räknas bara de: de andra i listan är inte inlagda hos henne
 * och fyller aldrig kortet.
 */
export function halskal({ kravs, vagar }: Ruta, { hogstaNiva }: Urval): Halskal | null {
  const alla = vagar.flatMap((vag) => vag.klipp);
  const inlagda = alla.filter(({ rad }) => rad);
  const klipp = inlagda.length > 0 ? inlagda : alla;
  const inom = ({ niva }: Klipp): boolean => hogstaNiva === null || niva <= hogstaNiva;
  const forval = klipp.filter(({ val }) => val === 'forval');
  if (forval.some(inom)) return null;
  if (forval.length > 0) return 'hogre-niva';
  const kvar = klipp.filter(inom);
  if (kvar.length > 0) return kvar.every(arBortvalt) ? 'bortvald' : 'utan-forval';
  if (klipp.length > 0) return 'hogre-niva';
  return kravs ? 'kravs' : 'reserv';
}

export function laget(ruta: Ruta, urval: Urval): Lage {
  const skal = halskal(ruta, urval);
  if (skal === null) return 'finns';
  return skal === 'bortvald' ? 'bortvald' : 'saknas';
}

/** Enda stället som räknar rutor. Alla stadier är med, också de som inte har någon ruta i urvalet. */
export function summera(rutor: readonly Ruta[], urval: Urval): readonly Stadiesumma[] {
  const valda = Map.groupBy(iUrvalet(rutor, urval), ({ stadium }) => stadium);
  return STADIER.map((stadium) => {
    const har = valda.get(stadium) ?? [];
    return { stadium, finns: har.filter((ruta) => laget(ruta, urval) === 'finns').length, av: har.length };
  });
}

/** Hela rundan: summan av stadierna. */
export const summan = (summor: readonly Stadiesumma[]): { readonly finns: number; readonly av: number } =>
  summor.reduce((hela, { finns, av }) => ({ finns: hela.finns + finns, av: hela.av + av }), { finns: 0, av: 0 });

/** Nivåerna att välja bland. Det som är parkerat kommer bara med när alla nivåer är valda. */
export const nivaer = (rutor: readonly Ruta[]): readonly number[] =>
  [...new Set(rutor.flatMap(({ vagar }) => vagar.flatMap(({ klipp }) => klipp.map(({ niva }): number => niva))))]
    .filter((niva) => niva < PARKERAD).toSorted((a, b) => a - b);

/** Vilken handling som blir ett rutnät i sitt stadium, och vad kolumnerna räknar. */
const NATEN: Partial<Record<Stadium, { handling: Handling; kolumn: 'kort' | 'hand' }>> = {
  giv: { handling: 'ge-kort', kolumn: 'kort' },
  tillbaka: { handling: 'hand-hem', kolumn: 'kort' },
  delning: { handling: 'dela', kolumn: 'hand' },
};

/**
 * Kort (giv, tillbaka) eller hand (delning), med dealern sist. Null när stadiet bara är en rad. `resten` är rutorna utanför
 * nätet, men inte de andra händernas rutor. En delning från en annan hand än den närmast före står där, för nätet har en cell per
 * hand. Skicka in hela urvalet: döljs rutor före anropet försvinner också deras kolumner.
 */
export function rutnatet(rutor: readonly Ruta[], stadium: Stadium, hand: number): { readonly nat: Rutnat | null; readonly resten: readonly Ruta[] } {
  const iStadiet = rutor.filter((ruta) => ruta.stadium === stadium);
  const form = NATEN[stadium];
  if (!form) return { nat: null, resten: iStadiet };
  const { handling, kolumn } = form;
  const passar = ({ handling: rutansHandling, mal }: Ruta): boolean => rutansHandling === handling && mal.riktning === undefined
    && mal.franHand === undefined && mal[kolumn] !== undefined && (mal.plats === undefined) === (mal.hand === undefined);
  const resten = iStadiet.filter((ruta) => !passar(ruta));
  const iNatet = iStadiet.filter((ruta) => passar(ruta) && (kolumn === 'hand' || (ruta.mal.hand ?? hand) === hand));
  if (iNatet.length === 0) return { nat: null, resten };
  const kolumner = [...new Set(iNatet.map(({ mal }) => mal[kolumn]!))].toSorted((a, b) => a - b);
  const platser = [...new Set(iNatet.map(({ mal }) => mal.plats ?? null))].toSorted((a, b) => (a ?? Infinity) - (b ?? Infinity));
  const rader = platser.map((plats) => ({
    plats,
    rutor: kolumner.map((nr) => iNatet.find(({ mal }) => (mal.plats ?? null) === plats && mal[kolumn] === nr) ?? null),
  }));
  return { nat: { kolumner, rader }, resten };
}

/** Rutorna i nätet, utan de tomma cellerna. */
export const rutorna = (nat: Rutnat | null): readonly Ruta[] => (nat?.rader ?? []).flatMap(({ rutor }) => rutor.flatMap((ruta) => ruta ?? []));

/** Händerna som har ett hål i sitt rutnät. Bara en hand syns åt gången, så sidan måste säga vad de andra saknar. */
export const handerMedHal = (rutor: readonly Ruta[], stadium: Stadium, hander: readonly number[], urval: Urval): readonly number[] =>
  hander.filter((hand) => rutorna(rutnatet(rutor, stadium, hand).nat).some((ruta) => ruta.mal.hand === hand && laget(ruta, urval) !== 'finns'));

/** Den läsbara raden, till exempel `GIV A2.3-P2H1C3-A2.3`, med stadiet på svenska. */
export const raden = ({ stadium, mal }: Ruta, { fran, till }: Vag, slutord: string | null): string =>
  lasbarRad({ stadium: stadium === 'forsakring' ? 'försäkring' : stadium, fran, till, mal, slutord });
