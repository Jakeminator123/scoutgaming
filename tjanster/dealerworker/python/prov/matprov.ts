// Mäter bilder och filmer av den påhittade dockan, genom samma dörr som dealerworkern, och låter munnen mäta de valda minerna:
//   node tjanster/dealerworker/python/prov/matprov.ts <mapp>
//
// Körs i avbilden av kedjan.ts, efter dockprov.ts. Mappen har bilderna från pahittade_bilder.py i underlag/, och bygget av dockan.
// Svaret är en rad JSON, Matprov.
import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { byggMunnen, lasKroppen, matPersonen, type Minbild } from '../kor.ts';
import { minnet, type Stegmatt, vaktaMinnet } from './dockprov.ts';

export type Matprov = {
  bilder: number;
  medAnsikte: number;
  vinklar: readonly string[];
  miner: readonly string[];
  /** Dockans former som fick sin storlek ur minbilderna. */
  matta: readonly string[];
  tid: Pick<Stegmatt, 'ms' | 'minne'>;
  /** Containerns högsta minne i byte när bilderna var mätta. */
  minne: number | null;
};

async function main(mapp: string): Promise<Matprov> {
  const [underlag, ut, jobbet] = ['underlag', 'matt', 'jobbet'].map((namn) => join(mapp, namn)) as [string, string, string];
  const vakt = vaktaMinnet();
  const start = performance.now();
  const matning = await matPersonen({ underlag, ut, mapp: jobbet }).finally(vakt.sluta);
  const [tid, topp] = [{ ms: Math.round(performance.now() - start), minne: vakt.toppen() }, minnet('memory.peak')];

  // Varje vinkel har sin bästa bild, ur rätt fil. Den oskarpa kopian är bara reserv.
  const bast = new Map(matning.vinklar.map(({ vinkel, bilder }) => [vinkel, bilder[0]?.kalla]));
  assert.deepEqual(Object.fromEntries(bast), { 'rakt-fram': 'rakt-fram.png', 'hoger-25': 'telefon.mov', 'hoger-45': 'telefon.mov', 'vanster-25': 'film.mp4', 'vanster-45': 'film.mp4' });
  assert.deepEqual(matning.vinklar[0]!.bilder.map(({ kalla }) => kalla), ['rakt-fram.png', 'oskarp.png']);
  for (const { vinkel, grader, bilder } of matning.vinklar) {
    const [bild] = bilder;
    assert.ok(Math.abs(bild!.yaw - grader) <= 10, `${vinkel}: mätningen läste ${bild!.yaw} grader.`);
    // Filmen visar den första vinkeln i två bilder, och sedan den andra.
    if (grader !== 0) assert.deepEqual([bild!.bild > 2, bild!.tid! >= 0.19], Math.abs(grader) === 45 ? [true, true] : [false, false], vinkel);
  }
  // Inget ansikte och två ansikten sägs rakt ut, var för sig, och en trasig fil fäller bara sig själv.
  const ansikten = (namn: string): unknown => matning.kallor.filter(({ fil }) => fil === namn).map(({ bilder, medAnsikte, flerAnsikten }) => [bilder, medAnsikte, flerAnsikten]);
  assert.deepEqual(['rakt-fram.png', 'tom-vagg.png', 'tva-ansikten.png'].map(ansikten), [[[1, 1, 0]], [[1, 0, 0]], [[1, 0, 1]]]);
  assert.deepEqual(matning.olasta, ['fel-exif.jpg', 'trasig.jpg'].map((fil) => ({ fil, skal: 'Filen gick inte att läsa.' })));
  assert.deepEqual(Object.fromEntries(matning.miner.map(({ min, kalla }) => [min, kalla])), { 'blick-upp': 'blick-upp.png', 'mimik-oppen-mun': 'oppen-mun.png', 'mimik-leende': 'leende.jpg' });
  // Bara det som svaret nämner ligger kvar.
  const valda = [...matning.vinklar.flatMap(({ bilder }) => bilder), ...matning.miner].map(({ fil }) => fil);
  assert.deepEqual((await readdir(ut)).map((namn) => join(ut, namn)).sort(), [matning.fil, ...valda].sort());

  // Utan ett ansikte finns inget att välja, och det är inget fel.
  const utanAnsikte = join(mapp, 'utan-ansikte');
  await mkdir(utanAnsikte);
  await rename(join(underlag, 'tom-vagg.png'), join(utanAnsikte, 'tom-vagg.png'));
  const tom = await matPersonen({ underlag: utanAnsikte, ut: join(mapp, 'tomt'), mapp: jobbet });
  assert.deepEqual([tom.vinklar.map(({ bilder }) => bilder.length), tom.miner], [[0, 0, 0, 0, 0], []]);

  // Munnen mäter personens egna miner. En bild där inget ansikte hittas ger den förvalda storleken.
  const minbilder: Minbild[] = [{ ...matning.vinklar[0]!.bilder[0]!, min: 'rakt-fram' }, ...matning.miner.filter(({ min }) => min !== 'mimik-leende')];
  const tomma = { fil: join(utanAnsikte, 'tom-vagg.png'), sha256: tom.kallor[0]!.sha256 };
  const munnen = join(mapp, 'mun-med-miner');
  await byggMunnen({
    fran: await lasKroppen(join(mapp, 'bygget/kropp')), ut: munnen, mapp: jobbet, forval: { pahittade: join(mapp, 'pahittade-forval.json') },
    minbilder: [...minbilder, { min: 'mimik-leende', ...tomma }],
  });
  const { matt } = JSON.parse(await readFile(join(munnen, 'mun.mun-blick.json'), 'utf8')) as { matt: { per_form: Record<string, { kalla: string }> } };
  const kallan = (form: string): string => matt.per_form[form]?.kalla ?? assert.fail(`Kvittot saknar ${form}.`);
  for (const form of ['jawOpen', 'eyeLookUpLeft och Right']) assert.match(kallan(form), /^mätt: /, form);
  assert.match(kallan('personSmileLeft och Right'), /^förval: .*hittar inget ansikte/);
  assert.match(kallan('personTeethLeft och Right'), /^förval: bilden finns inte/);

  return {
    bilder: matning.kallor.reduce((summa, { bilder }) => summa + bilder, 0),
    medAnsikte: matning.kallor.reduce((summa, { medAnsikte }) => summa + medAnsikte, 0),
    vinklar: [...bast.keys()],
    miner: matning.miner.map(({ min }) => min),
    matta: Object.keys(matt.per_form).filter((form) => kallan(form).startsWith('mätt')),
    tid,
    minne: topp === null ? null : Number(topp),
  };
}

if (import.meta.main) {
  try {
    const [mapp] = process.argv.slice(2);
    if (!mapp) throw new Error('Skriv: node tjanster/dealerworker/python/prov/matprov.ts <mapp>');
    console.log(JSON.stringify(await main(mapp)));
  } catch (fel) {
    console.error(fel instanceof Error ? fel.message : fel);
    // Det sista som steget skrev. Dockan är påhittad, så det får stå i loggen.
    if (fel instanceof Error && 'logg' in fel) console.error(fel.logg);
    process.exitCode = 1;
  }
}
