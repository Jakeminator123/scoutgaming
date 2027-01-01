// Chefens lista över bolag, bolagets sida och de två felsidorna.
import type { Rattighet } from '@scout/innehall-scener/format';
import type { Lagesord } from '../../delar/spellage.ts';

/** avstangt: spelet är öppet, men bolaget är avstängt och då når ingen det. */
export type Spelord = Lagesord | 'avstangt';

export const lista = {
  rubrik: 'Bolag',
  ingress: 'Allt spel är med demokrediter. Resultatet gäller de senaste 7 dagarna.',
  lage: { namn: 'Läge', aktivt: 'Aktivt', avstangt: 'Avstängt' },
  oppna: 'Öppna spel',
  resultat: 'Resultat 7 dagar',
  nytt: 'Nytt bolag',
} as const;

export const bolaget = {
  titel: 'Bolaget',
  avstangt: 'Bolaget är avstängt. Ingen når dess lobby eller spel.',
  team: 'Team',
  lobbyn: 'Lobbyn',
  spel: {
    rubrik: 'Spel',
    tomt: 'Inga spel än',
    tomtRad: 'När bolaget publicerar ett spel visas det här.',
    sprak: { sv: 'Svenska', en: 'Engelska' },
    rad: (sprak: string, lagst: string, hogst: string) => `${sprak} · ${lagst} till ${hogst}`,
  },
  scener: {
    rubrik: 'Scener',
    rad: 'De här scenerna kan bolaget använda i sina spel.',
    tomt: 'Inga scener än',
    tomtRad: 'Bolaget behöver en scen för att kunna publicera ett spel.',
    /** Under scenens namn, här och i Lägg till. Bolaget ser i stället märket Demo. */
    rattighet: {
      cleared: null,
      unclear: 'Rättigheterna till rörelserna är inte klara. Får bara användas med demokrediter.',
      blocked: 'Scenen får inte användas.',
    } satisfies Record<Rattighet, string | null>,
    taBort: {
      knapp: 'Ta bort',
      fraga: (scen: string) => `Ta bort ${scen}?`,
      foljder: ['Bolaget kan inte välja scenen till något nytt.', 'Spel som redan använder scenen fortsätter som vanligt.'],
    },
  },
} as const;

/** När en scen läggs till eller tas bort. Resten av meningarna är kontots. */
export const scenfel = {
  nekad: 'Bolagets scener går inte att ändra just nu. Läs in sidan igen.',
  saknas: 'Scenen eller bolaget finns inte längre. Läs in sidan igen.',
  borttaget: 'Bolaget är borttaget och går inte att ändra.',
  scen_ej_godkand: 'Scenen får inte användas. Läs in sidan igen.',
} as const;

/** Svaret kom inte fram. Då är knappen låst tills sidan är läst igen. */
export const oklart = { besked: 'Kunde inte bekräftas. Läs in sidan igen och se om det blev gjort.', knapp: 'Läs in igen' } as const;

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

/** Kontrollera kortleken, när bolaget, spelet eller kortleken inte finns. */
export const kortlekenSaknas = {
  titel: 'Kortleken finns inte',
  rubrik: ['Kortleken', 'finns inte'],
  ingress: 'Spelet kan vara borttaget, eller så är adressen fel.',
  tillbaka: 'Till Bolag',
} as const;

export const fel = {
  rubrik: ['Sidan kunde', 'inte läsas'],
  ingress: 'Inget har ändrats. Vänta en stund och försök igen.',
  igen: 'Försök igen',
  hem: 'Till startsidan',
} as const;
