// Den grå studion: lamporna, omgivningsljuset, den mörka fonden och golvet som tonar bort i den.
//
// Talen är casinos grundljus (standarden/standard.ts och dockan/editor/rum.ts). Där räknas ljusen från dealerns axlar. Här
// räknas de från filtens raka kant, så att ljuset hör till bordet och är detsamma för varje dealer.
import { MATT } from '@scout/innehall-bord/matt';
import {
  Color,
  DataTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  LinearFilter,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  PMREMGenerator,
  type Scene,
  SpotLight,
  type WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Scendel, SkapaStudio } from './typer.ts';

type Punkt = readonly [x: number, y: number, z: number];

/** Punkten på filten som ljusen och golvet räknas från, så här långt framför den raka kanten. */
const MITT_Z = MATT.filt.bakkant + 0.18;
const OMGIVNING = 0.3;
const HIMMEL = { himmel: '#ffffff', mark: '#3a3836', styrka: 0.5 };
/** Lampan över bordet. Bara den ger skugga. */
const TAK = { fran: [0, 1.75, 0.2], mot: [0, 0, 0.1], styrka: 11, vinkel: 1.15 } as const;
const RIKTADE: readonly { readonly fran: Punkt; readonly mot: Punkt; readonly styrka: number }[] = [
  // Mot dealerns ansikte från bildens höger, utfyllnad från bildens vänster, och bakifrån.
  { fran: [0.7, 1, 1.6], mot: [0, 0.4, -0.3], styrka: 1.1 },
  { fran: [-0.9, 0.65, 1.9], mot: [0, 0.05, -0.1], styrka: 0.55 },
  { fran: [-0.4, 1.25, -1.9], mot: [0, 0.35, -0.35], styrka: 0.9 },
];
/** Golvet är helt till `inne` meter från mitten och borta vid `ute`, så att ingen kant syns bakom bordet. */
const GOLV = { inne: 2.5, ute: 10, rutor: 256 };

/** Hur mycket av golvet som syns, som en bild: vitt i mitten och svart längst ut. */
function golvetsToning(): DataTexture {
  const { inne, ute, rutor } = GOLV;
  const data = new Uint8Array(rutor * rutor * 4);
  for (let rad = 0; rad < rutor; rad++) {
    for (let ruta = 0; ruta < rutor; ruta++) {
      const avstand = Math.hypot((ruta + 0.5) / rutor - 0.5, (rad + 0.5) / rutor - 0.5) * 2 * ute;
      const andel = Math.min(1, Math.max(0, (avstand - inne) / (ute - inne)));
      const plats = (rad * rutor + ruta) * 4;
      data.fill(Math.round(255 * (1 - andel * andel * (3 - 2 * andel))), plats, plats + 4);
    }
  }
  const bild = new DataTexture(data, rutor, rutor);
  bild.magFilter = LinearFilter;
  bild.minFilter = LinearFilter;
  bild.needsUpdate = true;
  return bild;
}

/** Allt i studion utom omgivningsljuset, som kräver grafik. Uppdelat så att det går att pröva i Node. */
export function laggStudio(scen: Scene, skugga: number): Scendel & { visa(pa: boolean): void } {
  const rum = new Group();
  rum.position.z = MITT_Z;

  const tak = new SpotLight('#ffffff', TAK.styrka, 0, TAK.vinkel, 1, 2);
  tak.position.set(...TAK.fran);
  tak.target.position.set(...TAK.mot);
  if (skugga > 0) {
    tak.castShadow = true;
    tak.shadow.mapSize.set(skugga, skugga);
    tak.shadow.bias = -0.00015;
    tak.shadow.normalBias = 0.01;
    tak.shadow.camera.near = 0.3;
    tak.shadow.camera.far = 6;
  }
  const riktade = RIKTADE.map(({ fran, mot, styrka }) => {
    const lampa = new DirectionalLight('#ffffff', styrka);
    lampa.position.set(...fran);
    lampa.target.position.set(...mot);
    return lampa;
  });
  const himmel = new HemisphereLight(HIMMEL.himmel, HIMMEL.mark, HIMMEL.styrka);

  const toning = golvetsToning();
  const yta = new MeshStandardMaterial({ color: new Color(0.18, 0.17, 0.16), roughness: 0.8, alphaMap: toning, transparent: true });
  const golv = new Mesh(new PlaneGeometry(2 * GOLV.ute, 2 * GOLV.ute).rotateX(-Math.PI / 2), yta);
  golv.name = 'golv';
  golv.position.y = -MATT.golv.underFilten;
  golv.receiveShadow = true;
  golv.visible = false;

  rum.add(himmel, golv);
  // Målen ligger i rummet, annars räknas de inte från samma punkt som lamporna.
  for (const lampa of [tak, ...riktade]) rum.add(lampa, lampa.target);
  scen.add(rum);

  const fond = new Color(0.05, 0.05, 0.055);
  return {
    visa(pa) {
      golv.visible = pa;
      if (pa) scen.background = fond;
      else if (scen.background === fond) scen.background = null;
    },
    slapp() {
      scen.remove(rum);
      if (scen.background === fond) scen.background = null;
      golv.geometry.dispose();
      yta.dispose();
      toning.dispose();
      // Lämnar också tillbaka skuggkartan.
      for (const lampa of [tak, ...riktade, himmel]) lampa.dispose();
    },
  };
}

function omgivningsljus(ritare: WebGLRenderer) {
  const rum = new RoomEnvironment();
  const generator = new PMREMGenerator(ritare);
  try {
    return generator.fromScene(rum, 0.04);
  } finally {
    generator.dispose();
    rum.dispose();
  }
}

export const skapaStudio: SkapaStudio = (ritare, scen, skugga) => {
  const omgivning = omgivningsljus(ritare);
  const studio = laggStudio(scen, skugga);
  scen.environment = omgivning.texture;
  scen.environmentIntensity = OMGIVNING;
  return {
    visa: studio.visa,
    slapp() {
      studio.slapp();
      scen.environment = null;
      omgivning.dispose();
    },
  };
};
