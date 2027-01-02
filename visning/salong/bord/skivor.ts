// Bygger nät av plana skivor och lådor: plasten i skon och slasken, och korten som ligger i dem. Varje kant får sin egen normal, så att
// kanterna blir skarpa. Källa: visning/scen3d/tillbehor.ts (byggForm).
import type { Punkt } from '@scout/innehall-bord/format';
import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2, Vector3 } from 'three';

/** En plan form och vektorn genom dess tjocklek. Formen får ha urtag men inte korsa sig själv. */
export type Skiva = { readonly form: readonly Punkt[]; readonly tjock: Punkt };
export type Rgba = readonly [r: number, g: number, b: number, a: number];
/** Två tal per hörn i bilden. */
export type Bildhorn = readonly (readonly [u: number, v: number])[];

/** Riktningen gånger en längd. */
export const gang = ([x, y, z]: Punkt, k: number): Punkt => [x * k, y * k, z * k];
const plus = (...delar: readonly Punkt[]): Punkt => delar.reduce<Punkt>((a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], [0, 0, 0]);
/** `bas` plus så långt som talen säger längs riktningarna. */
export const langs = (bas: Punkt, ...steg: readonly (readonly [riktning: Punkt, langd: number])[]): Punkt =>
  plus(bas, ...steg.map(([riktning, langd]) => gang(riktning, langd)));
const ENHET: Bildhorn = [[0, 0], [1, 0], [1, 1], [0, 1]];
const VIT: Rgba = [1, 1, 1, 1];

export function skapaByggare() {
  const lagen: number[] = [];
  const normaler: number[] = [];
  const bildlagen: number[] = [];
  const farger: number[] = [];
  const index: number[] = [];

  /** En plan yta. Hörnen går motsols sett utifrån. `lutad` är en annan normal än ytans egen, för den som inte ska spegla lampan. */
  const yta = (horn: readonly Punkt[], bild: Bildhorn, farg: Rgba = VIT, lutad?: Punkt): void => {
    const [a, b, c] = [horn[0]!, horn[1]!, horn.at(-1)!].map((p) => new Vector3(...p)) as [Vector3, Vector3, Vector3];
    const hoger = b.clone().sub(a).normalize();
    const normal = new Vector3();
    // Summan över hela varvet ger rätt håll också när formen har ett urtag.
    for (const [i, p] of horn.entries()) normal.add(new Vector3(...p).sub(a).cross(new Vector3(...horn[(i + 1) % horn.length]!).sub(a)));
    normal.normalize();
    const upp = normal.clone().cross(hoger);
    const forsta = lagen.length / 3;
    const platt = horn.map((p) => {
      const q = c.set(...p).sub(a);
      return new Vector2(q.dot(hoger), q.dot(upp));
    });
    for (const [i, p] of horn.entries()) {
      lagen.push(...p);
      normaler.push(...(lutad ?? [normal.x, normal.y, normal.z]));
      bildlagen.push(...(bild[i] ?? bild[0]!));
      farger.push(...farg);
    }
    const trianglar = horn.length === 4 ? [[0, 1, 2], [0, 2, 3]] : ShapeUtils.triangulateShape(platt, []);
    for (const tre of trianglar) index.push(...tre.map((i) => forsta + i));
  };

  return {
    yta,
    /** `form` ska gå motsols sett från det håll som `tjock` pekar bort ifrån. De två sidorna får färgen `sida` och kanterna `kant`. */
    skiva({ form, tjock }: Skiva, sida: Rgba = VIT, kant: Rgba = VIT): void {
      const bak = form.map((p) => plus(p, tjock));
      yta(form, ENHET, sida);
      yta(bak.toReversed(), ENHET, sida);
      for (const [i, p] of form.entries()) {
        const nasta = (i + 1) % form.length;
        yta([p, bak[i]!, bak[nasta]!, form[nasta]!], ENHET, kant);
      }
    },
    /** En låda med egna bilder på framsidan och på kanterna. Kanternas bild går längs formens sida och sedan genom tjockleken. */
    lada({ form, tjock }: Skiva, fram: Bildhorn, kant: Bildhorn): void {
      const bak = form.map((p) => plus(p, tjock));
      yta(form, fram, VIT);
      yta(bak.toReversed(), fram, VIT);
      for (const [i, p] of form.entries()) {
        const nasta = (i + 1) % form.length;
        yta([p, bak[i]!, bak[nasta]!, form[nasta]!], kant, VIT);
      }
    },
    /** `medFarg` skriver också färgen och hur mycket den täcker. */
    form(medFarg = false): BufferGeometry {
      const nat = new BufferGeometry();
      nat.setAttribute('position', new BufferAttribute(new Float32Array(lagen), 3));
      nat.setAttribute('normal', new BufferAttribute(new Float32Array(normaler), 3));
      nat.setAttribute('uv', new BufferAttribute(new Float32Array(bildlagen), 2));
      if (medFarg) nat.setAttribute('color', new BufferAttribute(new Float32Array(farger), 4));
      nat.setIndex(new BufferAttribute(new Uint16Array(index), 1));
      return nat;
    },
  };
}
