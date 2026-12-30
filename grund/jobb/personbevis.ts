// Personbeviset: kvitto på att innehall/personer har prövat personens ja och håller personens lås i den här transaktionen.
// Det utfärdas genom den egna dörren ./utfarda. Här ligger det som läser det.
import type { Tx } from '@scout/grund-databas';
import { JobbFel } from './fel.ts';

declare const personbevis: unique symbol;

/** Går inte att skriva för hand och dör med transaktionen. Objektet är tomt: innehållet står i UTFARDADE. */
export interface Personbevis {
  readonly [personbevis]: true;
}

/** Vad personen har sagt ja till. radera gäller bara jobbet som raderar personen. */
export type Andamal = 'bygga' | 'leverantor' | 'radera';

/** Alla bevis som har utfärdats. Skrivs bara av utfarda.ts. */
export const UTFARDADE = new WeakMap<Personbevis, { readonly tx: Tx; readonly personId: string; readonly andamal: Andamal }>();

/**
 * Personens id, eller null när anroparen uttryckligen säger att ingen person är inblandad. Att radera kräver alltid en.
 * Kastar om beviset är påhittat, gavs i en annan transaktion eller gäller något annat. Att null stämmer med dealern
 * prövar anroparen: det vet bara databasen.
 */
export function kravPersonbevis(tx: Tx, bevis: Personbevis | null, andamal: Andamal): string | null {
  if (bevis === null && andamal !== 'radera') return null;
  const utfardat = bevis === null ? undefined : UTFARDADE.get(bevis);
  if (utfardat && utfardat.tx === tx && utfardat.andamal === andamal) return utfardat.personId;
  throw new JobbFel('fel_person');
}
