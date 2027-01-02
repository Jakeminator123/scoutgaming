// Fickan framför dealern: en ram av metall, sju rännor och markerna som ligger på kant i dem.
import { MATT } from '@scout/innehall-bord/matt';
import { BufferAttribute, BufferGeometry } from 'three';
import { rektangelkontur, type Snittpunkt, svep } from './kontur.ts';
import { skapaSlump } from './yta.ts';

/** Urtaget i filten. */
export const FICKA = { x: 0, z: (-1.53 - 1.455) / 2, bredd: 0.3, djup: 0.075, horn: 0.006 };
const BOTTEN = -0.0238;
/** Ramen: från botten upp längs insidan, över kanten och ut på filten. */
const RAM: readonly Snittpunkt[] = [
  [-0.0006, BOTTEN], [-0.0006, -0.002], [-0.0004, 0.0007], [0.0004, 0.0014], [0.0019, 0.0014], [0.0027, 0.0008], [0.0029, -0.0006],
];

/** Rännornas avstånd, och var markernas mitt ligger. Drygt halva markern sticker upp ur fickan. */
const DELNING = 0.0418;
const MITT_Y = -0.0034;
const RANNRADIE = 0.0202;
/** Valören i varje ränna, som nummer i VALORER, och hur många marker som ligger där. Dyrast i mitten, som på ett riktigt bord. */
const RANNOR = [[4, 23], [3, 23], [2, 22], [0, 23], [1, 23], [3, 22], [4, 23]] as const;
const BORTKANT = FICKA.z - FICKA.djup / 2 + 0.0009;

/** Rutorna i bilden som fickan behöver: en markers ovansida, kanten på en marker, och en mörk yta. */
export type Fickbild = {
  ovansida(nr: number): { u: number; v: number; radieU: number; radieV: number };
  kant(nr: number): { v0: number; v1: number };
  mork: readonly [u: number, v: number];
};

/** En rad punkter i båge: djupet, hur mycket normalen lutar längs rännan, och var i bilden raden ligger. */
type Rad = { readonly z: number; readonly lutning: number; readonly v: number; readonly u: number };

export const byggFickram = (): BufferGeometry => svep(rektangelkontur(FICKA.x, FICKA.z, FICKA.bredd, FICKA.djup, FICKA.horn, 4), () => RAM);

/** Markerna och rännorna som ett enda nät med läge, normal och uv. */
export function byggFickfyllning(delar: number, bild: Fickbild): BufferGeometry {
  const slump = skapaSlump(7);
  const { radie, hojd } = MATT.marker;
  const lagen: number[] = [];
  const normaler: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  /** En rad punkter i båge runt rännans mitt. Två rader i följd blir ett band. */
  const band = (x: number, r: number, fran: number, till: number, rader: readonly Rad[], inat: boolean): void => {
    const forsta = lagen.length / 3;
    for (const { z, lutning, v, u } of rader) {
      for (let i = 0; i <= delar; i++) {
        const vinkel = fran + ((till - fran) * i) / delar;
        const [cos, sin] = [Math.cos(vinkel), Math.sin(vinkel)];
        lagen.push(x + cos * r, MITT_Y + sin * r, z);
        const n = Math.hypot(1, lutning) * (inat ? -1 : 1);
        normaler.push(cos / n, sin / n, lutning / Math.abs(n));
        uv.push(u + (inat ? 0 : vinkel / (Math.PI * 2)), v);
      }
    }
    for (let rad = 0; rad < rader.length - 1; rad++) {
      for (let i = 0; i < delar; i++) {
        const a = forsta + rad * (delar + 1) + i;
        const b = a + delar + 1;
        if (inat) index.push(a, b, a + 1, b, b + 1, a + 1);
        else index.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  };
  for (const [ranna, [nr, antal]] of RANNOR.entries()) {
    const x = FICKA.x + (ranna - (RANNOR.length - 1) / 2) * DELNING;
    const [bort, nara] = [BORTKANT, FICKA.z + FICKA.djup / 2];
    const mork = { lutning: 0, u: bild.mork[0], v: bild.mork[1] };
    band(x, RANNRADIE, Math.PI, Math.PI * 2, [{ z: bort, ...mork }, { z: nara, ...mork }], true);
    const { v0, v1 } = bild.kant(nr);
    let z = bort;
    let sist = 0;
    for (let i = 0; i < antal; i++) {
      const u = slump();
      const r = radie - slump() * 0.0005;
      // Normalen lutar utåt vid markerns två kanter, så att var och en ser rundad ut.
      band(x, r, -0.16, Math.PI + 0.16, [{ z, lutning: -0.75, v: v0, u }, { z: z + hojd * 0.97, lutning: 0.75, v: v1, u }], false);
      z += hojd;
      sist = u;
    }
    // Den närmaste markerns ovansida, vänd mot spelaren.
    const yta = bild.ovansida(nr);
    const mitt = lagen.length / 3;
    lagen.push(x, MITT_Y, z - hojd * 0.03);
    normaler.push(0, 0, 1);
    uv.push(yta.u, yta.v);
    for (let i = 0; i <= delar; i++) {
      const vinkel = -0.16 + ((Math.PI + 0.32) * i) / delar;
      const vriden = vinkel + sist * Math.PI * 2;
      lagen.push(x + Math.cos(vinkel) * radie, MITT_Y + Math.sin(vinkel) * radie, z - hojd * 0.03);
      normaler.push(0, 0, 1);
      uv.push(yta.u + Math.cos(vriden) * yta.radieU, yta.v + Math.sin(vriden) * yta.radieV);
      if (i < delar) index.push(mitt, mitt + 1 + i, mitt + 2 + i);
    }
  }
  const form = new BufferGeometry();
  form.setAttribute('position', new BufferAttribute(new Float32Array(lagen), 3));
  form.setAttribute('normal', new BufferAttribute(new Float32Array(normaler), 3));
  form.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  form.setIndex(new BufferAttribute(new Uint16Array(index), 1));
  return form;
}
