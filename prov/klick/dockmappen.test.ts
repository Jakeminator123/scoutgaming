import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { kortplats } from '@scout/innehall-bord/platser';
import { type Bakhuvud, type Bakning, bakningUr, lasBakning, packaBakning, stallningVid } from '@scout/innehall-rigg/bakfil';
import { type Dockmapp, oppnaDockmapp, provmapp } from './dockmappen.ts';
import { provfiler } from './provbakning.ts';
import { rorelsenamn } from './rorelsenamn.ts';

/** Står i filnamn, nycklar och okända handlingar, och får aldrig synas. */
const HEMLIGT = 'hemlig';

type Slag = Partial<Pick<Bakhuvud, 'handling' | 'plats' | 'hand' | 'kort' | 'landning'>> & { fran?: string; till?: string };

/** En liten bakad fil. Ett ankare skrivs som namnet och versionen: `A2M 1`. */
function bakad({ fran = 'A2.3 1', till = 'A2.3 1', ...ovrigt }: Slag): Promise<Uint8Array> {
  const ankare = (text: string): Bakhuvud['fran'] => ({ namn: text.split(' ')[0]!, version: text.split(' ')[1]! });
  const huvud = {
    handling: 'ge-kort', plats: null, hand: null, kort: null, landning: null, ...ovrigt, nyckel: `${HEMLIGT}-nyckel`, riktning: null, handbyte: null,
    fran: ankare(fran), till: ankare(till), bilderPerSekund: 30, docka: 'prov', lage: 'docka', kodversion: 'prov', tider: [0, 1],
  } as const;
  const stallning = { leder: { hand: { vridning: [0, 0, 0, 1] } }, kort: null, former: {} };
  return packaBakning(bakningUr(huvud, [stallning, stallning]));
}

const DRA: Slag = { handling: 'dra-kort', till: 'A2M 1' };
const ge = (plats: Slag['plats'], kort: number, till: string): Slag => ({ plats: plats ?? null, hand: plats ? 1 : null, kort, landning: 1, fran: 'A2M 1', till });
const hem = (plats: Slag['plats'], fran: string): Slag => ({ handling: 'hand-hem', plats: plats ?? null, hand: 1, kort: 1, fran });

/** En egen mapp med en 3D-fil och de bakade filerna, i en mapp till som provet också får lägga saker i. */
async function mappMed(t: TestContext, slag: readonly Slag[]): Promise<{ rot: string; mapp: string; lagg(namn: string, fil: Uint8Array | string): void }> {
  const rot = mkdtempSync(join(tmpdir(), `${HEMLIGT}-docka-`));
  t.after(() => rmSync(rot, { recursive: true }));
  const mapp = join(rot, 'mapp');
  mkdirSync(mapp);
  const lagg = (namn: string, fil: Uint8Array | string): void => writeFileSync(join(mapp, `${HEMLIGT}-${namn}`), fil);
  lagg('docka.glb', 'dockan');
  for (const [i, ett] of slag.entries()) lagg(`${i}.bakad`, await bakad(ett));
  return { rot, mapp, lagg };
}

const namnen = ({ rader }: Dockmapp): string[] => rader.map(({ namn }) => namn);

/** Nekas med meningen, och inget i felet säger var filen ligger. */
const nekas = (lofte: Promise<unknown>, mening: RegExp): Promise<void> =>
  assert.rejects(lofte, (fel: Error) => {
    assert.match(fel.message, mening);
    assert.ok(!fel.message.includes(HEMLIGT) && !/[\\/]/.test(fel.message), 'felet bär en sökväg');
    assert.equal(fel.cause, undefined, 'felet bär orsaken, som har sökvägen');
    return true;
  });

test('listan står i klartext: hela kort i tre delar, i ett svep, dealerns kort med draget, och hemvägarna', async (t) => {
  const { mapp } = await mappMed(t, [
    hem(4, 'A3 4'), ge(null, 3, 'A1 1'), ge(4, 1, 'A3 4'), { ...ge(2, 2, 'A2.3 1'), hand: 2, fran: 'A2.3 1' }, DRA, hem(1, 'A3 1'), ge(1, 1, 'A3 1'),
    { ...ge(null, 2, 'A2.3 1'), fran: 'A2.3 1' },
  ]);
  const { rader, vilor, trasiga, prov } = await oppnaDockmapp(mapp);
  // Numren följer filnamnens ordning och räknas från 1.
  assert.deepEqual(
    rader.map(({ namn, led }) => [namn, ...led.map(({ nr, lagger }) => (lagger ? `${nr} ${lagger}` : nr))]),
    [
      ['Kort 1 till plats 1, i tre delar', 5, '7 P1H1C1', 6],
      ['Kort 1 till plats 4, i tre delar', 5, '3 P4H1C1', 1],
      ['Kort 2 till plats 2, hand 2, i ett svep', '4 P2H2C2'],
      ['Dealerns kort 2, i ett svep', '8 DC2'],
      ['Dealerns kort 3, med draget', 5, '2 DC3'],
      ['Handen hem från plats 1', 6],
      ['Handen hem från plats 4', 1],
    ],
  );
  assert.deepEqual([vilor, trasiga, prov], [[2], 0, false]);
});

