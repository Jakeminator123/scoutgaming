import type { Tvasprakig } from '../sprak.ts';

const sv = {
  // Den andra delen står i lime.
  rubrik: ['Sidan', 'finns inte'] as readonly [string, string],
  ingress: 'Adressen kan vara fel, eller så är sidan borttagen.',
  hem: 'Till startsidan',
};

// Sidan för en adress som inte finns.
export const saknad: Tvasprakig<typeof sv> = {
  sv,
  en: {
    rubrik: ['Page', 'not found'],
    ingress: 'The address may be wrong, or the page has been removed.',
    hem: 'To the start page',
  },
};
