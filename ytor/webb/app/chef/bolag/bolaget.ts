// Ett bolag hos chefen: läsningarna, och spelen så som de visas.
import { type Bolag, hittaBolag, kravBehorighet, type ScoutAktor } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { bolagsrapport, type Ekonomirad } from '@scout/grund-planbok/rapport';
import { lasBolagetsSpel, lasTilldelade } from '@scout/grund-publicering';
import { belopp } from '@scout/visning-utseende/belopp';
import { type Bolagetsspel, spellage } from '../../../delar/spellage.ts';
import { perValuta, veckan } from '../../../delar/veckan.ts';
import { bolaget, type Spelord } from '../../../texter/chef/bolag.ts';

/** null: adressen är okänd eller bolaget borttaget. Ett avstängt bolag går att läsa. Sidan har redan prövat bolag.lasa. */
export async function lasBolaget(
  tx: Tx,
  aktor: ScoutAktor,
  slug: string,
): Promise<{ bolag: Bolag; spelen: readonly Bolagetsspel[] } | null> {
  const bolag = await hittaBolag(tx, { slug });
  if (!bolag || bolag.lage === 'removed') return null;
  return { bolag, spelen: await lasBolagetsSpel(tx, aktor, bolag.id) };
}

/** Veckans summor, en rad per valuta. Tom när bolaget inte har några rundor. */
export async function lasVeckan(tx: Tx, aktor: ScoutAktor, bolagId: string, nu: Date): Promise<readonly Ekonomirad[]> {
  const bevis = await kravBehorighet(tx, aktor, bolagId, 'rapport.lasa');
  return perValuta(await bolagsrapport(tx, bevis, { period: veckan(nu) }));
}

/** Scenerna som bolaget får använda nu. En som har tagits bort står inte med. */
export async function lasScener(tx: Tx, aktor: ScoutAktor, bolagId: string): Promise<readonly { id: string; namn: string }[]> {
  const alla = await lasTilldelade(tx, aktor, bolagId);
  return alla.filter(({ aterkallad }) => aterkallad === null).map(({ sceneId, namn }) => ({ id: sceneId, namn }));
}

/** rad är språk och gräns, och saknas tills spelet har publicerats. */
export type Spelrad = { id: string; namn: string; ord: Spelord; rad: string | null };

export function spelrader(lage: Bolag['lage'], spelen: readonly Bolagetsspel[]): readonly Spelrad[] {
  return spelen.map((spel) => {
    const ord = spellage(spel);
    const ute = spel.publicerat;
    return {
      id: spel.id,
      namn: spel.namn,
      ord: ord === 'oppet' && lage !== 'active' ? 'avstangt' : ord,
      rad: ute && bolaget.spel.rad(bolaget.spel.sprak[ute.sprak], belopp(ute.granser.minMinor, spel.valuta), belopp(ute.granser.maxMinor, spel.valuta)),
    };
  });
}
