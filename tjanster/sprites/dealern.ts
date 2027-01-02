// Dealerns svar på en fråga: orden först, sedan rösten, munnen och ett klipp när de finns.
// Bara orden krävs. Saknas något av det andra, eller går det sönder, blir svaret utan det.
import { svara } from './chatt/chatt.ts';
import type { Disk } from './disk.ts';
import { valjKlipp } from './klipp/klipp.ts';
import type { Fraga, Svar } from './kontrakt.ts';
import { skapaMinne } from './minne/minne.ts';
import { lappsynka } from './mun/mun.ts';
import { tala } from './tal/tal.ts';

/** Null betyder att dealern är tyst. */
export type Dealern = (fraga: Fraga) => Promise<Svar | null>;

const ellerInget = <T>(lofte: Promise<T | null>): Promise<T | null> => lofte.catch(() => null);

export function skapaDealern(disk: Disk | null): Dealern {
  const minne = skapaMinne(disk);
  return async (fraga) => {
    const ord = await svara(fraga, await minne.hamta(fraga.bord).catch(() => []));
    if (!ord) return null;
    const [ljud, klipp] = await Promise.all([ellerInget(tala(disk, fraga.dealer, ord.text)), ellerInget(valjKlipp(disk, fraga.dealer, ord.stamning))]);
    const mun = ljud ? await ellerInget(lappsynka(disk, ljud.nyckel)) : null;
    await minne.lagg(fraga.bord, { plats: fraga.plats, handelse: fraga.handelse, sagt: ord.text }).catch(() => undefined);
    return { ...ord, ...(ljud ? { ljud: ljud.vag } : {}), ...(mun ? { mun } : {}), ...(klipp ? { klipp } : {}) };
  };
}
