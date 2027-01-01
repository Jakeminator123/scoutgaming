// Bolagets sida Nytt spel. Namnen på nivåerna kommer ur spelets gränser, och språkens ur lobbyns kort.
export const nytt = {
  rubrik: 'Nytt spel',
  ingress: 'Allt är redan ifyllt. Byt det du vill och publicera. Allt spel är med demokrediter.',
  demo: 'Demo',
  tomt: { rubrik: 'Inga scener att välja än', rad: 'Scout lägger till scener åt er. Sedan går det att göra ett spel här.' },
  dealer: { rubrik: 'Dealer', rad: 'Bakgrund, bord och namn följer med tills du har bytt dem.', utan: 'Utan dealer än' },
  ejKlara: (namnen: string) => `Går inte att lägga ut än: ${namnen}.`,
  bakgrund: 'Bakgrund',
  bord: 'Bord',
  uppgifter: 'Namn, språk och gräns',
  namn: { etikett: 'Spelets namn', brist: 'Skriv spelets namn, med högst 100 tecken.' },
  sprak: 'Språk',
  grans: {
    etikett: (valuta: string) => `Gräns för insatsen, i ${valuta === 'SEK' ? 'kronor' : valuta}`,
    franTill: (minst: string, mest: string) => `${minst} till ${mest}`,
  },
  /**
   * rad står vid ett ritat kort, och tas bort när lobbyn visar det som bolaget har valt. Spelbordet gör det redan. medBild står vid
   * scenens riktiga bild, och egnaVal när dealern har en bild men bolaget har valt en annan bakgrund eller ett annat bord.
   */
  lobbyn: {
    rubrik: 'Så ser det ut i lobbyn',
    rad: 'Bilden är ett exempel. Dealern, bakgrunden och bordet syns vid spelbordet, inte i lobbyn.',
    medBild: 'Bilden visar dealern med sin egen bakgrund och sitt eget bord.',
    egnaVal: 'I lobbyn visas dealern med sin egen bakgrund och sitt eget bord. Det ni har valt syns vid spelbordet.',
    utanNamn: 'Namn saknas',
  },
  publicera: 'Publicera',
  igen: 'Försök igen',
  utanSkript: 'Slå på JavaScript i webbläsaren för att kunna publicera.',
  /** Svaret kom inte fram. Spelet kan vara ute, så här står aldrig att det misslyckades. */
  oklart: 'Kunde inte bekräftas. Spelet kan redan vara ute. Tryck på Försök igen, så blir det ändå bara ett.',
  /** Går före meningarna i texter/fel/publicering.ts, som handlar om ett spel som redan finns. */
  fel: {
    saknas: 'Du har inte tillgång till bolaget längre.',
    scen_ej_tilldelad: 'Något av det du valde finns inte längre. Ladda om sidan och välj igen.',
    scen_ej_godkand: 'Dealern går inte att lägga ut som den är nu. Ladda om sidan och välj igen.',
  },
  lamna: { rubrik: 'Lämna utan att publicera?', foljd: 'Det du har ändrat försvinner.', knapp: 'Lämna', stanna: 'Stanna kvar' },
} as const;
