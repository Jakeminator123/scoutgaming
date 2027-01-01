// Bordet hämtar sin nya scen när bolaget har lagt ut en ny version av spelet. Utan React, så att det går att pröva.
import type { Scenpaket } from '@scout/spel-blackjack-klient/scenpaket';

type Objekt = Readonly<Record<string, unknown>>;
const arObjekt = (ra: unknown): ra is Objekt => typeof ra === 'object' && ra !== null && !Array.isArray(ra);

/** Bara paketet för den version som bordet bad om. Resten är serverns egna former. */
const arPaket = (ra: unknown, version: number): ra is Scenpaket =>
  arObjekt(ra) && ra.version === version && Array.isArray(ra.klipp)
  && (ra.scen === null || (arObjekt(ra.scen) && arObjekt(ra.scen.dealer)))
  && (ra.utseende === null || (arObjekt(ra.utseende) && Array.isArray(ra.utseende.bakgrunder) && Array.isArray(ra.utseende.bord)));

/** null vid varje nej, fel, avbrott, svar utan paket och svar med fel form eller version. Då behåller bordet sin scen. Kastar aldrig. */
export function skapaHamtaScen(bordId: string, hamta: typeof fetch = fetch): (version: number, avbryt: AbortSignal) => Promise<Scenpaket | null> {
  return async (version, avbryt) => {
    try {
      const svar = await hamta(`/api/spelare/scen?${new URLSearchParams({ bord: bordId, version: String(version) })}`, {
        credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: avbryt,
      });
      const ra: unknown = await svar.json();
      return svar.ok && arPaket(ra, version) ? ra : null;
    } catch {
      return null;
    }
  };
}
