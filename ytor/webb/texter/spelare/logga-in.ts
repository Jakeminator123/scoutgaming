import type { Tvasprakig } from '../sprak.ts';

const sv = {
  // Den andra delen står i lime.
  rubrik: ['Inloggningen', 'öppnar snart'] as readonly [string, string],
  ingress: 'Vi bygger den nu. Under tiden kan du titta på startsidan.',
  hem: 'Till startsidan',
};

// Sidan för inloggningen, tills formuläret finns.
export const loggaIn: Tvasprakig<typeof sv> = {
  sv,
  en: {
    rubrik: ['Login', 'opens soon'],
    ingress: 'We are building it now. Meanwhile, have a look at the start page.',
    hem: 'To the start page',
  },
};
