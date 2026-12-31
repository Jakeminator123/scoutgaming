import type { Tvasprakig } from '../sprak.ts';

const sv = {
  // Också fliken.
  rubrik: 'Profil',
  ingress: 'Byt ditt visningsnamn och språket på sidorna.',
  namn: {
    etikett: 'Visningsnamn',
    hjalp: '2 till 40 tecken. Du loggar in med samma användarnamn som förut.',
    // Vanliga: osynliga tecken och sammansatta emojier är också ett nej.
    brist: 'Skriv ett namn med 2 till 40 vanliga tecken.',
  },
  sprak: 'Språk',
  spara: 'Spara',
  sparat: 'Sparat',
  // Svaret kom inte fram, eller så bröts sparandet. Samma sparning en gång till gör ingen skada.
  oklart: 'Vi vet inte om det sparades. Tryck Spara igen.',
  loggaIn: 'Logga in',
  utanSkript: 'Slå på JavaScript i webbläsaren för att kunna spara.',
  lamna: { rubrik: 'Lämna utan att spara?', foljd: 'Det du har ändrat försvinner.', knapp: 'Lämna', stanna: 'Stanna kvar' },
};

// Spelarens profil.
export const profil: Tvasprakig<typeof sv> = {
  sv,
  en: {
    rubrik: 'Profile',
    ingress: 'Change your display name and the language of the pages.',
    namn: {
      etikett: 'Display name',
      hjalp: '2 to 40 characters. You still log in with the same username.',
      brist: 'Write a name with 2 to 40 ordinary characters.',
    },
    sprak: 'Language',
    spara: 'Save',
    sparat: 'Saved',
    oklart: 'We do not know if it was saved. Press Save again.',
    loggaIn: 'Log in',
    utanSkript: 'Turn on JavaScript in your browser to save.',
    lamna: { rubrik: 'Leave without saving?', foljd: 'Your changes will be lost.', knapp: 'Leave', stanna: 'Stay' },
  },
};

/** Språken heter likadant vilket språk sidan än har, så att den som har valt fel hittar tillbaka. */
export const SPRAKNAMN = { sv: 'Svenska', en: 'English' } as const;
