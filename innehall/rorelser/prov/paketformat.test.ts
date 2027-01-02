import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { gzipSync } from 'node:zlib';
import { MATT } from '@scout/innehall-bord/matt';
import { ankarversion, foljerTeckenregeln, rutavtryck, rutaUr, type Rad, type Sedda } from '../paket/format.ts';
import type { Sparkalla } from '../paket/kalla.ts';
import { lasKlippfil, skrivKlippfil } from '../paket/klippfil.ts';
import { filavtryck, lasPaket, lasStyrkod, Paketfel, SPARGRANSER, STYRKODSGRANSER, varjeRad } from '../paket/las.ts';
import { FILMER, minipaket, type Andring } from './minipaket.ts';
import { helGiv, kallkort } from './provspar.ts';

const RUTA = { ...helGiv(kallkort('P2H1C1')).spar.frames[30]!, a: { oga: 0.5, mun: 0.25 } };
/** Samma post med nycklarna i omvänd ordning, på alla nivåer. */
const omvand = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(omvand)
  : typeof v === 'object' && v !== null ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, omvand(x)]))
  : v;
const medBlick = (x: number) => ({ ...RUTA, g: [x, 0.2, -1] });

test('ankarversionen är 16 tecken och ändras inte av okända fält eller av nycklarnas ordning', () => {
  const version = ankarversion(RUTA);
  assert.match(version, /^[0-9a-f]{16}$/);
  const medMer = { ...RUTA, samla: { L: 1 }, R: { ...RUTA.R, k: 1 }, card: { ...RUTA.card!, nyckel: 'x' } };
  assert.equal(ankarversion(medMer), version);
  assert.equal(ankarversion(omvand(RUTA) as typeof RUTA), version);
});

test('ankarversionen ändras av 1 mm men inte av 0,01 mm, och -0 är 0', () => {
  assert.equal(ankarversion(medBlick(0.10001)), ankarversion(medBlick(0.1)));
  assert.notEqual(ankarversion(medBlick(0.101)), ankarversion(medBlick(0.1)));
  assert.equal(ankarversion(medBlick(-0.00001)), ankarversion(medBlick(0)));
  const kortet = { ...RUTA.card!, tumfas: 0.5 };
  assert.notEqual(ankarversion({ ...RUTA, card: kortet }), ankarversion(RUTA));
});

test('rutaUr väljer bara formatets fält, räknar resten och ändrar inte källan', () => {
  const kalla = { ...structuredClone(RUTA), samla: 1, 'ett fritt ord': 2, L: { ...RUTA.L, k: 1 } };
  const fore = structuredClone(kalla);
  const sedda: Sedda = { med: new Set(), utan: new Set() };
  assert.deepEqual(rutaUr(kalla, sedda), RUTA);
  assert.deepEqual(kalla, fore);
  assert.deepEqual([...sedda.utan].sort(), ['L.k', 'annat', 'samla']);
  assert.ok(sedda.med.has('card.c') && sedda.med.has('R.p') && !sedda.med.has('bord'));
  assert.throws(() => rutaUr({ ...RUTA, h: ['Provnamn', 0, 0] }), (fel: Error) => /Fältet h /.test(fel.message) && !fel.message.includes('Provnamn'));
  assert.throws(() => rutaUr({ ...RUTA, R: { ...RUTA.R, p: RUTA.R.p.slice(1) } }), /Fältet R\.p /);
});

/** Armens stöd mot kanten och kortets tre grepp, som de står sist i en skriven ruta. */
const STOD = ',"kantstod":0';
const GREPP = ',"oppningsgrepp":0.5,"tumgrepp":0.25,"langgrepp":0.75';
const MED_GREPP = { ...RUTA, R: { ...RUTA.R, kantstod: 0 }, card: { ...RUTA.card!, langgrepp: 0.75, tumgrepp: 0.25, oppningsgrepp: 0.5 } };

