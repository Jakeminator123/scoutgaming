// Chefens översikt. Orden för talen, perioden och det som inte gick att läsa står i texter/rapport.ts.
export const oversikt = {
  rubrik: 'Översikt',
  /** Bara spelservern är tillfrågad, så raden lovar inget om resten. klockan är svensk tid. */
  driften: {
    svarar: 'Spelet svarar',
    tyst: 'Spelet svarar inte',
    kontrollerat: (klockan: string) => `Kontrollerat ${klockan}`,
    bokforingen: {
      stammer: 'Bokföringen stämmer',
      avviker: (antal: number) => `Bokföringen stämmer inte: ${antal} ${antal === 1 ? 'avvikelse' : 'avvikelser'}`,
      gick_inte: 'Bokföringen gick inte att kontrollera',
      inte_an: 'Bokföringen är inte kontrollerad än',
      olast: 'Det går inte att se om bokföringen stämmer',
    },
  },
  aktiva: 'Aktiva spelare',
  bolagen: { rubrik: 'Bolagen', rad: 'Störst insats först. Strecket under varje bolag är insatsen.', borttaget: 'Borttaget bolag' },
  vantar: {
    rubrik: 'Väntar',
    rad: 'Spel som inte är öppna, och bolag som saknar en scen eller ett spel.',
    inget: 'Inget väntar',
    /** Knappen på första skärmen. Den rullar ned till listan. */
    visa: (antal: number) => (antal === 1 ? 'En sak väntar' : `${antal} saker väntar`),
    spel: (bolag: string, lage: string) => `${bolag} · ${lage}`,
    utan_scen: 'Har ingen scen. Den läggs ut i studion, och sedan kan bolaget publicera ett spel.',
    utan_spel: 'Har inget spel än.',
  },
} as const;
