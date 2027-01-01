// Steget i Lägg ut som sparar scenens bild. Filen läggs i det publika lagret före transaktionen, och raden skrivs i den. Den version
// som sedan låses hittar bilden själv, se sparaScenversion i innehall/scener.
//
// Varje anrop har en egen sökväg, som skyddad() kräver av ett förarbete. Städningen tar därför bara anropets egen fil, och behöver
// varken läsa registret eller ta ett lås. Med en delad sökväg räcker inget lås i transaktionen: ett annat anrop kan ha laddat upp bilden
// utan att ha öppnat sin än. Två samtidiga anrop möts i registreraFil, för id:t är detsamma: den andra väntar på den första, får
// inaktuell och städar sin egen fil. Låsordningen är som förut: filens rad och sedan kontot.
import { createHash, randomBytes } from 'node:crypto';
import type { Tx } from '@scout/grund-databas';
import { type Fil, FilFel, filsokvag, registreraFil } from '@scout/grund-filer';
import { kravStillbildsplats, stillbildsId } from '@scout/innehall-scener/lagring';
import { pool } from '../miljo.ts';
import { lasBildlager } from './bildlager.ts';

/** En bild som `lasStillbild` har prövat. */
export type Provbild = { readonly revision: number; readonly bild: Uint8Array };

const TYP = 'image/jpeg';
/** Märket för en kommentar, och längden: 2 byte för den själv och 16 för talet. De 20 är det som STILLBILD lämnar upp till 1 MB. */
const KOMMENTAR = Buffer.from([0xff, 0xfe, 0, 18]);

/**
 * Bilden med ett slumpat tal i en kommentar, som aldrig syns. Sökvägen bär innehållets avtryck, så två lika bilder får var sin.
 * Kommentaren står efter appdelarna, för JFIF ska ligga först.
 */
export function medEgetTal(bild: Uint8Array): Uint8Array {
  const data = new DataView(bild.buffer, bild.byteOffset, bild.byteLength);
  let vid = 2;
  while ((data.getUint16(vid) & 0xfff0) === 0xffe0) vid += 2 + data.getUint16(vid + 2);
  return Buffer.concat([bild.subarray(0, vid), KOMMENTAR, randomBytes(16), bild.subarray(vid)]);
}

/** Servern bestämmer id, typ och sökväg. Inget av det kommer från webbläsaren. */
function somFil(sceneId: string, revision: number, bild: Uint8Array): Fil {
  const id = stillbildsId(sceneId, revision);
  const sha256 = createHash('sha256').update(bild).digest('hex');
  return { id, slag: 'scener', store: 'public', path: filsokvag('scener', id, sha256, TYP), sha256, bytes: bild.byteLength, contentType: TYP, personId: null };
}

/** Förarbetet i rutten: platsen prövas före lagret, så att en dealer med en person aldrig får en publik fil. */
export async function laggUppBilden(sceneId: string, { revision, bild }: Provbild): Promise<{ varde: Fil; stada: () => Promise<void> }> {
  await kravStillbildsplats(pool(), { sceneId, revision });
  const lager = lasBildlager();
  if (!lager) throw new FilFel('lagring');
  const egen = medEgetTal(bild);
  const fil = somFil(sceneId, revision, egen);
  const stada = (): Promise<void> => lager.taBort(fil);
  try {
    await lager.spara(fil, egen);
  } catch (fel) {
    // Felet säger inte om filen hann sparas, och inget senare anrop hittar den.
    await stada().catch(() => {});
    throw fel;
  }
  return { varde: fil, stada };
}

/** Prövar platsen igen och skriver raden. Fick sparningen en annan bild under tiden blir det inaktuell, och den första gäller. */
export async function registreraBilden(tx: Tx, plats: { sceneId: string; revision: number }, fil: Fil): Promise<void> {
  await kravStillbildsplats(tx, plats);
  await registreraFil(tx, fil);
}
