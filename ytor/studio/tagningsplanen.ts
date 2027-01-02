// Tagningsplanens svar: vilka tagningar en filmdealer behöver, i ordning, med direktiv, sekunder och pris. Bara för servern.
import type { Las } from '@scout/grund-databas';
import { filmuppgifter, type Raduppgift } from '@scout/innehall-filmklipp/filmuppgifter';
import { lasDealernsFilmer, lasFilmdealers } from '@scout/innehall-filmklipp/lagring';
import { type Filmregler, type Filmuppgift, planeraTagningar } from '@scout/innehall-filmklipp/tagningsplan';
import { type Belopp, prisFor, type Sekundpris, summera } from '@scout/innehall-filmklipp/tagningspris';
import type { Klippkort, Klippuppgift, Kortrad, Schemarad, Uppgift } from '@scout/innehall-rorelsescheman/format';
import { uppgiftnyckel, vagen } from '@scout/innehall-rorelsescheman/kontroll';
import { lasKlippval } from '@scout/innehall-rorelsescheman/lagring';
import { FILMPRIS } from './filmpris.ts';

/** Null är *En ny dealer*, där inget är filmat. Namnet står i texterna. */
export type Dealerval = { readonly id: string; readonly namn: string } | null;

/** Det som läses i databasen. */
export type Underlag = {
  /** Först *En ny dealer*, sedan filmdealrarna i bruk. */
  readonly dealrar: readonly Dealerval[];
  /** Det som adressen valde. En dealer som inte finns, en docka och en pensionerad dealer är alla `saknas`. */
  readonly vald: Dealerval | 'saknas';
  readonly filmer: readonly Klippuppgift[];
  readonly kort: readonly Kortrad[];
};

export type Direktiv = Pick<Kortrad, 'beskrivning' | 'stamning' | 'lugn'>;
/** Vilken del av en rörelse det är. `byte` är från en vila till en annan. */
export type Del = 'borjan' | 'slut' | 'byte';
/**
 * Något dealern gör: handling, mål och ägarens direktiv. Null betyder inget direktiv. `mellan` är ankarnas namn när en annan rad i
 * planen gör samma sak, och samma del av den, på en annan väg. Då står vägen i radens namn, så att två rader aldrig heter lika.
 */
export type Planrad = Uppgift & {
  readonly id: string; readonly del: Del | null; readonly mellan: Pick<Klippkort, 'fran' | 'till'> | null; readonly direktiv: Direktiv | null;
};
/** `vag` är sant när dealern bara gör det för att komma vidare: uppgiften filmas i en annan tagning. */
export type Planled = Planrad & { readonly vag: boolean };
export type Plantagning = {
  /** Från 1. */
  readonly nr: number;
  readonly sekunder: number;
  /** Null är ett okänt pris, aldrig 0. */
  readonly pris: (Belopp & { readonly krediter: number }) | null;
  readonly led: readonly Planled[];
};
/** `filmas`: det finns något kvar att filma. `raknas`: bara kort som räknas fram är kvar. `klart`: dealern har varje klipp. */
export type Planlage = 'filmas' | 'raknas' | 'klart';
export type Filmplan = {
  /** Bara med `filmas` finns det tagningar och en summa. */
  readonly lage: Planlage;
  readonly tagningar: readonly Plantagning[];
  /** Det som ligger inne i en annan rörelse som filmas, och därför inte står för sig i någon tagning. */
  readonly ingar: readonly Planrad[];
  /** Korten som räknas fram ur en annan film. */
  readonly raknasFram: readonly Planrad[];
  /** Uppgifterna som inte går att planera. Finns en sådan är summan null. */
  readonly onadda: readonly Planrad[];
  readonly antal: number;
  readonly sekunder: number;
  /** Radernas summa, eller null när den inte går att räkna. */
  readonly summa: (Belopp & { readonly krediter: number }) | null;
  /** Dagen då priset lästes, som 2027-01-31. Null utan pris. */
  readonly prisLast: string | null;
};
/** Sidans hela svar. `plan` är null bara när dealern saknas. */
export type Plansvar = Pick<Underlag, 'dealrar' | 'vald'> & { readonly plan: Filmplan | null };

/** Klippen och direktiven läses bara för en dealer som står i listan, så ett id ur adressen når aldrig de frågorna. */
export async function lasUnderlaget(db: Las, sok: URLSearchParams): Promise<Underlag> {
  const filmdealrar = await lasFilmdealers(db);
  const id = sok.get('dealer');
  const vald = id === null ? null : filmdealrar.find((en) => en.id === id) ?? 'saknas';
  const dealrar = [null, ...filmdealrar];
  if (vald === null || vald === 'saknas') return { dealrar, vald, filmer: [], kort: [] };
  const filmer = await lasDealernsFilmer(db, vald.id);
  const { kort } = await lasKlippval(db, vald.id);
  return { dealrar, vald, filmer, kort };
}

/**
 * Filmmodellens gränser och rörelselistans takt. `forsok` är sökningens storlek: med färre försök blir planen för dagens lista
 * dyrare, och med fler tar den bara längre tid. Provet i prov/klick/startat/studion/tagningsplanen.test.ts faller om listans takt ändras.
 */
