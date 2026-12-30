import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import type { Intag, Regel } from '../regler.ts';
import { Kallfel, taIn } from '../ta-in.ts';

const rot = mkdtempSync(join(tmpdir(), 'prov-ta-in-rigg-'));
after(() => rmSync(rot, { recursive: true, force: true }));
// Allt som intaget lägger tillfälligt hamnar här, så att provet ser om det städas bort.
const tillfalligt = join(rot, 'tillfalligt');
mkdirSync(tillfalligt);
process.env['TEMP'] = process.env['TMP'] = process.env['TMPDIR'] = tillfalligt;

const FRAN = 'abc1234';
let nummer = 0;

function mappMed(filer: Record<string, string>): string {
  const mapp = join(rot, `mapp-${nummer++}`);
  mkdirSync(mapp);
  for (const [fil, text] of Object.entries(filer)) {
    mkdirSync(dirname(join(mapp, fil)), { recursive: true });
    writeFileSync(join(mapp, fil), text);
  }
  return mapp;
}

const innehall = (mapp: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(mapp, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => join(f.parentPath, f.name))
      .toSorted()
      .map((fil) => [fil.slice(mapp.length + 1).replaceAll('\\', '/'), readFileSync(fil, 'utf8')]),
  );

/** Ett intag av `delar/a.ts` och `delar/b.ts` till figur/. */
const intag = (...regler: Regel[]): Intag => ({
  filer: [
    { ur: 'delar/a.ts', till: 'figur/a.ts', gor: 'Första delen.' },
    { ur: 'delar/b.ts', till: 'figur/b.ts', gor: 'Andra delen.' },
  ],
  regler,
  ersatta: { 'matt/bord.ts': 'figur/bordet.ts' },
  paket: ['three'],
});

const B = 'export const tal: number[] = [1, 2, 3];\n';

/** Tar in en liten källa och svarar med det som skrevs. */
function speglat(a: string, regler: Regel[] = [], b = B): { a: string; b: string } {
  const mal = mappMed({});
  assert.equal(taIn(mappMed({ 'delar/a.ts': a, 'delar/b.ts': b }), FRAN, { skriv: true, mal, intag: intag(...regler) }).skiljer, false);
  const ut = innehall(mal);
  assert.deepEqual(Object.keys(ut), ['figur/a.ts', 'figur/b.ts', 'figur/kvitto.ts']);
  return { a: ut['figur/a.ts']!, b: ut['figur/b.ts']! };
}

/** Koden utan huvud, typer och mellanslag. */
const kod = (text: string) => stripTypeScriptTypes(text.replace(/^(?:\/\/.*\n){2}/, '')).replace(/\s+/g, '');

/** Ett fel ur källan, och inget skrivet i målet. */
function stannar(a: string, regler: Regel[], monster: RegExp): void {
  const mal = mappMed({ 'figur/a.ts': 'orörd\n' });
  const mapp = mappMed({ 'delar/a.ts': a, 'delar/b.ts': B });
  assert.throws(() => taIn(mapp, FRAN, { skriv: true, mal, intag: intag(...regler) }), (fel) => fel instanceof Kallfel && monster.test(fel.message));
  assert.deepEqual(innehall(mal), { 'figur/a.ts': 'orörd\n' });
}

test('kommentarer försvinner också bredvid mallar och reguljära uttryck, och texter som liknar dem är kvar', () => {
  const { a } = speglat([
    '/* HEMLIG */ // HEMLIG',
    '/** HEMLIG',
    ' * HEMLIG */',
    "export const adress = 'https://a.se/*b*/'; // HEMLIG 'x",
    'export const mall = `// ett ${adress /* HEMLIG } ` */} /* två */ ${`// tre ${1/* HEMLIG */}`} //`;/* HEMLIG */',
    'export const uttryck = [/[/*]\\/\\/ "/g, /\\//]; /* HEMLIG */ export const delat = 8 / 2 / 1; // HEMLIG / 3',
    'export const ihop = typeof/* HEMLIG */adress;',
    'export function svar() {',
    '  const x = 1 /* HEMLIG',
    '  HEMLIG */ const y = 2; // HEMLIG',
    '  // HEMLIG',
    '  return x + y;',
    '}',
    '// HEMLIG',
  ].join('\r\n'));
  assert.doesNotMatch(a, /HEMLIG|\r/);
  assert.deepEqual(a.split('\n').slice(3), [
    "export const adress = 'https://a.se/*b*/';",
    'export const mall = `// ett ${adress } /* två */ ${`// tre ${1 }`} //`;',
    'export const uttryck = [/[/*]\\/\\/ "/g, /\\//]; export const delat = 8 / 2 / 1;',
    'export const ihop = typeof adress;',
    'export function svar() {',
    '  const x = 1',
    'const y = 2;',
    '  return x + y;',
    '}',
    '',
  ]);
});

