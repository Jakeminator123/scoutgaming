import type { Tvasprakig } from '../sprak.ts';

const sv = {
  loggaIn: 'Logga in',
  // Läses upp före saldot. På skärmen står bara beloppet.
  saldo: 'Saldo',
  meny: 'Meny',
  val: { '/profil': 'Profil', '/historik': 'Historik' },
  fel: 'Ditt konto går inte att visa just nu',
  tillStartsidan: 'till startsidan',
  skapaKonto: 'Skapa konto',
};

// Orden i spelarens huvud.
export const huvud: Tvasprakig<typeof sv> = {
  sv,
  en: {
    loggaIn: 'Log in',
    saldo: 'Balance',
    meny: 'Menu',
    val: { '/profil': 'Profile', '/historik': 'History' },
    fel: 'Your account cannot be shown right now',
    tillStartsidan: 'to the start page',
    skapaKonto: 'Create account',
  },
};
