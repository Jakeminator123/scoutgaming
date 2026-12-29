// Dörren @scout/grund-databas/utfarda. Bara grund/konton och grund/bolag läser den, efter att de har prövat rätten.
import { type Lasbevis, type Lasomfang, UTFARDADE } from './lasbevis.ts';
import { kravOppen } from './transaktion.ts';
import type { Tx } from './typer.ts';

/** Beviset gäller i tx, för exakt det här omfånget och den här rätten. Anropas först när rätten är prövad i samma tx. */
export function utfardaLasbevis(tx: Tx, omfang: Lasomfang, ratt: string): Lasbevis {
  kravOppen(tx);
  const bevis = Object.freeze({}) as Lasbevis;
  // En kopia, så att den som bad om beviset inte kan byta bolag i det efteråt.
  UTFARDADE.set(bevis, { tx, omfang: Object.freeze({ ...omfang }), ratt });
  return bevis;
}
