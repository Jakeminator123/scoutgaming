// Chefens sida Nytt bolag.
export const nyttBolag = {
  rubrik: 'Nytt bolag',
  ingress: 'Skriv vad bolaget heter. Sedan väljer du dess scener och bjuder in dess team.',
  namn: { etikett: 'Namn', brist: 'Skriv bolagets namn, med högst 120 tecken.' },
  adress: {
    etikett: 'Adress',
    hjalp: 'Här når spelarna bolagets lobby. Adressen går inte att ändra sedan.',
    brist: 'Börja med en bokstav. Använd bara a till z, siffror och bindestreck.',
    // Samma mening när en sida har adressen som när ett annat bolag har den.
    upptagen: 'Adressen är upptagen. Välj en annan.',
  },
  skapa: 'Skapa bolag',
  utanSkript: 'Slå på JavaScript i webbläsaren för att kunna skapa ett bolag.',
  /** Svaret kom inte fram. Bolaget kan finnas, så här står aldrig att det misslyckades. */
  oklart: 'Kunde inte bekräftas. Bolaget kan redan vara skapat. Titta i listan innan du försöker igen.',
  tillListan: 'Till listan över bolag',
  lamna: { rubrik: 'Lämna utan att skapa bolaget?', foljd: 'Det du har skrivit försvinner.', knapp: 'Lämna', stanna: 'Stanna kvar' },
} as const;
