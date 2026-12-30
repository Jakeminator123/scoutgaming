// Bolagets sida Nytt spel i visningen.
export const nyttSpel = {
  titel: 'Nytt spel',
  meny: { spel: 'Spel', rapport: 'Rapport', team: 'Team' },
  rubrik: 'Nytt spel',
  ingress: (bolag: string) => `Du är hos ${bolag}. Välj en scen. Resten är redan ifyllt.`,
  scen: { rubrik: 'Välj scen', rad: 'Dealer, bord och bakgrund hör ihop.' },
  uppgifter: 'Namn, språk och gräns',
  namn: { etikett: 'Spelets namn', saknas: 'Skriv ett namn på spelet.' },
  sprak: { etikett: 'Språk', sv: 'Svenska', en: 'Engelska' },
  grans: {
    etikett: 'Gräns för insatsen, i kronor',
    lag: 'Låg',
    mellan: 'Mellan',
    hog: 'Hög',
    fran: (minst: string, mest: string) => `${minst} till ${mest}`,
  },
  lobbyn: {
    rubrik: 'Så ser det ut i lobbyn',
    utanNamn: 'Namn saknas',
    oppet: 'Öppet',
    rad: (sprak: string, grans: string) => `${sprak} · Insats ${grans} kr`,
  },
  publicera: 'Publicera',
  lamna: { rubrik: 'Lämna utan att publicera?', foljd: 'Det du har ändrat försvinner.', knapp: 'Lämna', stanna: 'Stanna kvar' },
  klart: {
    rubrik: 'Spelet är ute',
    ingress: (bolag: string) => `Så här ser spelarna det i lobbyn hos ${bolag}. Det här är ett exempel, så inget har publicerats på riktigt.`,
    nytt: 'Nytt spel till',
    andra: 'Ändra spelet',
  },
} as const;
