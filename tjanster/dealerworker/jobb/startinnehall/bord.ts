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

/**
 * Id:t på bordet med den 3D-filen. En ny fil ger alltså ett nytt bord, och ett bord i en låst scen byter aldrig fil. `bord` är
 * id:t i innehall/bord/filtar, och `fil` filens id.
 */
export const bordMedFil = (bord: string, fil: string): string => fastId('bord', `${bord}/${fil}`);

export async function laggInBord(tx: Tx): Promise<string[]> {
  const rader: string[] = [];
  for (const bord of BORDEN) {
    rader.push(await sparaMedRad(`Bordet ${bord.namn}`, () => sparaBord(tx, { ...bord, id: fastId('bord', bord.id) }), 'inlagt'));
  }
  rader.push(await sparaMedRad('Skon', () => sparaTillbehor(tx, SKO, { kameror: KAMEROR })));
  rader.push(await sparaMedRad('Slasken', () => sparaTillbehor(tx, SLASK, { kameror: KAMEROR })));
  return rader;
}
