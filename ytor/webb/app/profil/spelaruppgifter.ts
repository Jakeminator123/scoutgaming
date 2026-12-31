// Det som Profil och Historik delar: spelaren, saldot och bolaget som kontot hör till. Läses i sidans egen läsning.
import { type Bolag, lasBolag } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import type { SpelarAktor } from '@scout/grund-konton';
import { lasHuvudet, type Spelaren } from '../../delar/spelare.ts';
import { efterUtloggning, lobbyvag } from '../lobby/lobbyval.ts';

/** bolag är null för Scouts egna spelare, och när bolaget inte är öppet: då finns ingen lobby att gå till. */
export type Spelaruppgifter = { spelare: Spelaren; bolag: { slug: string; namn: string } | null };

/** Tar aldrig en spelares id: allt läses ur aktören, som sidan redan har prövat. */
export async function lasSpelaruppgifter(tx: Tx, aktor: SpelarAktor): Promise<Spelaruppgifter> {
  const { bolagId, ...spelare } = await lasHuvudet(tx, aktor);
  return { spelare, bolag: oppetBolag(bolagId === null ? undefined : (await lasBolag(tx, [bolagId])).get(bolagId)) };
}

/** Bara ett öppet spelbolag har en egen lobby. Scouts eget bolag är inget spelbolag. */
export function oppetBolag(bolag: Pick<Bolag, 'slug' | 'namn' | 'lage' | 'hus'> | undefined): Spelaruppgifter['bolag'] {
  return bolag && !bolag.hus && bolag.lage === 'active' ? { slug: bolag.slug, namn: bolag.namn } : null;
}

/** Dit Till lobbyn och Logga ut leder. En spelare hos ett bolag kommer aldrig till Scouts sidor. */
export function hemmet(bolag: Spelaruppgifter['bolag']): { lobby: string; efterUtloggning: string } {
  const efter = efterUtloggning(bolag ?? undefined);
  return { lobby: bolag ? efter : lobbyvag(), efterUtloggning: efter };
}
