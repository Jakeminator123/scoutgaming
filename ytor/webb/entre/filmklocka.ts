// Filmens klocka: hur långt filmen har gått, och vilken del som visas. Ingen React och inget rum.
import { FILMDELAR, filmdelVid, FILMSLUT } from '@scout/visning-salong/filmdelar';

export type Filmlage = {
  /** Numret på delen som visas. */
  readonly del: number;
  /** `gar`, `star` (pausad) eller `slut`. */
  readonly lage: 'gar' | 'star' | 'slut';
};

export type Filmklocka = {
  /** Sekunder från början. */
  tid(): number;
  las(): Filmlage;
  prenumerera(sag: () => void): () => void;
  /** Tiden går. Händer inget när filmen är pausad eller slut. */
  steg(sekunder: number): void;
  /** Hoppar till en del och går vidare därifrån. */
  hoppa(del: number): void;
  /** Pausar eller går vidare. Från slutet börjar den om. */
  vaxla(): void;
  /** Direkt till slutet. */
  slut(): void;
  /** Hur stor del av varje filmdel som har gått, 0 till 1. */
  andelar(): readonly number[];
};

export function skapaFilmklocka(): Filmklocka {
  const lyssnare = new Set<() => void>();
  let tid = 0;
  let nu: Filmlage = { del: 0, lage: 'gar' };

  const satt = (nyTid: number, lage: Filmlage['lage']): void => {
    tid = Math.min(FILMSLUT, nyTid);
    const nytt: Filmlage = { del: filmdelVid(tid), lage: tid >= FILMSLUT ? 'slut' : lage };
    if (nytt.del === nu.del && nytt.lage === nu.lage) return;
    nu = nytt;
    for (const sag of lyssnare) sag();
  };

  return {
    tid: () => tid,
    las: () => nu,
    prenumerera(sag) {
      lyssnare.add(sag);
      return () => void lyssnare.delete(sag);
    },
    steg(sekunder) {
      if (nu.lage === 'gar') satt(tid + sekunder, 'gar');
    },
    hoppa: (del) => satt(FILMDELAR[del]!.start, 'gar'),
    vaxla() {
      if (nu.lage === 'slut') satt(0, 'gar');
      else satt(tid, nu.lage === 'gar' ? 'star' : 'gar');
    },
    slut: () => satt(FILMSLUT, 'slut'),
    andelar: () =>
      FILMDELAR.map(({ start }, nr) => {
        const slut = FILMDELAR[nr + 1]?.start ?? FILMSLUT;
        return Math.min(1, Math.max(0, (tid - start) / (slut - start)));
      }),
  };
}
