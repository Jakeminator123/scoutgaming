import type { Tvasprakig } from '../sprak.ts';

type Rubrik = readonly [string, string];

const sv = {
  // Fliken.
  titel: 'Spelbord',
  lobby: 'Till lobbyn',
  // Samma besked för okänt, pausat och borttaget.
  saknas: { rubrik: ['Spelbordet finns inte', 'eller är stängt just nu'] as Rubrik, ingress: 'I lobbyn ser du vilka spelbord som är öppna.' },
  konto: {
    rubrik: ['Ditt konto gäller inte', 'vid det här bordet'] as Rubrik,
    ingress: 'I lobbyn kan du logga ut och byta till ett annat konto.',
  },
  spelare_stangd: { rubrik: ['Ditt konto', 'är stängt'] as Rubrik, ingress: 'Du kan inte spela med det här kontot.' },
  // Står alltid under bordet, på bordets språk.
  upplysning: '18+ · Demo utan riktiga pengar · Dealern är ingen människa',
};

// Orden på bordssidan runt bordet. Bordets egna ord ligger i spelets klient.
export const bordet: Tvasprakig<typeof sv> = {
  sv,
  en: {
    titel: 'Table',
    lobby: 'To the lobby',
    saknas: { rubrik: ['The table does not exist', 'or is closed right now'], ingress: 'The lobby shows which tables are open.' },
    konto: {
      rubrik: ['Your account does not work', 'at this table'],
      ingress: 'In the lobby you can log out and switch to another account.',
    },
    spelare_stangd: { rubrik: ['Your account', 'is closed'], ingress: 'You cannot play with this account.' },
    upplysning: '18+ · Demo without real money · The dealer is not a real person',
  },
};