test('de fyra valfria fälten läses när de finns, räknas som formatets och ändrar ställningens version', () => {
  const sedda: Sedda = { med: new Set(), utan: new Set() };
  assert.deepEqual(rutaUr({ ...MED_GREPP, R: { ...MED_GREPP.R, k: 1 } }, sedda), MED_GREPP);
  for (const falt of ['R.kantstod', 'card.oppningsgrepp', 'card.tumgrepp', 'card.langgrepp']) assert.ok(sedda.med.has(falt), falt);
  assert.ok(!sedda.med.has('L.kantstod'));
  assert.deepEqual([...sedda.utan], ['R.k']);
  // Utan fälten är rutan densamma som förut: inget av dem läggs till.
  assert.deepEqual(rutaUr(RUTA), RUTA);
  assert.notEqual(ankarversion(MED_GREPP), ankarversion(RUTA));
  assert.notEqual(ankarversion({ ...RUTA, R: { ...RUTA.R, kantstod: 0 } }), ankarversion(RUTA));
  assert.throws(() => rutaUr({ ...RUTA, L: { ...RUTA.L, kantstod: 'Provnamn' } }), (fel: Error) => /Fältet L\.kantstod /.test(fel.message) && !fel.message.includes('Provnamn'));
  for (const falt of ['oppningsgrepp', 'tumgrepp', 'langgrepp']) {
    assert.throws(() => rutaUr({ ...RUTA, card: { ...RUTA.card!, [falt]: null } }), new RegExp(`Fältet card\\.${falt} `));
  }
});

test('spårfilen bär de fyra fälten sist i armen och kortet, och en ruta utan dem skrivs som förut', () => {
  const film = 'c'.repeat(64);
  const rad = { avtryck: film, kategori: 'klipp', fran: 'A1', till: 'A2.3', rutor: 2 } as Rad;
  const kalla = (forsta: typeof RUTA): Sparkalla => ({
    hoft: [0, 0.9, 0],
    skon: null,
    klipp: () => [{ bild: 1, ruta: forsta, synlig: true }, { bild: 2, ruta: RUTA, synlig: false }],
  });
  const [med, utan] = [kalla(MED_GREPP), kalla(RUTA)].map((k) => new TextDecoder().decode(skrivKlippfil(film, k)));
  assert.deepEqual(lasKlippfil(Buffer.from(med!), rad).rutor, kalla(MED_GREPP).klipp(film));
  assert.deepEqual(lasKlippfil(Buffer.from(utan!), rad).rutor, kalla(RUTA).klipp(film));
  // Fälten står sist, i tabellens ordning. Tas de bort ur texten är filen byte för byte den som skrivs utan dem.
  const [forsta, andra] = med!.split('\n').slice(1, 3);
  assert.ok(forsta!.includes(`]]${STOD}},"L":`) && forsta!.includes(`${GREPP}}},"synlig":true`), 'fälten står inte sist');
  assert.ok(!andra!.includes('kantstod') && !andra!.includes('grepp'));
  assert.equal(med!.replace(STOD, '').replace(GREPP, ''), utan);
  assert.ok(!utan!.includes('kantstod') && !utan!.includes('grepp'));
});

test('den mjuka öppningen läses, räknas som formatets och står sist i spårfilen, men provfack lämnas', () => {
  const sedda: Sedda = { med: new Set(), utan: new Set() };
  for (const mjukOppning of [true, false]) assert.deepEqual(rutaUr({ ...RUTA, provfack: 1, mjukOppning }, sedda), { ...RUTA, mjukOppning });
  assert.ok(sedda.med.has('mjukOppning'));
  assert.deepEqual([...sedda.utan], ['provfack']);
  assert.ok(!Object.hasOwn(rutaUr(RUTA), 'mjukOppning'));
  assert.notEqual(ankarversion({ ...RUTA, mjukOppning: false }), ankarversion(RUTA));
  for (const fel of ['Provnamn', 1, null]) {
    assert.throws(() => rutaUr({ ...RUTA, mjukOppning: fel }), (v: Error) => /Fältet mjukOppning /.test(v.message) && !v.message.includes('Provnamn'));
  }

  const film = 'e'.repeat(64);
  const rad = { avtryck: film, kategori: 'klipp', fran: 'A1', till: 'A2.3', rutor: 2 } as Rad;
  const kalla = (mer: { mjukOppning?: boolean }): Sparkalla => ({
    hoft: [0, 0.9, 0], skon: null, klipp: () => [{ bild: 1, ruta: { ...mer, ...RUTA }, synlig: true }, { bild: 2, ruta: RUTA, synlig: false }],
  });
  const text = (k: Sparkalla): string => new TextDecoder().decode(skrivKlippfil(film, k));
  const med = text(kalla({ mjukOppning: true }));
  assert.ok(med.split('\n')[1]!.includes(',"mjukOppning":true},"synlig":true'), 'fältet står inte sist');
  // Tas det bort ur texten är filen byte för byte den som skrivs utan det, så numret på formatet höjs inte.
  assert.equal(med.replace(',"mjukOppning":true', ''), text(kalla({})));
  assert.deepEqual(lasKlippfil(Buffer.from(med), rad).rutor.map(({ ruta }) => ruta.mjukOppning), [true, undefined]);
});

