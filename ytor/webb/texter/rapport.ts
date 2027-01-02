// Rapporten, lika hos bolaget och hos chefen. Bara raden om Scouts spelare är chefens egen.
export const rapportord = {
  rubrik: 'Rapport',
  demo: 'Allt spel är med demokrediter.',
  val: { period: 'Period', valuta: 'Valuta', dagar: { 7: '7 dagar', 30: '30 dagar' } },

  /** Under sidans stora tal, som är resultatet. */
  mening: { 7: 'Resultat de senaste 7 dagarna', 30: 'Resultat de senaste 30 dagarna' },
  tal: { insats: 'Insats', utbetalning: 'Utbetalning', resultat: 'Resultat', rundor: 'Rundor' },
  /** Talet är periodens före. Det kommer färdigt ur belopp eller antal. */
  forandring: {
    upp: (fore: string) => `Upp från ${fore}`,
    ner: (fore: string) => `Ner från ${fore}`,
    lika: (fore: string) => `Lika, ${fore} förut`,
  },
  jamfort: { 7: 'Upp och ner jämför med de 7 dagarna före, till samma klockslag.', 30: 'Upp och ner jämför med de 30 dagarna före, till samma klockslag.' },
  dygnet: 'Dygnet byter klockan 01, på sommaren 02.',
  avgjord: 'En hand räknas när den är avgjord.',

  scout: 'Varav Scouts spelare',
  perDag: {
    rubrik: 'Insats per dag',
    hogst: (belopp: string, dag: string) => `Högst ${belopp}, ${dag}`,
    tom: 'Inga rundor',
    /** Öppnar samma tal som en lista. */
    visa: 'Visa talen per dag',
  },
  perSpel: { rubrik: 'Per spel', rad: 'Störst insats först. Strecket under varje spel är insatsen.' },
  borttaget: 'Borttaget spel',

  tomt: 'Inga rundor under perioden',
  olast: { rubrik: 'Kunde inte läsas', rad: 'Vänta en stund och ladda om sidan.' },
} as const;
