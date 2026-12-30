import type { Tvasprakig } from '../sprak.ts';

const sv = {
  loggaUt: 'Logga ut',
  // Svaret kan ha tappats på vägen efter att servern loggade ut. Därför påstår texten inget.
  gickInte: 'Vi vet inte om du är utloggad. Försök igen.',
};

// Knappen Logga ut, på alla inloggade sidor.
export const utloggning: Tvasprakig<typeof sv> = {
  sv,
  en: {
    loggaUt: 'Log out',
    gickInte: 'We do not know if you are logged out. Try again.',
  },
};
