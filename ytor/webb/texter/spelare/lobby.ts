import type { Tvasprakig } from '../sprak.ts';

type Rubrik = readonly [string, string];

const sv = {
  // Rubrikerna: den andra delen står i lime. Bolagets egen lobby har bolagets namn i den första.
  valjBolag: { rubrik: ['Välj', 'spelbolag'] as Rubrik, ingress: 'Titta in hos ett spelbolag och se vilka spelbord som är öppna. Du behöver inget konto.' },
  valjBord: { rubrik: ['Välj', 'spelbord'] as Rubrik, ingress: 'Insats och språk står på varje spelbord.' },
  /** Ett namn på s, x eller z får inget s till. */
  bolagetsBord: (bolag: string): Rubrik => [/[sxz]$/i.test(bolag) ? bolag : `${bolag}s`, 'spelbord'],

  steg: {
    // Läses upp, syns inte.
    namn: 'Steg',
    bolag: 'Spelbolag',
    bord: 'Spelbord',
    klart: 'Klart',
    aktuellt: 'Nu',
    last: 'Låst',
    // Står i det låsta steget.
    valjBolagForst: 'Välj spelbolag först',
    bytBolag: 'Byt spelbolag',
  },

  kort: {
    insats: 'Insats',
    // Beloppen kommer färdiga ur belopp.
    franTill: (fran: string, till: string) => `${fran} till ${till}`,
    sprak: 'Språk',
    spraknamn: { sv: 'Svenska', en: 'Engelska' },
    valt: 'Valt',
  },

  dittVal: {
    rubrik: 'Ditt val',
    bolag: 'Spelbolag',
    bord: 'Spelbord',
    spela: 'Spela',
    borjaOm: 'Börja om',
  },

  // De fyra beskeden.
  tomt: { rubrik: 'Här finns inga öppna spelbord just nu', ingress: 'Titta in igen om en stund.' },
  trasig: 'Det valet finns inte längre. Välj ett annat.',
  fel: { rubrik: 'Det gick inte att hämta spelborden', ingress: 'Vänta en stund och försök igen.', igen: 'Försök igen' },
  stangd: { rubrik: 'Lobbyn är inte öppen än', ingress: 'Vi bygger om. Titta in igen snart.' },

  hem: 'Till startsidan',
  sidfot: '18+ · Demo utan riktiga pengar',
};

// Ord i Scouts lobby och i bolagets egen.
export const lobby: Tvasprakig<typeof sv> = {
  sv,
  en: {
    valjBolag: { rubrik: ['Choose', 'a casino'], ingress: 'Step inside a casino and see which tables are open. You do not need an account.' },
    valjBord: { rubrik: ['Choose', 'a table'], ingress: 'Every table shows its bets and language.' },
    bolagetsBord: (bolag) => [/s$/i.test(bolag) ? `${bolag}’` : `${bolag}’s`, 'tables'],

    steg: {
      namn: 'Steps',
      bolag: 'Casino',
      bord: 'Table',
      klart: 'Done',
      aktuellt: 'Now',
      last: 'Locked',
      valjBolagForst: 'Choose a casino first',
      bytBolag: 'Change casino',
    },

    kort: {
      insats: 'Bet',
      franTill: (fran, till) => `${fran} to ${till}`,
      sprak: 'Language',
      spraknamn: { sv: 'Swedish', en: 'English' },
      valt: 'Selected',
    },

    dittVal: {
      rubrik: 'Your choice',
      bolag: 'Casino',
      bord: 'Table',
      spela: 'Play',
      borjaOm: 'Start over',
    },

    tomt: { rubrik: 'There are no open tables here right now', ingress: 'Check back in a little while.' },
    trasig: 'That choice is no longer available. Choose another one.',
    fel: { rubrik: 'We could not load the tables', ingress: 'Wait a little and try again.', igen: 'Try again' },
    stangd: { rubrik: 'The lobby is not open yet', ingress: 'We are rebuilding. Check back soon.' },

    hem: 'To the start page',
    sidfot: '18+ · Demo with no real money',
  },
};
