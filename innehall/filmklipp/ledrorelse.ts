// Från filmen som ett led följer till rörelsen i databasen. Snittet bär filmens avtryck, och klippet bär rörelsens id och version.
import type { Kedjebit, Schemarad } from '@scout/innehall-rorelsescheman/format';
import type { Filmklipp } from './format.ts';
import type { Ledrorelse } from './tagning.ts';

/** En rad ur lasListansRorelser i innehall/rorelsescheman. `rad` är null när paketet inte längre har rörelsen. */
export type Listrorelse = { readonly id: string; readonly version: number; readonly rad: Schemarad | null };

/** Ledets rutor i hela kedjan, eller null. Ledet ska rymmas i en bit, och en skarvruta räknas en gång. */
function iKedjan(kedja: readonly Kedjebit[], { avtryck, forsta, sista }: Ledrorelse): { readonly forsta: number; readonly sista: number } | null {
  let plats = 0;
  for (const bit of kedja) {
    if (bit.avtryck === avtryck && forsta >= bit.start && sista < bit.start + bit.rutor) {
      return { forsta: plats + forsta - bit.start, sista: plats + sista - bit.start };
    }
    plats += bit.rutor - 1;
  }
  return null;
}

/**
 * Rörelsen som ledet följer, med rutorna räknade i hela rörelsen. Ledets egna rutor räknas i filmen. En rörelse som är filmen ensam
 * går före en där filmen är en bit av flera, och sedan gäller listans ordning. Null när ingen rad passar: klippet sparas ändå.
 */
export function rorelseForLed(rorelse: Ledrorelse | null, lista: readonly Listrorelse[]): Filmklipp['rorelse'] {
  if (!rorelse) return null;
  let iFlera: Filmklipp['rorelse'] = null;
  for (const { id, version, rad } of lista) {
    const rutor = rad && iKedjan(rad.kedja, rorelse);
    if (!rutor) continue;
    if (rad.kedja.length === 1) return { id, version, ...rutor };
    iFlera ??= { id, version, ...rutor };
  }
  return iFlera;
}
