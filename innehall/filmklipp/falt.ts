// Fältreglerna som kontroll.ts och tagning.ts delar. Gränserna är databasens. Bara för den här mappen.
import { text, type Falt, type Prov } from '@scout/innehall-bord/kontroll';

/** Högsta heltalet i databasens kolumner. */
const STORST = 2_147_483_647;

export const heltal = (minst: number, hogst = STORST): Prov => (v) =>
  Number.isInteger(v) && (v as number) >= minst && (v as number) <= hogst
    ? null
    : `ska vara ett heltal från ${minst}${hogst === STORST ? '' : ` till ${hogst}`}`;
export const nagot = (...val: readonly string[]): Prov => (v) => (val.includes(v as string) ? null : `ska vara ${val.join(' eller ')}`);
export const tomt = (prov: Prov): Prov => (v) => (v === null ? null : prov(v));

/** Vad filmen gäller: platsen, handen, kortet och riktningen. */
export const MAL: Falt = {
  plats: ['platsen', tomt(heltal(1, 7))],
  hand: ['handen', tomt(heltal(1, 4))],
  kort: ['kortets nummer', tomt(heltal(1))],
  riktning: ['riktningen', tomt(nagot('ut', 'in'))],
};
export const ANKARE: Falt = { namn: ['namnet', text(40)], version: ['versionen', text(100)] };
export const RUTOR: Falt = { forsta: ['första rutan', heltal(0)], sista: ['sista rutan', heltal(0)] };
