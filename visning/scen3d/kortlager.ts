// Alla kort på bordet, som ett enda nät. Varje kort skrivs ur sina fyra hörn: framsida, baksida och kant, med rundade hörn.
// Lagret vet inget om tid. Den som spelar räknar ut var korten är och skickar hela bilden varje gång.
import type { Fyrhorning, Punkt } from '@scout/innehall-bord/format';
import { kortHorn, overlappar } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, MeshStandardMaterial } from 'three';
import { ruta } from './kortbild.ts';
import type { Bordsbild, Lostkort, SkapaKortlager } from './typer.ts';

/** Det mesta som kan ligga ute på en gång: sju platser med fyra händer på elva kort, och dealerns tolv. */
const PLATS_FOR = 320;
/** Så många raka bitar har varje rundat hörn. */
const HORNBITAR = 4;
const { bredd, hojd, tjocklek, horn: hornradie } = MATT.kort;

/**
 * Kortets kontur, motsols sett på framsidan med början nära till vänster. `u` och `v` är andelar av kortets bredd och höjd,
 * och `ut` pekar rakt ut från kanten. Andelarna gör att hörnen krymper med kortet.
 */
const KONTUR = [
  { u: hornradie, v: hornradie, fran: 2 },
  { u: bredd - hornradie, v: hornradie, fran: 3 },
  { u: bredd - hornradie, v: hojd - hornradie, fran: 0 },
  { u: hornradie, v: hojd - hornradie, fran: 1 },
].flatMap(({ u, v, fran }) =>
  Array.from({ length: HORNBITAR + 1 }, (_, i) => {
    const vinkel = (fran + i / HORNBITAR) * (Math.PI / 2);
    const ut = [Math.cos(vinkel), Math.sin(vinkel)] as const;
    return { u: (u + ut[0] * hornradie) / bredd, v: (v + ut[1] * hornradie) / hojd, ut };
  }),
);
const N = KONTUR.length;
/** Framsidan, baksidan, kantens övre rad och kantens nedre rad. */
const PUNKTER = 4 * N;

/** Trianglarna i ett kort. Alla går motsols sett utifrån. */
const TRIANGLAR = KONTUR.flatMap((_, i) => {
  const j = (i + 1) % N;
  const [over, under] = [2 * N, 3 * N];
  const kant = [under + i, under + j, over + j, under + i, over + j, over + i];
  return i === 0 || j === 0 ? kant : [0, i, j, N, N + j, N + i, ...kant];
});

const skillnad = (a: Punkt, b: Punkt): Punkt => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const riktning = ([x, y, z]: Punkt): Punkt => {
  const langd = Math.hypot(x, y, z) || 1;
  return [x / langd, y / langd, z / langd];
};

/**
 * Alla kort med sina hörn, de liggande först. Ett kort ligger en korttjocklek över det högsta av de tidigare korten som det
 * överlappar. Kastar vid en okänd plats, samma plats två gånger och för många kort.
 */
export function placera({ kort, losa = [] }: Bordsbild): readonly Lostkort[] {
  const antal = kort.length + losa.length;
  if (antal > PLATS_FOR) throw new Error(`Bordet rymmer ${PLATS_FOR} kort, och bilden har ${antal}.`);
  const tagna = new Set<string>();
  const liggande: { horn: Fyrhorning; mitt: Punkt; radie: number; steg: number }[] = [];
  const lagda = kort.map(({ id, motiv }): Lostkort => {
    if (tagna.has(id)) throw new Error(`Två kort ligger på samma plats: ${id}.`);
    tagna.add(id);
    const lage = kortplats(id);
    const horn = kortHorn(lage) as Fyrhorning;
    const radie = (Math.hypot(bredd, hojd) / 2) * lage.skala;
    let steg = 0;
    // Det senaste kortet står först: det ligger oftast överst, och då behöver de lägre inte prövas. Avståndet går före
    // overlappar, som är dyr.
    for (const under of liggande) {
      if (under.steg < steg) continue;
      const dx = under.mitt[0] - lage.mitt[0];
      const dz = under.mitt[2] - lage.mitt[2];
      if (dx * dx + dz * dz < (under.radie + radie) ** 2 && overlappar(under.horn, horn)) steg = under.steg + 1;
    }
    liggande.unshift({ horn, mitt: lage.mitt, radie, steg });
    const upp = ([x, y, z]: Punkt): Punkt => [x, y + steg * tjocklek, z];
    return { motiv, horn: [upp(horn[0]), upp(horn[1]), upp(horn[2]), upp(horn[3])] };
  });
  return [...lagda, ...losa];
}

