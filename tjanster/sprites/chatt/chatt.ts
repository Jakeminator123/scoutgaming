// Chatten: det dealern säger. Här ska AI-modellen på maskinen svara, med dealerns personlighet ur diskens mapp chatt/.
// Inte kopplat än: svaren är fasta, ett per händelse.
import type { Fraga, Handelse, Stamning } from '../kontrakt.ts';
import type { Minnesrad } from '../minne/minne.ts';

/** Dealerns ord och stämningen som hör till dem. */
export type Ord = { readonly text: string; readonly stamning?: Stamning };

export const FASTA_SVAR: Readonly<Record<Handelse, Ord>> = {
  chatt: { text: 'Jag hör dig. Lycka till vid bordet.', stamning: 'lugn' },
  satt_sig: { text: 'Välkommen till bordet.', stamning: 'glad' },
  vann: { text: 'Snyggt spelat.', stamning: 'glad' },
  forlorade: { text: 'Nästa hand kan bli din.', stamning: 'lugn' },
  lika: { text: 'Lika den här gången.', stamning: 'allvarlig' },
};

/** Dealerns ord, eller null när dealern är tyst. `tidigare` är det minnet har om bordet. */
export async function svara(fraga: Fraga, _tidigare: readonly Minnesrad[]): Promise<Ord | null> {
  // Inte kopplat än: här frågas modellen, med personligheten, frågan och det minnet har.
  return FASTA_SVAR[fraga.handelse];
}
