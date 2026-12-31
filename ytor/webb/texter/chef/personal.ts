// Scouts egen personal: listan, Bjud in och Ta bort. Adressen står aldrig hel i ett besked, eftersom listan maskerar den.
export const personal = {
  titel: 'Personal',
  ingress: 'De som arbetar på Scout och kan logga in här.',
  olast: 'Kunde inte läsas',

  lista: 'Personer',
  du: 'Du',
  vantar: 'Väntar',
  /** Visas bara när någon väntar. */
  vantarRad: 'Den som väntar har inte valt lösenord än.',
  utanNamn: 'Utan namn',
} as const;

export const taBort = {
  knapp: 'Ta bort',
  fraga: (namn: string) => `Ta bort ${namn}?`,
  /** Utan mejl når ingen ny länk personen. Då får frågan inte lova en väg tillbaka. */
  foljder: {
    medMejl: ['Personen loggas ut direkt och kan inte logga in igen.', 'Det går inte att ångra, men du kan bjuda in personen på nytt.'],
    utanMejl: ['Personen loggas ut direkt och kan inte logga in igen.', 'Det går inte att ångra. Personen kan inte släppas in igen förrän mejlet är påslaget.'],
  },
  /** För den som väntar. */
  foljderVantar: {
    medMejl: ['Länken i mejlet slutar gälla.', 'Du kan bjuda in personen på nytt.'],
    utanMejl: ['Inbjudan tas bort.', 'Bjud in personen på nytt när mejlet är påslaget.'],
  },
} as const;

export const bjudIn = {
  rubrik: 'Bjud in',
  rad: 'Personen får ett mejl med en länk och väljer sitt lösenord där.',
  /** Tills en mejltjänst är kopplad. */
  radUtanMejl: 'Mejl är inte påslaget än. Inbjudan sparas, men personen får ingen länk.',
  epost: 'E-post',
  hjalp: 'Personen blir administratör och får göra allt på Scouts sidor.',
  felEpost: 'Skriv en hel e-postadress, till exempel namn@scout.example.',
  knapp: 'Bjud in',
} as const;

/** Efter ett säkert ja. */
export const gjort = {
  skickad: 'Inbjudan är skickad.',
  sparad: 'Inbjudan är sparad, men mejlet gick inte iväg.',
  borttagen: 'Personen är borttagen.',
} as const;

/** Ett svar som inte kom fram. Då är allt låst tills sidan är läst igen. */
export const oklart = { besked: 'Kunde inte bekräftas. Läs in sidan igen och se om det blev gjort.', knapp: 'Läs in igen' } as const;

/** Går före kontots meningar i fel/konto.ts. */
export const personalfel = {
  upptaget: 'Adressen hör redan till ett konto. Välj en annan.',
  sista_admin: 'Personen är den enda administratören som kan logga in, och måste vara kvar.',
  nekad: 'Du får inte göra den här ändringen i personalen.',
  stangt: 'Personen är redan borttagen.',
} as const;
