// En rad per spelare med hand i rundan: vad som drogs och vad som går tillbaka. Ren kod.
import type { Hand } from '../kontrakt/lage.ts';

/**
 * hander är de före collect och utbetalningar kärnans effekter. Raderna är sorterade på spelarens id, och den som
 * förlorade allt får också en rad, med ater 0. Det räknas inget nytt här: kärnan har redan avgjort varje belopp.
 */
export function avrakningsrader<H extends Hand>({ hander, agare, utbetalningar }: {
  hander: readonly H[]; agare: readonly (string | null)[]; utbetalningar: readonly { box: number; amount: number }[];
}): readonly { spelarId: string; insats: number; ater: number; hander: readonly H[] }[] {
  const spelare = [...new Set(hander.map(({ box }) => agare[box]).filter((vem) => vem != null))].sort();
  return spelare.map((spelarId) => {
    const egna = hander.filter(({ box }) => agare[box] === spelarId);
    return {
      spelarId,
      // Dubblingen och delningen ligger redan i handens stake.
      insats: egna.reduce((summa, { stake, pp, tp, insured }) => summa + stake + pp + tp + insured, 0),
      ater: utbetalningar.filter(({ box }) => agare[box] === spelarId).reduce((summa, { amount }) => summa + amount, 0),
      hander: egna,
    };
  });
}
