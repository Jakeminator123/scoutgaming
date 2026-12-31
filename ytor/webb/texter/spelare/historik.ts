import type { Tvasprakig } from '../sprak.ts';

const sv = {
  rubrik: 'Historik',

  // Talen överst. De gäller alla rundor, inte bara dem i listan. Saldot står i huvudet.
  summor: {
    rubrik: 'Totalt',
    rundor: 'Spelade rundor',
    vunna: 'Vunna',
    forlorade: 'Förlorade',
    insats: 'Insats',
    ater: 'Tillbaka',
    netto: 'Resultat',
    /** Öppnar resten av talen på en telefon. */
    mer: 'Visa mer',
  },

  // Listan, nyast först.
  rundor: 'Rundor',
  /** Står när det finns äldre rundor. Antalet kommer färdigt ur antal. */
  senaste: (visade: string) => `Här står de ${visade} senaste. Totalt gäller alla.`,
  insats: 'Insats',
  ater: 'Tillbaka',
  utfall: { vinst: 'Vinst', forlust: 'Förlust', lika: 'Lika' },
  borttaget: 'Borttaget spel',

  tomt: { rubrik: 'Inga rundor än', rad: 'När du har spelat en hand står den här.' },
  olast: { rubrik: 'Kunde inte läsas', rad: 'Vänta en stund och ladda om sidan.' },
};

// Orden på spelarens historik.
export const historik: Tvasprakig<typeof sv> = {
  sv,
  en: {
    rubrik: 'History',

    summor: {
      rubrik: 'Total',
      rundor: 'Rounds played',
      vunna: 'Won',
      forlorade: 'Lost',
      insats: 'Bet',
      ater: 'Returned',
      netto: 'Result',
      mer: 'Show more',
    },

    rundor: 'Rounds',
    senaste: (visade) => `These are the latest ${visade}. The total covers all of them.`,
    insats: 'Bet',
    ater: 'Returned',
    utfall: { vinst: 'Win', forlust: 'Loss', lika: 'Push' },
    borttaget: 'Removed game',

    tomt: { rubrik: 'No rounds yet', rad: 'Once you have played a hand, it shows up here.' },
    olast: { rubrik: 'Could not be loaded', rad: 'Wait a little and reload the page.' },
  },
};
