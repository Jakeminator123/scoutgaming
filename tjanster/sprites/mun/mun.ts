// Munnen: läppsynken till ett ljud, och muncachen i diskens mapp mun/. Här ska läppsynken beställas, troligen hos RunPod.
// Inte kopplat än: bara cachen läses. Om munnen blir en film eller en fil med munlägen är inte avgjort, så båda godtas.
import { fardigFil, type Disk } from '../disk.ts';
import { FILTYPER } from '../kontrakt.ts';

/** Vägen till munnen för ett ljud, eller null. Munnen heter som sitt ljud: tal/<nyckel>.mp3 hör ihop med mun/<nyckel>.<filslut>. */
export async function lappsynka(disk: Disk | null, nyckel: string): Promise<string | null> {
  for (const filslut of Object.keys(FILTYPER.mun)) {
    const vag = await fardigFil(disk, 'mun', `${nyckel}${filslut}`);
    if (vag) return vag;
  }
  // Inte kopplat än: saknas munnen ska den beställas för ljudet och sparas under samma namn.
  return null;
}