test('lika bilder ger lika rutavtryck, och ordningen räknas', () => {
  assert.match(rutavtryck([1, 2, 3]), /^[0-9a-f]{12}$/);
  assert.equal(rutavtryck([1, 2, 3]), rutavtryck([1, 2, 3]));
  for (const andra of [[1, 3, 2], [1, 2], [12, 3], [1, 23]]) assert.notEqual(rutavtryck(andra), rutavtryck([1, 2, 3]));
});

test('teckenregeln släpper igenom namn som A3P2C1 men inte fri text', () => {
  for (const bra of ['A1.2', 'L1', 'ge-kort', 'x'.repeat(40)]) assert.ok(foljerTeckenregeln(bra), bra);
  for (const fel of ['', 'två ord', 'å', 'a/b', 'a\n', 'x'.repeat(41), 7, undefined]) assert.ok(!foljerTeckenregeln(fel), String(fel));
});

test('avtrycket av en fil är detsamma som av dess innehåll, också när filen läses i flera bitar', async (t) => {
  const mapp = mkdtempSync(join(tmpdir(), 'avtryck-'));
  t.after(() => rmSync(mapp, { recursive: true, force: true }));
  const innehall = Buffer.alloc(300_000, 'prov');
  writeFileSync(join(mapp, 'fil'), innehall);
  assert.equal(await filavtryck(join(mapp, 'fil')), createHash('sha256').update(innehall).digest('hex'));
  await assert.rejects(filavtryck(join(mapp, 'Provnamn')), (fel) => fel instanceof Paketfel && !fel.message.includes('Provnamn'));
});

test('läsaren ger minipaketets filmer, ställningar, spår och uppgifter', async (t) => {
  let poster = 0;
  const mapp = minipaket(t, { kalla: (k) => void (poster = k.poster.length) });
  const paket = await lasPaket(mapp);
  assert.equal(paket.avtryck, createHash('sha256').update(readFileSync(join(mapp, 'manifest.json'))).digest('hex'));
  assert.deepEqual(paket.filmer.map(({ fil }) => fil), Object.values(FILMER));
  assert.deepEqual(paket.langder, { filmer: paket.filmer.length, bilder: paket.poser.size });
  assert.equal(paket.antal['filmer'], paket.filmer.length);
  assert.deepEqual(paket.poster, { uppgivet: poster, raknat: poster });

  const film = (fil: string) => paket.filmer.find((f) => f.fil === fil)!;
  const hem = film(FILMER.hem);
  assert.equal(hem.mapp, 'L1');
  assert.equal(hem.ur, film(FILMER.tillSkon).sha256);
  assert.deepEqual(hem.bilder, film(FILMER.tillSkon).bilder.slice(hem.start));
  assert.equal(film(FILMER.okand).mapp, 'Slask');
  assert.ok(!('id' in film(FILMER.serie)) && !('ur' in film(FILMER.serie)));
  for (const { bilder, fran, till, rutor, sha256, sokvag } of paket.filmer) {
    assert.equal(bilder[0], paket.poser.get(fran)!.bild);
    assert.equal(bilder.at(-1), paket.poser.get(till)!.bild);
    assert.equal(bilder.length, rutor);
    assert.ok(bilder.every((bild) => paket.spar.has(bild)));
    assert.equal(await filavtryck(sokvag), sha256);
  }

  assert.deepEqual(paket.poser.get('A3P2C1')!.mal, { plats: 2, hand: 1, kort: 1 });
  assert.equal(paket.poser.get('A1')!.mal, undefined);
  assert.equal(new Set([...paket.poser.values()].map(({ bild }) => ankarversion(paket.spar.get(bild)!.ruta))).size, paket.poser.size);
  assert.equal(paket.falt.medMottagare['card.c'], poster);
  assert.equal(paket.falt.utanMottagare['R.k'], poster);
  assert.equal(paket.falt.utanMottagare['lagt'], 1);
  assert.ok(!('k' in paket.spar.get(0)!.ruta.R));
  assert.equal(paket.kamera.brannvidd, MATT.kamera.brannvidd);
  assert.ok(Math.abs(paket.kamera.lutning * (180 / Math.PI) - MATT.kamera.lutning) < 1e-9);
  assert.deepEqual(paket.kamera.ovriga, []);
  assert.equal(paket.underlag['rorelser.json'], await filavtryck(join(mapp, 'underlag', 'rorelser.json')));
  assert.equal(paket.underlag['rorelser.ndjson.gz'], await filavtryck(join(mapp, 'underlag', 'rorelser.ndjson.gz')));
});

