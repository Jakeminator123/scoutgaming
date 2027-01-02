// Dealerns sparade klipp i steg 4: vilka som hör till ett led i Rundan, och vilka rörelser handen ska gå utan. Ren kod.
import type { Uppgift } from '@scout/innehall-rorelsescheman/format';
import type { Dealerkarta, Klipprad } from '../../../klippvalsrutter.ts';
import type { Handrad } from './handtyper.ts';

/** Samma handling och samma mål som i valet: ett fält som saknas är inte samma sak som hand 1. Källhanden hör till målet. */
export const passar = ({ handling, mal }: Uppgift) => (rad: Uppgift): boolean =>
  rad.handling === handling && (['plats', 'hand', 'kort', 'riktning', 'franHand'] as const).every((falt) => rad.mal[falt] === mal[falt]);

/** Dockan är en enda, och väljs som ett slag. En filmdealer väljs med sitt id. Null när hon inte är inlagd. */
export const dealernsKarta = (kartor: readonly Dealerkarta[], vald: string): Dealerkarta | null =>
  kartor.find(({ dealer: { id, slag } }) => (slag === 'docka' ? vald === 'docka' : id === vald)) ?? null;

/** Ett klippkort på kartan, med dealerns klipp på det. Utan klipp är det inte inlagt, och då finns inget att välja. */
export type Ledkort = { readonly fran: string; readonly till: string; readonly rader: readonly Klipprad[] };

/**
 * Korten att visa på ledet: det som spelades först, också när det inte är inlagt, och sedan de andra som dealern har klipp på. Ett
 * klipp som är flyttat hör till kortet det ligger på.
 */
export function ledkorten(led: Uppgift, spelat: Pick<Handrad, 'fran' | 'till'> | undefined, dealerns: readonly Klipprad[]): readonly Ledkort[] {
  const korten = new Map<string, { fran: string; till: string; rader: Klipprad[] }>();
  const kortet = (fran: string, till: string): Klipprad[] => {
    const nyckel = `${fran} ${till}`;
    if (!korten.has(nyckel)) korten.set(nyckel, { fran, till, rader: [] });
    return korten.get(nyckel)!.rader;
  };
  if (spelat) kortet(spelat.fran.namn, spelat.till.namn);
  for (const rad of dealerns) if (passar(led)(rad.kort)) kortet(rad.kort.fran, rad.kort.till).push(rad);
  return [...korten.values()];
}

/** Kortet: handlingen, målet och ankarnas namn. */
const kortet = ({ handling, mal: { plats, hand, kort, riktning, franHand } }: Uppgift, fran: string, till: string): string =>
  JSON.stringify([handling, plats, hand, kort, riktning, franHand, fran, till]);

/**
 * Filerna i `handens` rader som handen går utan. Det räknas per kort och fil: en rörelse spelas på kortet där klippet ligger nu, och
 * bara där. På varje kort spelas förvalet, och har förvalet ingen fil den första rörelsen som inte är bortvald. Ett eget klipp utan
 * fil har inget att visa, så det ersätter inte listans rörelse: den spelas tills den själv väljs bort. En rad vars klipp inte är
 * inlagt hos dealern spelas som förut.
 *
 * Är varje rörelse som dealern har till ett mål bortvald går handen också utan listans andra vägar dit. Annars hade den bytt till en
 * som hon inte har. Det gäller målet där det bortvalda klippet ligger nu: ett flyttat klipp lämnar kortet det kom ifrån i fred.
 */
export function bortvalda(rader: readonly Klipprad[], handens: readonly Handrad[]): ReadonlySet<string> {
  const spelbara = rader.filter(({ fil }) => fil !== null);
  const kvar = spelbara.filter(({ val }) => val !== 'bortvald');
  const inlagda = new Set(spelbara.map(({ fil }) => fil));
  /** Filen som spelas på varje kort. */
  const spelas = new Map<string, string>();
  for (const { kort, fil } of [...kvar.filter(({ val }) => val === 'forval'), ...kvar]) {
    const nyckel = kortet(kort, kort.fran, kort.till);
    if (!spelas.has(nyckel)) spelas.set(nyckel, fil!);
  }
  const utan = spelbara.filter(({ val }) => val === 'bortvald').map(({ kort }) => passar(kort)).filter((hit) => kvar.every(({ kort }) => !hit(kort)));
  const gar = (rad: Handrad): boolean =>
    (!inlagda.has(rad.fil) || spelas.get(kortet(rad, rad.fran.namn, rad.till.namn)) === rad.fil) && !utan.some((hit) => hit(rad));
  // Filen är handens nyckel. Den är borta först när ingen rad med den går att spela.
  return new Set([...Map.groupBy(handens, ({ fil }) => fil)].filter(([, med]) => !med.some(gar)).map(([fil]) => fil));
}

/**
 * Det som Spela en hel hand går utan, för dealern som är vald. En filmdealers klipp ändras först när en ny version är låst, och
 * utan en inlagd dealer finns inget val att följa: då är inget borta.
 */
export const handensBort = ({ karta, medFilm, rader }: { karta: Dealerkarta | null; medFilm: boolean; rader: readonly Handrad[] }): ReadonlySet<string> =>
  bortvalda(medFilm ? [] : karta?.rader ?? [], rader);

/** Förvalet går inte att spela här, så handen tar listans rörelse så länge. */
export const spelarListans = (rader: readonly Klipprad[]): boolean =>
  rader.some(({ fil, val }) => fil === null && val === 'forval') && rader.some(({ fil, val }) => fil !== null && val !== 'bortvald');
