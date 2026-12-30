// Bordet i scenen: läser 3D-filen en gång, och färgar sedan om den för varje bord. Filens form står vid Bordsmaterial i
// innehall/bord/format.ts. Bara filten krävs, så att provsidans enkla bord också går att visa.
import type { Bord, Bordsmaterial } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { type Group, type Material, Mesh, MeshStandardMaterial, Texture } from 'three';
import { lasModell } from './modell.ts';
import { skapaTryck } from './tryck.ts';
import type { LaddaBord } from './typer.ts';

function provaForm({ namn, form }: Bord): void {
  if (form !== MATT.form) throw new Error(`Bordet ${namn} har en annan form än måtten och går inte att visa.`);
}

/** Alla nät i modellen, och varje material en gång. */
function delarnaI(modell: Group): { nat: Mesh[]; material: Material[] } {
  const nat: Mesh[] = [];
  modell.traverse((del) => {
    if (del instanceof Mesh) nat.push(del);
  });
  return { nat, material: [...new Set(nat.flatMap((del) => del.material as Material | Material[]))] };
}

function slappModell(modell: Group): void {
  const { nat, material } = delarnaI(modell);
  modell.removeFromParent();
  for (const { geometry } of nat) geometry.dispose();
  for (const del of material) {
    for (const bild of Object.values(del)) {
      if (!(bild instanceof Texture)) continue;
      bild.dispose();
      // En uppackad bild ligger kvar i minnet tills den stängs, också när grafikkortets kopia är borta.
      (bild.image as { close?: () => void } | null)?.close?.();
    }
    del.dispose();
  }
}

export const laddaBord: LaddaBord = async (scen, adress, bord, avbryt) => {
  provaForm(bord);
  const modell = await lasModell('Bordets 3D-fil', adress, avbryt);
  try {
    const { nat, material } = delarnaI(modell);
    const medNamn = (namn: Bordsmaterial): MeshStandardMaterial[] =>
      material.filter((m): m is MeshStandardMaterial => m instanceof MeshStandardMaterial && m.name === namn);
    const filt = medNamn('filt');
    const tra = medNamn('tra');
    if (filt.length === 0) throw new Error('Bordets 3D-fil saknar filten.');
    // Tyget speglar nästan inget av rummet.
    for (const m of filt) m.envMapIntensity = 0.35;
    for (const del of nat) del.castShadow = del.receiveShadow = true;

    const tryck = skapaTryck(bord.tryck);
    const farga = (nytt: Bord): void => {
      for (const m of filt) m.color.set(nytt.filt);
      for (const m of tra) m.color.set(nytt.tra);
      tryck.farga(nytt.tryck);
    };
    farga(bord);
    scen.add(modell, tryck.nat);
    return {
      byt(nytt) {
        provaForm(nytt);
        farga(nytt);
      },
      slapp() {
        tryck.slapp();
        slappModell(modell);
      },
    };
  } catch (fel) {
    slappModell(modell);
    throw fel;
  }
};