export const skapaKortlager: SkapaKortlager = (scen, bild) => {
  const falt = (storlek: number): BufferAttribute =>
    new BufferAttribute(new Float32Array(PLATS_FOR * PUNKTER * storlek), storlek).setUsage(DynamicDrawUsage);
  const lagen = falt(3);
  const normaler = falt(3);
  const bildlagen = falt(2);
  const form = new BufferGeometry();
  form.setAttribute('position', lagen);
  form.setAttribute('normal', normaler);
  form.setAttribute('uv', bildlagen);
  const index = new Uint16Array(PLATS_FOR * TRIANGLAR.length);
  for (let nr = 0; nr < PLATS_FOR; nr++) index.set(TRIANGLAR.map((punkt) => nr * PUNKTER + punkt), nr * TRIANGLAR.length);
  form.setIndex(new BufferAttribute(index, 1));

  const material = new MeshStandardMaterial({ map: bild, roughness: 0.6 });
  const nat = new Mesh(form, material);
  nat.name = 'korten';
  nat.castShadow = nat.receiveShadow = true;
  // Nätet är alltid i bild, och three skulle annars räkna dess gränser en enda gång, för den första bilden.
  nat.frustumCulled = false;
  nat.visible = false;
  scen.add(nat);

  const skrivKort = (nr: number, { horn: [a, b, c, d], motiv }: Lostkort): void => {
    // Ur diagonalerna, så att normalen blir rätt också när en film ger fyra hörn som inte ligger helt i ett plan.
    const [p, q] = [skillnad(c, a), skillnad(d, b)];
    const fram = riktning([p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]);
    const hoger = riktning(skillnad(b, a));
    const bort = riktning(skillnad(d, a));
    const [framruta, bakruta, kantruta] = [ruta(motiv), ruta(null), ruta('kant')];
    const kantU = (kantruta.u0 + kantruta.u1) / 2;
    const kantV = (kantruta.v0 + kantruta.v1) / 2;
    for (const [i, { u, v, ut }] of KONTUR.entries()) {
      const vikt = [(1 - u) * (1 - v), u * (1 - v), u * v, (1 - u) * v] as const;
      const forsta = nr * PUNKTER + i;
      for (let axel = 0; axel < 3; axel++) {
        // Hörnen är kortets undersida när det ligger, åt vilket håll det än är vänt. Mitten är en halv tjocklek upp.
        const mitt =
          a[axel]! * vikt[0] + b[axel]! * vikt[1] + c[axel]! * vikt[2] + d[axel]! * vikt[3] + (axel === 1 ? tjocklek / 2 : 0);
        const halv = (fram[axel]! * tjocklek) / 2;
        const utat = hoger[axel]! * ut[0] + bort[axel]! * ut[1];
        for (const [del, sida] of [1, -1, 1, -1].entries()) {
          const plats = (forsta + del * N) * 3 + axel;
          lagen.array[plats] = mitt + halv * sida;
          normaler.array[plats] = del < 2 ? fram[axel]! * sida : utat;
        }
      }
      bildlagen.setXY(forsta, framruta.u0 + (framruta.u1 - framruta.u0) * u, framruta.v0 + (framruta.v1 - framruta.v0) * v);
      // Baksidan ses från andra hållet, så dess vänster är framsidans höger.
      bildlagen.setXY(forsta + N, bakruta.u1 - (bakruta.u1 - bakruta.u0) * u, bakruta.v0 + (bakruta.v1 - bakruta.v0) * v);
      bildlagen.setXY(forsta + 2 * N, kantU, kantV);
      bildlagen.setXY(forsta + 3 * N, kantU, kantV);
    }
  };

  return {
    lagg(ny) {
      // Allt som kan kasta körs innan något skrivs, så att den förra bilden är kvar.
      const alla = placera(ny);
      for (const [nr, kort] of alla.entries()) skrivKort(nr, kort);
      form.setDrawRange(0, alla.length * TRIANGLAR.length);
      nat.visible = alla.length > 0;
      if (!nat.visible) return;
      for (const del of [lagen, normaler, bildlagen]) {
        // Bara det som ritas skickas till grafikkortet.
        del.clearUpdateRanges();
        del.addUpdateRange(0, alla.length * PUNKTER * del.itemSize);
        del.needsUpdate = true;
      }
    },
    slapp() {
      nat.removeFromParent();
      form.dispose();
      material.dispose();
    },
  };
};
