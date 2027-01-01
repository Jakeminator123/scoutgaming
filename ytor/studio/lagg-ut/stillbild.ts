// Steget i Lägg ut som sparar scenens bild. Filen läggs i det publika lagret före transaktionen, och raden skrivs i den. Den version
// som sedan låses hittar bilden själv, se sparaScenversion i innehall/scener.
import { createHash } from 'node:crypto';
import type { Tx } from '@scout/grund-databas';
import { type Fil, FilFel, filsokvag, lasFil, registreraFil } from '@scout/grund-filer';
import { kravStillbildsplats, stillbildsId } from '@scout/innehall-scener/lagring';
import { pool } from '../miljo.ts';
import { lasBildlager } from './bildlager.ts';

/** En bild som `lasStillbild` har prövat. */
export type Provbild = { readonly revision: number; readonly bild: Uint8Array };

const TYP = 'image/jpeg';
/** Servern bestämmer id, typ och sökväg. Inget av det kommer från webbläsaren. */
function somFil(sceneId: string, { revision, bild }: Provbild): Fil {
  const id = stillbildsId(sceneId, revision);
  const sha256 = createHash('sha256').update(bild).digest('hex');
  return { id, slag: 'scener', store: 'public', path: filsokvag('scener', id, sha256, TYP), sha256, bytes: bild.byteLength, contentType: TYP, personId: null };
}

/** Förarbetet i rutten: platsen prövas före lagret, så att en dealer med en person aldrig får en publik fil. */
export async function laggUppBilden(sceneId: string, bilden: Provbild): Promise<{ varde: Fil; stada: () => Promise<void> }> {
  await kravStillbildsplats(pool(), { sceneId, revision: bilden.revision });
  const lager = lasBildlager();
  if (!lager) throw new FilFel('lagring');
  const fil = somFil(sceneId, bilden);
  await lager.spara(fil, bilden.bild);
  return {
    varde: fil,
    async stada() {
      // Två lika bilder har samma sökväg. Har den andra begäran skrivit raden är filen dess. Går raden inte att läsa står filen kvar.
      const sparad = await lasFil(pool(), fil.id).catch((fel: unknown) => {
        if (fel instanceof FilFel && fel.kod === 'saknas') return null;
        throw fel;
      });
      if (sparad?.path !== fil.path) await lager.taBort(fil);
    },
  };
}

/** Prövar platsen igen och skriver raden. Fick sparningen en annan bild under tiden blir det inaktuell, och den första gäller. */
export async function registreraBilden(tx: Tx, plats: { sceneId: string; revision: number }, fil: Fil): Promise<void> {
  await kravStillbildsplats(tx, plats);
  await registreraFil(tx, fil);
}
