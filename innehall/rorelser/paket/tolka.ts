// Tolkar paketets id:n till handling och mål. Det här är den enda filen som känner paketets namnskick, och den stryks den dag
// paketet säger handling och mål i egna fält.
//
// Ett okänt id ger inget. Handlingen gissas aldrig ur ställningarna filmen går mellan: många handlingar börjar och slutar i
// vilan.
import type { HandNr, Plats } from '@scout/innehall-bord/format';
import type { Mal } from './format.ts';
import type { Paketfilm, Paketpos } from './las.ts';

export type Tolkning = { readonly handling: string; readonly mal?: Mal };

const FASTA: ReadonlyMap<string, string> = new Map([
  ['samla-start', 'samla-in'],
  ['samla-slut', 'samla-in'],
  ['till-skon', 'till-skon'],
  ['avslappnad-till-skon', 'till-skon'],
  ['hem', 'fran-skon'],
  ['drag', 'dra-kort'],
  ['svep-till-skon', 'svep'],
  ['vand-eget', 'vand-kort'],
  ['titta', 'titta'],
  ['forsakring', 'erbjud-forsakring'],
  ['vila-andas', 'vila'],
  ['avslappnad-vilar', 'vila'],
  ['avslappnad-ser-sig-om', 'vila'],
  ['avslappnad-sjunker-ner', 'vila'],
]);

/** Grupperna är målets fält. Plats 1–7 och hand 1–4 är formatets gränser: ett annat tal gör id:t okänt. */
const MONSTER: readonly (readonly [RegExp, string])[] = [
  [/^P(?<plats>[1-7])H(?<hand>[1-4])C(?<kort>[1-9]\d?)$/, 'ge-kort'],
  [/^DC(?<kort>[1-9]\d?)$/, 'ge-kort'],
  [/^split-P(?<plats>[1-7])H(?<hand>[1-4])$/, 'dela'],
  [/^samla-P(?<plats>[1-7])$/, 'samla-in'],
  [/^peka-[a-z]+-p(?<plats>[1-7])$/, 'peka'],
  [/^ratta-p(?<plats>[1-7])c(?<kort>[1-9]\d?)$/, 'ratta-kort'],
  [/^marker-[a-z]+-(?<riktning>ut|in)-p(?<plats>[1-7])$/, 'marker'],
  [/^forsakring-(?<riktning>ut|in)-p(?<plats>[1-7])$/, 'forsakring'],
];

export function tolka(id: string): Tolkning | null {
  const fast = FASTA.get(id);
  if (fast) return { handling: fast };
  for (const [monster, handling] of MONSTER) {
    const { plats, hand, kort, riktning } = monster.exec(id)?.groups ?? {};
    if (!plats && !kort) continue;
    return {
      handling,
      mal: {
        ...(plats && { plats: Number(plats) as Plats }),
        ...(hand && { hand: Number(hand) as HandNr }),
        ...(kort && { kort: Number(kort) }),
        ...(riktning && { riktning: riktning as 'ut' | 'in' }),
      },
    };
  }
  return null;
}

/**
 * Filmens handling och mål. Ett givet kort som börjar där kortet redan ligger är handens väg därifrån. Säger id:t ett annat
 * kort än ställningen filmen börjar eller slutar i är filmen otolkad.
 */
export function tolkaFilm(film: Pick<Paketfilm, 'id' | 'fran' | 'till'>, poser: ReadonlyMap<string, Pick<Paketpos, 'mal'>>): Tolkning | null {
  const tolkad = film.id === undefined ? null : tolka(film.id);
  if (tolkad?.handling !== 'ge-kort') return tolkad;
  const { mal } = tolkad;
  const [fran, till] = [poser.get(film.fran)?.mal, poser.get(film.till)?.mal];
  for (const lagt of [fran, till]) {
    if (lagt && (lagt.plats !== mal?.plats || lagt.hand !== mal?.hand || lagt.kort !== mal?.kort)) return null;
  }
  return fran ? { ...tolkad, handling: 'hand-hem' } : tolkad;
}
