// Adressen till en fil i det publika lagret. `lasLager` är lagret, ur inställningarna. `lageradress` är bolagets val: där har
// adressen bara rätt form, så att scenen står i valen också utan lager. `bildadress` gör den till en riktig.
// Ren kod: proxy.ts läser den före varje sida. Läs den bara på servern, för webbläsaren har inga inställningar.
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

/** En bilds sökväg, så som `filsokvag` i grund/filer ger den. `lageradress` sätter ett snedstreck först. */
const SOKVAG = /^\/?((?:scener|bakgrunder)\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[0-9a-f]{64}\.(?:jpg|png|webp))$/;

/** Bildens riktiga adress. Null utan lager och för en trasig sökväg: då ritas bilden i stället. */
export function bildadress(vag: string | null, lager: Lager | null = lasLager()): string | null {
  const path = vag === null ? undefined : SOKVAG.exec(vag)?.[1];
  return lager && path !== undefined ? lager.adress({ store: 'public', path }) : null;
}

/**
 * Lagret som bordets scen och bilderna på korten hämtas ur. `FILVARD` är lagrets värd. `FILVAG` är en väg på den egna adressen och gäller
 * bara i det lokala läget. Ett trasigt värde räknas som inget. null: inget lager, och då är bordet platt
 * och korten ritade.
 */
export function lasLager({ FILVARD = '', FILVAG = '', INGRESS_LAGE }: Miljo = process.env): Lager | null {
  if (VARD.test(FILVARD)) return lagret(FILVARD, `https://${FILVARD}`);
  return INGRESS_LAGE === 'lokalt' && VAG.test(FILVAG) ? lagret(null, FILVAG) : null;
}

const lagret = (vard: string | null, rot: string): Lager => ({
  vard,
  adress: ({ store, path }) => (store === 'public' ? `${rot}/${path}` : null),
});
