// Dörren till dealern. Rummet har en dealer i taget, och två figurer att välja på: en skyltdocka i elfenben med väst och fluga, och en
// huggen figur i grafit med kavaj. Båda är räknade i kod, liknar ingen och följer samma kontrakt som en riktig docka skulle göra.
import { sidbytetSlut } from '../rum/andrum.ts';
import type { Dealer, Dealerstil, Niva } from '../typer.ts';
import { skapaVaxel, type Vaxel } from './vaxel.ts';

export { STILAR } from './stilar.ts';

type Figurval = { readonly niva: Niva; readonly stil: Dealerstil; readonly signal?: AbortSignal };

/** Figurens kod hämtas först när någon ber om den, så att en sida aldrig laddar en dealer som inte syns. */
const FIGURERNA: Readonly<Record<string, () => Promise<{ skapaDealer(val: Figurval): Promise<Dealer> }>>> = {
  elfenben: () => import('./elfenben/index.ts'),
  grafit: () => import('./grafit/index.ts'),
};

/** `varm` körs med en ny figur innan den visas, så att grafikkortet hinner förbereda den. */
export function skapaDealer({ niva, stil, signal, varm }: Figurval & { readonly varm?: (dealer: Dealer) => Promise<unknown> }): Promise<Vaxel> {
  return skapaVaxel(stil, async (ny) => {
    const figur = FIGURERNA[ny.id];
    if (!figur) throw new RangeError(`Det finns ingen dealer som heter ${ny.id}.`);
    const { skapaDealer: bygg } = await figur();
    await sidbytetSlut();
    signal?.throwIfAborted();
    const dealer = await bygg({ niva, stil: ny, ...(signal && { signal }) });
    // Den första förbereds tillsammans med resten av rummet.
    if (ny !== stil) await varm?.(dealer);
    return dealer;
  });
}
