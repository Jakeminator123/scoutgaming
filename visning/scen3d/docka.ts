// Dockan i scenen: läser hennes 3D-fil, ställer leder och ansikte, och mäter hur högt händerna är över filten.
//
// Lederna heter som i 3D-filen. three tar bort punkten i eye.L men sparar filens namn i userData. Leden '' är dockans rot.
import type { Punkt } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import type { Stallning } from '@scout/innehall-rigg/bakfil';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import { Bone, Group, type Material, Matrix4, Mesh, type Object3D, Quaternion, SkinnedMesh, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { type Arm, type Lyft, raknaLyft, skapaOvergang } from './overgang.ts';
import type { LaddaDocka } from './typer.ts';

const SIDOR = ['Right', 'Left'] as const;
/** Så stor del av hudens vikt ska sitta i handens leder. Samma del som i bakningen, så att handledens undersida räknas. */
const HANDENS_DEL = 0.25;
/** Så många riktningar letas en leds ytterpunkter i. */
const RIKTNINGAR = 64;
/** Så många övergångars lyft sparas. Ett avbrott mitt i en rörelse ger ett nytt par varje gång. */
const FLEST_SPARADE = 32;
/** Skiljer sig inget tal mer än så här är det samma ställning. Samma ankare i två bakade filer är nästan lika men inte exakt. */
const LIKA = 1e-4;

async function hamta(adress: string): Promise<Group> {
  let svar: Response;
  try {
    svar = await fetch(adress);
  } catch (fel) {
    throw new Error('Dockans 3D-fil gick inte att hämta. Kontrollera nätet och försök igen.', { cause: fel });
  }
  if (!svar.ok) throw new Error(`Dockans 3D-fil gick inte att hämta. Servern svarade ${svar.status}.`);
  try {
    return (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await svar.arrayBuffer(), '')).scene;
  } catch (fel) {
    throw new Error('Dockans 3D-fil är trasig.', { cause: fel });
  }
}

function slappDockan(rot: Object3D, nat: readonly Mesh[]): void {
  rot.removeFromParent();
  for (const del of nat) {
    del.geometry.dispose();
    // Ledernas matriser ligger i en egen bild på grafikkortet.
    if (del instanceof SkinnedMesh) del.skeleton.dispose();
  }
  for (const material of new Set(nat.flatMap((del) => del.material as Material | Material[]))) {
    for (const bild of Object.values(material)) {
      if (!(bild instanceof Texture)) continue;
      bild.dispose();
      (bild.image as { close?: () => void } | null)?.close?.();
    }
    material.dispose();
  }
}

/** Jämnt spridda riktningar åt alla håll. */
const riktningar = Array.from({ length: RIKTNINGAR }, (_, i) => {
  const y = 1 - (2 * i + 1) / RIKTNINGAR;
  const runt = i * Math.PI * (3 - Math.sqrt(5));
  return new Vector3(Math.cos(runt) * Math.sqrt(1 - y * y), y, Math.sin(runt) * Math.sqrt(1 - y * y));
});

type Hud = {
  readonly nat: SkinnedMesh;
  /** Punkterna i nätets grundläge, med lederna som drar i dem. */
  readonly horn: readonly { readonly punkt: Vector3; readonly drag: readonly { readonly led: number; readonly vikt: number }[] }[];
  /** Lederna som någon av punkterna följer. */
  readonly leder: readonly number[];
};

