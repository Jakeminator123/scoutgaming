// Ren kod: perioderna i rapporten och listorna, och summan per valuta. Belopp är hela ören, och två valutor läggs aldrig ihop.
import type { Ekonomirad, Period } from '@scout/grund-planbok/rapport';

export type Dagar = 7 | 30;

export const DYGN = 24 * 60 * 60 * 1000;

/** Hela UTC-dygn till och med i dag, som planbokens dagar. fore är lika lång och slutar vid samma klockslag, så att i dag jämförs rätt. */
export function perioder(nu: Date, dagar: Dagar): { nu: Period; fore: Period } {
  const idag = Math.floor(nu.getTime() / DYGN) * DYGN;
  const fran = idag - (dagar - 1) * DYGN;
  const bakat = (tid: number) => new Date(tid - dagar * DYGN);
  return { nu: { fran: new Date(fran), till: nu }, fore: { fran: bakat(fran), till: bakat(nu.getTime()) } };
}

/** Samma sju dagar i chefens lista, på bolagets kort och i rapporten. */
export function veckan(nu: Date): Period {
  return perioder(nu, 7).nu;
}

/** En rad per valuta, i bokstavsordning. En runda hör till ett spel och en dag, så rundorna går att lägga ihop. */
export function perValuta(rader: readonly Ekonomirad[]): readonly Ekonomirad[] {
  return [...Map.groupBy(rader, ({ valuta }) => valuta)]
    .map(([valuta, egna]) => {
      const [rundor, insats, ater] = [lagg(egna, 'rundor'), lagg(egna, 'insats'), lagg(egna, 'ater')];
      return { valuta, rundor, insats, ater, netto: insats - ater };
    })
    .sort((a, b) => (a.valuta < b.valuta ? -1 : 1));
}

/** Summan av ett fält. Ett tal som inte är helt eller är för stort stoppar den: en avrundad summa får aldrig visas. */
export function lagg<F extends string>(rader: readonly Readonly<Record<F, number>>[], falt: F): number {
  return rader.reduce((summa, { [falt]: tal }) => {
    if (!Number.isSafeInteger(tal) || !Number.isSafeInteger(summa + tal)) throw new RangeError('Summan är inte hela ören');
    return summa + tal;
  }, 0);
}
