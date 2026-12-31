// Läser ett bolags rapport, för bolagets sida och för chefens. Anropas i lasKalla: går det inte säger rutan det, aldrig 0.
import type { Lasbevis, Tx } from '@scout/grund-databas';
import { bolagsrapport } from '@scout/grund-planbok/rapport';
import { lasSpelnamn } from '@scout/grund-publicering';
import { byggRapport, type Rapport, type Rapportval } from './rapport.ts';
import { perioder } from './veckan.ts';

/** bevis ska gälla rapport.lasa för ett bolag, och bolaget tas ur det. hemvaluta är bolagets egen. medScout är bara chefens. */
export async function lasRapport(
  tx: Tx,
  bevis: Lasbevis,
  i: { val: Rapportval; hemvaluta: string; nu: Date; medScout: boolean },
): Promise<Rapport> {
  const period = perioder(i.nu, i.val.dagar);
  const rader = await bolagsrapport(tx, bevis, { period: period.nu });
  const fore = await bolagsrapport(tx, bevis, { period: period.fore });
  // Ett spel som saknas i svaret står kvar med sina pengar, som Borttaget spel.
  const namn = await lasSpelnamn(tx, bevis, [...new Set(rader.map(({ spelId }) => spelId))]);
  return byggRapport({ ...i, rader, fore, namn });
}
