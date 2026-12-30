// Dörren @scout/grund-bolag/borttagning. Bara grund/publicering läser den, och tar bort bolagets spel i samma transaktion.
import type { Tx } from '@scout/grund-databas';
import type { ScoutAktor } from '@scout/grund-konton';
import { oppnaBolag, sparaBolag } from './bolag.ts';
import { BolagsFel } from './fel.ts';

/** Det som alltid blir kvar. Går ut genom huvuddörren. */
export const BORTTAGNING_BEHALLER = Object.freeze(['journal', 'ledger', 'publiceringar'] as const);

/**
 * Sätter bara bolaget till removed. Raden, medlemmarna och adressen finns kvar, och läget är slutgiltigt. namn är
 * bolagets namn, skrivet av den som tar bort, och ska stämma exakt.
 */
export async function taBortBolag(
  tx: Tx,
  aktor: ScoutAktor,
  u: { operatorId: string; namn: string; expectedRevision: number; requestId: string },
): Promise<void> {
  const bolag = await oppnaBolag(tx, aktor, u, 'bolag.tabort');
  if (bolag.hus) throw new BolagsFel('nekad');
  if (u.namn !== bolag.namn) throw new BolagsFel('ogiltigt');
  await sparaBolag(tx, aktor, bolag, { lage: 'removed' }, {
    handling: 'operator.removed', detalj: { slug: bolag.slug, namn: bolag.namn }, requestId: u.requestId,
  });
}
