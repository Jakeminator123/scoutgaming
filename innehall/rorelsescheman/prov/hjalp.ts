// En rad och en liten påhittad lista som proven delar. Inget här kommer ur paketet.
import type { Lista, Rad } from '@scout/innehall-rorelser/paket/format';
import { SKON, VILAN } from '@scout/innehall-rorelser/paket/graf';
import type { Klippuppgift, Schemarad } from '../format.ts';

export const BYTET = 'A2M';
const ankare = (namn: string): Schemarad['fran'] => ({ namn, version: `version-${namn}` });

/** Ett förval med en film i kedjan. `rutor` gäller både raden och filmen. */
export function schemarad(handling: string, fran: string, till: string, rutor: number, mer: Partial<Schemarad> = {}): Schemarad {
  const andar = { fran: ankare(fran), till: ankare(till) };
  return {
    handling, mal: {}, niva: 1, kravs: true, ...andar, kedja: [{ avtryck: `${handling}-film`, start: 0, rutor, ...andar }], rutor,
    val: 'forval', hurOfta: null, slutord: null, beskrivning: null, stamning: null, styrs: false, ...mer,
  };
}

/** Ett filmklipp som ger kort 1 till plats 1, från skon till skon, på precis en sekund. */
export const klippuppgift = (mer: Partial<Klippuppgift> = {}): Klippuppgift => ({
  slag: 'film', handling: 'ge-kort', mal: { plats: 1, hand: 1, kort: 1 }, fran: ankare(SKON), till: ankare(SKON), rutor: 25, bilderPerSekund: 25,
  bordsform: 'provform', kamera: 'kamera-1', rattighet: 'cleared', ...mer,
});

/** En hel film i listan. */
export const film = (avtryck: string, handling: string, fran: string, rutor: number, till: string, mer: Partial<Rad> = {}): Rad => ({
  avtryck, kategori: 'prov', mapp: 'L1', niva: 1, fran, till, rutor, handling, segment: [avtryck], ...mer,
});

/** Ett kort till plats 1 har skarven i landningen. Dealerns tredje kort går förbi skon till vilan. */
export const FILMER: readonly Rad[] = [
  film('draget', 'dra-kort', SKON, 8, BYTET),
  film('kortet', 'ge-kort', BYTET, 20, SKON, {
    niva: 2, mal: { plats: 1, hand: 1, kort: 1 }, segment: ['ut', 'hem'], skarvar: [[8, 8, 'A3P1C1']], kort: [{ rutor: [0, 8], lagger: 'P1H1C1' }],
  }),
  film('kortet-ut', 'ge-kort', BYTET, 9, 'A3P1C1', { mal: { plats: 1, hand: 1, kort: 1 }, ur: 'kortet', start: 0, segment: ['ut'] }),
  film('dealern-tva', 'ge-kort', SKON, 12, SKON, { mal: { kort: 2 }, kort: [{ rutor: [0, 6], lagger: 'DC2' }] }),
  film('dealern-tre', 'ge-kort', BYTET, 40, VILAN, {
    mal: { kort: 3 }, segment: ['tre-ut', 'tre-hem'], skarvar: [[14, 14, SKON]], kort: [{ rutor: [0, 6], lagger: 'DC3' }],
  }),
];

export const lista = (rader: readonly Rad[] = FILMER): Lista => ({
  bilderPerSekund: 25,
  bild: { bredd: 16, hojd: 9 },
  poser: {
    ...Object.fromEntries([VILAN, SKON, BYTET].map((namn) => [namn, { ankare: namn, version: `version-${namn}` }])),
    A3P1C1: { ankare: 'A3', mal: { plats: 1, hand: 1, kort: 1 }, version: 'version-A3' },
  },
  rader,
});
