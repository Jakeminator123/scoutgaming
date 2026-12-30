// Ren kod: de senaste sju dygnen, och summan per valuta. Belopp är hela ören, och två valutor läggs aldrig ihop.
import type { Ekonomirad, Period } from '@scout/grund-planbok/rapport';

const DYGN = 24 * 60 * 60 * 1000;

/** Sju dygn bakåt från nu, inte från midnatt. */
export function veckan(nu: Date): Period {
  return { fran: new Date(nu.getTime() - 7 * DYGN), till: nu };
}

/** En rad per valuta, i bokstavsordning. En runda hör till ett spel och en dag, så rundorna går att lägga ihop. */
export function perValuta(rader: readonly Ekonomirad[]): readonly Ekonomirad[] {
  return [...Map.groupBy(rader, ({ valuta }) => valuta)]
    .map(([valuta, egna]) => {
      const summa = (falt: 'rundor' | 'insats' | 'ater') => egna.reduce((hittills, rad) => plus(hittills, rad[falt]), 0);
      const [insats, ater] = [summa('insats'), summa('ater')];
      return { valuta, rundor: summa('rundor'), insats, ater, netto: insats - ater };
    })
    .sort((a, b) => (a.valuta < b.valuta ? -1 : 1));
}

/** Ett tal som inte är helt eller är för stort stoppar summan. En avrundad summa får aldrig visas. */
function plus(a: number, b: number): number {
  if (!Number.isSafeInteger(b) || !Number.isSafeInteger(a + b)) throw new RangeError('Summan är inte hela ören');
  return a + b;
}