/** Ett påhittat ord som ligger i källan och aldrig får synas i ett fel. */
const HEMLIGT = 'Provnamn';
const nekas = async (t: TestContext, andring: Andring, mening: RegExp, efter?: (mapp: string) => void): Promise<void> => {
  const mapp = minipaket(t, andring);
  efter?.(mapp);
  await assert.rejects(lasPaket(mapp), (fel) => {
    assert.ok(fel instanceof Paketfel, `fel slag: ${String(fel)}`);
    assert.match(fel.message, mening);
    assert.ok(!fel.message.includes(HEMLIGT) && !fel.message.includes(mapp) && fel.cause === undefined);
    // Felet bär inte heller filmens sökväg eller id, om någon skriver ut hela felet.
    assert.ok(fel.film === undefined || Object.keys(fel.film).join() === 'sha256,kategori,fran,till');
    return true;
  });
};

test('ett okänt schema nekas', async (t) => {
  for (const schema of [2, '1', undefined]) await nekas(t, { filer: ({ manifest }) => void (manifest.schema = schema) }, /schema är okänt/);
});

test('en sökväg som går ut ur mappen nekas, också genom en länk', async (t) => {
  for (const fil of [`L1/../../${HEMLIGT}.mp4`, `L1/${HEMLIGT}/..`, `L1/a\\..\\${HEMLIGT}`, `L1//${HEMLIGT}`]) {
    await nekas(t, { filer: ({ manifest }) => void (manifest.filmer[0].fil = fil) }, /^Filmen [0-9a-f]{12}: filen saknas, eller så leder/);
  }
  await nekas(t, { filer: ({ manifest }) => void (manifest.filmer[0].fil = `${HEMLIGT}.mp4`) }, /ligger inte i en mapp/);
  await nekas(t, { filer: ({ manifest }) => void (manifest.filmer[0].fil = `C:/${HEMLIGT}.mp4`) }, /ligger inte i en mapp/);
  const utanfor = mkdtempSync(join(tmpdir(), 'utanfor-'));
  t.after(() => rmSync(utanfor, { recursive: true, force: true }));
  writeFileSync(join(utanfor, 'film.mp4'), 'x');
  // En junction kräver inga särskilda rättigheter på Windows, och är en vanlig länk på andra system.
  const lanka = (mapp: string): void => symlinkSync(utanfor, join(mapp, 'L1', 'lank'), 'junction');
  await nekas(t, { filer: ({ manifest }) => void (manifest.filmer[0].fil = 'L1/lank/film.mp4') }, /leder sökvägen ut/, lanka);
});

test('trasiga filer nekas utan text ur dem', async (t) => {
  const skriv = (fil: string, text: string) => (mapp: string) => writeFileSync(join(mapp, fil), text);
  await nekas(t, {}, /^manifest\.json är inte giltig JSON/, skriv('manifest.json', `{"${HEMLIGT}`));
  await nekas(t, {}, /^underlag\/delar\.json är inte giltig JSON/, skriv('underlag/delar.json', HEMLIGT));
  await nekas(t, {}, /^Spåret går inte att packa upp/, skriv('underlag/rorelser.ndjson.gz', HEMLIGT));
  await nekas(t, {}, /^underlag\/profiler\.json saknas/, (mapp) => rmSync(join(mapp, 'underlag', 'profiler.json')));
  await nekas(t, { filer: ({ spar }) => void (spar[3] = `{"${HEMLIGT}`) }, /^Rad 4 i spåret är inte giltig JSON/);
  await nekas(t, { filer: ({ spar }) => void (spar[3].f.g = HEMLIGT) }, /^Rad 4 i spåret: Fältet g /);
  await nekas(t, { filer: ({ spar }) => void spar.push(spar[3]) }, /bilden har redan en post/);
  await assert.rejects(lasPaket(join(tmpdir(), HEMLIGT)), (fel) => fel instanceof Paketfel && !fel.message.includes(HEMLIGT));
});

