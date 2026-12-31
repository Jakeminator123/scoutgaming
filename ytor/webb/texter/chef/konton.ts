// Konton hos chefen: listan över spelare, spelarens sida, och länkarna mellan Spelare och Personal.
import type { Spelarstatus } from '@scout/grund-planbok/rapport';

export const flikar = { namn: 'Konton', spelare: 'Spelare', personal: 'Personal' } as const;

const olast = { rubrik: 'Kunde inte läsas', rad: 'Vänta en stund och ladda om sidan.' } as const;

export const lista = {
  rubrik: 'Konton',
  ingress: 'Spelarna hos alla bolag. Allt spel är med demokrediter.',
  sok: { etikett: 'Sök på namn', knapp: 'Sök', alla: 'Visa alla' },
  /** Raden över listan, utan och med ett sökord. */
  nyaste: 'Nyast först.',
  traffar: (sokord: string) => `Sökning på ”${sokord}”.`,
  /** Antalet kommer färdigt ur antal. */
  kapadSokning: (visade: string) => `Visar de ${visade} första. Skriv mer av namnet för att hitta rätt.`,
  kapad: (visade: string) => `Visar de ${visade} nyaste. Sök på namnet för att hitta en äldre.`,
  tomt: { rubrik: 'Inga spelare än', rad: 'När någon skapar ett konto visas det här.' },
  ingenTraff: { rubrik: 'Ingen spelare hittades', rad: 'Kontrollera stavningen, eller sök på en del av namnet.' },
  olast,
} as const;

export const spelaren = {
  titel: 'Spelaren',
  tillbaka: 'Till Konton',
  bolag: 'Bolag',
  saldo: 'Saldo',
  lage: { namn: 'Läge', active: 'Aktivt', blocked: 'Spärrat', closed: 'Stängt' } satisfies Record<Spelarstatus | 'namn', string>,
  skapat: 'Skapat',
  inloggning: 'Användarnamn',
  /** I stället för användarnamnet. Adressen visas aldrig. */
  medEpost: 'Loggar in med e-post',
  /** Rubriken över listan. */
  flera: 'Spelare',
  olastNamn: olast.rubrik,
  borttagetBolag: 'Borttaget bolag',
} as const;

export const handelser = {
  rubrik: 'Händelser',
  rad: 'Varje gång saldot har ändrats, nyast först.',
  kapad: (visade: string) => `De ${visade} senaste gångerna saldot har ändrats.`,
  saldoEfter: 'Saldo efter',
  tomt: 'Inga händelser än',
  olast,
  slag: {
    start_credit: 'Startkredit',
    stake: 'Insats',
    insurance: 'Försäkring',
    double: 'Dubbling',
    split: 'Delning',
    payout: 'Utbetalning',
    refill: 'Påfyllning',
  },
  /** Ett slag som sidan inte känner till. */
  annan: 'Annan händelse',
} as const;

/** Knapparna på spelarens sida. Nyckeln är läget efteråt. */
export const andra = {
  blocked: {
    knapp: 'Spärra',
    rubrik: 'Spärra spelaren?',
    foljder: ['Spelaren loggas ut direkt.', 'En insats som redan är lagd gäller och handen spelas klart.', 'Saldot ändras inte.'],
  },
  active: {
    knapp: 'Öppna',
    rubrik: 'Öppna kontot igen?',
    foljder: ['Spelaren kan logga in och spela igen.', 'Saldot ändras inte.'],
  },
  closed: {
    knapp: 'Stäng för gott',
    rubrik: 'Stänga kontot för gott?',
    foljder: ['Det går inte att ångra. Spelaren kan aldrig logga in eller spela igen.', 'Saldot och händelserna finns kvar.'],
  },
} as const satisfies Record<Spelarstatus, { knapp: string; rubrik: string; foljder: readonly string[] }>;

export const orsak = {
  etikett: 'Orsak',
  /** Orsaken går inte att läsa på någon sida än. */
  hjalp: 'Sparas, men visas inte här än. Högst 500 tecken.',
  fel: 'Skriv en orsak på högst 500 tecken.',
} as const;

export const saknas = {
  titel: 'Spelaren finns inte',
  rubrik: ['Spelaren', 'finns inte'],
  ingress: 'Kontrollera adressen, eller sök på namnet.',
} as const;
