// Bolagets sida Ändra spel. Fälten har samma ord som i Nytt spel, ur nytt.ts. Här står bara det som är annorlunda.
export const andra = {
  rubrik: 'Ändra spel',
  /** En mening för varje läge i delar/spellage.ts. Spara öppnar aldrig ett spel. */
  ingress: {
    oppet: 'Byt det du vill och spara. Spelarna får det från nästa runda.',
    pausat: 'Spelet är pausat. Det öppnas inte när du sparar.',
    pausat_av_scout: 'Scout har pausat spelet. Det öppnas inte när du sparar.',
    pausat_radering: 'Dealern är borttagen. Välj en ny dealer och spara. Sedan kan du öppna spelet igen.',
    inte_oppnat: 'Spelet är inte öppnat än. Det öppnas inte när du sparar.',
  },
  dealer: 'Bakgrund och bord följer med tills du har bytt dem.',
  /** Under rubriken Bord, när dealerns bord visas i stället för bolagets. */
  bordBytt: 'Ert bord passar inte den nya dealern, så dealerns eget används tills ert passar igen. Vill ni byta för gott väljer ni ett av de andra borden. Det får vara samma som dealerns.',
  /** Det som spelet har men som inte går att välja till ett nytt spel. */
  kvar: {
    nu: 'Samma som nu',
    gar: 'Går inte att välja igen efter ett byte.',
    maste_bytas: 'Måste bytas om du ändrar mer än namnet.',
    eget: 'Dealerns egen',
  },
  adressen: 'Adressen är densamma, så länkar som ni har delat fungerar.',
  spara: 'Spara',
  lasIn: 'Läs in igen',
  utanSkript: 'Slå på JavaScript i webbläsaren för att kunna spara.',
  /** Svaret kom inte fram. Ändringen kan vara sparad, så här står aldrig att det misslyckades. */
  oklart: 'Kunde inte bekräftas. Ändringen kan redan vara sparad. Tryck på Läs in igen, så ser du vad som gäller.',
  /** Går före meningarna i texter/fel/publicering.ts. */
  fel: {
    inaktuell: 'Någon annan hann ändra spelet. Tryck på Läs in igen, så ser du vad som gäller.',
    scen_ej_tilldelad: 'Något av det du valde finns inte längre. Ladda om sidan och välj igen.',
    scen_ej_godkand: 'Dealern går inte att lägga ut som den är nu. Byt dealer, eller ändra bara namnet.',
  },
  lamna: { rubrik: 'Lämna utan att spara?', foljd: 'Det du har ändrat försvinner.', knapp: 'Lämna', stanna: 'Stanna kvar' },
} as const;
