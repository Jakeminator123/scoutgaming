// Mäter ett eget bord: hamnar korten rätt på det, och var ska det stå för att synas? Egen dörr utan scenen, så att studion kan mäta i en
// webbarbetare. Där låser en tung fil aldrig sidan, och mätningen går att stoppa. Korten flyttas aldrig: det är bordet som ställs efter dem.
import type { Punkt } from '@scout/innehall-bord/format';
import { BORDSBREDD, BORDSPUNKTER, type Bordsprov, provaBordsmatt, punkterUtan, type Ythojder } from '@scout/innehall-bord/kontroll';
import { MATT } from '@scout/innehall-bord/matt';
import { Box3, InstancedMesh, LoadingManager, Matrix4, Mesh, MeshBasicMaterial, type Object3D, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Bordsplats } from './typer.ts';

/**
 * `prov` säger om korten hamnar rätt med filen som den är gjord. `plats` är var scenen ska ställa bordet, och `flyttat` är sant när det
 * inte är som i filen.
 */
export type Bordsstallning = { readonly prov: Bordsprov; readonly plats: Bordsplats; readonly flyttat: boolean };

/** Sargens kant mot spelarna. */
const FRAMKANT = MATT.filt.framkant + MATT.sarg.bredd;
/** En punkt precis på kanten mellan två trianglar hör till båda. */
const KANT = -1e-6;

/** Hörnen i världen, tre tal var, och numret på hörnet i varje triangel. */
type Yta = { readonly horn: Float64Array; readonly antal: number; readonly nummer: (i: number) => number };

/** Läser bara formen. Bilderna i materialen hade krävt en sida, och de ändrar inget mått. */
async function las(fil: ArrayBuffer): Promise<Object3D> {
  const hamtare = new LoadingManager();
  // Kontrollen har redan nekat en fil med adresser ut. Skulle en slinka igenom hämtas den ändå inte.
  hamtare.setURLModifier(() => {
    throw new Error('Filen hämtar något från en annan adress.');
  });
  const lasare = new GLTFLoader(hamtare);
  lasare.register(() => ({ name: 'utan-material', loadMaterial: async () => new MeshBasicMaterial() }));
  return (await lasare.parseAsync(fil, '')).scene;
}

/** Ytorna som scenen ritar, en i taget, så att en tung fil inte tar mer minne än den tyngsta av dem. */
function* ytorna(rot: Object3D): Generator<Yta> {
  rot.updateMatrixWorld(true);
  const delar: Mesh[] = [];
  rot.traverse((del) => {
    if (del instanceof Mesh && del.geometry.attributes.position) delar.push(del);
  });
  const punkt = new Vector3();
  const [lage, kopian] = [new Matrix4(), new Matrix4()];
  for (const del of delar) {
    const { index, attributes: { position } } = del.geometry;
    const horn = new Float64Array(position!.count * 3);
    const kopior = del instanceof InstancedMesh ? del : null;
    for (let nr = 0; nr < (kopior?.count ?? 1); nr++) {
      lage.copy(del.matrixWorld);
      kopior?.getMatrixAt(nr, kopian);
      if (kopior) lage.multiply(kopian);
      // Också en yta som följer ett skelett mäts där den ritas.
      for (let i = 0; i < position!.count; i++) del.getVertexPosition(i, punkt).applyMatrix4(lage).toArray(horn, i * 3);
      yield { horn, antal: (index ?? position!).count, nummer: index ? (i) => index.getX(i) : (i) => i };
    }
  }
}

const bredden = ({ min, max }: Box3): number => max.x - min.x;
/** En punkt uppifrån. */
type Plan = readonly [x: number, z: number];

/**
 * Den översta ytan i varje punkt, ramen om allt, och ramen om den bredaste ytan. Kort och annat löst bredvid bordet gör den första
 * ramen för stor.
 */
