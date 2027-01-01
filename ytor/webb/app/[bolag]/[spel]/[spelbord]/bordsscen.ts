// Scenen bakom bordet, med adresser som webbläsaren når. Bordet går att spela utan den, så inget här får fälla sidan.
import type { Spelscen } from '@scout/innehall-scener/format';
import { lasPublikScen } from '@scout/innehall-scener/lagring';
import { lasKalla } from '../../../../delar/las.ts';
import { type Lager, lasLager } from '../../../../delar/lager.ts';
import type { Bordsstart } from './bordsstart.ts';

/** Så länge väntar sidan på scenen. Sedan ritas den med platt bord. */
const GRANS_MS = 2_000;

type Oppen = Extract<Bordsstart, { lage: 'oppen' }>;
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
 * null: platt bord. Utan lager görs ingen fråga. Anropa den i sidans rita, aldrig i dess egen läsning: där hade ett fel fällt
 * hela sidan. `scen` kommer ur lasBordsstart, som har prövat spelaren.
 */
export async function lasBordsscen(
  { sceneId, version, val }: Omit<Oppen['scen'], 'bolagId'>,
  { lager = lasLager(), las = lasKalla, gransMs = GRANS_MS }: Val = {},
): Promise<Spelscen | null> {
  if (!lager) return null;
  const svar = await inomGransen('Scenen', gransMs, () =>
    las('Scenen', async (tx) => ({ scen: await lasPublikScen(tx, sceneId, version, lager.adress, val) })));
  return svar?.scen ?? null;
}
