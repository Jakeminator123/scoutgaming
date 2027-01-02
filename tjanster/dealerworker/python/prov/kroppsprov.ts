// Kör steget kropp på den påhittade dockan, genom samma dörr som dealerworkern, och mäter tiden och minnet:
//   node tjanster/dealerworker/python/prov/kroppsprov.ts <mapp>
//
// Körs i avbilden av kedjan.ts. Mappen har docka.glb och docka.json, som pahittad_docka.py har gjort. Provet jämför de
// färdiga lederna med var de sitter i dockans form. Kedjan får aldrig veta det, så stämmer de har mätningen, skelettet och
// beräkningen av djupet gjort sitt. Svaret är en rad JSON, Kroppsmatt.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type Node, NodeIO } from '@gltf-transform/core';
import { byggKroppen } from '../kor.ts';

export type Kroppsmatt = {
  trianglar: number;
  leder: number;
  ansiktsformer: number;
  /** Den led som sitter längst från sin plats i formen, i meter. */
  langst: { led: string; ifran: number };
  /** Containerns högsta minne i byte, med alla program och filerna som kärnan har i minnet. null utanför en container. */
  minne: number | null;
  ms: number;
  /** Stegen som kedjan själv räknar tiden för. */
  steg: readonly { steg: string; sekunder: number }[];
};

type Facit = { readonly punkter: number; readonly trianglar: number; readonly leder: Readonly<Record<string, readonly number[]>> };
/** Så långt från sin plats får en led hamna, i meter. Höften är vid: den går bara att ana utifrån. */
const MARGINAL = (led: string): number => (led.endsWith('UpLeg') ? 0.07 : /Hand.+\d/.test(led) ? 0.025 : 0.045);

const las = async <T>(fil: string): Promise<T> => JSON.parse(await readFile(fil, 'utf8')) as T;

async function main(mapp: string): Promise<Kroppsmatt> {
  const facit = await las<Facit>(join(mapp, 'docka.json'));
  const arbete = join(mapp, 'jobbet');
  await mkdir(arbete, { recursive: true });
  const start = performance.now();
  const kropp = await byggKroppen({ yta: join(mapp, 'docka.glb'), ut: join(mapp, 'kropp'), beteckning: 'provdocka', mapp: arbete });
  const ms = Math.round(performance.now() - start);

  const fil = await readFile(kropp.modell);
  assert.equal(createHash('sha256').update(fil).digest('hex'), kropp.sha256);
  const rot = (await new NodeIO().readBinary(fil)).getRoot();
  const [mesh, ...fler] = rot.listMeshes();
  const [yta, ...merYta] = mesh?.listPrimitives() ?? [];
  const [skinn] = rot.listSkins();
  assert.ok(mesh && yta && skinn && fler.length === 0 && merYta.length === 0, 'Dockan ska ha en yta och ett skelett.');
  // Den köpta ytan är kvar, punkt för punkt.
  const kopt = (await new NodeIO().read(join(mapp, 'docka.glb'))).getRoot();
  const original = kopt.listMeshes()[0]!.listPrimitives()[0]!;
  for (const del of ['POSITION', 'NORMAL', 'TEXCOORD_0']) {
    assert.ok(Buffer.from(yta.getAttribute(del)!.getArray()!.buffer).equals(Buffer.from(original.getAttribute(del)!.getArray()!.buffer)), `Kedjan ändrade ytans ${del}.`);
  }
  assert.equal(yta.getIndices()!.getCount(), facit.trianglar * 3);
  const bilden = (dokument: typeof rot): Buffer => Buffer.from(dokument.listTextures()[0]?.getImage() ?? assert.fail('Ytan har ingen bild.'));
  assert.ok(bilden(rot).equals(bilden(kopt)), 'Kedjan ändrade ytans bild.');

  // Lederna är standardskelettets, med samma föräldrar. Det som saknas läggs till av steget slut.
  const standard = new Map((await las<{ leder: [string, string | null][] }>(join(import.meta.dirname, '../../../../innehall/rigg/standard.json'))).leder);
  const leder = new Map<string, Node>(skinn.listJoints().map((led) => [led.getName(), led]));
  assert.equal(leder.size, kropp.leder);
  const saknas = [...standard.keys()].filter((led) => !leder.has(led));
  assert.ok(saknas.every((led) => /ForeArmTwist\d$/.test(led)), `Leder saknas: ${saknas.join(', ')}`);
  for (const [namn, led] of leder) assert.equal(standard.get(namn), leder.has(led.getParentNode()?.getName() ?? '') ? led.getParentNode()!.getName() : null, namn);

  const ifran = Object.entries(facit.leder).map(([led, [x = NaN, y = NaN, z = NaN]]) => {
    const [a, b, c] = leder.get(led)?.getWorldTranslation() ?? assert.fail(led);
    return { led, ifran: Math.hypot(a - x, b - y, c - z) };
  });
  const fel = ifran.filter((en) => !(en.ifran <= MARGINAL(en.led)));
  assert.deepEqual(fel, [], 'Leder som sitter fel i dockan');

  // Varje punkt följer högst fyra leder, och andelarna blir ett.
  const [vikter, index] = [yta.getAttribute('WEIGHTS_0')!, yta.getAttribute('JOINTS_0')!];
  assert.equal(vikter.getCount(), facit.punkter);
  const [andel, plats] = [[0, 0, 0, 0], [0, 0, 0, 0]];
  for (let nr = 0; nr < facit.punkter; nr += 1) {
    const summa = vikter.getElement(nr, andel).reduce((a, b) => a + b);
    assert.ok(Math.abs(summa - 1) < 1e-4 && andel.every((en) => en >= 0) && index.getElement(nr, plats).every((led) => led < leder.size), `Punkt ${nr} har fel vikter.`);
  }

  const former = (mesh.getExtras() as { targetNames: string[] }).targetNames;
  assert.equal(former.length, kropp.ansiktsformer);
  assert.ok(yta.listTargets().length === former.length && ['eyeBlinkLeft', 'eyeBlinkRight', 'mouthSmileLeft', 'browInnerUp'].every((form) => former.includes(form)), former.join(', '));
  // Blicken sitter mellan ögonen på dockans ansikte: mitt i sidled, strax under hjässan och långt fram.
  const [ox, oy, oz] = kropp.oga;
  assert.ok(Math.abs(ox) < 0.01 && Math.abs(oy - 1.626) < 0.02 && oz > 0.04 && oz < 0.1, `Ögonen hittades på fel plats: ${kropp.oga.join(', ')}`);

  const { steg } = await las<{ steg: Kroppsmatt['steg'] }>(join(mapp, 'kropp/grundperson.json'));
  const topp = await readFile('/sys/fs/cgroup/memory.peak', 'utf8').catch(() => null);
  return {
    trianglar: facit.trianglar, leder: leder.size, ansiktsformer: former.length,
    langst: ifran.toSorted((a, b) => b.ifran - a.ifran)[0]!, minne: topp === null ? null : Number(topp), ms, steg,
  };
}

if (import.meta.main) {
  try {
    const [mapp] = process.argv.slice(2);
    if (!mapp) throw new Error('Skriv: node tjanster/dealerworker/python/prov/kroppsprov.ts <mapp>');
    console.log(JSON.stringify(await main(mapp)));
  } catch (fel) {
    console.error(fel instanceof Error ? fel.message : fel);
    // Det sista som steget skrev. Dockan är påhittad, så det får stå i loggen.
    if (fel instanceof Error && 'logg' in fel) console.error(fel.logg);
    process.exitCode = 1;
  }
}