test('uppgifter som inte går ihop, och ord utanför teckenregeln, nekas', async (t) => {
  await nekas(t, { filer: ({ manifest }) => void (manifest.filmer[1].kategori = `${HEMLIGT} å`) }, /^Film 2 i manifestet: kategorin/);
  await nekas(t, { filer: ({ manifest }) => void (manifest.filmer[1].sha256 = HEMLIGT) }, /^Film 2 i manifestet: avtrycket/);
  await nekas(t, { filer: ({ manifest }) => void (manifest.antal[`${HEMLIGT} å`] = 1) }, /antal/);
  await nekas(t, { filer: ({ manifest }) => void (manifest.antal[`${HEMLIGT} å`] = HEMLIGT) }, /^Ett namn i manifestets antal/);
  for (const varde of [HEMLIGT, null, 1.5, -1]) await nekas(t, { filer: ({ manifest }) => void (manifest.antal.filmer = varde) }, /antal för en av dess listor/);
  await nekas(t, { filer: ({ manifest }) => void (manifest.filmer[1].rutor += 1) }, /antalet rutor/);
  await nekas(t, { filer: ({ manifest }) => void (manifest.filmer[1].sha256 = manifest.filmer[0].sha256) }, /samma avtryck/);
  await nekas(t, { filer: ({ manifest }) => void (manifest.filmer[0].till = HEMLIGT) }, /finns inte i underlaget/);
  await nekas(t, { filer: ({ manifest }) => void (manifest.filmer[3].kalla = HEMLIGT) }, /kapad ur finns inte/);
  await nekas(t, { filer: ({ manifest }) => void (manifest.filmer[4].start += 1) }, /andra bilder än filmen/);
  await nekas(t, { filer: ({ rorelser }) => void (rorelser.poses['A1'] = 99_999) }, /saknar post i spåret/);
  await nekas(t, { filer: ({ rorelser }) => void (rorelser.a3s['A3P2C1'].plats = 8) }, /finns inte på bordet/);
  const kortet = (andra: (kort: Record<string, unknown>) => void): Andring => ({ filer: ({ rorelser }) => andra(rorelser.a3s['A3P2C1']) });
  await nekas(t, kortet((kort) => void delete kort['hand']), /^Ställning \d+: handen saknas/);
  await nekas(t, kortet((kort) => void delete kort['plats']), /^Ställning \d+: platsen saknas/);
  await nekas(t, kortet((kort) => { for (const falt of ['plats', 'hand', 'kort']) delete kort[falt]; }), /^Ställning \d+: kortets nummer saknas/);
});

/** Lägger filer i paketets mapp styrkod. */
const styrkod = (mapp: string, filer: Readonly<Record<string, string | Buffer>>): void => {
  for (const [fil, innehall] of Object.entries(filer)) {
    mkdirSync(join(mapp, 'styrkod', fil, '..'), { recursive: true });
    writeFileSync(join(mapp, 'styrkod', fil), innehall);
  }
};
const avtryckAv = (text: string): string => createHash('sha256').update(text).digest('hex');

test('styrkodens avtryck räknas med radslutet LF, i alla mappar, sorterade och utan namn', async (t) => {
  assert.equal((await lasPaket(minipaket(t))).styrkod, undefined, 'utan mappen finns inget fält');
  const mapp = minipaket(t);
  mkdirSync(join(mapp, 'styrkod', 'tom'), { recursive: true });
  assert.deepEqual((await lasPaket(mapp)).styrkod, [], 'en tom mapp ger en tom lista');
  styrkod(mapp, { 'b.ts': 'ett\ntvå\n', [`${HEMLIGT}/djupt/a.ts`]: 'ett\r\ntvå\r\n', [`${HEMLIGT}/c.json`]: '{"tre": 3}\n', 'å.ts': 'fyra å\n' });
  const lasta = (await lasPaket(mapp)).styrkod!;
  assert.deepEqual(lasta, ['ett\ntvå\n', 'ett\ntvå\n', '{"tre": 3}\n', 'fyra å\n'].map(avtryckAv).toSorted());
  assert.ok(lasta.every((ett) => /^[0-9a-f]{64}$/.test(ett)));
});

