// Den låsta scenen som finns från början: en stillbildsscen utan dealer. Den kräver borden och bakgrunderna i samma databas.
import type { Tx } from '@scout/grund-databas';
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { frysStillbild, skapaScen } from '@scout/innehall-scener/lagring';
import { STARTSCEN } from '@scout/innehall-scener/startscen';
import { SKO, SLASK } from './bord.ts';
import { fastId } from './id.ts';
import { sparaMedRad } from './rad.ts';

export async function laggInScen(tx: Tx, skapadAv: string): Promise<string[]> {
  const { sceneId, version, namn } = STARTSCEN;
  return [
    await sparaMedRad(`Scenen ${namn}`, async () => {
      await skapaScen(tx, { id: sceneId, namn, skapadAv });
      return frysStillbild(tx, {
        sceneId,
        version,
        // Förvalen: Grafit och Grön.
        bord: fastId('bord', BORDEN[0].id),
        bakgrund: fastId('bakgrund', FASTA[0].id),
        sko: SKO.id,
        slask: SLASK.id,
        stol: null,
        stillbild: null,
        skapadAv,
      });
    }),
  ];
}
