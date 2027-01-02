// Speglingen av byggkedjan ur games: att ingen har ändrat en speglad fil för hand, och att kommandot nekar det som inte går ihop.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { KVITTO } from '../kvitto.ts';
import { DELAR, INTAG, type Intag, type Kallfil, type Regel, type Utanfor } from '../regler.ts';
import { rensa, texterna } from '../rensa.ts';
import { avtryck, Kallfel, KVITTOFIL, taIn } from '../ta-in.ts';

// Körs proven från en Git-hook pekar GIT_DIR på det riktiga repot.
for (const namn of Object.keys(process.env)) if (namn.startsWith('GIT_')) delete process.env[namn];

const PYTHON = join(import.meta.dirname, '..');
const las = (fil: string): string => readFileSync(join(PYTHON, fil), 'utf8');
const pythonfiler = (mapp: string): string[] =>
  readdirSync(join(PYTHON, mapp), { recursive: true, encoding: 'utf8' }).map((fil) => `${mapp}/${fil.replaceAll('\\', '/')}`).filter((fil) => !fil.includes('__pycache__') && /\.[^/]+$/.test(fil));

test('varje speglad fil är som ta-in.ts skrev den, och inget annat ligger i mapparna', () => {
  assert.match(KVITTO.fran, /^[\da-f]{40}$/);
  assert.deepEqual(['bygge', 'matning', 'prov/bygge', 'prov/matning'].flatMap(pythonfiler).sort(), Object.keys(KVITTO.filer).sort());
  assert.deepEqual(INTAG.filer.map(({ till }) => till), Object.keys(KVITTO.filer));
  for (const { till, ur, gor } of INTAG.filer) {
    const rad = KVITTO.filer[till]!;
    assert.equal(rad.ur, ur);
    assert.match(rad.fore, /^[\da-f]{64}$/);
    assert.equal(avtryck(las(till)), rad.efter, `${till} är ändrad för hand. Ändra i games, eller skriv en regel i regler.ts.`);
    // Data kan inte bära ett huvud. Där räcker avtrycket.
    if (till.endsWith('.json')) assert.ok(JSON.parse(las(till)), till);
    else assert.ok(las(till).replaceAll('\r\n', '\n').startsWith(`# ${gor}\n# Speglad ur games (${ur}) av ta-in.ts.`), till);
  }
  // Spegelns riggfiler är inte egna kopior: de läser innehall/rigg, och filerna finns där.
  const riggen = join(import.meta.dirname, '../../../../innehall/rigg');
  for (const { till } of INTAG.filer) {
    assert.ok(!/gemensamt\/|motor\//.test(rensa(las(till))), `${till} namnger en mapp i games`);
    for (const text of texterna(las(till))) for (const [, fil = ''] of text.matchAll(/innehall\/rigg\/([\w.]*)/g)) if (fil.endsWith('.json')) assert.ok(existsSync(join(riggen, fil)), fil);
  }
});

test('varje datafil som koden läser när den startar ligger på sin plats, också referenskroppen och personunderlaget', () => {
  // Kommandot prövar bara filens namn. Ligger den i fel mapp stannar steget först när det körs.
  const lasta = INTAG.filer.filter(({ till }) => till.endsWith('.py')).flatMap(({ till }) => {
    const [fran, kod] = [join(PYTHON, till), las(till)];
    return [...kod.matchAll(/(HAR|Path\(__file__\)\.resolve\(\))((?:\.parents\[\d+\]|\.parent)+)\)? \/ "([^"]+\.json)"/g)].map(([, start, steg = '', namn = '']) => {
      // HAR är filens mapp. parents[n] går n + 1 mappar upp.
      const upp = [...steg.matchAll(/\.parent(?:s\[(\d+)\])?/g)].reduce((summa, [, nr]) => summa + Number(nr ?? 0) + 1, 0);
      return { till, fil: join(start === 'HAR' ? dirname(fran) : fran, ...Array<string>(upp).fill('..'), namn) };
    });
  });
  for (const { till, fil } of lasta) assert.ok(existsSync(fil), `${till} läser ${basename(fil)}, som inte ligger där.`);
  for (const [kod, data] of [['bygge/grundperson/export.py', 'bygge/referenskropp.json'], ['matning/paket.py', 'matning/personunderlag.json']] as const) {
    assert.ok(lasta.some(({ till, fil }) => till === kod && fil === join(PYTHON, data)), kod);
  }

  // Inga mått av en verklig person: kroppen säger själv att den är påhittad, och har reglagen som den gjordes med.
  const kroppen = JSON.parse(las('bygge/referenskropp.json')) as { typ: string; mpfb: Record<string, number>; backenMm: Record<string, number> };
  assert.equal(kroppen.typ, 'syntetisk referenskropp');
  assert.ok(Object.keys(kroppen.mpfb).length > 0);
  assert.ok(kroppen.backenMm.hoftbredd! > 0 && kroppen.backenMm.rotOverHoft! > 0);
});