test('styrkoden har säkerhetstak, och en länk eller en fil i mappens ställe nekas utan text ur paketet', async (t) => {
  const nej = (mening: RegExp) => (fel: unknown): boolean =>
    fel instanceof Paketfel && mening.test(fel.message) && !fel.message.includes(HEMLIGT) && fel.cause === undefined;
  const mapp = minipaket(t);
  styrkod(mapp, { [`${HEMLIGT}/a.ts`]: 'tolv tecken\n', 'b.ts': 'tolv tecken\n' });
  // En mapp och två filer på tolv byte var.
  assert.equal((await lasStyrkod(mapp, { filer: 3, byte: 24 }))!.length, 2);
  await assert.rejects(lasStyrkod(mapp, { filer: 2, byte: 24 }), nej(/^Mappen styrkod har fler än 2 filer och mappar\.$/));
  await assert.rejects(lasStyrkod(mapp, { filer: 3, byte: 23 }), nej(/^Mappen styrkod är större än 23 byte\.$/));
  assert.ok(STYRKODSGRANSER.filer >= 1000 && STYRKODSGRANSER.byte >= 2 ** 24, 'taken är säkerhetstak, inte mått på ett paket');

  const utanfor = mkdtempSync(join(tmpdir(), 'utanfor-'));
  t.after(() => rmSync(utanfor, { recursive: true, force: true }));
  writeFileSync(join(utanfor, 'kod.ts'), HEMLIGT);
  symlinkSync(utanfor, join(mapp, 'styrkod', 'lank'), 'junction');
  await assert.rejects(lasPaket(mapp), nej(/^Mappen styrkod har något som varken är en fil eller en mapp\.$/));

  const lankad = minipaket(t);
  symlinkSync(utanfor, join(lankad, 'styrkod'), 'junction');
  await assert.rejects(lasPaket(lankad), nej(/^styrkod i paketet är ingen mapp\.$/));
  const fil = minipaket(t);
  writeFileSync(join(fil, 'styrkod'), HEMLIGT);
  await assert.rejects(lasPaket(fil), nej(/^styrkod i paketet är ingen mapp\.$/));
});

/** Lägger till packad text sist i spåret. Hopfogade gzip-delar är en fil. */
const laggTill = (...delar: Buffer[]) => (mapp: string): void => {
  const fil = join(mapp, 'underlag', 'rorelser.ndjson.gz');
  writeFileSync(fil, Buffer.concat([readFileSync(fil), ...delar]));
};

test('en för lång rad i spåret nekas, med och utan radslut', async (t) => {
  // Bara blanksteg: utan gränsen hoppas raden över som tom.
  const blank = (langd: number): string => ' '.repeat(langd);
  for (const slut of ['\n', '']) await nekas(t, {}, /^Rad \d+ i spåret är längre än \d+ tecken/, laggTill(gzipSync(blank(SPARGRANSER.rad + 1) + slut)));
  const mapp = minipaket(t);
  laggTill(gzipSync(`${blank(SPARGRANSER.rad)}\n${blank(SPARGRANSER.rad)}`))(mapp);
  assert.ok((await lasPaket(mapp)).spar.size > 0, 'precis på gränsen går igenom');
});

test('gränserna i varjeRad: precis på går igenom, ett tecken över nekas, och en rad utan slut stoppar tidigt', async (t) => {
  const mapp = mkdtempSync(join(tmpdir(), 'rader-'));
  t.after(() => rmSync(mapp, { recursive: true, force: true }));
  const fil = join(mapp, 'rader.gz');
  const las = async (text: string, uppackat: number, rad: number): Promise<string[]> => {
    writeFileSync(fil, gzipSync(text));
    const rader: string[] = [];
    await varjeRad(fil, (ett) => rader.push(ett), { uppackat, rad });
    return rader;
  };
  const nej = (mening: RegExp) => (fel: unknown): boolean => fel instanceof Paketfel && mening.test(fel.message);
  // Å är två byte uppackat men ett tecken i raden.
  const text = 'Åtta\n\ntio';
  assert.deepEqual(await las(text, 10, 4), ['Åtta', '', 'tio']);
  await assert.rejects(las(text, 9, 4), nej(/^Spåret är större än 9 byte uppackat\.$/));
  await assert.rejects(las(text, 10, 3), nej(/^Rad 1 i spåret är längre än 3 tecken\.$/));
  await assert.rejects(las('a\nb\nfyra', 100, 3), nej(/^Rad 3 i spåret är längre/));
  // Vore det bara hela raden som prövades hann gränsen för hela spåret före.
  await assert.rejects(las('x'.repeat(2 ** 21), 2 ** 20, 2 ** 10), nej(/^Rad 1 i spåret är längre/));
});

test('ett för stort spår nekas av den riktiga gränsen', async (t) => {
  const mib = gzipSync(`${' '.repeat(1023)}\n`.repeat(1024));
  await nekas(t, {}, /^Spåret är större än \d+ byte uppackat/, laggTill(...Array.from({ length: SPARGRANSER.uppackat / 2 ** 20 }, () => mib)));
});
