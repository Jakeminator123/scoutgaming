// Läsningarna till bolagets rapport: bolaget som sidan kräver, och pengarna som får saknas.
import { type Bolag, type BolagsAktor, minaBolag } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { type Bolagslage, medBolag } from '../../../../delar/med-bolag.ts';
import type { Rapport, Rapportval } from '../../../../delar/rapport.ts';
import { lasRapport } from '../../../../delar/rapportlasning.ts';

export type Rapportsidan = { bolag: Bolag; harFlera: boolean };

export async function lasRapportsidan({ tx, aktor, bolag }: Bolagslage): Promise<Rapportsidan> {
  return { bolag, harFlera: (await minaBolag(tx, aktor)).length > 1 };
}

/** Körs i lasKalla, i en ny transaktion. Därför prövas bolaget igen. Scouts del följer aldrig med i svaret. */
export function lasEgenRapport(tx: Tx, aktor: BolagsAktor, slug: string, i: { val: Rapportval; nu: Date }): Promise<Rapport> {
  return medBolag('rapport.lasa', ({ tx: egen, bolag, bevis }) => lasRapport(egen, bevis, { ...i, hemvaluta: bolag.valuta, medScout: false }))(
    tx, aktor, { delar: { bolag: slug } },
  );
}
