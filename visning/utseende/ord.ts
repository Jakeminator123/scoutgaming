import type { Sprak } from './belopp.ts';

// Orden som komponenterna själva skriver. En text som saknas på ett språk fälls av typkontrollen.
const sv = {
  kommer: 'Kommer',
  arbetar: 'Arbetar',
  laser: 'Läser',
  gickInte: 'Det gick inte',
  meny: 'Meny',
  tillStartsidan: 'till startsidan',
  avbryt: 'Avbryt',
  stang: 'Stäng',
};

export const ord: Record<Sprak, typeof sv> = {
  sv,
  en: {
    kommer: 'Coming soon',
    arbetar: 'Working',
    laser: 'Loading',
    gickInte: 'Something went wrong',
    meny: 'Menu',
    tillStartsidan: 'to the start page',
    avbryt: 'Cancel',
    stang: 'Close',
  },
};