function mat(rot: Object3D, punkter: readonly Plan[]): { readonly hojder: Ythojder; readonly ramar: readonly [allt: Box3, bredast: Box3] } {
  const hogst = punkter.map(() => -Infinity);
  const allt = new Box3();
  let bredast = new Box3();
  for (const { horn, antal, nummer } of ytorna(rot)) {
    const ram = new Box3().setFromArray(horn);
    allt.union(ram);
    if (bredast.isEmpty() || bredden(ram) > bredden(bredast)) bredast = ram;
    for (let i = 0; i + 2 < antal; i += 3) {
      const a = nummer(i) * 3;
      const b = nummer(i + 1) * 3;
      const c = nummer(i + 2) * 3;
      const ax = horn[a]!;
      const az = horn[a + 2]!;
      const bx = horn[b]!;
      const bz = horn[b + 2]!;
      const cx = horn[c]!;
      const cz = horn[c + 2]!;
      const yta = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
      // En lodrät yta har inget ovanpå sig.
      if (yta === 0) continue;
      const vanster = Math.min(ax, bx, cx);
      const hoger = Math.max(ax, bx, cx);
      const bak = Math.min(az, bz, cz);
      const fram = Math.max(az, bz, cz);
      for (let nr = 0; nr < punkter.length; nr++) {
        const x = punkter[nr]![0];
        const z = punkter[nr]![1];
        // Nästan alla trianglar faller bort här, och det är mycket billigare än räkningen under.
        if (x < vanster || x > hoger || z < bak || z > fram) continue;
        const u = ((bx - x) * (cz - z) - (cx - x) * (bz - z)) / yta;
        const v = ((cx - x) * (az - z) - (ax - x) * (cz - z)) / yta;
        if (u < KANT || v < KANT || u + v > 1 - KANT) continue;
        hogst[nr] = Math.max(hogst[nr]!, u * horn[a + 1]! + v * horn[b + 1]! + (1 - u - v) * horn[c + 1]!);
      }
    }
  }
  return { hojder: hogst.map((hojd) => (hojd === -Infinity ? null : hojd)), ramar: [allt, bredast] };
}

const PUNKTER = BORDSPUNKTER.map(([x, , z]): Plan => [x, z]);

/** Hamnar korten fel ställs bordet med kanten mot spelarna och ytan där de ska vara. Kastar när det inte finns något att mäta. */
function stall(rot: Object3D): Bordsstallning {
  const { hojder: iFilen, ramar } = mat(rot, PUNKTER);
  if (!ramar.every((ram) => bredden(ram) > 0 && [...ram.min, ...ram.max].every(Number.isFinite))) throw new Error('Bordet har ingen bredd.');
  const somDetAr = ramar.map((ram) => provaBordsmatt({ bredd: bredden(ram), iFilen, flyttat: null }));
  const passar = somDetAr.find(({ brister }) => brister.length === 0);
  if (passar) return { prov: passar, plats: { skala: 1, flytt: [0, 0, 0] }, flyttat: false };

  const stallen = ramar.map((ram, nr) => {
    const bredd = bredden(ram);
    const felStorlek = somDetAr[nr]!.brister.includes('storlek');
    const skala = felStorlek ? BORDSBREDD / bredd : 1;
    return { ram, bredd, felStorlek, skala, x: MATT.filt.mitt[0] - ((ram.min.x + ram.max.x) / 2) * skala, z: FRAMKANT - ram.max.z * skala };
  });
  // Punkterna flyttas i stället för bordet. Då räcker ett varv till för båda ramarna, också i en tung fil.
  const { hojder } = mat(rot, stallen.flatMap(({ skala, x, z }) => PUNKTER.map((punkt): Plan => [(punkt[0] - x) / skala, (punkt[1] - z) / skala])));
  const flyttade = stallen.map((en, nr) => ({
    ...en, hojder: hojder.slice(nr * PUNKTER.length, (nr + 1) * PUNKTER.length).map((hojd) => hojd && hojd * en.skala),
  }));
  // Ramen som ger bord under flest kort gäller, och den om allt när det är lika.
  const { ram, bredd, felStorlek, skala, x, z, hojder: flyttat } = flyttade.toSorted((a, b) => punkterUtan(a.hojder) - punkterUtan(b.hojder))[0]!;
  // Annars stod det bättre som det var.
  const battre = felStorlek || punkterUtan(flyttat) < punkterUtan(iFilen);
  const prov = provaBordsmatt({ bredd, iFilen, flyttat: battre ? flyttat : iFilen });
  const flytt: Punkt = [battre ? x : 0, 0 - (prov.hojd ?? ram.max.y * skala), battre ? z : 0];
  return { prov, plats: { skala, flytt }, flyttat: skala !== 1 || Math.hypot(...flytt) > 0 };
}

/** `fil` är en hel GLB som redan är prövad, och den är kvar efteråt. Nekas när den inte går att läsa eller mäta. */
export const matBord = async (fil: ArrayBuffer): Promise<Bordsstallning> => stall(await las(fil));
