// Bordet under hjulet och duken: en avlång form med runda ändar, stoppad läderkant, en limelinje runt filten och mörkt trä under.
// Den ena änden har hjulets mitt. Alla mått är i meter från den.
import { type BufferGeometry, Group, type Material, Mesh } from 'three';
import type { Niva } from '../typer.ts';
import type { Hjulmaterial } from './material.ts';
import { type Horn, type Profil, runda, skuggor, skymmer } from './profil.ts';
import { foga, svarva } from './svarv.ts';

/** Filtens runda ändar, och hur långt det är mellan deras mitt. */
export const FILT = { radie: 0.515, isar: 1.27 } as const;

/** Tvärsnitten är ritade nedifrån och ut, upp och in över kanten. */
const LADRET: readonly Horn[] = [
  [0.55, -0.031],
  [0.5735, -0.031, 0.007],
  [0.5845, -0.011, 0.018],
  [0.581, 0.0125, 0.016],
  [0.56, 0.0245, 0.018],
  [0.534, 0.0225, 0.016],
  [0.5212, 0.0125, 0.006],
  [0.5184, -0.002],
];
const LINJEN: Profil = [[0.5187, 0.0006], [0.5181, 0.002], [0.5168, 0.0026], [0.5156, 0.002], [0.515, 0.0004]];
const STALLIST: readonly Horn[] = [[0.546, -0.0365], [0.5535, -0.0365, 0.0012], [0.5535, -0.031, 0.0012], [0.546, -0.031]];
const TRAET: readonly Horn[] = [[0.522, -0.15], [0.534, -0.095, 0.2], [0.5465, -0.0365]];
const FOTLIST: readonly Horn[] = [[0.515, -0.156], [0.527, -0.156, 0.0014], [0.527, -0.15, 0.0014], [0.522, -0.15]];
const FOTEN: readonly Horn[] = [[0.36, -1.3], [0.36, -0.42, 0.2], [0.46, -0.2, 0.1], [0.515, -0.156]];
/** Bordet syns i mörker och på håll, och klarar sig med grövre rundningar än hjulet. */
const AVVIKELSE = 0.0004;

export type Bordet = { readonly grupp: Group; slapp(): void };

export function skapaBordet(niva: Niva, material: Hjulmaterial): Bordet {
  const delar = niva === 'latt' ? 72 : 96;
  const rund = (horn: readonly Horn[]): Profil => runda(horn, AVVIKELSE);
  const profiler = { ladret: rund(LADRET), stallist: rund(STALLIST), traet: rund(TRAET), fotlist: rund(FOTLIST), foten: rund(FOTEN) };
  const runtom = skymmer([...Object.values(profiler), [[FILT.radie, 0], [0.4, 0]]]);
  const kant = (profil: Profil, ljus = 1, strav = 1): BufferGeometry =>
    svarva(profil, { delar, isar: FILT.isar, strav, skugga: skuggor(profil, runtom).map((ett) => ett * ljus) });
  const trakant = (profil: Profil, ljus = 1): BufferGeometry => {
    const form = kant(profil, ljus);
    const uv = form.getAttribute('uv');
    // Ådrorna går längs bordet.
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 0.5, uv.getY(i) / 0.17);
    return form;
  };
  const grupp = new Group();
  const lagg = (form: BufferGeometry, av: Material): void => {
    const nat = new Mesh(form, av);
    nat.receiveShadow = true;
    grupp.add(nat);
  };
  lagg(kant(profiler.ladret), material.lader);
  // Foten är i samma trä men nästan utan ljus: bordet ska försvinna i mörkret, inte sluta.
  lagg(foga([trakant(profiler.traet), trakant(profiler.foten, 0.16), svarva(LINJEN, { delar, isar: FILT.isar, glod: 0.62 })]), material.lack);
  // Borstade: blankt stål så här smalt blir en prickad linje på håll.
  lagg(foga([kant(profiler.stallist, 1, 4), kant(profiler.fotlist, 0.26, 6)]), material.stal);
  return {
    grupp,
    slapp: () => grupp.traverse((del) => void (del instanceof Mesh && del.geometry.dispose())),
  };
}
