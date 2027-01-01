// Kontrollera kortleken. Orden är lika hos chefen och hos bolaget, utom vem man hör av sig till när något är fel.
import type { Skoredovisning } from '@scout/spel-blackjack/kontrakt/skoredovisning';
import type { Kortleksyta } from '../delar/spelservern.ts';

export const kortleken = {
  /** Länken vid spelet, och sidans rubrik. */
  rubrik: 'Kontrollera kortleken',
  ingress: 'Varje kortlek låses innan första kortet delas. När den är slut går det att kontrollera att ingen har ändrat den.',
  tillbaka: 'Tillbaka',

  listan: { rubrik: 'Kortlekar', rad: 'De senaste 50, nyast först.' },
  oppnad: 'Öppnades',
  stangd: 'Tog slut',
  /** I stället för tiden när kortleken tog slut. */
  nu: 'Används just nu',
  kod: 'Kontrollkod',
  knapp: 'Kontrollera',

  svaret: 'Svaret',
  /** Ett svar per läge. Nycklarna är spelserverns och visas aldrig. */
  svar: {
    verified: 'Kortleken stämmer. Den låstes innan första kortet delades.',
    open: 'Kortleken används just nu. Den går att kontrollera när den är slut.',
    incomplete: 'Underlaget är inte komplett, så kortleken går inte att kontrollera.',
    failed: {
      scout: 'Kortleken stämmer inte. Hör av dig till utvecklaren.',
      operator: 'Kortleken stämmer inte. Hör av dig till Scout.',
    },
  } satisfies Record<Exclude<Skoredovisning['status'], 'failed'>, string> & { failed: Record<Kortleksyta, string> },
  /** Bara när kortleken stämmer. */
  underlag: 'Hämta underlaget',
  bevis: 'Ett tekniskt bevis, inte en certifiering.',
  /** Kortleken stämmer, men rundorna gick inte att binda till den. */
  utanRundor: 'Det gick inte att visa vilka rundor som spelades med kortleken.',

  tomt: 'Ingen har spelat än',
  tomtRad: 'När någon spelar en hand visas kortleken här.',
  /** Också när spelet är nere, så raden lovar inget om spelet. */
  olast: 'Kortlekarna går inte att läsa just nu. Försök igen om en stund.',
} as const;
