// Chefens lista över bolag: de två läsningarna, och raderna så som de visas.
import { type Bolag, kravBehorighet, lasBolagen, type ScoutAktor } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { chefsrapport, type Ekonomirad } from '@scout/grund-planbok/rapport';
import { lasChefensSpel } from '@scout/grund-publicering';
import { belopp } from '@scout/visning-utseende/belopp';
import { perValuta, veckan } from '../../../delar/veckan.ts';

export type Listat = { bolag: Bolag; oppna: number };
/** resultat är en text per valuta. null: det gick inte att läsa. */
export type Bolagsrad = { id: string; slug: string; namn: string; href: string; avstangt: boolean; oppna: number; resultat: readonly string[] | null };

/** Alla bolag utom de borttagna. */
export async function lasBolagslistan(tx: Tx, aktor: ScoutAktor): Promise<readonly Listat[]> {
  return medOppna(await lasBolagen(tx, aktor), await lasChefensSpel(tx, aktor));
}

type Bolagsspel = { bolag: { id: string }; spel: readonly { spelbart: boolean }[] };

/** Bara spel som en spelare når just nu räknas, samma villkor som lobbyn har. Ett avstängt bolag har alltså inga. */
export function medOppna(bolagen: readonly Bolag[], spelen: readonly Bolagsspel[]): readonly Listat[] {
  const oppna = new Map(spelen.map(({ bolag, spel }) => [bolag.id, spel.filter(({ spelbart }) => spelbart).length]));
  return bolagen.map((bolag) => ({ bolag, oppna: oppna.get(bolag.id) ?? 0 }));
}

/** Veckans summor med bolagets id som nyckel. Ett bolag utan rundor saknas. */
export async function lasResultaten(tx: Tx, aktor: ScoutAktor, nu: Date): Promise<ReadonlyMap<string, readonly Ekonomirad[]>> {
  const bevis = await kravBehorighet(tx, aktor, null, 'rapport.lasa_alla');
  const rader = await chefsrapport(tx, bevis, { period: veckan(nu) });
  return new Map([...Map.groupBy(rader, ({ bolagId }) => bolagId)].map(([bolagId, egna]) => [bolagId, perValuta(egna)]));
}

export function bolagsrader(listan: readonly Listat[], resultaten: ReadonlyMap<string, readonly Ekonomirad[]> | null): readonly Bolagsrad[] {
  return listan.map(({ bolag, oppna }) => ({
    id: bolag.id,
    slug: bolag.slug,
    namn: bolag.namn,
    href: `/chef/bolag/${bolag.slug}`,
    avstangt: bolag.lage !== 'active',
    oppna,
    resultat: resultaten && medNoll(resultaten.get(bolag.id) ?? [], bolag.valuta).map(({ netto, valuta }) => belopp(netto, valuta)),
  }));
}

/** Inga rundor är 0 i bolagets valuta. Anropas bara när läsningen lyckades. */
export function medNoll(rader: readonly Ekonomirad[], valuta: string): readonly Ekonomirad[] {
  return rader.length > 0 ? rader : [{ valuta, rundor: 0, insats: 0, ater: 0, netto: 0 }];
}