/** Handens ytterpunkter, led för led. Huden är flera tusen punkter, och den lägsta är nästan alltid en av de här. */
function handensHud(nat: SkinnedMesh, sida: string): Hud {
  const { position, skinIndex, skinWeight } = nat.geometry.attributes;
  const iHanden = nat.skeleton.bones.map(({ name }) => name.startsWith(`${sida}Hand`));
  const perLed = new Map<number, number[]>();
  for (let i = 0; i < position!.count; i++) {
    const vikter = [0, 1, 2, 3].map((k) => ({ led: skinIndex!.getComponent(i, k), vikt: skinWeight!.getComponent(i, k) }));
    if (vikter.reduce((del, { led, vikt }) => del + (iHanden[led] ? vikt : 0), 0) < HANDENS_DEL) continue;
    const { led } = vikter.reduce((a, b) => (b.vikt > a.vikt ? b : a));
    const ledens = perLed.get(led);
    if (ledens) ledens.push(i);
    else perLed.set(led, [i]);
  }
  const punkt = new Vector3();
  const horn = new Set<number>();
  for (const ledens of perLed.values()) {
    for (const riktning of riktningar) {
      let [ytterst, langst] = [ledens[0]!, -Infinity];
      for (const i of ledens) {
        const ut = punkt.fromBufferAttribute(position!, i).dot(riktning);
        if (ut > langst) [ytterst, langst] = [i, ut];
      }
      horn.add(ytterst);
    }
  }
  const punkter = [...horn].map((i) => ({
    punkt: new Vector3().fromBufferAttribute(position!, i).applyMatrix4(nat.bindMatrix),
    drag: [0, 1, 2, 3].map((k) => ({ led: skinIndex!.getComponent(i, k), vikt: skinWeight!.getComponent(i, k) })).filter(({ vikt }) => vikt > 0),
  }));
  return { nat, horn: punkter, leder: [...new Set(punkter.flatMap(({ drag }) => drag.map(({ led }) => led)))] };
}

function lika(a: Stallning, b: Stallning): boolean {
  const [x, y] = [a, b].map(({ leder }) => Object.entries(leder).flatMap(([led, lagen]) => Object.entries(lagen).map(([slag, tal]) => ({ vad: `${led} ${slag}`, tal }))));
  return (
    x!.length === y!.length &&
    x!.every(({ vad, tal }, nr) => {
      const andra = y![nr]!;
      // En vridning och dess motsatta tal är samma vridning.
      const tecken = tal.length === 4 && tal.reduce((summa, v, i) => summa + v * andra.tal[i]!, 0) < 0 ? -1 : 1;
      return vad === andra.vad && tal.every((v, i) => Math.abs(v - tecken * andra.tal[i]!) < LIKA);
    })
  );
}

const overFilten = (x: number, z: number): boolean => {
  const { mitt, radie, bakkant } = MATT.filt;
  return z >= bakkant && (x - mitt[0]) ** 2 + (z - mitt[2]) ** 2 <= radie ** 2;
};

