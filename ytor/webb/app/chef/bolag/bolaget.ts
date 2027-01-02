// Ett bolag hos chefen: läsningarna, och spelen så som de visas.
import { type Bolag, hittaBolag, kravBehorighet, type ScoutAktor } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { lasBolagetsSpel, lasTilldelade } from '@scout/grund-publicering';
import type { Rattighet } from '@scout/innehall-scener/format';
import { lasScenval } from '@scout/innehall-scener/lagring';
import { belopp } from '@scout/visning-utseende/belopp';
import type { Rapport, Rapportval } from '../../../delar/rapport.ts';
import { lasRapport } from '../../../delar/rapportlasning.ts';
import { type Bolagetsspel, spellage } from '../../../delar/spellage.ts';
import { bolaget, type Spelord } from '../../../texter/chef/bolag.ts';
import { type Spelknapp, spelknappar } from './atgarder.ts';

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

/** Samma rapport som bolaget ser, och Scouts egna spelares del av den. Körs i lasKalla, så rätten prövas igen. */
export async function lasBolagetsRapport(tx: Tx, aktor: ScoutAktor, bolag: Bolag, i: { val: Rapportval; nu: Date }): Promise<Rapport> {
  const bevis = await kravBehorighet(tx, aktor, bolag.id, 'rapport.lasa');
  return lasRapport(tx, bevis, { ...i, hemvaluta: bolag.valuta, medScout: true });
}

/** rattighet är null när scenen inte har någon godkänd version. */
export type Bolagsscen = { id: string; namn: string; rattighet: Rattighet | null };

/** Scenerna som bolaget får använda nu. En som har tagits bort står inte med. */
export async function lasScener(tx: Tx, aktor: ScoutAktor, bolagId: string): Promise<readonly Bolagsscen[]> {
  const har = (await lasTilldelade(tx, aktor, bolagId)).filter(({ aterkallad }) => aterkallad === null);
  // Ingen bild: filernas värd är inte inställd.
  const val = await lasScenval(tx, har.map(({ sceneId }) => sceneId), () => null);
  const ratten = new Map(val.map(({ sceneId, rattighet }) => [sceneId, rattighet]));
  return har.map(({ sceneId, namn }) => ({ id: sceneId, namn, rattighet: ratten.get(sceneId) ?? null }));
}

/** rad är språk och gräns, och saknas tills spelet har publicerats. revision skickas med varje ändring. */
export type Spelrad = {
  id: string;
  /** Spelets adress i lobbyn. Rummet väljer filten ur den. */
  adress: string;
  namn: string;
  ord: Spelord;
  rad: string | null;
  /** Spelets adress, till kortlekensSida. null när spelet aldrig har lagts ut. Finns också i ett avstängt bolag: där går det att läsa. */
  kortleken: string | null;
  revision: number;
  knappar: readonly Spelknapp[];
};

/** Kontrollera kortleken för ett av bolagets spel. Båda är adresser, aldrig ett id. */
export const kortlekensSida = (bolag: string, spel: string): string => `/chef/bolag/${bolag}/spel/${spel}/kortleken`;

export function spelrader(lage: Bolag['lage'], spelen: readonly Bolagetsspel[]): readonly Spelrad[] {
  return spelen.map((spel) => {
    const ord = spellage(spel);
    const ute = spel.publicerat;
    return {
      id: spel.id,
      adress: spel.adress,
      namn: spel.namn,
      ord: ord === 'oppet' && lage !== 'active' ? 'avstangt' : ord,
      rad: ute && bolaget.spel.rad(bolaget.spel.sprak[ute.sprak], belopp(ute.granser.minMinor, spel.valuta), belopp(ute.granser.maxMinor, spel.valuta)),
      kortleken: ute && spel.adress,
      revision: spel.revision,
      knappar: spelknappar(lage, spel),
    };
  });
}
