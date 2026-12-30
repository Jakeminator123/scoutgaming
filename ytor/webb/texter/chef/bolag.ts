// Chefens lista över bolag, bolagets sida och de två felsidorna.
import type { Lagesord } from '../../delar/spellage.ts';

/** avstangt: spelet är öppet, men bolaget är avstängt och då når ingen det. */
export type Spelord = Lagesord | 'avstangt';

export const lista = {
  rubrik: 'Bolag',
  ingress: 'Allt spel är med demokrediter. Resultatet gäller de senaste 7 dagarna.',
  lage: { namn: 'Läge', aktivt: 'Aktivt', avstangt: 'Avstängt' },
  oppna: 'Öppna spel',
  resultat: 'Resultat 7 dagar',
} as const;

export const bolaget = {
  titel: 'Bolaget',
  avstangt: 'Bolaget är avstängt. Ingen når dess lobby eller spel.',
  lobbyn: 'Lobbyn',
  spel: {
    rubrik: 'Spel',
    tomt: 'Inga spel än',
    tomtRad: 'När bolaget publicerar ett spel visas det här.',
    sprak: { sv: 'Svenska', en: 'Engelska' },
    rad: (sprak: string, lagst: string, hogst: string) => `${sprak} · ${lagst} till ${hogst}`,
  },
  resultat: {
    rubrik: 'Resultat',
    rad: 'De senaste 7 dagarna. Allt spel är med demokrediter.',
    tal: { insats: 'Insats', ater: 'Utbetalning', netto: 'Resultat', rundor: 'Rundor' },
  },
  scener: {
    rubrik: 'Scener',
    rad: 'De här scenerna kan bolaget använda i sina spel.',
    tomt: 'Inga scener än',
    tomtRad: 'Bolaget behöver en scen för att kunna publicera ett spel.',
  },
} as const;

export const spelord: Readonly<Record<Spelord, string>> = {
  oppet: 'Öppet',
  pausat: 'Pausat av bolaget',
  pausat_av_scout: 'Pausat av Scout',
  pausat_radering: 'Pausat, dealern tas bort',
  inte_oppnat: 'Inte öppnat',
  avstangt: 'Avstängt',
};

export const olast = 'Kunde inte läsas';

export const saknas = {
  titel: 'Bolaget finns inte',
  rubrik: ['Bolaget', 'finns inte'],
  ingress: 'Det kan vara borttaget, eller så är adressen fel.',
  tillbaka: 'Till Bolag',
} as const;

export const fel = {
  rubrik: ['Sidan kunde', 'inte läsas'],
  ingress: 'Inget har ändrats. Vänta en stund och försök igen.',
  igen: 'Försök igen',
  hem: 'Till startsidan',
} as const;
