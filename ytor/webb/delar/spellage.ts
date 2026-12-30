// Ren kod: spelets läge som ett ord, lika för chefen och bolaget. Texten till ordet står i ytans texter.
import type { lasBolagetsSpel, Spel } from '@scout/grund-publicering';

/** Ett spel i bolagets lista, med det som är publicerat nu. */
export type Bolagetsspel = Awaited<ReturnType<typeof lasBolagetsSpel>>[number];
export type Lagesord = 'oppet' | 'pausat' | 'pausat_av_scout' | 'pausat_radering' | 'inte_oppnat';

const PAUSAT: Readonly<Record<NonNullable<Spel['pausadAv']>, Lagesord>> = {
  operator: 'pausat',
  scout: 'pausat_av_scout',
  erasure: 'pausat_radering',
};

/** Bara live är öppet. Ett borttaget spel står aldrig i listorna. */
export function spellage({ lage, pausadAv }: Pick<Spel, 'lage' | 'pausadAv'>): Lagesord {
  if (lage === 'live') return 'oppet';
  if (lage === 'paused') return pausadAv === null ? 'pausat' : PAUSAT[pausadAv];
  return 'inte_oppnat';
}
