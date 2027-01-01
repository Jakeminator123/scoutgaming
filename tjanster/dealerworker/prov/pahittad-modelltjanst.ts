// En modelltjänst i minnet, som proven styr på samma sätt som filmtjänsten. Den slår aldrig ihop två beställningar med samma
// referens: då hade ett dubbelt köp sett rätt ut.
import type { Koder } from '@scout/grund-jobb';
import type { Modelledning, Modellfraga } from '../leverantor/modell.ts';
import type { Satt } from './pahittad-filmtjanst.ts';

export type { Satt } from './pahittad-filmtjanst.ts';

type Bestallning = { readonly uppgift: string; readonly referens: string; readonly recept: Koder; readonly filer: readonly string[] };
/** leverans är filerna som tjänsten har gjort. antal är talet som den säger, och utan ett eget är det så många de är. */
type Utfall = { readonly status: string; readonly krediter: unknown; readonly leverans?: readonly Uint8Array[]; readonly antal?: unknown };
type Rad = Bestallning & { utfall: Utfall; borta: boolean };
type Vad = Modellfraga['vad'];

export function pahittadModelltjanst(): {
  ledning: Modelledning;
  /** Hur nästa frågor av ett slag besvaras, i ordning. Utan regel svarar tjänsten rätt. */
  styr(vad: Vad, ...satt: Satt[]): void;
  /** Varje beställning som någonsin har tagits emot, också de raderade. filer är id:na på det som skickades. */
  bestallningar(): readonly Bestallning[];
  /** Så många gånger frågan har ställts, också när den aldrig kom fram. */
  fragor(vad: Vad): number;
  /** Tills dess pågår beställningen. Får göras om. */
  slutfor(uppgift: string, utfall: Utfall): void;
} {
  const rader: Rad[] = [];
  const regler: Record<Vad, Satt[]> = { bestall: [], leta: [], hamta: [], radera: [], fil: [] };
  const antal: Record<Vad, number> = { bestall: 0, leta: 0, hamta: 0, radera: 0, fil: 0 };
  const finns = (uppgift: string): Rad | undefined => rader.find((rad) => rad.uppgift === uppgift && !rad.borta);

  function gor(fraga: Modellfraga): { status: number; kropp: unknown } {
    if (fraga.vad === 'bestall') {
      const uppgift = `uppgift-${rader.length + 1}`;
      const filer = fraga.filer.map(({ id }) => id);
      rader.push({ uppgift, referens: fraga.referens, recept: fraga.recept, filer, utfall: { status: 'IN_PROGRESS', krediter: undefined }, borta: false });
      return { status: 200, kropp: { id: uppgift } };
    }
    if (fraga.vad === 'leta') {
      const traffar = rader.filter((rad) => rad.referens === fraga.referens && !rad.borta);
      return { status: 200, kropp: { bestallningar: traffar.map(({ uppgift, referens }) => ({ id: uppgift, referens })) } };
    }
    const rad = finns(fraga.uppgift);
    const { status, krediter, leverans = [], antal: sagt = leverans.length } = rad?.utfall ?? { status: '', krediter: undefined };
    const fil = fraga.vad === 'fil' ? leverans[fraga.nr] : undefined;
    if (!rad || (fraga.vad === 'fil' && !fil)) return { status: 404, kropp: { error: 'finns inte' } };
    if (fraga.vad === 'fil') return { status: 200, kropp: fil };
    if (fraga.vad === 'radera') {
      rad.borta = true;
      return { status: 204, kropp: null };
    }
    return { status: 200, kropp: { id: rad.uppgift, status, consumed_credits: krediter, filer: sagt } };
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
    slutfor(uppgift, utfall) {
      const rad = finns(uppgift);
      if (!rad) throw new Error('beställningen finns inte');
      rad.utfall = utfall;
    },
  };
}
