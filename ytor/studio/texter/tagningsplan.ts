// Orden på tagningsplanen. Vad dealern gör i en rad heter detsamma som i steg 4, och står i film.ts.
import type { HandNr, Plats } from '@scout/innehall-bord/format';
import type { Belopp } from '@scout/innehall-filmklipp/tagningspris';
import type { Klippmal, Uppgift } from '@scout/innehall-rorelsescheman/format';
import { antal, belopp, usd } from '@scout/visning-utseende/belopp';
import type { Planlage, Planrad } from '../tagningsplanen.ts';
import { direktiv } from './direktiv.ts';
import { film } from './film.ts';
import { vagtext } from './gra-studio.ts';
import { stamningsord } from './stamningar.ts';

const OKANT = 'Okänt';
const DELEN: Readonly<Record<NonNullable<Planrad['del']>, string>> = { borjan: ', början', slut: ', slutet', byte: ' och byter ställning' };
/** Beskedet när inget är kvar att filma. Alla klipp finns först när också korten är framräknade. */
const INGET_KVAR: Readonly<Record<Exclude<Planlage, 'filmas'>, { readonly rubrik: string; readonly rad: string }>> = {
  raknas: { rubrik: 'Alla tagningar är filmade', rad: 'Nu återstår korten som räknas fram.' },
  klart: { rubrik: 'Allt är klart', rad: 'Dealern har alla klipp som en vanlig runda behöver.' },
};
const lista = new Intl.ListFormat('sv-SE', { type: 'conjunction' });
const dagen = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'long', timeZone: 'UTC' });

export const tagningsplan = {
  rubrik: 'Tagningsplan',
  ingress: 'Vilka tagningar en filmdealer behöver för en vanlig runda, vad dealern gör i dem och vad filmen skulle kosta.',
  valj: 'Välj dealer',
  nyDealer: 'En ny dealer',

  saknas: { rubrik: 'Dealern finns inte', rad: 'Välj en av dealrarna ovanför. Bara en filmdealer har en tagningsplan.' },
  ingetKvar: INGET_KVAR,

  tagningar: (tal: number): string => (tal === 1 ? 'Tagning' : 'Tagningar'),
  sekunder: (tal: number): string => (tal === 1 ? 'Sekund film' : 'Sekunder film'),
  priset: 'Pris',
  krediter: (tal: number): string => (tal === 1 ? '1 kredit' : `${antal(tal)} krediter`),
  /** Ett pris som inte går att räkna är okänt, aldrig 0. */
  pris: (summa: Belopp | null): string => (summa === null ? OKANT : summa.valuta === 'USD' ? usd(summa.minsta) : belopp(summa.minsta, summa.valuta)),
  uppgift: 'Priset är en uppgift. Inget köps här.',
  last: (dag: string): string => `Priset lästes den ${dagen.format(new Date(dag))}.`,
  inteMed: 'Bilder och omtagningar är inte med.',

  planen: { rubrik: 'Tagningarna', rad: 'En tagning filmas i ett svep. Dealern gör allt i den här ordningen.' },
  tagning: (nr: number): string => `Tagning ${nr}`,
  langd: (tal: number): string => (tal === 1 ? '1 sekund' : `${antal(tal)} sekunder`),
  /** Gör en annan rad i planen samma sak på en annan väg står vägen efter, med samma ord som där en tagning laddas upp. */
  vad: ({ handling, mal: { plats, hand, kort, riktning, franHand }, del, mellan }: Uppgift & Pick<Planrad, 'del' | 'mellan'>): string =>
    film.vad({ handling, plats: (plats ?? null) as Plats | null, hand: (hand ?? null) as HandNr | null, kort: kort ?? null, riktning: riktning ?? null, franHand: franHand ?? null }) +
    (del === null ? '' : DELEN[del]) + (mellan === null ? '' : ` (${vagtext({ slag: 'mellan', ...mellan })})`),
  vagen: 'Bara för att komma vidare till nästa. Klippet används inte.',
  ingetDirektiv: 'Inget direktiv',
  stamning: (stamning: string): string => `Stämning: ${stamningsord(stamning)}`,
  lugn: direktiv.lugn,

  onadda: { rubrik: 'Går inte att planera', rad: 'De här klippen passar inte i någon tagning. Därför är hela priset okänt.' },

  ingar: { rubrik: 'Ingår i andra rörelser', rad: 'De här filmas inte för sig. Dealern gör dem som en del av rörelserna i tagningarna.' },

  framraknade: {
    rubrik: 'Kort som räknas fram',
    rad: 'De här filmas inte. De görs ur filmen av ett annat kort på samma plats. Måste handen flyttas för långt kan ett kort behöva en egen film.',
    /** En rad per plats, med korten i ordning. */
    rader: (rader: readonly { readonly mal: Klippmal }[]): string[] =>
      [...Map.groupBy(rader, ({ mal }) => mal.plats)].map(([plats, korten]) =>
        `${plats === undefined ? 'Dealern' : `Plats ${plats}`}: kort ${lista.format(korten.map(({ mal }) => String(mal.kort ?? OKANT.toLowerCase())))}`),
  },
} as const;
