// Orden på Dina scener. Steg 4 har sina i gra-studio.ts och spara.ts.
import type { Lagesfel } from '../app/(studion)/bibliotek/scener/lagesbyte.ts';
import type { Brist, Scenkort } from '../app/(studion)/bibliotek/scener/scenkort.ts';

const lagen: Readonly<Record<Scenkort['lage'], string>> = {
  utkast: 'Utkast',
  utlagd: 'Utlagd',
  andrad: 'Ändrad sedan sist',
  ofullstandig: 'Ofullständig',
};

/** Vad som saknas i en ofullständig scen. Flera står efter varandra. */
const brister: Readonly<Record<Brist, string>> = {
  filmdealer: 'Välj en filmdealer.',
  dealer: 'Dealern går inte att välja längre.',
  bakgrund: 'Bakgrunden går inte att välja längre.',
  bord: 'Bordet går inte att välja längre.',
  sko: 'Skon går inte att välja längre.',
  slask: 'Slasken går inte att välja längre.',
};

const fel: Readonly<Record<Lagesfel, string>> = {
  utloggad: 'Du är utloggad. Ladda om sidan och logga in igen.',
  nekad: 'Ditt konto får inte göra det här.',
  borta: 'Scenen finns inte längre. Ladda om sidan.',
  oklart: 'Vi vet inte om det gick. Försök igen.',
  gick_inte: 'Det gick inte. Ladda om sidan och försök igen.',
};

export const scener = {
  rubrik: 'Dina scener',
  ingress: 'Scenerna som är sparade i Grå studio. Den som sparades senast ligger först.',
  ny: 'Ny scen',
  oppna: 'Öppna',
  framme: 'Scener',
  tomt: 'Inga scener',
  tomtRad: 'Tryck på Ny scen, välj bakgrund och bord och spara.',
  lagen,
  brister,

  undanlagda: 'Undanlagda',
  undanlagdaRad: 'De finns kvar, och går att ta tillbaka när som helst.',
  laggUndan: 'Lägg undan',
  taTillbaka: 'Ta tillbaka',
  undan: (namn: string): string => `${namn} är undanlagd.`,
  tillbaka: (namn: string): string => `${namn} är tillbaka.`,
  /** Bara för en scen som ett bolag har. */
  fraga: (namn: string): string => `Lägg undan ${namn}?`,
  foljder: ['Bolagen kan inte välja den i nya spel.', 'Spel som visar den fortsätter som förut.', 'Du kan ta tillbaka den när som helst.'],
  fel,
} as const;
