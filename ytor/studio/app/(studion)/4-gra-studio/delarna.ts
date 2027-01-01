// Scenens delar ur valen, för steg 4 och för bilden i steg 5. Utan React.
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import type { Bordsscen } from '@scout/innehall-scener/format';
import { graStudio as ord } from '../../../texter/gra-studio.ts';
import type { Utbud } from '../../../utbud.ts';
import { type Scenval, visningen } from '../../../valen.ts';

/** Det som ska ritas. Ett val som inte finns i utbudet blir det första i listan. */
export function delarna({ bakgrund, bord, sko, slask }: Scenval, utbud: Utbud) {
  const urLista = <T extends { readonly id: string }>(lista: readonly T[], id: string): T => lista.find((rad) => rad.id === id) ?? lista[0]!;
  return {
    visning: visningen(bakgrund, utbud) ?? { slag: 'studio' as const },
    bakgrundsnamn: utbud.bakgrunder.find(({ id }) => id === bakgrund)?.namn ?? ord.egenFarg,
    bord: urLista(utbud.bord, bord),
    sko: urLista(utbud.skor, sko),
    slask: urLista(utbud.slaskar, slask),
  };
}

/** Scenen som den öppnas. Bakgrunden läggs på efteråt med `bytBakgrund`. Då går det att veta när rummet syns. */
export const forstaScenen = ({ bord, sko, slask }: Pick<Bordsscen, 'bord' | 'sko' | 'slask'>): Bordsscen => ({
  sceneId: 'studion', version: 1, dealer: { slag: 'stillbild' }, bord, mattversion: MATT.version, platsversion: PLATSVERSION,
  bakgrund: { slag: 'studio' }, sko, slask, stol: null, stillbild: null,
});
