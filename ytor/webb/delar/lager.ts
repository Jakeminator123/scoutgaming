// Adressen till en fil i det publika lagret. `lasLager` är bordets, ur inställningarna. `lageradress` är bolagets val: där har
// adressen bara rätt form, så att scenen står i valen, och ingen bild visas än. Ren kod: proxy.ts läser den före varje sida.
import type { Filadress } from '@scout/innehall-scener/lagring';
import type { Miljo } from '../miljo.ts';

/** `vard` är värden som säkerhetsregeln släpper fram. Den är null när filerna ligger på den egna adressen. */
export type Lager = { readonly vard: string | null; readonly adress: Filadress };

/** Samma prövning som studions, i ytor/studio/filer.ts. */
const VARD = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
/** En väg på den egna adressen. Två snedstreck hade lett till en annan värd. */
const VAG = /^(?:\/[\w-]+)+$/;

/** null för en fil utanför det publika lagret. Spelaren når den inte, så scenen går inte att välja. */
export const lageradress: Filadress = ({ store, path }) => (store === 'public' ? `/${path}` : null);

/** Adressen som en bild på sidan får ha, annars null. Då ritas filten eller färgen i stället. */
export function bildadress(adress: string | null): string | null {
  return adress?.startsWith('https://') ? adress : null;
}

/**
 * Lagret som bordets scen hämtar sina filer ur. `FILVARD` är lagrets värd. `FILVAG` är en väg på den egna adressen och gäller
 * bara i det lokala läget. Ett trasigt värde räknas som inget. null: inget lager, och då är bordet platt.
 */
export function lasLager({ FILVARD = '', FILVAG = '', INGRESS_LAGE }: Miljo = process.env): Lager | null {
  if (VARD.test(FILVARD)) return lagret(FILVARD, `https://${FILVARD}`);
  return INGRESS_LAGE === 'lokalt' && VAG.test(FILVAG) ? lagret(null, FILVAG) : null;
}

const lagret = (vard: string | null, rot: string): Lager => ({
  vard,
  adress: ({ store, path }) => (store === 'public' ? `${rot}/${path}` : null),
});
