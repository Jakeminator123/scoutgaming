// Scenen bakom bordet, med adresser som webbläsaren når. Bordet går att spela utan den, så inget här får fälla sidan.
import { lasScenklipp } from '@scout/innehall-filmklipp/lagring';
import { lasPublikScen } from '@scout/innehall-scener/lagring';
import type { Scenpaket } from '@scout/spel-blackjack-klient/scenpaket';
import { lasKalla } from '../../../../delar/las.ts';
import { type Lager, lasLager } from '../../../../delar/lager.ts';
import type { Scenval } from './bordsstart.ts';

/** Så länge väntar sidan på scenen. Sedan ritas den med platt bord. */
const GRANS_MS = 2_000;

const PLATT: Pick<Scenpaket, 'scen' | 'klipp'> = { scen: null, klipp: [] };
export type Val = { lager?: Lager | null; las?: typeof lasKalla; gransMs?: number };

/** Svaret, eller null när läsningen faller eller tar längre tid än gränsen. Kastar aldrig. namn är källans ord i loggen. */
export async function inomGransen<T>(namn: string, gransMs: number, las: () => Promise<T | null>): Promise<T | null> {
  const { promise: gransen, resolve: gaVidare } = Promise.withResolvers<null>();
  const klocka = setTimeout(() => {
    console.error(`${namn} hann inte läsas`);
    gaVidare(null);
  }, gransMs);
  try {
    // race lyssnar också på den som blir klar sist, så ett sent fel blir aldrig ofångat.
    return await Promise.race([las(), gransen]);
  } catch {
    return null;
  } finally {
    clearTimeout(klocka);
  }
}

/**
 * Scenen och filmdealerns klipp, lästa tillsammans. `scen` är null för ett platt bord: utan lager, då ingen fråga görs, när scenen
 * inte går att visa och när en filmdealer inte har ett enda klipp kvar. Svaret är null när läsningen faller eller dröjer: då vet
 * ingen hur bordet ska se ut. Anropas genom lasScenpaket.
 */
export async function lasBordsscen(
  { sceneId, version, val }: Pick<Scenval, 'sceneId' | 'version' | 'val'>,
  { lager = lasLager(), las = lasKalla, gransMs = GRANS_MS }: Val = {},
): Promise<Pick<Scenpaket, 'scen' | 'klipp'> | null> {
  if (!lager) return PLATT;
  return inomGransen('Scenen', gransMs, () => las('Scenen', async (tx) => {
    const scen = await lasPublikScen(tx, sceneId, version, lager.adress, val);
    if (scen?.dealer.slag !== 'film') return { scen, klipp: [] };
    // Scenens låsta version av filmdealern, aldrig hennes senaste.
    const { filmdealer, version: filmversion } = scen.dealer;
    const klipp = await lasScenklipp(tx, { sceneId, version, filmdealer, filmversion }, lager.adress);
    return klipp.length > 0 ? { scen, klipp } : PLATT;
  }));
}
