// Raderna som valet av rörelser läser. `handrader` räknar dem ur kartans rutor på servern, och page.tsx skickar svaret vidare.
// `dealernsHandrader` lägger dealerns klipp på korten de ligger på nu, och körs i webbläsaren. Ren kod.
import { HANDLINGAR } from '@scout/spel-blackjack/kontrakt/handlingar';
import type { Klipprad } from '../../../klippvalsrutter.ts';
import { arHandling, type Ruta, type Vag } from '../3-rorelser/karta.ts';
import { filnamn } from '../3-rorelser/leden.ts';
import type { Handrad } from './handtyper.ts';

/** Listans filmer har 30 bilder i sekunden, som i spelets val. */
const BILDER_PER_SEKUND = 30;
/** Handen vid ett lagt kort. Ställningen är en annan för varje kort, så två rörelser möts bara vid samma kort. */
const VID_KORTET = 'A3';

const ankaret = (namn: string, { mal: { plats, hand, kort } }: Pick<Ruta, 'mal'>): Handrad['fran'] =>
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

const sammaKort = ({ handling, mal, fran, till }: Handrad, kort: Klipprad['kort']): boolean =>
  handling === kort.handling && fran.namn === kort.fran && till.namn === kort.till && (['plats', 'hand', 'kort', 'riktning', 'franHand'] as const).every((falt) => mal[falt] === kort.mal[falt]);

/**
 * Listans rader med dealerns klipp på korten de ligger på nu. Ett klipp som är flyttat spelar sin egen fil på det nya kortet: raden
 * får kortets handling och mål, och klippets egna ankare. Vilken av kortets rörelser som spelas avgör `bortvalda` i ledklipp.ts.
 *
 * Har inget klipp bytt kort är svaret `listans` själv, och är allt som i `forra` är svaret `forra`: en ny lista för varje
 * omläsning hade varit en ny hand för den som håller i den.
 */
export function dealernsHandrader(listans: readonly Handrad[], dealerns: readonly Klipprad[], forra: readonly Handrad[] = listans): readonly Handrad[] {
  const ligger = new Map(dealerns.flatMap(({ fil, kort }) => (fil === null ? [] : [[fil, kort] as const])));
  const nu = listans.map((rad): Handrad => {
    const kort = ligger.get(rad.fil);
    if (!kort || !arHandling(kort.handling) || sammaKort(rad, kort)) return rad;
    const { handling, mal } = kort;
    return { ...rad, handling, mal, fran: ankaret(kort.fran, kort), till: ankaret(kort.till, kort), kravs: HANDLINGAR[handling].kravs };
  });
  if (nu.every((rad, nr) => rad === listans[nr])) return listans;
  return nu.length === forra.length && nu.every((rad, nr) => rad === forra[nr] || JSON.stringify(rad) === JSON.stringify(forra[nr])) ? forra : nu;
}