test('en kedja finns bara när ankarna möts, både i namn och i version', async (t) => {
  const kedjan = async (...slag: readonly Slag[]): Promise<boolean> => {
    const { mapp } = await mappMed(t, slag);
    return namnen(await oppnaDockmapp(mapp)).includes('Kort 1 till plats 4, i tre delar');
  };
  assert.ok(await kedjan(DRA, ge(4, 1, 'A3 4'), hem(4, 'A3 4')));
  assert.ok(!(await kedjan(DRA, ge(4, 1, 'A3 4'), hem(4, 'A3 5'))), 'handen hem har en annan version');
  assert.ok(!(await kedjan(DRA, ge(4, 1, 'A3 4'), hem(4, 'A4 4'))), 'handen hem har ett annat ankare');
  assert.ok(!(await kedjan({ ...DRA, till: 'A2M 2' }, ge(4, 1, 'A3 4'), hem(4, 'A3 4'))), 'draget har en annan version');
  assert.ok(!(await kedjan(DRA, ge(4, 1, 'A3 4'))), 'handen hem saknas');
});

test('en del med kortet i handen står för sig bara när den saknas i de längre raderna', async (t) => {
  const listan = async (...slag: readonly Slag[]): Promise<string[]> => namnen(await oppnaDockmapp((await mappMed(t, slag)).mapp));
  assert.deepEqual(await listan(DRA, ge(4, 1, 'A3 4')), ['Kort 1 till plats 4, med draget']);
  assert.deepEqual(await listan(DRA, { ...ge(4, 1, 'A3 4'), fran: 'A2M 2' }), ['Dra kort', 'Ge kort 1 till plats 4']);
});

test('en trasig fil räknas, och de andra visas ändå', async (t) => {
  const { mapp, lagg } = await mappMed(t, [DRA]);
  const hel = await bakad(hem(4, 'A3 4'));
  lagg('a.bakad', 'skräp');
  lagg('b.bakad', '');
  lagg('c.bakad', hel.subarray(0, hel.length - 20));
  // Filen går att läsa, men bordet har ingen plats för kortet.
  lagg('d.bakad', await bakad(ge(8 as never, 1, 'A3 4')));
  mkdirSync(join(mapp, `${HEMLIGT}-e.bakad`));
  // Andra filer är inga rörelser.
  lagg('f.txt', 'text');
  const lista = await oppnaDockmapp(mapp);
  assert.deepEqual([namnen(lista), lista.trasiga, lista.vilor], [['Dra kort'], 5, []]);
});

test('bara löpnummer i listan svarar, med just den filens byte', async (t) => {
  const { mapp, lagg } = await mappMed(t, [DRA]);
  const hel = await bakad(hem(4, 'A3 4'));
  lagg('1.bakad', 'skräp');
  lagg('2.bakad', hel);
  const { docka, bakad: hamta } = await oppnaDockmapp(mapp);
  assert.equal(String(Buffer.from(await docka())), 'dockan');
  assert.deepEqual(Buffer.from((await hamta(1))!), Buffer.from(await bakad(DRA)));
  // Den trasiga filen har inget nummer, så nästa får det.
  assert.deepEqual(Buffer.from((await hamta(2))!), Buffer.from(hel));
  for (const nr of [0, 3, -1, 1.5, NaN, Infinity]) assert.equal(await hamta(nr), null, String(nr));
});

test('en länk ut ur mappen nekas, också till en mapp som börjar med samma namn', async (t) => {
  const { rot, mapp } = await mappMed(t, [DRA]);
  mkdirSync(join(rot, 'mapp-2'));
  const ute = join(rot, 'mapp-2', 'ute');
  writeFileSync(ute, await bakad(hem(4, 'A3 4')));
  // På Windows kräver en länk till en fil utvecklarläge.
  symlinkSync(ute, join(mapp, `${HEMLIGT}-lank.bakad`), 'file');
  const lista = await oppnaDockmapp(mapp);
  assert.deepEqual([namnen(lista), lista.trasiga], [['Dra kort'], 1]);

  rmSync(join(mapp, `${HEMLIGT}-docka.glb`));
  symlinkSync(ute, join(mapp, `${HEMLIGT}-docka.glb`), 'file');
  await nekas(oppnaDockmapp(mapp), /^3D-filen i --docka går inte att läsa/);
});

