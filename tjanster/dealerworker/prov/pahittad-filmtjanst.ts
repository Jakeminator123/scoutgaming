// En filmtjänst i minnet, som proven styr. Den slår aldrig ihop två beställningar med samma referens: då hade ett dubbelt
// köp sett rätt ut.
import type { Koder } from '@scout/grund-jobb';
import type { Fraga, Ledning } from '../leverantor/film.ts';

/**
 * Hur en fråga besvaras:
 * - tappa: tjänsten gör det den ombads, men svaret försvinner.
 * - bryt: frågan kommer aldrig fram.
 * - svara: just det här svaret. mottagen säger om tjänsten också gjorde det den ombads.
 * - hall: svaret kommer först när tills är klar, också om klienten har gett upp. mottagen säger om tjänsten gör det den
 *   ombads före eller efter väntan.
 */
export type Satt =
  | { readonly satt: 'tappa' }
  | { readonly satt: 'bryt' }
  | { readonly satt: 'svara'; readonly status: number; readonly kropp?: unknown; readonly mottagen?: boolean }
  | { readonly satt: 'hall'; readonly tills: Promise<unknown>; readonly mottagen: 'fore' | 'efter' };

type Bestallning = { readonly uppgift: string; readonly referens: string; readonly recept: Koder; readonly filer: readonly string[] };
type Rad = Bestallning & { status: string; krediter?: unknown; borta: boolean };

export function pahittadFilmtjanst(): {
  ledning: Ledning;
  /** Hur nästa frågor av ett slag besvaras, i ordning. Utan regel svarar tjänsten rätt. */
  styr(vad: Fraga['vad'], ...satt: Satt[]): void;
  /** Varje beställning som någonsin har tagits emot, också de raderade. */
  bestallningar(): readonly Bestallning[];
  /** Så många gånger frågan har ställts, också när den aldrig kom fram. */
  fragor(vad: Fraga['vad']): number;
  slutfor(uppgift: string, svar: { status: string; krediter: unknown }): void;
} {
  const rader: Rad[] = [];
  const regler: Record<Fraga['vad'], Satt[]> = { bestall: [], leta: [], hamta: [], radera: [] };
  const antal: Record<Fraga['vad'], number> = { bestall: 0, leta: 0, hamta: 0, radera: 0 };
  const finns = (uppgift: string): Rad | undefined => rader.find((rad) => rad.uppgift === uppgift && !rad.borta);

  function gor(fraga: Fraga): { status: number; kropp: unknown } {
    if (fraga.vad === 'bestall') {
      const uppgift = `uppgift-${rader.length + 1}`;
      rader.push({ uppgift, referens: fraga.referens, recept: fraga.recept, filer: fraga.filer.map(({ id }) => id), status: 'RUNNING', borta: false });
      return { status: 200, kropp: { id: uppgift } };
    }
    if (fraga.vad === 'leta') {
      const traffar = rader.filter((rad) => rad.referens === fraga.referens && !rad.borta);
      return { status: 200, kropp: { bestallningar: traffar.map(({ uppgift, referens }) => ({ id: uppgift, referens })) } };
    }
    const rad = finns(fraga.uppgift);
    if (!rad) return { status: 404, kropp: { error: 'finns inte' } };
    if (fraga.vad === 'radera') {
      rad.borta = true;
      return { status: 204, kropp: null };
    }
    return { status: 200, kropp: { id: rad.uppgift, status: rad.status, ...(rad.krediter !== undefined && { cost: { credits: rad.krediter } }) } };
  }

  return {
    async ledning(fraga) {
      antal[fraga.vad] += 1;
      const regel = regler[fraga.vad].shift();
      if (!regel) return gor(fraga);
      if (regel.satt === 'svara') {
        if (regel.mottagen) gor(fraga);
        return { status: regel.status, kropp: regel.kropp };
      }
      if (regel.satt === 'hall') {
        const fore = regel.mottagen === 'fore' ? gor(fraga) : null;
        await regel.tills;
        return fore ?? gor(fraga);
      }
      if (regel.satt === 'tappa') gor(fraga);
      throw new Error('anslutningen bröts');
    },
    styr: (vad, ...satt) => void regler[vad].push(...satt),
    bestallningar: () => rader.map(({ uppgift, referens, recept, filer }) => ({ uppgift, referens, recept, filer })),
    fragor: (vad) => antal[vad],
    slutfor(uppgift, { status, krediter }) {
      const rad = finns(uppgift);
      if (!rad) throw new Error('beställningen finns inte');
      Object.assign(rad, { status, krediter });
    },
  };
}
