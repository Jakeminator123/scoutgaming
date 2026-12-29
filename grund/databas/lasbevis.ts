// Läsbeviset: kvittot på att någon har prövat rätten att läsa pengar eller namn på spelare.
// Det utfärdas genom den egna dörren ./utfarda. Här ligger det som läser det.
import { SakertFel } from './fel.ts';
import { kravOppen } from './transaktion.ts';
import type { Tx } from './typer.ts';

declare const lasbevis: unique symbol;

/** Går inte att skriva för hand och dör med transaktionen. Objektet är tomt: innehållet står i UTFARDADE. */
export interface Lasbevis {
  readonly [lasbevis]: true;
}

export type Lasomfang = { slag: 'alla' } | { slag: 'bolag'; bolagId: string } | { slag: 'spelare'; spelarId: string };

/** Alla bevis som har utfärdats. Skrivs bara av utfarda.ts. */
export const UTFARDADE = new WeakMap<Lasbevis, { readonly tx: Tx; readonly omfang: Lasomfang; readonly ratt: string }>();

/** Kastar om beviset är påhittat, gavs i en annan transaktion eller gäller en rätt som inte står i listan. */
export function kravLasbevis(tx: Tx, bevis: Lasbevis, ratter: readonly string[]): Lasomfang {
  kravOppen(tx);
  const utfardat = UTFARDADE.get(bevis);
  if (utfardat && utfardat.tx === tx && ratter.includes(utfardat.ratt)) return utfardat.omfang;
  const fel = new SakertFel('nekad', 403);
  fel.message = 'Läsbeviset är påhittat, hör till en annan transaktion eller gäller en annan rätt.';
  throw fel;
}
