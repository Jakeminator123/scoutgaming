// Bordet: filten med sitt tryck, sargen runt den och det som står på den. Delarna ligger i var sin fil, och här rör de sig ihop.
import { Group } from 'three';
import { skapaRorelser } from '../rum/rorelse.ts';
import type { Bordsdel, Niva } from '../typer.ts';
import { byggFickram } from './ficka.ts';
import { skapaFilt } from './filt.ts';
import { skapaSarg } from './sarg.ts';
import { skapaFarger } from './svepfarg.ts';
import { skapaTillbehor } from './tillbehor.ts';
import { markplats } from './tryck.ts';
import { skapaTyg } from './yta.ts';

/** Så lång tid tar det för ett tryck att tonas över till nästa, i sekunder. */
const TONTID = 0.6;

/** Bordet kan mer än kontraktet: filmen på startsidan tänder limelinjen runt filten för sig. */
type Bordet = Bordsdel & {
  /** Hur starkt limelinjen runt filten lyser. 1 är som vanligt och 0 är släckt. */
  kantglod(styrka: number): void;
};

export function skapaBord({ niva }: { readonly niva: Niva }): Bordet {
  const rorelser = skapaRorelser();
  const farger = skapaFarger();
  const glod = { value: 1 };
  const tyg = skapaTyg();
  const filt = skapaFilt(niva, farger, tyg, rorelser, glod);
  const sarg = skapaSarg(niva, farger, tyg, glod, byggFickram());
  const tillbehor = skapaTillbehor(niva);
  const grupp = new Group();
  grupp.name = 'bord';
  grupp.add(filt.nat, sarg.grupp, tillbehor.grupp);
  return {
    grupp,
    get vaken() {
      return rorelser.gar();
    },
    farga: (nya, sekunder = 0) => farger.farga(nya, sekunder, rorelser),
    tryck: (sort, direkt = false) => filt.tryck(sort, direkt ? 0 : TONTID),
    lys: (plats) => filt.lys(plats),
    falt: markplats,
    kantglod: (styrka) => void (glod.value = styrka),
    tick(dt) {
      rorelser.tick(dt);
      filt.tick(dt);
      sarg.tick();
    },
    slapp() {
      rorelser.hoppa();
      grupp.removeFromParent();
      filt.slapp();
      sarg.slapp();
      tillbehor.slapp();
      tyg.dispose();
    },
  };
}
