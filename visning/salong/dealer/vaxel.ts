// Rummet har en enda dealer, men det finns flera figurer. Växeln byter figur när stilen hör till en annan, och bygger en figur först när
// någon ber om den. Den som styr dealern märker inget: händerna, blicken och skenet går alltid till figuren som syns.
import { Group } from 'three';
import type { Dealer, Dealerstil, Punkt, Sken } from '../typer.ts';

/** Så många sekunder att varje rörelse hinner till sitt slut. */
const TILL_SLUTET = 30;
const VARDEN = ['riv', 'kant', 'holo', 'jamn', 'tid'] as const satisfies readonly (keyof Sken)[];

export type Vaxel = Dealer & {
  /** Bygger figuren utan att visa den, så att bytet går fort sedan. Kastar aldrig. */
  forbered(stil: Dealerstil): Promise<void>;
};

/** `bygg` gör figuren som hör till stilen. Stilar med samma id delar figur. Kastar om den första inte går att bygga. */
export async function skapaVaxel(stil: Dealerstil, bygg: (stil: Dealerstil) => Promise<Dealer>): Promise<Vaxel> {
  const byggda = new Map<string, Promise<Dealer>>();
  const hamta = (ny: Dealerstil): Promise<Dealer> => {
    const finns = byggda.get(ny.id);
    if (finns) return finns;
    const figur = bygg(ny);
    byggda.set(ny.id, figur);
    // Ett bygge som inte gick får göras om nästa gång.
    figur.catch(() => byggda.delete(ny.id));
    return figur;
  };

  let nu = await hamta(stil);
  let onskad = stil;
  let ser: Parameters<Dealer['se']>[0] = null;
  let slappt = false;
  const grupp = new Group();
  grupp.name = 'dealern';
  grupp.add(nu.grupp);
  const sken = {} as Sken;
  for (const namn of VARDEN) {
    Object.defineProperty(sken, namn, {
      enumerable: true,
      get: () => nu.sken[namn],
      set(varde: number) {
        nu.sken[namn] = varde;
      },
    });
  }

  return {
    grupp,
    sken,
    get huvud(): Punkt {
      return nu.huvud;
    },
    async stil(ny) {
      onskad = ny;
      const figur = await hamta(ny);
      // Någon kan ha bett om en annan medan den här byggdes.
      if (slappt || onskad !== ny) return;
      figur.stil(ny);
      if (figur === nu) return;
      for (const namn of VARDEN) figur.sken[namn] = nu.sken[namn];
      const forra = nu;
      nu = figur;
      nu.se(ser);
      grupp.remove(forra.grupp);
      grupp.add(nu.grupp);
      // Den som väntar på en hand som var på väg får sitt svar.
      forra.tick(TILL_SLUTET);
    },
    forbered: (kommande) => hamta(kommande).then(() => undefined, () => undefined),
    hand: (sida, mal, sekunder) => nu.hand(sida, mal, sekunder),
    vila: (sekunder) => nu.vila(sekunder),
    grepp: (sida, ut) => nu.grepp(sida, ut),
    se(mot) {
      ser = mot;
      nu.se(mot);
    },
    gest: (slag) => nu.gest(slag),
    punkter: (antal) => nu.punkter(antal),
    tick: (dt) => nu.tick(dt),
    slapp() {
      slappt = true;
      for (const figur of byggda.values()) figur.then((en) => en.slapp(), () => undefined);
      grupp.removeFromParent();
    },
  };
}