export const laddaDocka: LaddaDocka = async (scen, adress) => {
  const rot = new Group();
  rot.add(await hamta(adress));
  // I sin 3D-fil står hon mellan kameran och bordet. Därför syns hon först när hon har ställts.
  rot.visible = false;
  const nat: Mesh[] = [];
  const leder = new Map<string, Object3D>([['', rot]]);
  rot.traverse((del) => {
    if (del instanceof Mesh) nat.push(del);
    if (del instanceof Bone) leder.set((del.userData as { name?: string }).name ?? del.name, del);
  });
  try {
    const armar = SIDOR.map((sida) => ({
      led: `${sida}Arm`,
      axelled: leder.get(`${sida}Arm`)!,
      handled: leder.get(`${sida}Hand`)!,
      hud: nat.flatMap((del) => (del instanceof SkinnedMesh ? handensHud(del, sida) : [])).filter(({ horn }) => horn.length > 0),
    }));
    if (armar.some(({ axelled, handled, hud }) => !axelled || !handled || hud.length === 0)) throw new Error('Dockans 3D-fil saknar en arm eller en hand.');
    for (const del of nat) {
      del.castShadow = del.receiveShadow = true;
      // three räknar kroppens gränser ur grundläget, och hon ska synas också när en arm är långt utanför dem.
      del.frustumCulled = false;
    }

    const stall = ({ leder: lagen, former }: Stallning): void => {
      const okand = Object.keys(lagen).find((namn) => !leder.has(namn));
      if (okand !== undefined) throw new Error(`Rörelsen passar inte dockan: hon saknar leden ${okand}.`);
      for (const [namn, { vridning, lage, skala }] of Object.entries(lagen)) {
        const led = leder.get(namn)!;
        if (vridning) led.quaternion.fromArray(vridning);
        if (lage) led.position.fromArray(lage);
        if (skala) led.scale.fromArray(skala);
      }
      for (const { morphTargetDictionary: nummer, morphTargetInfluences: vikter } of nat) {
        if (!nummer || !vikter) continue;
        // En bakad fil kan ha ansiktsformer som den här dockan inte har.
        for (const [form, vikt] of Object.entries(former)) if (nummer[form] !== undefined) vikter[nummer[form]] = vikt;
      }
      rot.visible = Object.keys(lagen).length > 0;
      rot.updateMatrixWorld(true);
    };

    const lasAv = (): Stallning => ({
      leder: Object.fromEntries(
        [...leder].map(([namn, led]) => [namn, { vridning: led.quaternion.toArray(), lage: led.position.toArray(), skala: led.scale.toArray() }]),
      ),
      kort: null,
      former: {},
    });

    const slutet = new Matrix4();
    const matriser: Matrix4[] = [];
    /** Punktens x, y eller z när lederna har dragit i den. */
    const draget = ({ punkt: { x, y, z }, drag }: Hud['horn'][number], axel: 0 | 1 | 2): number => {
      let summa = 0;
      for (const { led, vikt } of drag) {
        const m = matriser[led]!.elements;
        summa += vikt * (m[axel]! * x + m[axel + 4]! * y + m[axel + 8]! * z + m[axel + 12]!);
      }
      return summa;
    };
    /**
     * Handens lägsta punkt över filten. Höjden är `Infinity` när handen inte är över filten. Samma räkning som three:s
     * applyBoneTransform, men varje leds matris räknas en gång och inte en gång per punkt, och x och z bara för en punkt som är
     * lägre än de förra. En övergång mäts i upp till 200 steg, och sidan står still så länge.
     */
    const lagstI = (hud: readonly Hud[]): Vector3 => {
      const lagst = new Vector3(0, Infinity, 0);
      for (const { nat: yta, horn, leder: ledens } of hud) {
        const { bones, boneInverses } = yta.skeleton;
        slutet.multiplyMatrices(yta.matrixWorld, yta.bindMatrixInverse);
        for (const nr of ledens) (matriser[nr] ??= new Matrix4()).multiplyMatrices(slutet, bones[nr]!.matrixWorld).multiply(boneInverses[nr]!);
        for (const ett of horn) {
          const y = draget(ett, 1);
          if (y >= lagst.y) continue;
          const [x, z] = [draget(ett, 0), draget(ett, 2)];
          if (overFilten(x, z)) lagst.set(x, y, z);
        }
      }
      return lagst;
    };
    const armarna = (stallning: Stallning): readonly Arm[] => {
      stall({ ...stallning, former: {} });
      return armar.map(({ led, axelled, handled, hud }) => {
        const lagst = lagstI(hud);
        const mot = Number.isFinite(lagst.y) ? lagst.clone() : handled.getWorldPosition(new Vector3());
        mot.sub(axelled.getWorldPosition(new Vector3()));
        const tillbaka = axelled.parent!.getWorldQuaternion(new Quaternion()).invert();
        const axel = new Vector3(-mot.z, 0, mot.x).normalize().applyQuaternion(tillbaka);
        return { led, hojd: lagst.y, sidled: Math.hypot(mot.x, mot.z), axel: axel.toArray() };
      });
    };

    const sparade: { readonly fran: Stallning; readonly till: Stallning; readonly lyft: readonly Lyft[] }[] = [];
    rot.updateMatrixWorld(true);
    scen.add(rot);
    return {
      stall,
      punkt: (led) => (leder.get(led)?.getWorldPosition(new Vector3()).toArray() as Punkt | undefined) ?? null,
      handhojd: () => Math.min(...armar.map(({ hud }) => lagstI(hud).y)),
      overgang(fran, till) {
        let sparat = sparade.find((par) => lika(par.fran, fran) && lika(par.till, till));
        if (!sparat) {
          // Räkningen ställer dockan på många sätt. Efteråt står hon som förut.
          const fore = lasAv();
          try {
            sparat = { fran, till, lyft: raknaLyft(armarna, fran, till) };
          } finally {
            stall(fore);
          }
          sparade.push(sparat);
          if (sparade.length > FLEST_SPARADE) sparade.shift();
        }
        return skapaOvergang(fran, till, sparat.lyft);
      },
      slapp: () => slappDockan(rot, nat),
    };
  } catch (fel) {
    slappDockan(rot, nat);
    throw fel;
  }
};
