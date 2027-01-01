// Raderna som valet av rörelser läser, räknade ur kartans rutor. Ren kod som bara servern kör: page.tsx skickar svaret vidare.
import { HANDLINGAR } from '@scout/spel-blackjack/kontrakt/handlingar';
import type { Ruta, Vag } from '../3-rorelser/karta.ts';
import { filnamn } from '../3-rorelser/leden.ts';
import type { Handrad } from './handtyper.ts';

/** Listans filmer har 30 bilder i sekunden, som i spelets val. */
const BILDER_PER_SEKUND = 30;
/** Handen vid ett lagt kort. Ställningen är en annan för varje kort, så två rörelser möts bara vid samma kort. */
const VID_KORTET = 'A3';

const ankaret = (namn: string, { mal: { plats, hand, kort } }: Ruta): Handrad['fran'] =>
  ({ namn, version: namn === VID_KORTET ? [plats, hand, kort].join('.') : '1' });

function raden(ruta: Ruta, vag: Vag): readonly Handrad[] {
  const { handling, mal } = ruta;
  return vag.klipp.filter(({ val }) => val === 'forval').map(({ val, hurOfta, slutord, ms }) => ({
    handling, mal, fran: ankaret(vag.fran, ruta), till: ankaret(vag.till, ruta), val, hurOfta, slutord,
    // Kartans ruta kräver bara det som står i dess tabell. Valet vill ha spelets eget krav.
    kravs: HANDLINGAR[handling].kravs,
    rutor: Math.round((ms * BILDER_PER_SEKUND) / 1000),
    // Kartan bär varken stämning eller styrning. Provhanden har ingen regissör som önskar.
    stamning: null, styrs: false,
    fil: filnamn({ ruta, vag }),
  }));
}

/** En rad per väg som har ett förval, i kartans ordning. Listans versioner och avtryck följer inte med. */
export const handrader = (rutor: readonly Ruta[]): readonly Handrad[] => rutor.flatMap((ruta) => ruta.vagar.flatMap((vag) => raden(ruta, vag)));
