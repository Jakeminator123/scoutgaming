// Namnens ordning i varje lista: svensk bokstavsordning, och tal som tal, så att Bord 2 står före Bord 10.
const SVENSK = new Intl.Collator('sv', { numeric: true });

/** z står före å, å före ä och ä före ö. */
export const jamforNamn = (a: string, b: string): number => SVENSK.compare(a, b);

/** En kopia i namnordning. Lika namn står i nyckelns ordning, så att svaret är detsamma varje gång. */
export function iNamnordning<T extends { namn: string }>(rader: readonly T[], nyckel: (rad: T) => string): T[] {
  return rader.toSorted((a, b) => jamforNamn(a.namn, b.namn) || (nyckel(a) < nyckel(b) ? -1 : 1));
}
