// Bygger hela dockan ur den påhittade ytan, genom samma dörr som dealerworkern, och mäter tiden och minnet för varje steg:
//   node tjanster/dealerworker/python/prov/dockprov.ts <mapp>
//
// Körs i avbilden av kedjan.ts. Mappen har docka.glb och docka.json, som pahittad_docka.py har gjort. Den färdiga dockan jämförs
// med standardskelettet i innehall/rigg och med ytan den gjordes av. Svaret är en rad JSON, Dockmatt.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type Node, NodeIO, type Primitive } from '@gltf-transform/core';
import type { Byggsteg } from '@scout/innehall-dockor/byggformat';
import { byggDockan, type Docka, lasKroppen, type Stegfil } from '../kor.ts';
import { type Kroppsmatt, provaKroppen } from './kroppsprov.ts';
import { PAHITTADE_FORVAL } from './pahittade-forval.ts';

export type Stegmatt = {
  steg: Byggsteg;
  ms: number;
  /** Det mesta som programmen höll samtidigt, i byte, utan filerna som kärnan har i minnet. null utanför Linux. */
  minne: number | null;
};
export type Dockmatt = {
  kropp: Kroppsmatt;
  leder: number;
  ansiktsformer: number;
  byte: number;
  /** Så långt från varandra läpparna kommer när käken öppnas, i meter. */
  gapet: number;
  steg: readonly Stegmatt[];
  /** Containerns högsta minne i byte, också med filerna som kärnan har i minnet. null utanför en container. */
  minne: number | null;
};

const RIGGEN = join(import.meta.dirname, '../../../../innehall/rigg');
const las = async <T>(fil: string): Promise<T> => JSON.parse(await readFile(fil, 'utf8')) as T;

/** Containerns uppgifter om sitt minne. */
export function minnet(fil: string): string | null {
  try {
    const gruppen = /^0::(.+)$/m.exec(readFileSync('/proc/self/cgroup', 'utf8'))?.[1];
    return gruppen === undefined ? null : readFileSync(join('/sys/fs/cgroup', gruppen, fil), 'utf8');
  } catch {
    return null;
  }
}

/** Läser programmens minne tio gånger i sekunden. Varje läsning av toppen börjar om från noll. */
export function vaktaMinnet(): { toppen: () => number | null; sluta: () => void } {
  let topp = 0;
  const klocka = setInterval(() => (topp = Math.max(topp, Number(/^anon (\d+)$/m.exec(minnet('memory.stat') ?? '')?.[1] ?? 0))), 100);
  return {
    toppen: () => {
      const svar = topp;
      topp = 0;
      return svar === 0 ? null : svar;
    },
    sluta: () => clearInterval(klocka),
  };
}

/** Hur långt ifrån varandra en form drar två punkter som ligger på samma plats. Noll där huden är hel. */
function glipan(yta: Primitive, nr: number): number {
  const [vila, form] = [yta.getAttribute('POSITION')!, yta.listTargets()[nr]!.getAttribute('POSITION')!];
  const platser = new Map<string, number>();
  const [a, b] = [[0, 0, 0], [0, 0, 0]];
  let storst = 0;
  for (let punkt = 0; punkt < vila.getCount(); punkt += 1) {
    const plats = vila.getElement(punkt, a).join();
    const forst = platser.get(plats);
    if (forst === undefined) platser.set(plats, punkt);
    else storst = Math.max(storst, Math.hypot(...form.getElement(forst, a).map((tal, axel) => tal - form.getElement(punkt, b)[axel]!)));
  }
  return storst;
}

