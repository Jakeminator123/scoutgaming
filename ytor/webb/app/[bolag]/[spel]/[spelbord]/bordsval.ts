// Bakgrunderna och borden som spelaren väljer mellan, ur spelbolagets tilldelade scener. Bordet går att spela utan dem.
import { isDeepStrictEqual } from 'node:util';
import type { Bolagsval, Spelscen } from '@scout/innehall-scener/format';
import { lasBolagsval } from '@scout/innehall-scener/lagring';
import type { Bakgrundsrad, Utseendelista } from '@scout/spel-blackjack-klient/utseendeval';
import { lasKalla } from '../../../../delar/las.ts';
import { lasLager } from '../../../../delar/lager.ts';
import { inomGransen, type Val } from './bordsscen.ts';

/** Så länge väntar sidan på listan. Sedan ritas bordet utan menyval. */
const GRANS_MS = 1_000;
const LISTAN = 'Bakgrunderna och borden';

/**
 * Förvalet, det som scenen redan visar, står först och bara en gång. En platt bild och ett bord med en annan form går inte att
 * byta till, och två bord som ser likadana ut är ett val: det första. Svaret går till webbläsaren, så raderna skrivs fält för fält. null: inget att välja mellan.
 */
export function utseendelistan(scen: Spelscen, val: Pick<Bolagsval, 'bakgrunder' | 'bord'>): Utseendelista | null {
  const visas = ({ visning }: Pick<Bakgrundsrad, 'visning'>): boolean => isDeepStrictEqual(visning, scen.bakgrund);
  // Återkallad ur bolagets scener: den gäller ändå vid bordet, men har inget namn kvar.
  const { id, namn } = val.bakgrunder.find(visas) ?? { id: 'eget', namn: null };
  const bakgrunder: Bakgrundsrad[] = [
    { id, namn, visning: scen.bakgrund },
    ...val.bakgrunder.filter((rad) => !visas(rad) && rad.visning.slag !== 'platt').map((rad) => ({ id: rad.id, namn: rad.namn, visning: rad.visning })),
  ];
  const sedda = new Set<string>();
  const bord = [scen.bord, ...val.bord.map((rad) => rad.bord)].filter(({ form, filt, tryck, tra }) => {
    const utseende = [filt, tryck, tra].join().toLowerCase();
    if (form !== scen.bord.form || sedda.has(utseende)) return false;
    sedda.add(utseende);
    return true;
  });
  return bakgrunder.length > 1 || bord.length > 1 ? { bakgrunder, bord } : null;
}

/**
 * `lista` är null när det inte finns något att välja mellan. Utan en docka eller en filmdealer att visa ställs ingen fråga. Svaret
 * är null när läsningen faller eller dröjer: då vet ingen vad som går att välja. `bolagId` är spelets bolag ur bordsstart.ts, aldrig
 * spelarens och aldrig något ur webbläsaren. Anropas genom lasScenpaket.
 */
export async function lasBordsval(
  bolagId: string,
  scen: Spelscen | null,
  { lager = lasLager(), las = lasKalla, gransMs = GRANS_MS }: Val = {},
): Promise<{ lista: Utseendelista | null } | null> {
  if (!lager || !scen || scen.dealer.slag === 'stillbild' || scen.filer.bord === null) return { lista: null };
  return inomGransen(LISTAN, gransMs, async () => {
    const val = await las(LISTAN, (tx) => lasBolagsval(tx, bolagId, lager.adress));
    return val && { lista: utseendelistan(scen, val) };
  });
}
