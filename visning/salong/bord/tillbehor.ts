// Det som står på bordet: skon med sina kort, slasken med de använda korten, och markerna i fickan. Plasten är ett nät och allt
// annat ett, så att hela bordets inredning ritas i två anrop. Källa: visning/scen3d/tillbehor.ts (skivornas mått).
import type { Punkt } from '@scout/innehall-bord/format';
import { skomynning, slaskmitt } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { CanvasTexture, Group, Mesh, MeshStandardMaterial, type Object3D, RepeatWrapping, SRGBColorSpace } from 'three';
import type { Niva } from '../typer.ts';
import { byggFickfyllning } from './ficka.ts';
import { foga } from './foga.ts';
import { ritaBaksida, ritaSnitt } from './kortbild.ts';
import { MARKERRADIE, ritaKant, ritaOvansida, VALORER } from './markerbild.ts';
import { type Bildhorn, gang, langs, type Rgba, skapaByggare, type Skiva } from './skivor.ts';
import { skapaSlump } from './yta.ts';

const GRAD = Math.PI / 180;
const UPP: Punkt = [0, 1, 0];
const KORT = { bredd: MATT.kort.bredd * 1000, hojd: MATT.kort.hojd * 1000 };

// Bilden ------------------------------------------------------------------------------------------------------

const DUK = { bredd: 1024, hojd: 640 };
const YTA = 200;
const KANTHOJD = 24;
/** Var varje del ligger i bilden, i bildpunkter: markernas ovansidor överst, deras kanter under, och sist korten. */
const KANTRAD = (nr: number): number => 206 + nr * (KANTHOJD + 4);
const RYGG = { x: 6, y: 356, bredd: 197, hojd: 275 };
const SNITT = { x: 220, y: 356, bredd: 420, hojd: 275 };
const MORK = { x: 660, y: 356, bredd: 160, hojd: 275 };
/** Plattan framför skon, som korten glider ut på. */
const PLATTA = { x: 840, y: 356, bredd: 170, hojd: 78 };
const u = (x: number): number => x / DUK.bredd;
const v = (y: number): number => 1 - y / DUK.hojd;
const ruta = ({ x, y, bredd, hojd }: typeof RYGG, indrag = 1): Bildhorn => {
  const [u0, u1] = [u(x + indrag), u(x + bredd - indrag)];
  const [v0, v1] = [v(y + hojd - indrag), v(y + indrag)];
  return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
};

function ritaBild(): CanvasTexture {
  const duk = document.createElement('canvas');
  duk.width = DUK.bredd;
  duk.height = DUK.hojd;
  const pensel = duk.getContext('2d', { alpha: false });
  if (!pensel) throw new Error('Webbläsaren kan inte rita det som står på bordet.');
  pensel.fillStyle = '#0b0c0e';
  pensel.fillRect(0, 0, DUK.bredd, DUK.hojd);
  const iRutan = (x: number, y: number, skala: number, rita: () => void): void => {
    pensel.save();
    pensel.translate(x, y);
    pensel.scale(skala, skala);
    rita();
    pensel.restore();
  };
  for (const [nr, valor] of VALORER.entries()) {
    iRutan((nr + 0.5) * YTA, YTA / 2, (YTA / 2 - 4) / MARKERRADIE, () => ritaOvansida(pensel, valor));
  }
  for (const [nr, valor] of VALORER.entries()) ritaKant(pensel, valor, 0, KANTRAD(nr), DUK.bredd, KANTHOJD);
  iRutan(RYGG.x, RYGG.y, RYGG.bredd / KORT.bredd, () => ritaBaksida(pensel));
  iRutan(SNITT.x, SNITT.y, 1, () => ritaSnitt(pensel, SNITT.bredd, SNITT.hojd));
  pensel.fillStyle = '#1a1c1f';
  pensel.fillRect(PLATTA.x, PLATTA.y, PLATTA.bredd, PLATTA.hojd);
  pensel.strokeStyle = '#a9b0b4';
  pensel.lineWidth = 2.5;
  pensel.strokeRect(PLATTA.x + 3, PLATTA.y + 3, PLATTA.bredd - 6, PLATTA.hojd - 6);
  const bild = new CanvasTexture(duk);
  bild.colorSpace = SRGBColorSpace;
  // Markernas kanter går runt hela varvet, och börjar på ett slumpat ställe.
  bild.wrapS = RepeatWrapping;
  bild.anisotropy = 8;
  return bild;
}

