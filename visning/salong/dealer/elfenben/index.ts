// Platshållaren för dealern: en skyltdocka i porslin, skulpterad i kod. Den står i för de skannade dealrarna, som aldrig ligger i repot.
import { Color, Group, Matrix4, MeshPhysicalMaterial, MeshStandardMaterial, SkinnedMesh, type BufferGeometry } from 'three';
import { skapaSken } from '../sken.ts';
import type { Dealer, Dealerstil, Niva } from '../../typer.ts';
import { byggDelar, type Gods } from './delar.ts';
import { skapaPass } from './pass.ts';
import { spridPunkter } from './punkter.ts';
import { BEN, skapaRigg, tillHoger } from './rigg.ts';
import { kortIHand, skapaDealerrorelser, viloHallning } from './rorelser.ts';
import { HUVUD } from './stomme.ts';
import { sammanfoga } from './yta.ts';


/** Nätens täthet. En telefon får hälften så många trianglar. */
const TATHET: Readonly<Record<Niva, number>> = { full: 1, latt: 0.68 };

export async function skapaDealer(val: { niva: Niva; stil: Dealerstil; signal?: AbortSignal }): Promise<Dealer> {
  const pass = skapaPass(val.signal);
  const hallning = viloHallning();
  const rigg = skapaRigg(hallning);
  const delar = await byggDelar(TATHET[val.niva], hallning, rigg.handgrund, pass);
  const nat = new Map<Gods, BufferGeometry>();
  for (const gods of Object.keys(delar) as Gods[]) {
    await pass.vila();
    nat.set(gods, sammanfoga(delar[gods]));
  }

  const sken = skapaSken();
  const material = {
    hud: sken.lagg(new MeshPhysicalMaterial({ roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.22, vertexColors: true })),
    har: sken.lagg(new MeshPhysicalMaterial({ roughness: 0.4, clearcoat: 0.5, clearcoatRoughness: 0.3, vertexColors: true })),
    skjorta: sken.lagg(new MeshStandardMaterial({ roughness: 0.82, vertexColors: true })),
    vast: sken.lagg(new MeshPhysicalMaterial({ roughness: 0.85, sheen: 0.5, sheenRoughness: 0.5, sheenColor: new Color('#8a8f9c'), vertexColors: true })),
    satang: sken.lagg(new MeshPhysicalMaterial({ roughness: 0.34, clearcoat: 0.2, clearcoatRoughness: 0.4, vertexColors: true })),
    accent: sken.lagg(new MeshPhysicalMaterial({ roughness: 0.5, sheen: 0.4, sheenRoughness: 0.4, vertexColors: true })),
  } satisfies Record<Gods, MeshStandardMaterial>;

  const grupp = new Group();
  grupp.name = 'dealer';
  grupp.add(rigg.rot);
  // Näten är byggda där de ska stå, så de binds utan egen förflyttning.
  const bindning = new Matrix4();
  for (const [gods, form] of nat) {
    const del = new SkinnedMesh(form, material[gods]);
    del.name = gods;
    del.castShadow = true;
    del.receiveShadow = true;
    del.frustumCulled = false;
    del.bind(rigg.skelett, bindning);
    // Skenets värden läses precis innan delen ritas: den som animerar dem behöver bara skriva.
    del.onBeforeRender = sken.tick;
    grupp.add(del);
  }

  const stil = (s: Dealerstil): void => {
    material.hud.color.set(s.hud);
    material.har.color.set(s.har);
    material.skjorta.color.set(s.skjorta);
    material.vast.color.set(s.vast);
    material.satang.color.set(s.vast).multiplyScalar(0.8);
    material.accent.color.set(s.accent);
  };
  stil(val.stil);

  const rorelser = skapaDealerrorelser(hallning);
  rigg.stall(hallning);
  rigg.rot.updateMatrixWorld(true);
  rigg.skelett.update();
  const vilan = rigg.skelett.boneMatrices!.slice();

  return {
    grupp,
    sken: sken.sken,
    huvud: [HUVUD.x, HUVUD.y, HUVUD.z],
    stil,
    hand: rorelser.hand,
    vila: rorelser.vila,
    se: rorelser.se,
    gest: rorelser.gest,
    grepp: (sida, ut) => kortIHand(hallning.hander[sida], rigg.ben[sida === 'vanster' ? BEN.hand : tillHoger(BEN.hand)]!, ut),
    punkter: (antal) => spridPunkter([...nat].map(([gods, form]) => ({ nat: form, farg: material[gods].color })), vilan, antal),
    tick(dt) {
      rorelser.tick(dt);
      rigg.stall(hallning);
    },
    slapp() {
      for (const form of nat.values()) form.dispose();
      for (const m of Object.values(material)) m.dispose();
      rigg.skelett.dispose();
      grupp.removeFromParent();
    },
  };
}
