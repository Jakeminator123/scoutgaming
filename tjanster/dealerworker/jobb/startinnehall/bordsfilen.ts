// Bordets 3D-fil ur en mapp utanför repot, och de fyra borden med den. Filen prövas mot formatet innan något är skrivet.
//
// Ett sparat bord ändras aldrig, så borden utan fil står kvar och varje fil ger fyra nya rader. Meningarna nämner aldrig ett
// namn ur filen eller en sökväg.
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { type BlobKlient, FilFel, registreraFil } from '@scout/grund-filer';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { HOGSTA_BORDSFIL } from '@scout/innehall-bord/kontroll';
import { sparaBord } from '@scout/innehall-bord/lagring';
import { provaBordsfil } from '../latt-bord.ts';
import { bordMedFil } from './bord.ts';
import { avtryck, InteILagret, type Lagerfil, skrivFil, tillLagerfil } from './lagret.ts';
import { sparaMedRad, Stopp } from './rad.ts';

/** `vag` är filen, eller mappen som `latt-bord.ts` skrev `bord.glb` i. Varje fel är ett stopp, och här är inget skrivet än. */
export async function lasBordsfil(vag: string): Promise<Lagerfil> {
  const saknas = (): never => {
    throw new Stopp('Bordets 3D-fil finns inte eller går inte att läsa. Efter --bord står filen, eller mappen med bord.glb.');
  };
  const posten = await stat(vag).catch(saknas);
  const fil = posten.isDirectory() ? join(vag, 'bord.glb') : vag;
  // Storleken först, så att en helt annan och mycket stor fil aldrig läses in.
  const { size } = await stat(fil).catch(saknas);
  if (size > HOGSTA_BORDSFIL) throw new Stopp('Bordets 3D-fil är för stor. Gör om den med latt-bord.ts.');
  const innehall = await readFile(fil).catch(saknas);
  const brister = await provaBordsfil(innehall).catch(() => {
    throw new Stopp('Bordets 3D-fil är trasig.');
  });
  // Bristerna kan bära namn ur filen, så de visas av latt-bord.ts och inte här.
  if (brister.length > 0) throw new Stopp('Bordets 3D-fil stämmer inte med bordets mått och material. Gör om den med latt-bord.ts.');
  // Id:t kommer ur innehållet, så en fil som är gjord om blir en ny fil och aldrig en ändrad.
  return tillLagerfil('bord', 'bord', avtryck(innehall), innehall, 'model/gltf-binary');
}

/** Raderna, och filens id när borden med den är inlagda. Annars null, och då låses ingen scen med den. */
export async function laggInBordsfil(pool: Databaspool, klient: BlobKlient, bordsfil: Lagerfil): Promise<{ rader: string[]; fil: string | null }> {
  const { fil } = bordsfil;
  try {
    // Filen först. Avbryts kommandot innan raderna är sparade används den nästa gång.
    await skrivFil(klient, bordsfil);
    const rader = await transaktion(pool, async (tx) => {
      await registreraFil(tx, fil);
      const svar: string[] = [];
      for (const bord of BORDEN) {
        svar.push(await sparaMedRad(`Bordet ${bord.namn} med 3D-fil`, () =>
          sparaBord(tx, { ...bord, id: bordMedFil(bord.id, fil.id) }, { fil: fil.id }), 'inlagt'));
      }
      return svar;
    });
    return { rader, fil: fil.id };
  } catch (fel) {
    if (fel instanceof InteILagret) return { rader: ['Bordets 3D-fil: väntar, den finns inte i lagret än'], fil: null };
    if (fel instanceof FilFel && fel.kod === 'saknas') return { rader: ['Bordets 3D-fil: väntar, den är borttagen'], fil: null };
    throw fel;
  }
}
