// Bolagets sida med spelen, raden med lobbyadressen, och valet för den som har flera bolag.
export const start = {
  rubrik: 'Era spel',
  demo: 'Allt spel är med demokrediter.',
  nytt: 'Nytt spel',
  utlagt: { rad: (namn: string) => `${namn} är öppet och står i er lobby.`, lank: 'Visa i lobbyn' },
  /** Efter Spara. Pausas eller öppnas spelet medan beskedet står kvar byts meningen, så ingen av dem säger när det hände. */
  sparat: {
    oppet: (namn: string) => `${namn} är sparat och gäller från nästa runda.`,
    pausat: (namn: string) => `${namn} är sparat. Spelet är pausat och syns inte i lobbyn.`,
  },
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
    pausat_radering: 'Pausat: dealern är borttagen',
    inte_oppnat: 'Inte öppnat än',
  },
  andra: 'Ändra',
  /** Raden och knappen på ett spel vars dealer är borttagen. Öppna kommer tillbaka när en ny dealer är sparad. */
  nyDealer: { rad: 'Välj en ny dealer.', knapp: 'Välj dealer' },
  /** Bolagets bord har en annan form än den nya dealerns. Länken, till borden i Ändra spel, är bara för administratören. */
  bordBytt: { rad: 'Bordet är bytt för att passa den nya dealern.', lank: 'Välj bord.' },
} as const;

/** Knappen för läget på varje kort. Den som pausar ska veta vad som händer med dem som spelar. */
export const lagesbyte = {
  oppna: 'Öppna',
  pausa: {
    knapp: 'Pausa',
    fraga: (namn: string) => `Pausa ${namn}?`,
    foljder: [
      'Spelet försvinner ur lobbyn tills ni öppnar det igen.',
      'Insatser som är lagda innan korten har delats ut går tillbaka till spelarna.',
      'En runda som redan pågår avgörs och betalas, men spelarna kan inte göra fler val i den.',
    ],
  },
  /** Svaret kom inte fram. Spelet kan vara pausat eller öppnat, så här står aldrig att det misslyckades. */
  oklart: { besked: 'Kunde inte bekräftas. Läs in sidan igen och se om det blev gjort.', knapp: 'Läs in igen' },
  /** Går före meningarna i texter/fel/publicering.ts. Kortet läses om av sig självt. */
  fel: { inaktuell: 'Någon annan hann ändra spelet. Titta på kortet och försök igen.' },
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
