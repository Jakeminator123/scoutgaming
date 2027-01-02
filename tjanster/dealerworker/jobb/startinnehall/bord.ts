// Borden, skon och slasken utan fil: koden ritar dem. Borden med en 3D-fil läggs in av bordsfilen.ts.
import type { Tx } from '@scout/grund-databas';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { Tillbehor } from '@scout/innehall-bord/format';
import { sparaBord, sparaTillbehor } from '@scout/innehall-bord/lagring';
import { MATT } from '@scout/innehall-bord/matt';
import { fastId } from './id.ts';
import { sparaMedRad } from './rad.ts';

/** Ritade av kod syns de rätt från varje kamera. Det här är spelets. */
const KAMEROR = ['kamera-1'];

export const SKO: Tillbehor = { id: fastId('tillbehor', 'sko'), namn: 'Sko', slag: 'sko', form: MATT.form };
export const SLASK: Tillbehor = { id: fastId('tillbehor', 'slask'), namn: 'Slask', slag: 'slask', form: MATT.form };

// Id:t på bordet med en viss 3D-fil. Regeln står hos scenerna, som i id.ts: Lägg ut hittar den gemensamma filen på samma id.
export { bordMedFil } from '@scout/innehall-scener/rader';

export async function laggInBord(tx: Tx): Promise<string[]> {
  const rader: string[] = [];
  for (const bord of BORDEN) {
    rader.push(await sparaMedRad(`Bordet ${bord.namn}`, () => sparaBord(tx, { ...bord, id: fastId('bord', bord.id) }), 'inlagt'));
  }
  rader.push(await sparaMedRad('Skon', () => sparaTillbehor(tx, SKO, { kameror: KAMEROR })));
  rader.push(await sparaMedRad('Slasken', () => sparaTillbehor(tx, SLASK, { kameror: KAMEROR })));
  return rader;
}
