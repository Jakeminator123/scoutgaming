// Bordet i scenen: läser 3D-filen en gång, och färgar sedan om den för varje bord. Filens form står vid Bordsmaterial i
// innehall/bord/format.ts. Bara filten krävs, så att provsidans enkla bord också går att visa.
import type { Bord, Bordsmaterial } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { type Group, type Material, Mesh, MeshStandardMaterial, type Scene, Texture } from 'three';
import { lasModell } from './modell.ts';
import { skapaTryck, vantaPaTypsnitt } from './tryck.ts';
import type { Bordsdel, LaddaBord } from './typer.ts';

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

/**
 * Gör en läst modell till bordet i scenen. Filten och träet får bordets färger, och trycket läggs på. Finns ingen filt behåller filen
 * sina egna färger och får inget tryck: bara ett eget bord får sakna den.
 */
export function laggBord(scen: Scene, modell: Group, bord: Bord): Bordsdel & { readonly fargas: boolean } {
  const { nat, material } = delarnaI(modell);
  const medNamn = (namn: Bordsmaterial): MeshStandardMaterial[] =>
    material.filter((m): m is MeshStandardMaterial => m instanceof MeshStandardMaterial && m.name === namn);
  const filt = medNamn('filt');
  const tra = medNamn('tra');
  const fargas = filt.length > 0;
  // Tyget speglar nästan inget av rummet.
  for (const m of filt) m.envMapIntensity = 0.35;
  for (const del of nat) del.castShadow = del.receiveShadow = true;

  const tryck = fargas ? skapaTryck(bord.tryck) : null;
  const farga = (nytt: Bord): void => {
    if (!fargas) return;
    for (const m of filt) m.color.set(nytt.filt);
    for (const m of tra) m.color.set(nytt.tra);
    tryck?.farga(nytt.tryck);
  };
  farga(bord);
  scen.add(modell);
  if (tryck) scen.add(tryck.nat);
  return {
    fargas,
    byt(nytt) {
      provaForm(nytt);
      farga(nytt);
    },
    visa(pa) {
      modell.visible = pa;
      if (tryck) tryck.nat.visible = pa;
    },
    slapp() {
      tryck?.slapp();
      slappModell(modell);
    },
  };
}

export const laddaBord: LaddaBord = async (scen, adress, bord, avbryt) => {
  provaForm(bord);
  // Typsnittet hämtas medan filen läses. Trycket ritas när båda finns. Väntan på typsnittet slutar också när den som väntar
  // avbryter och när filen inte går att läsa, så att ingen klocka går kvar.
  const slut = new AbortController();
  const sluta = (): void => slut.abort();
  if (avbryt?.aborted) sluta();
  avbryt?.addEventListener('abort', sluta);
  const typsnitt = vantaPaTypsnitt(undefined, slut.signal);
  let modell: Group | null = null;
  try {
    modell = await lasModell('Bordets 3D-fil', adress, avbryt);
    await typsnitt;
    // Filen är läst, så hämtningen kan inte längre neka. Avbrottet nekar här, med samma skäl.
    if (avbryt?.aborted) throw avbryt.reason;
    const lagt = laggBord(scen, modell, bord);
    if (!lagt.fargas) throw new Error('Bordets 3D-fil saknar filten.');
    return lagt;
  } catch (fel) {
    if (modell) slappModell(modell);
    throw fel;
  } finally {
    sluta();
    avbryt?.removeEventListener('abort', sluta);
  }
};