test('det som hålls utanför Git står i kvittot med sitt skäl, och filen finns ingenstans i mappen', () => {
  assert.deepEqual(Object.entries(KVITTO.utanforGit).map(([till, { ur, varfor }]) => ({ till, ur, varfor })), INTAG.utanforGit.map(({ till, ur, varfor }) => ({ till, ur, varfor })));
  assert.deepEqual(Object.keys(KVITTO.utanforGit), ['forval.json']);
  const finns = readdirSync(PYTHON, { recursive: true, encoding: 'utf8' }).map((en) => basename(en));
  for (const [till, { fore, efter }] of Object.entries(KVITTO.utanforGit)) {
    for (const en of [fore, efter]) assert.match(en, /^[\da-f]{64}$/);
    assert.ok(!finns.includes(till), `${till} får aldrig ligga i repot.`);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Kommandot mot ett litet påhittat games

const COMMIT = 'a'.repeat(40);
const LISTA = '# påhittade namn\n\\bprov\\s*personsson\\b\nåkerö\n';
const KALLA = {
  'motor/a.py': '"""Vad filen gör."""\nimport json\nimport b  # syskonet\n\n\ndef f():\n    """Bara text."""\n\n\nSVAR = {"b.py": b.TAL, "x": json.dumps(1)}  # Prov Personsson\n',
  'motor/b.py': 'TAL = 1\n',
  'motor/c.py': 'TAL = 2\n',
};
const fil = (namn: string): Kallfil => ({ ur: `motor/${namn}.py`, till: `bygge/${namn}.py`, gor: `Filen ${namn}.` });
const TALEN: Utanfor = { ur: 'motor/tal.json', till: 'tal.json', gor: 'Talen.', varfor: 'Talen är hemliga.' };
const INTAGET: Intag = { filer: [fil('a'), fil('b')], utanforGit: [], regler: [], moduler: ['json'] };
const regel = (sok: RegExp, mot: string, mer: Partial<Regel> = {}): Regel => ({ namn: 'provregeln', fil: 'bygge/a.py', traffar: 1, sok, mot, ...mer });

function ordna(t: TestContext, kalla: Record<string, string> = {}): { games: string; mal: string } {
  const rot = mkdtempSync(join(tmpdir(), 'scout-ta-in-'));
  t.after(() => rmSync(rot, { recursive: true, force: true, maxRetries: 5 }));
  for (const [namn, text] of Object.entries({ ...KALLA, ...kalla })) {
    mkdirSync(dirname(join(rot, 'games', namn)), { recursive: true });
    writeFileSync(join(rot, 'games', namn), text);
  }
  mkdirSync(join(rot, 'mal'));
  return { games: join(rot, 'games'), mal: join(rot, 'mal') };
}
const nekas = (gor: () => unknown, vad: RegExp): void => {
  assert.throws(gor, (fel: unknown) => fel instanceof Kallfel && vad.test(fel.message) && !/personsson|åkerö/i.test(fel.message), String(vad));
};

test('kommandot skriver filerna utan kommentarer, och säger sedan att inget skiljer', (t) => {
  const { games, mal } = ordna(t);
  const visat = taIn(games, COMMIT, { mal, intag: INTAGET });
  assert.ok(visat.skiljer && visat.rader.includes('bygge/a.py är ny.'));
  assert.deepEqual(readdirSync(mal), []);

  assert.equal(taIn(games, COMMIT, { mal, intag: INTAGET, skriv: true, namnlista: LISTA }).skiljer, false);
  assert.equal(readFileSync(join(mal, 'bygge/a.py'), 'utf8'), [
    '# Filen a.', '# Speglad ur games (motor/a.py) av ta-in.ts. Ändra aldrig filen för hand: följ LAS-MIG.md.', '',
    'import json', 'import b', '', '', 'def f():', '    pass', '', '', 'SVAR = {"b.py": b.TAL, "x": json.dumps(1)}', '',
  ].join('\n'));
  assert.deepEqual(taIn(games, COMMIT, { mal, intag: INTAGET }), { rader: ['Inget skiljer.'], skiljer: false });

  // En ändring för hand, en ändring i games och en annan commit syns var för sig.
  writeFileSync(join(mal, 'bygge/b.py'), readFileSync(join(mal, 'bygge/b.py'), 'utf8').replace('TAL = 1', 'TAL = 3'));
  assert.ok(taIn(games, COMMIT, { mal, intag: INTAGET }).rader.includes('bygge/b.py: 1 rader är nya och 1 är borta.'));
  assert.ok(taIn(games, 'b'.repeat(40), { mal, intag: INTAGET }).rader.some((rad) => rad.startsWith('Kvittot säger aaaa')));
  // En del till är bara en rad till i listan.
  const merDel = taIn(games, COMMIT, { mal, intag: { ...INTAGET, filer: [...INTAGET.filer, fil('c')] }, skriv: true, namnlista: LISTA });
  assert.ok(merDel.rader.includes('bygge/c.py är ny.') && readFileSync(join(mal, KVITTOFIL), 'utf8').includes("'bygge/c.py'"));
  assert.ok(taIn(games, COMMIT, { mal, intag: INTAGET }).rader.includes('bygge/c.py speglas inte längre. Ta bort filen.'));
});

test('ett syskon får läsas med punkt eller med mappens namn, när det ligger just där', (t) => {
  const { games, mal } = ordna(t, { 'motor/b.py': 'from .c import TAL\nfrom . import c as d, a\nfrom bygge.a import f\nfrom importlib.metadata import version\n' });
  const intag: Intag = { ...INTAGET, filer: [...INTAGET.filer, fil('c')], moduler: ['json', 'importlib.metadata'] };
  assert.equal(taIn(games, COMMIT, { mal, intag, skriv: true, namnlista: LISTA }).skiljer, false);
  // Samma filer, men syskonet i en annan mapp. Då stannar koden när den körs.
  const flyttad = { ...intag, filer: [...INTAGET.filer, { ...fil('c'), till: 'matning/c.py' }] };
  nekas(() => taIn(games, COMMIT, { mal, intag: flyttad, skriv: true, namnlista: LISTA }), /läser \.c, som inte står/);
});

test('en datafil i listan skrivs som den är, utan huvud', (t) => {
  const { games, mal } = ordna(t, { 'motor/matt.json': '{"a": 1}\r\n', 'motor/b.py': 'TAL = "matt.json"\n' });
  nekas(() => taIn(games, COMMIT, { mal, intag: INTAGET, skriv: true, namnlista: LISTA }), /namnger matt\.json/);
  const intag: Intag = { ...INTAGET, filer: [...INTAGET.filer, { ur: 'motor/matt.json', till: 'bygge/matt.json', gor: 'Måtten.' }] };
  taIn(games, COMMIT, { mal, intag, skriv: true, namnlista: LISTA });
  assert.equal(readFileSync(join(mal, 'bygge/matt.json'), 'utf8'), '{"a": 1}\n');
  assert.deepEqual(taIn(games, COMMIT, { mal, intag }), { rader: ['Inget skiljer.'], skiljer: false });
});

test('en fil som hålls utanför Git skrivs aldrig i repot, bara dess avtryck och skälet', (t) => {
  // b.py namnger filen, så utan raden i intaget hade kommandot nekat den.
  const { games, mal } = ordna(t, { 'motor/tal.json': '{"vad":"Fri text.","tal":[1,2]}\r\n', 'motor/b.py': 'TAL = "tal.json"\n' });
  const intag: Intag = { ...INTAGET, utanforGit: [TALEN], regler: [regel(/"vad":"[^"]*",/g, '', { fil: TALEN.till })] };
  const tvattad = '{"tal":[1,2]}\n';
  const filerna = (mapp: string): string[] => readdirSync(mapp, { recursive: true, encoding: 'utf8' }).filter((en) => /\.\w+$/.test(en)).map((en) => en.replaceAll('\\', '/')).sort();

  const skrivet = taIn(games, COMMIT, { mal, intag, skriv: true, namnlista: LISTA });
  const avsikt = 'tal.json ligger med avsikt utanför Git. Talen är hemliga.';
  assert.ok(skrivet.rader.includes(avsikt));
  assert.deepEqual(filerna(mal), ['bygge/a.py', 'bygge/b.py', KVITTOFIL]);
  const kvittot = readFileSync(join(mal, KVITTOFIL), 'utf8');
  assert.ok(kvittot.includes(`      efter: '${avtryck(tvattad)}',\n      varfor: 'Talen är hemliga.',`) && !kvittot.includes('[1,2]'));
  assert.deepEqual(taIn(games, COMMIT, { mal, intag }), { rader: [avsikt, 'Inget skiljer.'], skiljer: false });

  // Filen själv, tvättad, bara i en mapp utanför Git och med namnlistan. Inget annat skrivs då.
  const utanfor = join(games, '../utanfor');
  nekas(() => taIn(games, COMMIT, { mal, intag, utanfor }), /Ange --namnlista/);
  for (const val of [{ utanfor: join(PYTHON, 'bygge/ny') }, { utanfor, skriv: true }]) nekas(() => taIn(games, COMMIT, { mal, intag, namnlista: LISTA, ...val }), /ska ligga utanför Git/);
  assert.ok(!existsSync(utanfor) && !existsSync(join(PYTHON, 'bygge/ny')));
  assert.deepEqual(taIn(games, COMMIT, { mal, intag, namnlista: LISTA, utanfor }).rader, [`tal.json är skriven utanför Git. Avtryck: ${avtryck(tvattad)}`]);
  assert.deepEqual([filerna(utanfor), readFileSync(join(utanfor, 'tal.json'), 'utf8')], [['tal.json'], tvattad]);

  // En länk som ligger utanför men leder in i ett repo nekas, också när den sista delen av vägen inte finns än. Inget skrivs.
  const inne = join(games, '../repo/under');
  const lank = join(games, '../lank');
  mkdirSync(join(games, '../repo/.git'), { recursive: true });
  mkdirSync(inne);
  symlinkSync(inne, lank, 'junction');
  for (const mapp of [lank, join(lank, 'ny')]) nekas(() => taIn(games, COMMIT, { mal, intag, namnlista: LISTA, utanfor: mapp }), /ska ligga utanför Git/);
  assert.deepEqual(readdirSync(inne), []);
  // En fil som redan är en länk skrivs aldrig igenom. Windows låter inte vem som helst länka en fil, och då prövas det i CI.
  const medLank = join(games, '../med-lank');
  mkdirSync(medLank);
  let lankad = true;
  try {
    symlinkSync(join(inne, 'tal.json'), join(medLank, 'tal.json'), 'file');
  } catch {
    lankad = false;
  }
  if (lankad) {
    nekas(() => taIn(games, COMMIT, { mal, intag, namnlista: LISTA, utanfor: medLank }), /är en länk i mappen efter --utanfor/);
    assert.deepEqual(readdirSync(inne), []);
  }

  // En annan fil i games syns som ett kvitto som skiljer.
  writeFileSync(join(games, 'motor/tal.json'), '{"vad":"Fri text.","tal":[1,3]}\n');
  assert.deepEqual(taIn(games, COMMIT, { mal, intag }).rader.slice(0, 2), ['Kvittot skiljer.', avsikt]);
});

test('det som inte går ihop nekas, och då skrivs inget alls', (t) => {
  const fall: [vad: RegExp, kalla: Record<string, string>, intag?: Partial<Intag>][] = [
    [/träffa 1 gånger i bygge\/a\.py men träffar 0/, {}, { regler: [regel(/finns inte/g, '')] }],
    [/träffa 1 gånger i bygge\/a\.py men träffar 2/, {}, { regler: [regel(/import/g, 'import')] }],
    [/gäller bygge\/c\.py, som inte speglas/, {}, { regler: [regel(/TAL/g, 'TAL', { fil: 'bygge/c.py' })] }],
    [/lämnade en kommentar/, {}, { regler: [regel(/^import b$/gm, 'import b  # ny')] }],
    [/motor\/d\.py saknas/, {}, { filer: [...INTAGET.filer, fil('d')] }],
    // Ett syskon som inte står i listan, på varje sätt det kan läsas, och en modul som når nätet.
    [/läser c, som inte står/, { 'motor/b.py': 'import c\n' }],
    [/läser c, som inte står/, { 'motor/b.py': 'def f():\n    from c import TAL\n' }],
    [/namnger c\.py/, { 'motor/b.py': 'STIG = "c.py"\n' }],
    [/namnger tal\.json/, { 'motor/b.py': 'STIG = "tal.json"\n', 'motor/tal.json': '{}' }],
    [/tal\.json är inte JSON/, { 'motor/tal.json': '{"a":1,}' }, { utanforGit: [TALEN] }],
    [/Namnlistan träffar tal\.json rad 2/, { 'motor/tal.json': '{"a":\n"Prov Personsson"}' }, { utanforGit: [TALEN] }],
    [/läser \.c, som inte står/, { 'motor/b.py': 'from .c import TAL\n' }],
    [/läser \.c, som inte står/, { 'motor/b.py': 'from . import a, c\n' }],
    [/läser \.\.a, som inte står/, { 'motor/b.py': 'from ..a import f\n' }],
    [/läser bygge\.c, som inte står/, { 'motor/b.py': 'from bygge.c import TAL\n' }],
    [/namn som räknas fram/, { 'motor/b.py': 'from importlib import metadata\n' }],
    [/läser sin egen dokumenttext/, { 'motor/b.py': '"Text."\nTAL = __doc__.split("\\n")[0]\n' }],
    [/läser socket/, { 'motor/b.py': 'import json, socket\n' }],
    [/läser urllib\.request/, { 'motor/b.py': 'import urllib.request as u\n' }],
    [/import som inte går att läsa/, { 'motor/b.py': 'import json; import socket\n' }],
    [/namn som räknas fram/, { 'motor/b.py': 'import json\njson.m = __import__("so" + "cket")\n' }],
    [/Rad 2: texten slutar aldrig/, { 'motor/b.py': 'TAL = 1\nB = "öppen\n' }],
    // Namnen: i en fil, i en variabel med understreck, utan prickar och i filens eget namn. Listans ord visas aldrig.
    [/Namnlistan träffar bygge\/b\.py rad 4/, { 'motor/b.py': 'NAMN = "Prov Personsson"\n' }],
    [/Namnlistan träffar bygge\/b\.py rad 5/, { 'motor/b.py': 'TAL = 1\nprov_personsson = 2\n' }],
    [/Namnlistan träffar bygge\/b\.py rad 4/, { 'motor/b.py': 'akero = 2\n' }],
    [/Namnlistan träffar namnet på fil 3/, { 'motor/akero.py': 'TAL = 1\n' }, { filer: [...INTAGET.filer, fil('akero')] }],
  ];
  for (const [vad, kalla, intag] of fall) {
    const { games, mal } = ordna(t, kalla);
    nekas(() => taIn(games, COMMIT, { mal, intag: { ...INTAGET, ...intag }, skriv: true, namnlista: LISTA }), vad);
    assert.deepEqual(readdirSync(mal), [], String(vad));
  }
});

test('utan en namnlista som går att använda, eller utan hela commiten, skrivs inget', (t) => {
  const { games, mal } = ordna(t);
  for (const [namnlista, vad] of [[undefined, /Ange --namnlista/], ['', /tom/], ['# bara en kommentar\n', /tom/], ['prov personsson(\n', /Rad 1/], ['x*\n', /Rad 1/]] as const) {
    nekas(() => taIn(games, COMMIT, { mal, intag: INTAGET, skriv: true, namnlista }), vad);
  }
  for (const fran of ['', 'main', 'a'.repeat(7), 'A'.repeat(40), 'a'.repeat(41)]) nekas(() => taIn(games, fran, { mal, intag: INTAGET }), /hela avtrycket/);
  // En trasig git-kopia duger inte: då går commiten inte att pröva.
  mkdirSync(join(games, '.git'));
  nekas(() => taIn(games, COMMIT, { mal, intag: INTAGET }), /Git svarar inte|en annan commit/);
  assert.deepEqual(readdirSync(mal), []);
});

test('en git-kopia läses bara när den står på den sagda commiten och saknar egna ändringar', (t) => {
  const { games, mal } = ordna(t, { 'tester/prov.py': 'TAL = 1\n', 'gemensamt/matt.json': '{}\n' });
  const git = (...argument: string[]): string => {
    const svar = spawnSync('git', ['-c', 'user.name=prov', '-c', 'user.email=prov@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...argument], { cwd: games, encoding: 'utf8', windowsHide: true });
    assert.equal(svar.status, 0, `git ${argument.join(' ')}: ${svar.stderr}`);
    return svar.stdout.trim();
  };
  const committa = (): string => {
    git('add', '-A');
    git('commit', '--quiet', '-m', 'prov');
    return git('rev-parse', 'HEAD');
  };
  const skriv = (fran: string): unknown => taIn(games, fran, { mal, intag: INTAGET, skriv: true, namnlista: LISTA });
  git('init', '--quiet');
  const taggen = committa();

  nekas(() => skriv(COMMIT), /en annan commit/);
  // Ändrad, ny och borttagen, i mapparna som läses.
  for (const [namn, text] of [['motor/a.py', `${KALLA['motor/a.py']}MER = 1\n`], ['motor/ny.py', 'TAL = 1\n'], ['tester/prov.py', 'TAL = 2\n'], ['gemensamt/matt.json', '{"a":1}\n'], ['motor/c.py', null]] as const) {
    if (text === null) rmSync(join(games, namn));
    else writeFileSync(join(games, namn), text);
    nekas(() => skriv(taggen), /egna ändringar/);
    git('add', '-A');
    git('reset', '--quiet', '--hard');
  }
  assert.deepEqual(readdirSync(mal), []);

  // Rätt commit och en ren kopia går igenom. En fil utanför mapparna spelar ingen roll.
  writeFileSync(join(games, 'anteckning.txt'), 'x\n');
  skriv(taggen);
  assert.ok(readFileSync(join(mal, KVITTOFIL), 'utf8').includes(`fran: '${taggen}'`));
  // Går kopian vidare duger den gamla commiten inte längre.
  const nasta = committa();
  nekas(() => skriv(taggen), /en annan commit/);
  assert.equal(taIn(games, nasta, { mal, intag: INTAGET }).skiljer, true);
});

// ---------------------------------------------------------------------------------------------------------------
// Rensningen

test('bara kommentarer och fria texter försvinner', () => {
  const fall: [fore: string, efter: string][] = [
    ['x = 1  # ett\n# två\ny = 2\n', 'x = 1\ny = 2\n'],
    ['x = "# inte en kommentar"  # men det här\n', 'x = "# inte en kommentar"\n'],
    ["x = '''a # b\n# c'''\n", "x = '''a # b\n# c'''\n"],
    ['x = r"\\"  # slut"\n', 'x = r"\\"  # slut"\n'],
    ['x = "a\\"b"  # c\n', 'x = "a\\"b"\n'],
    // Samma citattecken inne i en f-text, {{ och en form efter kolon.
    ['x = f"{a["b"]:#x} {{#}} {c!r:>{d}}"  # e\n', 'x = f"{a["b"]:#x} {{#}} {c!r:>{d}}"\n'],
    ['x = f"{\'#\' + y}"  # e\n', 'x = f"{\'#\' + y}"\n'],
    ['x = rb"#"  # e\nfor"a"in y: pass\n', 'x = rb"#"\nfor"a"in y: pass\n'],
    // En fri text mitt i ett block, sist i ett block och ensam i ett block.
    ['def f():\n    """Text."""\n    return 1\n', 'def f():\n    return 1\n'],
    ['def f():\n    x = 1\n    """Text."""\n\n\nf()\n', 'def f():\n    x = 1\n\n\nf()\n'],
    ['class A:\n    """Text."""  # och mer\n\n    # en rad till\n\n\nA()\n', 'class A:\n    pass\n\n\n\nA()\n'],
    ['def f():\n    """Ensam, sist i filen."""', 'def f():\n    pass\n'],
    // En text på en egen rad som hör till satsen ovanför eller under står kvar.
    ['x = (\n    "a"\n    "b"\n)\n', 'x = (\n    "a"\n    "b"\n)\n'],
    ['x = \\\n"a"\n', 'x = \\\n"a"\n'],
    ['"a".join(y)\n', '"a".join(y)\n'],
    ['x = 1\r\n# y\r\nz = 2\r\n', 'x = 1\nz = 2\n'],
  ];
  for (const [fore, efter] of fall) {
    assert.equal(rensa(fore), efter);
    assert.equal(rensa(efter), efter);
  }
  for (const trasig of ['x = "a\n', 'x = """a', 'x = (1\n', 'x = 1)\n', 'x = f"{a"\n', 'x = f"""{a # b\n}"""\n']) assert.throws(() => rensa(trasig), trasig);
});

test('delarna har varje fil en gång, och alla regler gäller en fil i intaget', () => {
  const alla = [...Object.values(DELAR).flat(), ...INTAG.utanforGit];
  assert.equal(new Set(alla.map(({ ur }) => ur)).size, alla.length);
  assert.equal(new Set(alla.map(({ till }) => till)).size, alla.length);
  for (const { fil: namn } of INTAG.regler) assert.ok(alla.some(({ till }) => till === namn), namn);
  // Inget i kedjan får läsa en modul som når nätet.
  for (const modul of ['socket', 'ssl', 'http', 'urllib', 'requests', 'asyncio', 'ftplib', 'smtplib']) assert.ok(!INTAG.moduler.includes(modul), modul);
});