// Plasten -----------------------------------------------------------------------------------------------------

/** Plastens ytor syns knappt. De slipade kanterna samlar ljuset och är nästan vita. */
const KLAR: Rgba = [0.9, 0.95, 1, 0.05];
const SLIPAD: Rgba = [0.86, 0.95, 1, 0.62];
/** Slaskens botten är tjock. Med samma kant som väggarna skulle den se ut som en vit kloss. */
const BOTTENKANT: Rgba = [0.7, 0.8, 0.86, 0.26];
const VAGG = 0.0032;
const BOTTEN = 0.006;

/** Glansen ska synas fast ytan nästan inte täcker något, så den läggs på för sig. Kanterna lyser lite av sig själva. */
function skapaPlast(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, transparent: true, depthWrite: false, roughness: 0.14, envMapIntensity: 1.5 });
  material.onBeforeCompile = (program) => {
    program.fragmentShader = program.fragmentShader
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float slipad = smoothstep(.3, .6, vColor.a) * step(.3, vColor.g);
        totalEmissiveRadiance += vColor.rgb * slipad * .3;`)
      .replace('#include <opaque_fragment>', `
        float snett = pow(1. - clamp(abs(dot(normal, normalize(vViewPosition))), 0., 1.), 4.);
        float yta = clamp(diffuseColor.a + snett * .16, 0., 1.);
        float tackt = clamp(yta + max(totalSpecular.r, max(totalSpecular.g, totalSpecular.b)), .001, 1.);
        gl_FragColor = vec4(((totalDiffuse + totalEmissiveRadiance) * yta + totalSpecular) / tackt, tackt);`);
  };
  material.customProgramCacheKey = () => 'salong-plast';
  return material;
}

type Byggare = ReturnType<typeof skapaByggare>;

/** Skon: två sidor, tak, bakstycke, en ram runt öppningen och en sned bädd som korten vilar på. */
function byggSko(plast: Byggare, fyllning: Byggare): void {
  const { fot, langd, bredd, hojdBak, hojdFram, framlutning, mynningshojd, baddlutning, leklangd } = MATT.sko;
  const { mitt, lang: tvars, kort: uppat, ut } = skomynning(MATT);
  const bakat: Punkt = [-tvars[2], 0, tvars[0]];
  /** Från fotens hörn mot spelarna: bakåt längs skon, tvärs över den mot dealern, och uppåt. */
  const P = (a: number, b: number, h: number): Punkt => langs(fot.motSpelarna, [bakat, a], [tvars, b], [UPP, h]);
  /** I framsidans plan: uppåt längs den, och tvärs över. */
  const F = (a: number, b: number): Punkt => langs(fot.motSpelarna, [uppat, a], [tvars, b]);
  const sin = Math.sin(framlutning * GRAD);
  const framtill = hojdFram / Math.tan(framlutning * GRAD);
  const profil = [[0, 0], [langd, 0], [langd, hojdBak], [framtill, hojdFram]] as const;
  const inat = gang(ut, -VAGG);
  const topp = hojdFram / sin;
  const oppning = mynningshojd / sin + MATT.kort.bredd + 0.0015;
  const ram = (a0: number, a1: number, b0: number, b1: number): Skiva => ({ form: [F(a0, b0), F(a1, b0), F(a1, b1), F(a0, b1)], tjock: inat });
  const skiva = (del: Skiva): void => plast.skiva(del, KLAR, SLIPAD);

  skiva({ form: profil.map(([a, h]) => P(a, 0, h)), tjock: gang(tvars, VAGG) });
  skiva({ form: profil.map(([a, h]) => P(a, bredd, h)).toReversed(), tjock: gang(tvars, -VAGG) });
  const [s0, s1] = [VAGG, bredd - VAGG];
  skiva({ form: [P(langd, s0, 0), P(langd, s1, 0), P(langd, s1, hojdBak), P(langd, s0, hojdBak)], tjock: gang(bakat, -VAGG) });
  skiva({
    form: [P(framtill, s0, hojdFram), P(langd - VAGG, s0, hojdBak), P(langd - VAGG, s1, hojdBak), P(framtill, s1, hojdFram)],
    tjock: [0, -VAGG * 0.8, 0],
  });
  const kantbredd = 0.0042;
  const nertill = 0.0022;
  skiva(ram(nertill, topp, VAGG, VAGG + kantbredd));
  skiva(ram(nertill, topp, bredd - VAGG - kantbredd, bredd - VAGG));
  skiva(ram(oppning, topp, VAGG + kantbredd, bredd - VAGG - kantbredd));

  const badd = langs([0, 0, 0], [bakat, Math.cos(baddlutning * GRAD)], [UPP, Math.sin(baddlutning * GRAD)]);
  const baddstart = mynningshojd / Math.tan(framlutning * GRAD);
  const baddlangd = (langd - VAGG - baddstart) / Math.cos(baddlutning * GRAD);
  const [b0, b1] = [P(baddstart, VAGG, mynningshojd), P(baddstart, bredd - VAGG, mynningshojd)];
  skiva({ form: [b0, langs(b0, [badd, baddlangd]), langs(b1, [badd, baddlangd]), b1], tjock: [0, -0.0022, 0] });
  const [p0, p1, p2, p3] = MATT.glidplatta.horn.map((p) => langs(p, [UPP, 0.00025])) as [Punkt, Punkt, Punkt, Punkt];
  // Helt vågrät skulle plattan spegla limeljuset rakt mot spelaren och lysa grönt.
  fyllning.yta([p3, p2, p1, p0], ruta(PLATTA), undefined, [-0.1, 0.86, 0.5]);

  // Korten lutar som framsidan och står på högkant mot bädden. Det främsta visar baksidan.
  const horn = (fran: Punkt, a: number, b: number): Punkt => langs(fran, [tvars, (a * MATT.kort.hojd) / 2], [uppat, (b * MATT.kort.bredd) / 2]);
  const block = (fran: number, tjock: number, hojd = 1): Skiva => {
    const forst = langs(mitt, [badd, fran]);
    return { form: [horn(forst, -1, -1), horn(forst, -1, hojd), horn(forst, 1, hojd), horn(forst, 1, -1)], tjock: gang(badd, tjock) };
  };
  fyllning.lada(block(0.001, leklangd), ruta(RYGG), ruta(SNITT));
  // Tyngden som trycker korten framåt.
  fyllning.lada(block(0.001 + leklangd + 0.0015, 0.03, 0.72), ruta(MORK, 20), ruta(MORK, 20));
}

/** Slasken: en öppen låda med ett urtag för fingrarna mot spelarna, och de använda korten i en lite ojämn hög. */
function byggSlask(plast: Byggare, fyllning: Byggare): void {
  const { bredd, djup, hojd, vagg, korthog } = MATT.slask;
  const { mitt, vridning } = slaskmitt(MATT);
  const [cos, sin] = [Math.cos(vridning * GRAD), Math.sin(vridning * GRAD)];
  const hoger: Punkt = [cos, 0, -sin];
  const fram: Punkt = [sin, 0, cos];
  const P = (a: number, d: number, h: number): Punkt => langs(mitt, [hoger, a], [fram, d], [UPP, h]);
  const [b, d] = [bredd / 2, djup / 2];
  const skiva = (del: Skiva): void => plast.skiva(del, KLAR, SLIPAD);

  const halv = 0.0165;
  const skara = 0.066;
  const bage = Array.from({ length: 9 }, (_, i) => {
    const vinkel = (i / 8) * Math.PI;
    return [Math.cos(vinkel) * halv, skara - Math.sin(vinkel) * halv] as const;
  });
  const framsida = [[-b, BOTTEN], [b, BOTTEN], [b, hojd], [halv, hojd], ...bage, [-halv, hojd], [-b, hojd]] as const;
  skiva({ form: framsida.map(([a, h]) => P(a, d, h)), tjock: gang(fram, -vagg) });
  skiva({ form: [P(b, -d, BOTTEN), P(-b, -d, BOTTEN), P(-b, -d, hojd), P(b, -d, hojd)], tjock: gang(fram, vagg) });
  skiva({ form: [P(-b, -d + vagg, BOTTEN), P(-b, d - vagg, BOTTEN), P(-b, d - vagg, hojd), P(-b, -d + vagg, hojd)], tjock: gang(hoger, vagg) });
  skiva({ form: [P(b, d - vagg, BOTTEN), P(b, -d + vagg, BOTTEN), P(b, -d + vagg, hojd), P(b, d - vagg, hojd)], tjock: gang(hoger, -vagg) });
  plast.skiva({ form: [P(-b, d, BOTTEN), P(b, d, BOTTEN), P(b, -d, BOTTEN), P(-b, -d, BOTTEN)], tjock: [0, -BOTTEN, 0] }, KLAR, BOTTENKANT);

  const slump = skapaSlump(21);
  const buntar = 7;
  const tjock = korthog / buntar;
  for (let nr = 0; nr < buntar; nr++) {
    const vriden = (slump() - 0.5) * 5 * GRAD;
    const [c, s] = [Math.cos(vriden), Math.sin(vriden)];
    const [dx, dz] = [(slump() - 0.5) * 0.005, (slump() - 0.5) * 0.0022];
    const horn = (x: number, z: number): Punkt => {
      const [kx, kz] = [(x * MATT.kort.bredd) / 2, (z * MATT.kort.hojd) / 2];
      return P(dx + kx * c + kz * s, dz + kz * c - kx * s, BOTTEN + (nr + 1) * tjock);
    };
    // En bunt är ett tiotal kort, så dess kant är bara en smal bit av snittet.
    const kant = ruta({ ...SNITT, x: SNITT.x + nr * 50, bredd: 30 });
    fyllning.lada({ form: [horn(-1, 1), horn(1, 1), horn(1, -1), horn(-1, -1)], tjock: [0, -tjock * 0.985, 0] }, ruta(RYGG), kant);
  }
}

export type Tillbehor = { readonly grupp: Object3D; slapp(): void };

export function skapaTillbehor(niva: Niva): Tillbehor {
  const plast = skapaByggare();
  const kort = skapaByggare();
  byggSko(plast, kort);
  byggSlask(plast, kort);
  const marker = byggFickfyllning(niva === 'latt' ? 8 : 12, {
    ovansida: (nr) => ({ u: u((nr + 0.5) * YTA), v: v(YTA / 2), radieU: (YTA / 2 - 4) / DUK.bredd, radieV: (YTA / 2 - 4) / DUK.hojd }),
    kant: (nr) => ({ v0: v(KANTRAD(nr) + KANTHOJD - 1), v1: v(KANTRAD(nr) + 1) }),
    mork: [u(MORK.x + MORK.bredd / 2), v(MORK.y + MORK.hojd / 2)],
  });
  const bild = ritaBild();
  const fyllning = new Mesh(foga([kort.form(), marker]), new MeshStandardMaterial({ map: bild, roughness: 0.52 }));
  fyllning.name = 'inredning';
  fyllning.castShadow = fyllning.receiveShadow = true;
  const skivor = new Mesh(plast.form(true), skapaPlast());
  skivor.name = 'plast';
  // Efter korten och markernas skuggor, som också är genomskinliga.
  skivor.renderOrder = 2;
  const grupp = new Group();
  grupp.add(fyllning, skivor);
  return {
    grupp,
    slapp() {
      for (const { geometry, material } of [fyllning, skivor]) {
        geometry.dispose();
        material.dispose();
      }
      bild.dispose();
    },
  };
}
