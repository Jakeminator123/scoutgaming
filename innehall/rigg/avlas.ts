// Läser av en ställd figur som en ställning: samma lednamn och former som i en bakad fil.
import type { Object3D, SkinnedMesh } from 'three';
import type { Stallning } from './bakfil.ts';
import type { Figure } from './figur/figure-model.ts';

/** Näten som följer skelettet. */
export function naten({ root }: Pick<Figure, 'root'>): SkinnedMesh[] {
  const nat: SkinnedMesh[] = [];
  root.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) nat.push(o as SkinnedMesh);
  });
  return nat;
}

/** Three städar lednamnen. Här står namnen ur dockans 3D-fil, och roten heter ''. */
export function lederna(figur: Pick<Figure, 'root'>): Map<string, Object3D> {
  const leder = new Map<string, Object3D>([['', figur.root]]);
  for (const led of naten(figur).flatMap(({ skeleton }) => skeleton.bones)) leder.set((led.userData as { name?: string }).name ?? led.name, led);
  return leder;
}

/** Läser av figuren som den står. Kortet i handen vet figuren inte om, så det skickas med. */
export function avlasare(figur: Figure): (kort: Stallning['kort']) => Stallning {
  const leder = lederna(figur);
  const former = new Map(naten(figur).flatMap((n) => Object.entries(n.morphTargetDictionary ?? {}).map(([form, i]) => [form, () => n.morphTargetInfluences![i]!] as const)));
  return (kort) => ({
    leder: Object.fromEntries([...leder].map(([namn, led]) => [namn, { vridning: led.quaternion.toArray(), lage: led.position.toArray(), skala: led.scale.toArray() }])),
    kort,
    former: Object.fromEntries([...former].map(([form, vikt]) => [form, vikt()])),
  });
}
