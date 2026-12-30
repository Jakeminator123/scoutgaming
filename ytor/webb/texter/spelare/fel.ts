import type { Tvasprakig } from '../sprak.ts';

const sv = {
  // Den andra delen står i lime.
  rubrik: ['Något', 'gick fel'] as readonly [string, string],
  ingress: 'Försök igen. Hjälper det inte, vänta en stund.',
  igen: 'Försök igen',
  hem: 'Till startsidan',
};

// När något gick fel. Texten är alltid vår egen, aldrig serverns.
export const fel: Tvasprakig<typeof sv> = {
  sv,
  en: {
    rubrik: ['Something', 'went wrong'],
    ingress: 'Try again. If that does not help, wait a bit.',
    igen: 'Try again',
    hem: 'To the start page',
  },
};

// En sida som kontot inte får se.
const nekadSv = {
  rubrik: ['Du har inte', 'tillgång'] as readonly [string, string],
  ingress: 'Ditt konto får inte se den här sidan.',
  hem: 'Till startsidan',
};

export const nekad: Tvasprakig<typeof nekadSv> = {
  sv: nekadSv,
  en: {
    rubrik: ['You have', 'no access'],
    ingress: 'Your account cannot open this page.',
    hem: 'To the start page',
  },
};
