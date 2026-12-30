// Dörren @scout/grund-bolag/borttagning. Bara grund/publicering läser den, och tar bort bolagets spel i samma transaktion.
// Signaturer ur förberedelsen: varje funktion kastar tills delen är skriven. Del D skriver koden.
import type { Tx } from '@scout/grund-databas';
import type { ScoutAktor } from '@scout/grund-konton';
import { BolagsFel } from './fel.ts';

/** Det som alltid blir kvar. Går ut genom huvuddörren. */
export const BORTTAGNING_BEHALLER = Object.freeze(['journal', 'ledger', 'publiceringar'] as const);

export function taBortBolag(
  _tx: Tx,
  _aktor: ScoutAktor,
  _u: { operatorId: string; namn: string; expectedRevision: number; requestId: string },
): Promise<void> {
  throw new BolagsFel('lagring');
}
