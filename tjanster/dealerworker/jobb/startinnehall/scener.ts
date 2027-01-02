// Den låsta scenen som finns från början: en stillbildsscen utan dealer. Den kräver borden och bakgrunderna i samma databas.
import { SakertFel, type Tx } from '@scout/grund-databas';
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { frysStillbild, skapaScen } from '@scout/innehall-scener/lagring';
import { STARTSCEN } from '@scout/innehall-scener/startscen';
import { SKO, SLASK } from './bord.ts';
import { bakgrundsId, fastId } from './id.ts';
import { sparaMedRad } from './rad.ts';

/**
 * Bara den version som gäller. En äldre som redan är låst står kvar, och en ny databas får den aldrig. Har studion lagt ut en egen
 * version på samma nummer står också den kvar: raden säger det, och resten läggs in.
 */
export async function laggInScen(tx: Tx, skapadAv: string): Promise<string[]> {
  const { sceneId, version, namn } = STARTSCEN;
  const vad = `Scenen ${namn}`;
  await sparaMedRad(vad, () => skapaScen(tx, { id: sceneId, namn, skapadAv }));
  try {
    const utfall = await frysStillbild(tx, {
      sceneId,
      version,
      // Förvalen: Grafit och Grön.
      bord: fastId('bord', BORDEN[0].id),
      bakgrund: bakgrundsId(FASTA[0].id),
      sko: SKO.id,
      slask: SLASK.id,
      stol: null,
      stillbild: null,
      skapadAv,
    });
    return [`${vad}: ${utfall === 'ny' ? 'inlagd' : 'fanns redan'}`];
  } catch (fel) {
    if (fel instanceof SakertFel && fel.kod === 'inaktuell') return [`${vad}: inte inlagd, scenen har redan en annan version ${version}`];
    throw fel;
  }
}
