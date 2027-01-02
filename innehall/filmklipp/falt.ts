// Fältreglerna som kontroll.ts och tagning.ts delar. Gränserna är databasens. Bara för den här mappen.
import { text, type Falt, type Prov } from '@scout/innehall-bord/kontroll';
import { arRattKallhand } from '@scout/innehall-rorelser/paket/delning';
import type { Filmklipp } from './format.ts';

/** Högsta heltalet i databasens kolumner. */
const STORST = 2_147_483_647;

export const heltal = (minst: number, hogst = STORST): Prov => (v) =>
  Number.isInteger(v) && (v as number) >= minst && (v as number) <= hogst
    ? null
    : `ska vara ett heltal från ${minst}${hogst === STORST ? '' : ` till ${hogst}`}`;
export const nagot = (...val: readonly string[]): Prov => (v) => (val.includes(v as string) ? null : `ska vara ${val.join(' eller ')}`);
export const tomt = (prov: Prov): Prov => (v) => (v === null ? null : prov(v));
const valfritt = (prov: Prov): Prov => (v) => (v === undefined ? null : prov(v));

/** Vad filmen gäller: platsen, handen, kortet och riktningen. Källhanden saknas i allt som sparades innan den fanns. */
export const MAL: Falt = {
  plats: ['platsen', tomt(heltal(1, 7))],
  hand: ['handen', tomt(heltal(1, 4))],
  franHand: ['handen som kortet tas från', valfritt(heltal(1, 3))],
  kort: ['kortets nummer', tomt(heltal(1))],
  riktning: ['riktningen', tomt(nagot('ut', 'in'))],
};
export const ANKARE: Falt = { namn: ['namnet', text(40)], version: ['versionen', text(100)] };
export const RUTOR: Falt = { forsta: ['första rutan', heltal(0)], sista: ['sista rutan', heltal(0)] };

/** Hur filmen är gjord och hur den går att visa. Ett klipp och en tagning har samma fält. */
export const FILMEN: Falt = {
  metod: ['metoden', nagot('docka-filmad', 'genererad-dockfilm', 'genererad-ankarbild', 'filmad-person')],
  kvalitet: ['kvaliteten', tomt(nagot('prov', 'slutlig'))],
  rutor: ['antalet rutor', heltal(1)],
  bilderPerSekund: ['antalet bilder per sekund', heltal(1)],
  kamera: ['kameran', text(40)],
  bordsform: ['bordets form', text(40)],
};
export const BILD: Falt = { bredd: ['bredden', heltal(1)], hojd: ['höjden', heltal(1)] };

/** Körs bara när varje fält för sig är rätt. */
export const provaKallhand = ({ handling, hand, franHand }: Pick<Filmklipp, 'hand' | 'franHand'> & { readonly handling: string | null }, vad: string): readonly string[] =>
  (arRattKallhand({ handling: handling ?? '', mal: { hand, franHand } }) ? []
    : [`${vad}: bara en delning tar kortet från en annan hand, och den ska vara lägre än handen som får det.`]);

/** Körs bara när varje fält för sig är rätt. */
export function provaKvalitet({ metod, kvalitet }: Pick<Filmklipp, 'metod' | 'kvalitet'>, vad: string): readonly string[] {
  const genererad = metod === 'genererad-dockfilm' || metod === 'genererad-ankarbild';
  if (genererad && kvalitet === null) return [`${vad}: en genererad film ska ha en kvalitet.`];
  if (!genererad && kvalitet !== null) return [`${vad}: bara en genererad film har en kvalitet.`];
  return [];
}