export const REGLER: Omit<Filmregler, 'stilla'> = {
  bilderPerSekund: 30, filmtakt: 24, minstSekunder: 3, hogstSekunder: 28, hogstBilder: 8, forsok: 50_000,
};

/** Planerna som räknades senast. Samma uppgifter ger alltid samma plan, så en plan blir aldrig gammal. Räkningen tar märkbar tid. */
const MINNET = new Map<string, ReturnType<typeof planeraTagningar>>();
const FLEST_PLANER = 20;

function minnsPlanen(uppgifter: readonly Filmuppgift[], stilla: readonly string[], vagar: readonly Filmuppgift[]): ReturnType<typeof planeraTagningar> {
  const nyckel = JSON.stringify([uppgifter, stilla, vagar]);
  const plan = MINNET.get(nyckel) ?? planeraTagningar(uppgifter, { ...REGLER, stilla }, vagar);
  // Sist i ordningen är den senast använda, och den första går när det blir för många.
  MINNET.delete(nyckel);
  MINNET.set(nyckel, plan);
  if (MINNET.size > FLEST_PLANER) MINNET.delete(MINNET.keys().next().value!);
  return plan;
}

const kortets = ({ handling, mal, fran, till }: Klippkort): string =>
  vagen({ handling, mal, fran: { namn: fran, version: '' }, till: { namn: till, version: '' } });

/**
 * Räknar planen, utan databas. Priset räknas bara här, på servern. `rader` är det som behövs, och utelämnat är det en vanlig runda.
 */
export function planenFor(underlag: Underlag, pris: Sekundpris | null = FILMPRIS, rader?: readonly Schemarad[]): Plansvar {
  const { dealrar, vald, filmer, kort } = underlag;
  if (vald === 'saknas') return { dealrar, vald, plan: null };

  // Ett kort som ägaren har tömt har kvar sin rad, men inget direktiv.
  const direktiven = new Map(kort.filter(({ beskrivning, stamning, lugn }) => beskrivning !== null || stamning !== null || lugn)
    .map(({ kort: dess, beskrivning, stamning, lugn }): [string, Direktiv] => [kortets(dess), { beskrivning, stamning, lugn }]));

  const { filmas, ingar, raknasFram, stilla, vagar } = filmuppgifter(filmer, rader);
  const delen = ({ fran, till, rad }: Raduppgift): Del | null => {
    const [borjar, slutar] = [stilla.includes(fran), stilla.includes(till)];
    if (borjar !== slutar) return borjar ? 'borjan' : 'slut';
    return rad.handling === 'vila' && fran !== till ? 'byte' : null;
  };
  // Handlingen, målet och delen räcker som namn så länge bara en väg i planen har dem. Listan har flera: två vilor, och en väg till skon från var och en.
  const saken = (rad: Schemarad, del: Del | null): string => JSON.stringify([uppgiftnyckel(rad), del]);
  const iTagning = [...filmas, ...vagar].map((en) => ({ id: en.id, rad: en.rad, del: delen(en) }));
  const utanfor = [...ingar, ...raknasFram].map((rad) => ({ id: vagen(rad), rad, del: null }));
  const vagarna = Map.groupBy([...iTagning, ...utanfor], ({ rad, del }) => saken(rad, del));
  const harFlera = (rad: Schemarad, del: Del | null): boolean => new Set(vagarna.get(saken(rad, del))?.map(({ id }) => id)).size > 1;
  const planrad = (id: string, rad: Schemarad, del: Del | null = null): Planrad => ({
    id, handling: rad.handling, mal: rad.mal, del, mellan: harFlera(rad, del) ? { fran: rad.fran.namn, till: rad.till.namn } : null,
    direktiv: direktiven.get(vagen(rad)) ?? null,
  });
  const raderna = new Map(iTagning.map(({ id, rad, del }) => [id, planrad(id, rad, del)]));
  const [uppgifter, bekanta] = [filmas, vagar].map((alla) => alla.map(({ rad: _rad, ...uppgift }) => uppgift));
  const { tagningar, onadda } = minnsPlanen(uppgifter!, stilla, bekanta!);
  const priser = tagningar.map(({ sekunder }) => prisFor(sekunder, pris));
  // En uppgift utan tagning har inget pris, och då är hela summan okänd.
  const summa = onadda.length > 0 ? null : summera(priser);
  return {
    dealrar, vald,
    plan: {
      lage: filmas.length > 0 ? 'filmas' : raknasFram.length > 0 ? 'raknas' : 'klart',
      tagningar: tagningar.map(({ sekunder, led }, i) => ({
        nr: i + 1, sekunder, pris: priser[i]!, led: led.map(({ id, bara }) => ({ ...raderna.get(id)!, vag: bara === 'vag' })),
      })),
      ingar: ingar.map((rad) => planrad(vagen(rad), rad)),
      raknasFram: raknasFram.map((rad) => planrad(vagen(rad), rad)),
      onadda: onadda.map((id) => raderna.get(id)!),
      antal: tagningar.length,
      sekunder: tagningar.reduce((antal, { sekunder }) => antal + sekunder, 0),
      summa: summa && { ...summa, krediter: priser.reduce((antal, ett) => antal + ett!.krediter, 0) },
      prisLast: pris?.last ?? null,
    },
  };
}