test('en fil utan regler är samma kod när typer och mellanslag är borttagna', () => {
  // Det påhittade: kod som läser ur listor på alla sätt som kräver !, och som skulle stanna provet om den kördes.
  const rader = [
    "import { tal } from './b.ts';",
    "import type { Vec3 } from '../matt/bord.ts';",
    'type Post = { x: number; y?: number };',
    'const poster: Post[] = [{ x: 1 }];',
    'export const forst: number = tal[0];',
    'export const par: Vec3 = [tal[0], tal.length > 1 ? tal[1] : 0, (tal[2])];',
    'export const kopia: Post = { ...poster[0], x: tal[1] };',
    'export const bytta = [1, 2]; [bytta[0], bytta[1]] = [bytta[1], bytta[0]];',
    'export const poster2: Post[] = tal.map((_, i) => ({ x: tal[i] }));',
    'export function summa(i: number): number { const { x } = poster[i]; const [a] = [tal, tal][i]; poster[i].x += a; tal[i]++; return x + tal[i]; }',
    'export const kastat: number = (() => { if (tal.length) throw Error("koden kördes"); return tal[0]; })();',
  ];
  const { a, b } = speglat(rader.join(' // HEMLIG\n'));
  assert.equal(kod(a), kod(rader.join('\n').replace("'../matt/bord.ts'", "'./bordet.ts'")));
  assert.equal(kod(b), kod(B));
  assert.match(a, /= tal\[0\]!;/);
});

test('reglerna stryker fält, döper om, byter text och namnger importer', () => {
  const { a } = speglat(
    [
      "import * as T from 'three';",
      'type Sak = { namn: string; om: string; plats: { om: number } };',
      "const ett = { namn: 'a', om: 'HEMLIG', plats: { om: 1 } };",
      "export const tva: Sak = { om: `HEMLIG ${1}`, namn: 'b', plats: ett.plats, };",
      'export const hemlig = !!ett.namn; export const igen = [hemlig, { hemlig: 1 }.hemlig];',
      'export const mitt = (p: T.Vector3, m: T.Object3D) => new T.Vector3().add(p).add(m.position);',
    ].join('\n'),
    [
      { namn: 'om', fil: 'figur/a.ts', traffar: 2, strykFalt: 'om', i: ['ett'] },
      { namn: 'om i tva', fil: 'figur/a.ts', traffar: 1, strykFalt: 'om', i: ['tva'] },
      { namn: 'typen', fil: 'figur/a.ts', traffar: 1, sok: /om: string; plats: \{ om: number \}/g, mot: 'plats: object' },
      { namn: 'namnet', fil: 'figur/a.ts', traffar: 4, dopOm: /const (\w+) = !!ett/, till: 'nytt' },
      { namn: 'three', fil: 'figur/a.ts', traffar: 1, namngeImport: 'three' },
    ],
  );
  assert.deepEqual(a.split('\n').slice(3, -1), [
    "import { type Object3D, Vector3 } from 'three';",
    'type Sak = { namn: string; plats: object };',
    "const ett = { namn: 'a', plats: { } };",
    "export const tva: Sak = { namn: 'b', plats: ett.plats, };",
    'export const nytt = !!ett.namn; export const igen = [nytt, { nytt: 1 }.nytt];',
    'export const mitt = (p: Vector3, m: Object3D) => new Vector3().add(p).add(m.position);',
  ]);
});

test('en regel som träffar fel antal gånger stoppar, och regeln nämns', () => {
  const a = 'export const x = { om: 1 };\n';
  const fil = 'figur/a.ts';
  stannar(a, [{ namn: 'borta', fil, traffar: 1, sok: /finns inte/g, mot: '' }], /"borta" ska träffa 1 gånger i figur\/a\.ts men träffar 0/);
  stannar(a, [{ namn: 'fler', fil, traffar: 2, strykFalt: 'om' }], /"fler" ska träffa 2 gånger/);
  stannar(a, [{ namn: 'namnet', fil, traffar: 1, dopOm: /const (\w+) = 7/, till: 'y' }], /"namnet" ska träffa 1 gånger/);
  stannar(a, [{ namn: 'three', fil, traffar: 1, namngeImport: 'three' }], /"three" ska träffa 1 gånger/);
  stannar(a, [{ namn: 'fel fil', fil: 'figur/c.ts', traffar: 1, strykFalt: 'om' }], /"fel fil" gäller figur\/c\.ts/);
});

