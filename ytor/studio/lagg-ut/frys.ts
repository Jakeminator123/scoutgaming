// Steget i Lägg ut som låser scenen: en ny version när något är ändrat, och allt som hindrar att den läggs ut, i ord. Den som
// anropar rullar tillbaka när svaret har brister. Bolagens lås är redan tagna, för dealerns lås kommer efter dem.
import type { Tx } from '@scout/grund-databas';
import type { Scenprov } from '@scout/grund-publicering';
import type { Sparadscen } from '@scout/innehall-scener/format';
import { provaScen } from '@scout/innehall-scener/kontroll';
import { sparaScenversion } from '@scout/innehall-scener/lagring';
import { HANDLINGAR } from '@scout/spel-blackjack/kontrakt/handlingar';
import { speltider } from '@scout/spel-blackjack/kontrakt/tider';

/** Samma krav som Nytt spel ställer på en scen. Annars kan ett bolag få en scen som sedan inte går att välja. */
const KRAV = {
  handlingar: Object.entries(HANDLINGAR).filter(([, { kravs }]) => kravs).map(([handling]) => handling),
  tider: speltider(),
};

const UTAN_BORDSFIL = 'Spelaren ser ett platt bord utan dealer tills bordets fil är inlagd.';

type Provad = { readonly scen: Sparadscen; readonly andrad: boolean; readonly nyttNamn: boolean; readonly anmarkningar: readonly string[] };
/**
 * `andrad` är falskt när den förra versionen redan har samma innehåll. `nyttNamn` är sant när scenen byter namn: det ger ingen ny
 * version, men bolagen ser det. `anmarkningar` stoppar inte. Vid `brister` är `scenprov` null när ingen version gick att skriva.
 */
export type Frysning =
  | { readonly utfall: 'krock'; readonly scen: Sparadscen }
  | (Provad & { readonly utfall: 'brister'; readonly brister: readonly string[]; readonly scenprov: Scenprov | null })
  | (Provad & { readonly utfall: 'klar'; readonly dealerId: string | null; readonly scenprov: Scenprov });

export async function frysScenen(tx: Tx, val: { sceneId: string; revision: number; kontoId: string; nu: Date }): Promise<Frysning> {
  const { sceneId, revision: expectedRevision, kontoId: skapadAv, nu } = val;
  const svaret = await sparaScenversion(tx, { sceneId, expectedRevision, skapadAv, nu });
  const { utfall, scen } = svaret;
  if (utfall === 'krock') return { utfall, scen };
  if (utfall === 'brister') return { utfall, scen, andrad: true, nyttNamn: false, brister: svaret.brister, anmarkningar: [], scenprov: null };

  // En spärrad scen står inte i provaScens brister. Den har redan blivit en brist i sparaScenversion.
  const { brister, ...scenprov } = provaScen(svaret.underlag, KRAV);
  const anmarkningar = [...svaret.anmarkningar, ...(svaret.harBordsfil ? [] : [UTAN_BORDSFIL])];
  const delat = { scen, andrad: utfall === 'ny', nyttNamn: svaret.nyttNamn, anmarkningar, scenprov };
  return brister.length > 0 ? { utfall: 'brister', ...delat, brister } : { utfall: 'klar', ...delat, dealerId: svaret.dealerId };
}
