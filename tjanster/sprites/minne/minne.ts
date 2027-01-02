// Minnet: det maskinen minns om ett bord mellan frågorna. Det ska ligga på diskens mapp minne/. Inte kopplat än: inget sparas.
import type { Disk } from '../disk.ts';
import type { Handelse } from '../kontrakt.ts';

/** En rad i minnet. Spelaren är en plats här också: varken namn eller konto, och aldrig saldo. */
export type Minnesrad = { readonly plats: number; readonly handelse: Handelse; readonly sagt: string };

export type Minne = {
  /** Det som minnet har om bordet, äldst först. */
  hamta(bord: string): Promise<readonly Minnesrad[]>;
  lagg(bord: string, rad: Minnesrad): Promise<void>;
};

export function skapaMinne(_disk: Disk | null): Minne {
  // Inte kopplat än: här ska raderna läsas ur och skrivas till en fil per bord under diskens mapp minne/.
  return { hamta: async () => [], lagg: async () => {} };
}
