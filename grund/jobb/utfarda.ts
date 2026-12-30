// Dörren @scout/grund-jobb/utfarda. Bara innehall/personer läser den, efter att den har prövat personens ja.
import type { Tx } from '@scout/grund-databas';
import { JobbFel } from './fel.ts';
import { arUuid } from './koder.ts';
import { type Andamal, type Personbevis, UTFARDADE } from './personbevis.ts';

export type { Andamal, Personbevis } from './personbevis.ts';

/** Beviset gäller i tx, för exakt den här personen och det här ändamålet. Anropas när ja:et är prövat i samma tx. */
export function utfardaPersonbevis(tx: Tx, { personId, andamal }: { personId: string; andamal: Andamal }): Personbevis {
  if (!arUuid(personId)) throw new JobbFel('felformad', { falt: 'personId' });
  const bevis = Object.freeze({}) as Personbevis;
  UTFARDADE.set(bevis, { tx, personId, andamal });
  return bevis;
}
