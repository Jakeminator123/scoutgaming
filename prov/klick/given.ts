// Samma giv ur två mappar: draget ur skon följt av given till en kortplats. Vilka klipp det är räknas fram ur ställningarna och
// kortplatsen, så inget id ur mapparna står här.
import type { Kamera, KortId } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import type { Ruta } from '@scout/innehall-rorelser/format';
import type { Lista } from '@scout/innehall-rorelser/paket/format';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import type { Paketspar } from '@scout/innehall-rorelser/paket/spar';
import type { Gammalt } from './gammalt.ts';
import type { Givpar, Givruta, Givsida } from './kontrakt.ts';
import type { Filmpaket } from './paketet.ts';
import type { Punkt } from './provdocka/typer.ts';
import { SCENER } from './sida/lista.ts';

/** Så nära kortplatsens mitt ligger kortet på sin plats, i meter. */
const PA_PLATS = 0.001;

/** Givarna som sidan låter någon välja. */
export const GIVAR: readonly KortId[] = SCENER.flatMap(({ id, val }) =>
  id === 'jamfor' ? val.flatMap((ett) => (ett.id === 'giv' ? ett.svar.map((svar) => svar.id) : [])) : [],
);

/** `film` lämnar ut den gamla mappens filmer. `giv` ger null för ett kort som inte finns bland valen. */
export type Jamforelse = { readonly film: Filmpaket; giv(kort: string): Promise<Givpar | null> };

const punkt = ([x = NaN, y = NaN, z = NaN]: readonly number[]): Punkt => [x, y, z];

const krymp = ({ R, L, card }: Ruta): Givruta => ({
  hoger: R.p.map(punkt),
  vanster: L.p.map(punkt),
  kort: card ? { mitt: punkt(card.c), lang: punkt(card.l), fram: punkt(card.n) } : null,
});

/** Första rutan där kortet ligger på sin plats, eller -1. */
export function landar(rutor: readonly Pick<Ruta, 'card'>[], kort: KortId): number {
  const { mitt } = kortplats(kort);
  return rutor.findIndex(({ card }) => !!card && Math.hypot(...mitt.map((x, i) => card.c[i]! - x)) <= PA_PLATS);
}

/** Leden i följd. Ett led börjar i samma ruta som det förra slutar i, och den räknas en gång. */
export function givsida(
  leden: readonly { avtryck: string; rutor: readonly Ruta[] }[],
  kort: KortId,
  kamera: Kamera & { bakat: number },
  bilderPerSekund: number,
): Givsida {
  const rutor = leden.flatMap((led, i) => led.rutor.slice(i ? 1 : 0));
  const landning = landar(rutor, kort);
  if (landning < 0) throw new Error(`Kortet landar aldrig på ${kort}.`);
  return {
    bilderPerSekund,
    kamera,
    led: leden.map((led) => ({ avtryck: led.avtryck.slice(0, 12), rutor: led.rutor.length })),
    rutor: rutor.map(krymp),
    landning,
  };
}

/** `lasNya` läser det nya paketets spår. Den körs en gång, första gången en giv behövs, och varje giv räknas en gång. */
export function skapaJamforelse(
  lasNya: () => Promise<Pick<Paketspar, 'klipp'>>,
  gammal: Gammalt,
  { rader, bilderPerSekund }: Pick<Lista, 'rader' | 'bilderPerSekund'> = LISTA,
): Jamforelse {
  let nya: ReturnType<typeof lasNya> | undefined;
  const klara = new Map<string, Promise<Givpar>>();

  const rakna = async (kort: KortId): Promise<Givpar> => {
    const drag = rader.find(({ handling }) => handling === 'dra-kort');
    const givar = rader.filter((rad) => rad.handling === 'ge-kort' && rad.fran === drag?.till && rad.kort?.some(({ lagger }) => lagger === kort));
    if (!drag || givar.length === 0) throw new Error(`Listan har ingen giv från skon till ${kort}.`);
    const { sida, ny } = await gammal.giv(kort, drag, givar);
    const spar = await (nya ??= lasNya());
    const leden = [drag, ny].map(({ avtryck }) => ({ avtryck, rutor: spar.klipp(avtryck).frames }));
    return { gammal: sida, ny: givsida(leden, kort, { ...MATT.kamera, bakat: 0 }, bilderPerSekund) };
  };

  return {
    film: gammal.film,
    async giv(kort) {
      const vald = GIVAR.find((id) => id === kort);
      if (vald === undefined) return null;
      const par = klara.get(vald) ?? rakna(vald);
      klara.set(vald, par);
      return par;
    },
  };
}