test('en import som inte står i listan stoppar', () => {
  stannar("import { y } from './ny.ts';\nexport const x = y;\n", [], /delar\/a\.ts läser delar\/ny\.ts/);
  stannar("export * from '../personer/lista.ts';\n", [], /delar\/a\.ts läser personer\/lista\.ts/);
  stannar("import { readFileSync } from 'node:fs';\nexport const x = readFileSync;\n", [], /läser paketet node:fs/);
  stannar("export const x = import('./b.ts');\n", [], /Bara vanliga importer/);
  stannar("export type X = import('./b.ts').Y;\n", [], /Bara vanliga importer/);
});

test('ett typfel som ! inte löser stoppar, med fil och rad', () => {
  stannar("import { tal } from './b.ts';\nexport const x: number = tal[0];\nexport const y: string = 1;\n", [], /figur\/a\.ts rad \d+: TS2322/);
  stannar('export const x = ;\n', [], /figur\/a\.ts går inte att läsa i games/);
});

test('inget skrivs utan --skriv, två körningar ger samma svar, och källan är orörd', () => {
  const [mapp, mal] = [mappMed({ 'delar/a.ts': 'export const nyttOrd = 1;\n', 'delar/b.ts': B }), mappMed({})];
  const kalla = innehall(mapp);
  const val = { mal, intag: intag() };
  const visat = taIn(mapp, FRAN, val);
  assert.equal(visat.skiljer, true);
  assert.ok(visat.rader.includes('figur/a.ts är ny.'));
  assert.ok(visat.rader.some((rad) => rad.split(' ').includes('nyttOrd')), 'nya ord visas');
  assert.deepEqual(innehall(mal), {});

  assert.equal(taIn(mapp, FRAN, { ...val, skriv: true }).skiljer, false);
  const forsta = innehall(mal);
  assert.doesNotMatch(forsta['figur/kvitto.ts']!, /nyttOrd/);
  assert.deepEqual(taIn(mapp, FRAN, { ...val, skriv: true }), { rader: ['Inget skiljer.'], skiljer: false });
  assert.deepEqual(innehall(mal), forsta);
  assert.deepEqual(innehall(mapp), kalla);
  assert.deepEqual(readdirSync(tillfalligt), [], 'inget tillfälligt ligger kvar');

  // En fil som ändrats för hand syns, och en ändrad källa kräver en ny commit.
  writeFileSync(join(mal, 'figur/a.ts'), `${forsta['figur/a.ts']}export const fuskat = 1;\n`);
  assert.deepEqual(taIn(mapp, FRAN, val).rader, ['figur/a.ts: 0 rader är nya och 1 är borta.', 'Kör igen med --skriv för att skriva filerna.']);
  writeFileSync(join(mapp, 'delar/b.ts'), 'export const tal: number[] = [];\n');
  assert.throws(() => taIn(mapp, FRAN, val), /delar\/b\.ts är ändrad, men kvittot säger redan abc1234/);
  assert.ok(taIn(mapp, 'def5678', val).rader.includes('Kvittot säger abc1234. Mappen är def5678.'));
});

test('fel mapp, fel commit och fel ord på kommandoraden vägras', () => {
  assert.throws(() => taIn(mappMed({ 'delar/a.ts': B }), FRAN, { intag: intag() }), /Mappen är inte games: delar\/b\.ts saknas/);
  assert.throws(() => taIn(mappMed({}), "'; kod", { intag: intag() }), /Efter --fran/);
  const kor = (...ord: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, '../ta-in.ts'), ...ord], { encoding: 'utf8' });
  for (const ord of [[], [rot], [rot, '--fran'], ['--fran', FRAN], [rot, '--fran', FRAN, '--sriv'], [rot, '--fran', FRAN]]) {
    const { status, stderr } = kor(...ord);
    assert.equal(status, 2, ord.join(' '));
    assert.match(stderr, /^(?:Skriv vilken mapp|Mappen är inte games)/);
  }
});
