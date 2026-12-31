// Bolagets sida med spelen, raden med lobbyadressen, och valet för den som har flera bolag.
export const start = {
  rubrik: 'Era spel',
  demo: 'Allt spel är med demokrediter.',
  nytt: 'Nytt spel',
  utlagt: { rad: (namn: string) => `${namn} är öppet och står i er lobby.`, lank: 'Visa i lobbyn' },
  lobbyn: { rubrik: 'Er lobby', rad: 'Dela adressen med era spelare. Där står de spel som är öppna.' },
  tomt: { rubrik: 'Inga spel än', rad: 'Här kommer era spel att stå, med gräns, språk och hur mycket de spelas.' },
  kort: {
    grans: 'Gräns',
    sprak: 'Språk',
    rundor: 'Rundor 7 dagar',
    publicerat: 'Senast publicerat',
    aldrig: 'Inte än',
    kundeInte: 'Kunde inte läsas',
  },
  lage: {
    oppet: 'Öppet',
    pausat: 'Pausat',
    pausat_av_scout: 'Pausat av Scout',
    pausat_radering: 'Pausat medan en person tas bort',
    inte_oppnat: 'Inte öppnat än',
  },
} as const;

/** Lobbyadressen med Kopiera, lika hos bolaget och hos chefen. Rubriken är sidans egen. */
export const lobbyrad = {
  saknas: 'Adressen går inte att visa just nu. Spelen påverkas inte.',
  kopiera: 'Kopiera',
  kopierad: 'Kopierad',
  gickInte: 'Det gick inte att kopiera. Markera adressen och kopiera den själv.',
  kopieraSjalv: 'Kopiera adressen härifrån',
} as const;

export const valj = {
  titel: 'Välj bolag',
  rubrik: 'Vilket bolag?',
  ingress: 'Du är med i flera. Välj ett.',
  roll: { admin: 'Du är administratör', member: 'Du kan titta' },
} as const;
