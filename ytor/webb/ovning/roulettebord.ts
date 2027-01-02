// Övningsbordet för roulette: markerna på duken, snurren och de senaste numren. Ingen React: sidan prenumererar på läget.
import { angra, betala, fyllPa, lagg, nyPase, type Pase, type Slump, webbslump } from '@scout/visning-ovningsspel/motor';
import { nyckel, type Satsning, satsa, type Snurr, snurra, type Stapel } from '@scout/visning-ovningsspel/roulette';
import type { Salong } from '@scout/visning-salong';

export type Hjullage = {
  readonly pase: Pase;
  /** Markerna var slut, och spelaren har fått nya. */
  readonly pafyllt: boolean;
  /** Markern som läggs vid varje tryck på duken. */
  readonly marker: number;
  readonly staplar: readonly Stapel[];
  readonly fas: 'satsa' | 'snurrar' | 'slut';
  readonly snurr: Snurr | null;
  /** Vad snurren gav, utöver insatsen. null medan den pågår, och när ingen har satsat. */
  readonly netto: number | null;
  /** Det senaste först. */
  readonly senaste: readonly number[];
};

export type Roulettebord = {
  las(): Hjullage;
  prenumerera(sag: () => void): () => void;
  valj(marker: number): void;
  satsa(satsning: Satsning): void;
  angra(): void;
  snurra(): Promise<void>;
  /** Kameran är framme vid hjulet. Svaret körs när den går vidare. */
  framme(salong: Salong): () => void;
};

/** Så länge rullar kulan, i sekunder. */
const SEKUNDER = 6.2;
/** Utan rum finns inget hjul att titta på. I millisekunder. */
const UTAN_RUM = 900;
const SA_MANGA = 12;
const vanta = (tid: number): Promise<void> => new Promise((klar) => void setTimeout(klar, tid));

export function skapaRoulettebord(slump: Slump = webbslump(), utanRum = UTAN_RUM): Roulettebord {
  const lyssnare = new Set<() => void>();
  let rum: Salong | null = null;
  let lamnat: (() => void) | null = null;
  /** Varje snurr har egna namn på sina staplar, så att de gamla kan glida bort medan nya läggs. */
  let runda = 0;
  let lage: Hjullage = { pase: nyPase(), pafyllt: false, marker: 100, staplar: [], fas: 'satsa', snurr: null, netto: null, senaste: [] };

  const byt = (nytt: Partial<Hjullage>): void => {
    lage = { ...lage, ...nytt };
    for (const sag of lyssnare) sag();
  };
  const namn = ({ satsning }: Stapel): string => `roulette-${runda}-${nyckel(satsning)}`;
  const laggUt = (stapel: Stapel): void => {
    const punkt = rum?.hjul.falt(stapel.satsning);
    if (rum && punkt) void rum.marker.lagg(namn(stapel), stapel.belopp, punkt, { fran: [punkt[0], 0.16, punkt[2] + 0.5], sekunder: 0.4 });
  };
  /** Staplarna glider till den som sitter vid bordet. */
  const taHem = (staplar: readonly Stapel[]): void => {
    for (const stapel of staplar) {
      const punkt = rum?.hjul.falt(stapel.satsning);
      if (rum && punkt) void rum.marker.flytta(namn(stapel), [punkt[0], 0.1, punkt[2] + 0.6], { sekunder: 0.5, bort: true });
    }
  };
  /** Efter en snurr är duken tom igen. */
  const nyRunda = (): void => {
    rum?.hjul.vann(null);
    taHem(lage.snurr?.vinnare ?? []);
    runda++;
    const pase = fyllPa(lage.pase);
    byt({ pase, pafyllt: pase !== lage.pase, staplar: [], fas: 'satsa', snurr: null, netto: null });
  };

  return {
    las: () => lage,
    prenumerera(sag) {
      lyssnare.add(sag);
      return () => void lyssnare.delete(sag);
    },
    valj: (marker) => byt({ marker }),
    satsa(satsning) {
      if (lage.fas === 'slut') nyRunda();
      if (lage.fas !== 'satsa' || lage.pase.marker < lage.marker) return;
      const staplar = satsa(lage.staplar, satsning, lage.marker);
      byt({ pase: lagg(lage.pase, lage.marker), staplar });
      laggUt(staplar.find((stapel) => nyckel(stapel.satsning) === nyckel(satsning))!);
    },
    angra() {
      if (lage.fas !== 'satsa') return;
      taHem(lage.staplar);
      byt({ pase: angra(lage.pase), staplar: [] });
    },
    async snurra() {
      if (lage.fas === 'slut') nyRunda();
      if (lage.fas !== 'satsa') return;
      const { staplar } = lage;
      const snurr = snurra(staplar, slump);
      byt({ fas: 'snurrar' });
      const gick = new Promise<void>((klar) => (lamnat = klar));
      await Promise.race([rum ? rum.hjul.snurra(snurr.nummer, SEKUNDER) : vanta(utanRum), gick]);
      const { insats } = lage.pase;
      rum?.hjul.vann(snurr.nummer);
      byt({
        fas: 'slut', snurr, netto: insats ? snurr.utbetalt - insats : null,
        pase: betala(lage.pase, snurr.utbetalt), senaste: [snurr.nummer, ...lage.senaste].slice(0, SA_MANGA),
      });
      const vann = new Set(snurr.vinnare.map(namn));
      const forlorade = staplar.map(namn).filter((stapel) => !vann.has(stapel));
      if (forlorade.length) rum?.giv.hamta(forlorade, 'dealern').catch(() => {});
    },
    framme(salong) {
      rum = salong;
      if (lage.fas !== 'slut') lage.staplar.forEach(laggUt);
      if (lage.snurr) salong.hjul.vann(lage.snurr.nummer);
      return () => {
        rum = null;
        // Den som går vidare medan kulan rullar får svaret genast.
        lamnat?.();
        salong.hjul.vann(null);
        salong.hjul.peka(null);
        salong.marker.tom();
      };
    },
  };
}
