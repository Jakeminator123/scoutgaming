// Dörren till roulettebordet: hjulet, kulan, duken och bordet under dem, med en egen lampa. Här rör de sig ihop.
import { Group } from 'three';
import { skapaRorelser } from '../rum/rorelse.ts';
import { folj } from '../rum/tal.ts';
import type { Hjuldel, Niva } from '../typer.ts';
import { skapaBordet } from './bord.ts';
import { skapaDuken } from './duk.ts';
import { HJULMITT, markplats, traffaDuken, traffarSkalen } from './falt.ts';
import { dragfart, type Hjullage, hjuletOm, kastknuff, LUGN } from './fart.ts';
import { skapaHjulet } from './hjul.ts';
import { type Bana, kulanIFack, kulanVid, type Kullage, planera } from './kula.ts';
import { skapaKulan } from './kulan.ts';
import { skapaLampan } from './lampa.ts';
import { skapaMaterial } from './material.ts';
import { fackFor } from './ordning.ts';

const SEKUNDER = 6.4;

export function skapaHjul({ niva }: { readonly niva: Niva }): Hjuldel {
  const rorelser = skapaRorelser();
  const material = skapaMaterial(niva);
  const hjulet = skapaHjulet(niva, material);
  const bordet = skapaBordet(niva, material);
  const duken = skapaDuken(niva, material);
  const kulan = skapaKulan(niva, material);
  const lampa = skapaLampan(niva);
  for (const del of [hjulet.grupp, bordet.grupp, kulan.grupp]) del.position.fromArray(HJULMITT);
  const grupp = new Group();
  grupp.name = 'hjul';
  grupp.add(hjulet.grupp, bordet.grupp, duken.nat, kulan.grupp, lampa, lampa.target);

  const hjul: Hjullage = { vinkel: 0, fart: LUGN, knuff: 0 };
  const kula: Kullage = { vinkel: 0, radie: 0, hojd: 0 };
  /** Numret där kulan ligger, eller dit den är på väg. */
  let nummer = 0;
  let bana: Bana | null = null;
  /** Sekunder sedan kulan kastades. */
  let gatt = 0;
  let kulfart = 0;
  let vinnare: number | null = null;

  function stallKulan(dt: number): void {
    const fore = kula.vinkel;
    if (bana) kulanVid(bana, gatt, hjul.vinkel, kula);
    else kulanIFack(nummer, hjul.vinkel, kula);
    // Ett halvt varv eller mer på en bild är ingen fart: då har kulan flyttats, inte rullat.
    const steg = Math.atan2(Math.sin(kula.vinkel - fore), Math.cos(kula.vinkel - fore));
    if (dt > 0) kulfart = steg / dt;
    kulan.stall(kula, kulfart);
  }
  function stall(dt: number): void {
    hjulet.rotor.rotation.y = -hjul.vinkel;
    stallKulan(dt);
  }
  stall(0);

  return {
    grupp,
    mitt: HJULMITT,
    synlig(pa) {
      grupp.visible = pa;
    },
    get vaken() {
      return bana !== null;
    },
    async snurra(mal, sekunder = SEKUNDER) {
      const ny = sekunder > 0 ? planera(mal, sekunder, { ...hjul, knuff: kastknuff(hjul.fart) }, kula, kulfart) : null;
      // Ett nummer som inte finns ska inte stanna kastet som pågår.
      fackFor(mal);
      nummer = mal;
      bana = ny;
      gatt = 0;
      if (ny) hjul.knuff = ny.hjul.knuff;
      await rorelser.kor('kula', sekunder, () => undefined);
      if (bana === ny) bana = null;
    },
    knuffa(fart) {
      hjul.fart = dragfart(fart);
      hjul.knuff = 0;
      // Så länge kulan är kvar i spåret räknas resten av vägen om. Sedan följer den med hjulet ändå.
      if (bana && gatt < bana.lamnar) {
        bana = planera(nummer, bana.sekunder - gatt, hjul, kula, kulfart);
        gatt = 0;
      }
    },
    traffarHjulet: (strale) => grupp.visible && traffarSkalen(strale),
    traff: (strale) => (grupp.visible ? traffaDuken(strale) : null),
    peka: (satsning) => duken.peka(satsning),
    falt: markplats,
    vann(nr) {
      duken.vann(nr);
      vinnare = nr;
      if (nr !== null) material.uVinst.value.set(fackFor(nr), 0);
    },
    tick(dt) {
      hjuletOm(hjul, dt, hjul);
      gatt += dt;
      rorelser.tick(dt);
      stall(dt);
      duken.tick(dt);
      material.uVinst.value.y = folj(material.uVinst.value.y, vinnare === null ? 0 : 1, 5, dt);
    },
    slapp() {
      rorelser.hoppa();
      grupp.removeFromParent();
      for (const del of [hjulet, bordet, duken, kulan, material]) del.slapp();
      lampa.dispose();
    },
  };
}
