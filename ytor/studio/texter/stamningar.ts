// Stämningarnas ord, på ett ställe: kartan i steg 3 och tagningsplanen visar dem. Värdena är spelets, i kontrakt/onskan.
import type { Stamning } from '@scout/spel-blackjack/kontrakt/onskan';

const ORDEN: Readonly<Record<Stamning, string>> = { lugn: 'Lugn', glad: 'Glad', lekfull: 'Lekfull', allvarlig: 'Allvarlig' };

/** En sparad stämning som spelet inte har visas som den är. */
export const stamningsord = (stamning: string): string => (Object.hasOwn(ORDEN, stamning) ? ORDEN[stamning as Stamning] : stamning);