test('mappen ska ha precis en 3D-fil, och finnas', async (t) => {
  const { rot, mapp, lagg } = await mappMed(t, [DRA]);
  lagg('andra.GLB', 'en till');
  await nekas(oppnaDockmapp(mapp), /precis en 3D-fil, och den har 2\.$/);
  await nekas(oppnaDockmapp(rot), /precis en 3D-fil, och den har ingen\.$/);
  await nekas(oppnaDockmapp(join(rot, 'finns-inte')), /^Mappen i --docka finns inte/);
  await nekas(oppnaDockmapp(join(mapp, `${HEMLIGT}-0.bakad`)), /^Mappen i --docka finns inte/);
});

test('varken filnamnet, nyckeln eller en okänd handling syns i listan', async (t) => {
  const { mapp } = await mappMed(t, [DRA, { handling: `${HEMLIGT} handling` }]);
  const lista = await oppnaDockmapp(mapp);
  assert.deepEqual(namnen(lista), ['Dra kort', 'En annan rörelse']);
  assert.ok(!JSON.stringify(lista).includes(HEMLIGT));
});

test('två rader har aldrig samma namn', async (t) => {
  const { mapp } = await mappMed(t, [DRA, ge(4, 1, 'A3 4'), ge(4, 1, 'A3 5'), hem(4, 'A3 4'), hem(4, 'A3 5')]);
  const alla = namnen(await oppnaDockmapp(mapp));
  assert.equal(new Set(alla).size, alla.length, alla.join('\n'));
  assert.ok(alla.includes('Kort 1 till plats 4, i tre delar, nummer 2') && alla.includes('Handen hem från plats 4, nummer 2'), alla.join('\n'));
});

test('utan mapp har provdockan en hel kedja och två som slutar i vilan, och kortet landar på sin plats', async () => {
  const lista = await provmapp();
  assert.deepEqual([lista.prov, lista.trasiga], [true, 0]);
  assert.equal(Buffer.from(await lista.docka()).toString('latin1', 0, 4), 'glTF');
  const las = async (nr: number) => lasBakning((await lista.bakad(nr))!);
  const vilor = await Promise.all(lista.vilor.map(las));
  assert.deepEqual(vilor.map(({ huvud }) => [huvud.handling, huvud.till.namn]), [['vila', 'A1'], ['hand-hem', 'A1']]);

  const [{ namn, led }] = lista.rader as [Dockmapp['rader'][number]];
  assert.equal(namn, 'Kort 1 till plats 4, i tre delar');
  const [dra, giv, hemat] = await Promise.all(led.map(({ nr }) => las(nr)));
  // Ställningen i skarven är densamma i båda filerna, så att inget hoppar.
  for (const [fore, efter] of [[dra!, giv!], [giv!, hemat!], [hemat!, vilor[0]!]] as const) {
    const [slut, start] = [stallningVid(fore, fore.huvud.tider.at(-1)!), stallningVid(efter, 0)];
    for (const [ledet, { vridning }] of Object.entries(slut.leder)) {
      vridning!.forEach((x, i) => assert.ok(Math.abs(x - start.leder[ledet]!.vridning![i]!) < 1e-3, `${ledet} hoppar`));
    }
  }

  const { mitt, vridning } = kortplats(led[1]!.lagger!);
  const vinkel = (vridning * Math.PI) / 180;
  const { landning, tider } = giv!.huvud;
  for (const ruta of tider.filter((tid) => tid >= landning!)) {
    const { c, l, n } = stallningVid(giv!, ruta).kort!;
    const ratt = [...mitt, Math.sin(vinkel), 0, Math.cos(vinkel), 0, 1, 0];
    [...c, ...l, ...n].forEach((x, i) => assert.ok(Math.abs(x - ratt[i]!) < 1e-6, `ruta ${ruta}, tal ${i}: ${x}`));
  }
  assert.ok(stallningVid(giv!, landning! - 1).kort!.c[1]! > 0.001, 'kortet ligger redan före landningen');
});

