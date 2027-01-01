// Dealerns sparade klipp i steg 4: vilka som hör till ett led i Rundan, och vilka rörelser handen ska gå utan. Ren kod.
import type { Uppgift } from '@scout/innehall-rorelsescheman/format';
import type { Dealerkarta, Klipprad } from '../../../klippvalsrutter.ts';
import type { Handrad } from './handtyper.ts';

/** Samma handling och samma mål som i valet: ett fält som saknas är inte samma sak som hand 1. */
export const passar = ({ handling, mal }: Uppgift) => (rad: Uppgift): boolean =>
  rad.handling === handling && (['plats', 'hand', 'kort', 'riktning'] as const).every((falt) => rad.mal[falt] === mal[falt]);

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

/**
 * Filerna i `listans` som handen går utan: dockans rörelser som är bortvalda. Ett eget klipp utan fil har inget att visa, så det
 * ersätter inte listans rörelse: den spelas tills den själv väljs bort. Är varje rörelse som dealern har till kortet bortvald går
 * handen också utan listans andra vägar dit. Annars hade den bytt till en som hon inte har.
 */
export function bortvalda(rader: readonly Klipprad[], listans: readonly Handrad[]): ReadonlySet<string> {
  const spelbara = rader.filter(({ fil }) => fil !== null);
  const bort = spelbara.filter(({ val }) => val === 'bortvald');
  const utan = bort.map(({ kort }) => passar(kort)).filter((hit) => spelbara.every(({ kort, val }) => val === 'bortvald' || !hit(kort)));
  return new Set([...bort.flatMap(({ fil }) => fil ?? []), ...listans.filter((rad) => utan.some((hit) => hit(rad))).map(({ fil }) => fil)]);
}

/** Förvalet går inte att spela här, så handen tar listans rörelse så länge. */
export const spelarListans = (rader: readonly Klipprad[]): boolean =>
  rader.some(({ fil, val }) => fil === null && val === 'forval') && rader.some(({ fil, val }) => fil !== null && val !== 'bortvald');
