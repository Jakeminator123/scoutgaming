// Bilden av en sparad scen, tagen i studion före Lägg ut. Den hör till scenen och sparningen, och versionen som låses får den. En bild
// som saknas hindrar aldrig. Bara för servern. Om sparningen får ha en bild avgör `kravStillbildsplats` i lagring.ts.
import { type Las, SakertFel, type Tx } from '@scout/grund-databas';
import { lasFil } from '@scout/grund-filer';
import { lasFilerForPekare } from '@scout/grund-filer/pekare';
import { idUr } from './rader.ts';

export type Sparning = { readonly sceneId: string; readonly revision: number };

/** Filens id i registret. Samma sparning ger alltid samma id, så den har högst en bild och ett omförsök hittar den. */
export const stillbildsId = (sceneId: string, revision: number): string => idUr(`scout/stillbild/${sceneId.toLowerCase()}/${revision}`);

/** En fil som är okänd, borttagen eller begärd bort är ingen bild. Andra fel går vidare. */
const annarsNull = (fel: unknown): null => {
  if (fel instanceof SakertFel && fel.kod === 'saknas') return null;
  throw fel;
};

/** Har sparningen redan en bild? */
export async function harStillbild(db: Las, { sceneId, revision }: Sparning): Promise<boolean> {
  const fil = await lasFil(db, stillbildsId(sceneId, revision)).catch(annarsNull);
  return fil?.slag === 'scener' && fil.store === 'public';
}

/** Id:t på sparningens bild, låst så att ingen begär bort den före commit. Null utan bild. */
export async function taStillbilden(tx: Tx, { sceneId, revision }: Sparning): Promise<string | null> {
  const filer = await lasFilerForPekare(tx, [{ id: stillbildsId(sceneId, revision), slag: 'scener' }]).catch(annarsNull);
  return filer?.[0]?.store === 'public' ? filer[0].id : null;
}