type Vag = { readonly fran: string; readonly till: string };
type Ruta = { readonly id: string; readonly handling: string; readonly mal: Partial<Pick<Bakhuvud, 'plats' | 'hand' | 'kort' | 'riktning'>>; readonly vagar: readonly Vag[] };
const studions = async <T>(fil: string): Promise<T> => (await import(pathToFileURL(fil).href)) as T;
const { filnamn } = await studions<{ filnamn(vald: { ruta: Ruta; vag: Vag }): string }>(join(import.meta.dirname, '../../ytor/studio/app/(studion)/3-rorelser/leden.ts'));
const { kartunderlag } = await studions<{ kartunderlag(): { rutor: readonly Ruta[] } }>(join(import.meta.dirname, '../../ytor/studio/app/(studion)/3-rorelser/underlag.ts'));

test('en rörelse heter som studions karta frågar efter den, och mappen hittar varje läst fil på namnet', async (t) => {
  const { rutor } = kartunderlag();
  const vagarna = rutor.flatMap((ruta) => ruta.vagar.map((vag) => ({ ruta, vag })));
  const ankare = (namn: string): Bakhuvud['fran'] => ({ namn, version: '1' });
  // Också hålen, med en påhittad väg: bara de har en riktning än.
  for (const { ruta, vag } of [...vagarna, ...rutor.map((ruta) => ({ ruta, vag: { fran: 'A1', till: 'A3' } }))]) {
    assert.equal(rorelsenamn({ handling: ruta.handling, ...ruta.mal, fran: ankare(vag.fran), till: ankare(vag.till) }), filnamn({ ruta, vag }));
  }
  // Allt som provdockan kan finns på kartan.
  const pakartan = new Set(vagarna.map(filnamn));
  assert.deepEqual([...provfiler().keys()].filter((namn) => !pakartan.has(namn)), []);

  // A1.2 känner varken listan eller klippen. Två filer med samma namn: den första gäller, som för klippen.
  const { mapp, lagg } = await mappMed(t, [
    { ...ge(4, 1, 'A2.3 1'), fran: 'A2.3 1' }, { ...ge(4, 1, 'A2.3 2'), fran: 'A2.3 2' }, { ...ge(null, 2, 'A2.3 1'), fran: 'A2.3 1' }, { handling: 'till-skon', fran: 'A1.2 1' },
  ]);
  lagg('4.bakad', 'skräp');
  const { nummer, klipp } = await oppnaDockmapp(mapp);
  assert.deepEqual(Object.fromEntries(nummer), { 'ge-kort.p4.h1.k1.A2.3-A2.3': 1, 'ge-kort.k2.A2.3-A2.3': 3, 'till-skon.A1.2-A2.3': 4 });
  assert.deepEqual(klipp.map(({ nr }) => nr), [1, 2, 3]);
});

test('provdockans givar börjar och slutar vid skon, och varje kort landar på sin egen plats', async () => {
  const filer = provfiler();
  const las = async (namn: string) => lasBakning(await filer.get(namn)!());
  const [till, fran, vila] = await Promise.all(['till-skon.A1-A2.3', 'fran-skon.A2.3-A1', 'vila.A1-A1'].map(las));
  const sammaStallning = (a: Bakning, b: Bakning, skarv: string): void => {
    const [slut, start] = [stallningVid(a, a.huvud.tider.at(-1)!), stallningVid(b, 0)];
    for (const [ledet, { vridning }] of Object.entries(slut.leder)) {
      vridning!.forEach((x, i) => assert.ok(Math.abs(x - start.leder[ledet]!.vridning![i]!) < 1e-3, `${skarv}: ${ledet} hoppar`));
    }
  };
  sammaStallning(vila!, till!, 'vilan till vägen till skon');
  sammaStallning(fran!, vila!, 'vägen från skon till vilan');
  for (const [namn, id] of [['p1.h1.k7', 'P1H1C7'], ['p4.h1.k1', 'P4H1C1'], ['p7.h1.k2', 'P7H1C2'], ['k5', 'DC5']] as const) {
    const giv = await las(`ge-kort.${namn}.A2.3-A2.3`);
    sammaStallning(till!, giv, `till skon och ${id}`);
    sammaStallning(giv, giv, `${id} och nästa kort`);
    sammaStallning(giv, fran!, `${id} och från skon`);
    const { landning } = giv.huvud;
    const { c } = stallningVid(giv, landning!).kort!;
    kortplats(id).mitt.forEach((x, i) => assert.ok(Math.abs(x - c[i]!) < 1e-6, `${id}, tal ${i}: ${c[i]}`));
    assert.ok(stallningVid(giv, landning! - 1).kort!.c[1]! > 0.001, `${id} ligger redan före landningen`);
  }
});