async function provaDockan(mapp: string, docka: Docka): Promise<Pick<Dockmatt, 'leder' | 'ansiktsformer' | 'byte' | 'gapet'>> {
  const fil = await readFile(docka.modell);
  const rot = (await new NodeIO().readBinary(fil)).getRoot();
  const standard = await las<{ leder: [string, string | null][]; mimik: string[] }>(join(RIGGEN, 'standard.json'));

  // Skelettet är standardens, led för led och med samma föräldrar.
  const [skinn, ...fler] = rot.listSkins();
  assert.ok(skinn && fler.length === 0, 'Dockan ska ha ett skelett.');
  const leder = new Map<string, Node>(skinn.listJoints().map((led) => [led.getName(), led]));
  const foralder = (led: Node): string | null => (leder.has(led.getParentNode()?.getName() ?? '') ? led.getParentNode()!.getName() : null);
  assert.deepEqual([...leder].map(([namn, led]) => [namn, foralder(led)]).sort(), standard.leder.toSorted());
  assert.equal(docka.leder, standard.leder.length);

  // Huden och munnen är var sin yta med alla uttryck, i standardens ordning.
  const [mesh, ...merMesh] = rot.listMeshes();
  const [hud, mun, ...merYta] = mesh?.listPrimitives() ?? [];
  assert.ok(mesh && hud && mun && merMesh.length === 0 && merYta.length === 0, 'Dockan ska ha huden och munnen, och inget mer.');
  const former = (mesh.getExtras() as { targetNames: string[] }).targetNames;
  assert.deepEqual(former, standard.mimik);
  assert.equal(docka.ansiktsformer, former.length);
  for (const yta of [hud, mun]) {
    assert.equal(yta.listTargets().length, former.length);
    const vikter = yta.getAttribute('WEIGHTS_0')!;
    for (let nr = 0; nr < vikter.getCount(); nr += 1) assert.ok(Math.abs(vikter.getElement(nr, [0, 0, 0, 0]).reduce((a, b) => a + b) - 1) < 1e-4, `Punkt ${nr} har fel vikter.`);
  }

  // Ytans egen bild är kvar, byte för byte.
  const kopt = (await new NodeIO().read(join(mapp, 'docka.glb'))).getRoot();
  const bilden = Buffer.from(kopt.listTextures()[0]?.getImage() ?? assert.fail('Ytan har ingen bild.'));
  assert.ok(bilden.equals(Buffer.from(hud.getMaterial()?.getBaseColorTexture()?.getImage() ?? [])), 'Kedjan ändrade ytans bild.');

  // Läpparna går isär när käken öppnas. Ett bryn som höjs river aldrig huden.
  const gapet = glipan(hud, former.indexOf('jawOpen'));
  assert.ok(gapet > 0.008 && gapet < 0.06, `Munnen öppnas ${gapet} m.`);
  assert.ok(glipan(hud, former.indexOf('browInnerUp')) < 1e-5, 'Brynen river huden.');
  return { leder: leder.size, ansiktsformer: former.length, byte: fil.byteLength, gapet };
}

async function main(mapp: string): Promise<Dockmatt> {
  const forval = { pahittade: join(mapp, 'pahittade-forval.json') };
  await writeFile(forval.pahittade, JSON.stringify(PAHITTADE_FORVAL));
  const val = { yta: join(mapp, 'docka.glb'), beteckning: 'provdocka', forval, mapp: join(mapp, 'jobbet') };
  await mkdir(val.mapp, { recursive: true });
  const [steg, filer] = [[] as Stegmatt[], new Map<Byggsteg, Stegfil>()];
  const vakt = vaktaMinnet();
  let start = performance.now();
  const docka = await byggDockan({
    ...val, ut: join(mapp, 'bygget'),
    klart: (namn, fil) => {
      filer.set(namn, fil);
      steg.push({ steg: namn, ms: Math.round(performance.now() - start), minne: vakt.toppen() });
      start = performance.now();
    },
  }).finally(vakt.sluta);
  const topp = minnet('memory.peak');
  assert.deepEqual(steg.map((en) => en.steg), ['kropp', 'mun', 'tal', 'slut']);

  const kropp = await provaKroppen(mapp, await lasKroppen(join(mapp, 'bygget/kropp')));
  const svar = await provaDockan(mapp, docka);
  // Ett omtag från det näst sista steget ger samma docka, byte för byte.
  const igen = await byggDockan({ ...val, ut: join(mapp, 'igen'), efter: { steg: 'tal', ...filer.get('tal')! } });
  assert.equal(igen.sha256, docka.sha256, 'Samma filer gav en annan docka.');
  return { kropp, ...svar, steg, minne: topp === null ? null : Number(topp) };
}

if (import.meta.main) {
  try {
    const [mapp] = process.argv.slice(2);
    if (!mapp) throw new Error('Skriv: node tjanster/dealerworker/python/prov/dockprov.ts <mapp>');
    console.log(JSON.stringify(await main(mapp)));
  } catch (fel) {
    console.error(fel instanceof Error ? fel.message : fel);
    // Det sista som steget skrev. Dockan är påhittad, så det får stå i loggen.
    if (fel instanceof Error && 'logg' in fel) console.error(fel.logg);
    process.exitCode = 1;
  }
}
