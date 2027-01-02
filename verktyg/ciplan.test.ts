// Planen för CI, i påhittade repon: ändrade filer in, väntade jobb ut. Skydden i det riktiga repot prövas i ci.test.ts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { andradeFiler, jobbetLaser, JOBB, lasfilensPaket, lasRepot, planera, valjJobb, type Handelse, type Plan } from './ciplan.ts';
import { valjDel } from './prov.ts';

const REPOT = join(import.meta.dirname, '..').replaceAll('\\', '/');
const PROGRAM = join(import.meta.dirname, 'ciplan.ts');
const ALLA = ['kod', ...Object.keys(JOBB)];
const DATABASEN = ['databas-1', 'databas-2', 'databas-3', 'databas-4'];

const paket = (namn: string, beroenden: string[] = [], mer: object = {}): string =>
  JSON.stringify({ name: `@scout/${namn}`, dependencies: Object.fromEntries(beroenden.map((b) => [`@scout/${b}`, '*'])), ...mer });

/**
 * Ett litet repo med varje slags jobb. Pengarna läses av bokningen, den av servern, och den av webben. Bilden läses bara
 * av provet av bordet, och ljudet bara av filmprovet. Kön läses bara av dealerworkern.
 */
const LITET: Record<string, string> = {
  'package.json': '{}',
  'granser.json': '{}',
  'AGENTS.md': 'regler\n',
  'nystart/PLAN.md': 'plan\n',
  'verktyg/avbild.ts': "export const DOCKERFIL = 'tjanster/server/Dockerfile';\n",
  'grund/pengar/package.json': paket('pengar'),
  'grund/pengar/index.ts': 'export const saldo = 1;\n',
  'grund/bokning/package.json': paket('bokning', ['pengar'], { devDependencies: { '@scout/prov-databas': '*', '@scout/ljud': '*' } }),
  'grund/bokning/index.ts': "export { saldo } from '@scout/pengar';\n",
  ...Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`grund/bokning/prov/b${n}.test.ts`, "import '../index.ts';\n"])),
  'grund/lista/package.json': paket('lista', [], { devDependencies: { '@scout/prov-databas': '*' } }),
  'grund/lista/index.ts': 'export const lista = [];\n',
  'grund/lista/prov/lista.test.ts': "import '../index.ts';\n",
  'tjanster/server/package.json': paket('server', ['bokning']),
  'tjanster/server/start.ts': "import '@scout/bokning';\n",
  'tjanster/server/Dockerfile': 'FROM node\n',
  'grund/ko/package.json': paket('ko'),
  'grund/ko/index.ts': 'export const ko = [];\n',
  'tjanster/dealerworker/package.json': paket('dealerworker', ['ko']),
  'tjanster/dealerworker/Dockerfile': 'FROM node\n',
  'tjanster/dealerworker/prov/avbild.ts': '\n',
  'tjanster/dealerworker/steg.ts': '\n',
  'tjanster/dealerworker/python/prov/kedjan.ts': '\n',
  'ytor/webb/package.json': paket('webb', ['bokning'], { scripts: { bygg: 'next build' } }),
  'ytor/webb/sida.tsx': 'export const sida = 1;\n',
  'visning/bild/package.json': paket('bild'),
  'visning/bild/index.ts': 'export const bild = 1;\n',
  'visning/ljud/package.json': paket('ljud'),
  'visning/ljud/index.ts': 'export const ljud = 1;\n',
  'prov/databas/package.json': paket('prov-databas'),
  'prov/databas/kor.ts': "import './kluster.ts';\n",
  'prov/databas/kluster.ts': 'export const kluster = 1;\n',
  'prov/klick/package.json': paket('prov-klick', [], { devDependencies: { '@scout/bild': '*', '@scout/webb': '*' } }),
  'prov/klick/start.ts': "export const WEBBEN = join(import.meta.dirname, '../../ytor/webb');\n",
  'prov/klick/startat/bordet/bord.test.ts': "import '@scout/bild';\n",
  'prov/klick/startat/bordet/kort.test.ts': '\n',
  'prov/klick/startat/film/film.test.ts': "import '@scout/ljud';\n",
  'prov/klick/startat/sidan/a.test.ts': "import '../../start.ts';\n",
  'prov/klick/startat/sidan/b.test.ts': "import './hjalp.ts';\n",
  'prov/klick/startat/sidan/c.test.ts': '\n',
  'prov/klick/startat/sidan/d.test.ts': '\n',
  'prov/klick/startat/sidan/e.test.ts': '\n',
  'prov/klick/startat/sidan/hjalp.ts': 'export const hjalp = 1;\n',
  // Studions jobb räknar upp sina filer.
  ...Object.fromEntries(Object.values(JOBB).flatMap((kommando) => kommando.match(/\S+\.test\.ts/g) ?? []).map((fil) => [fil, '\n'])),
};

type Filer = Record<string, string>;
const skriv = (rot: string, filer: Filer): void => {
  for (const [fil, text] of Object.entries(filer)) {
    mkdirSync(dirname(join(rot, fil)), { recursive: true });
    writeFileSync(join(rot, fil), text);
  }
};
const tillfalligMapp = (t: TestContext): string => {
  const rot = mkdtempSync(join(tmpdir(), 'ciplan-'));
  t.after(() => rmSync(rot, { recursive: true, force: true, maxRetries: 5 }));
  return rot;
};

/** Planen i det lilla repot med filerna till. */
function planen(t: TestContext, mer: Filer = {}): (andrade: string[], lasfilen?: string[] | null) => Plan {
  const rot = tillfalligMapp(t);
  const filer = { ...LITET, ...mer };
  skriv(rot, filer);
  const repo = lasRepot(rot, Object.keys(filer));
  return (andrade, lasfilen) => valjJobb(repo, andrade, lasfilen);
}

// ---------------------------------------------------------------------------------------------------------------
// Urvalet

test('ett jobb körs när ändringen ligger i något det läser, i alla led', (t) => {
  const plan = planen(t);
  const fall: [string, string[]][] = [
    // Provet av sidan a startar webben, webben läser bokningen och bokningen läser pengarna.
    ['grund/pengar/index.ts', ['kod', 'bygg', ...DATABASEN, 'klick-sidan-1', 'spelserver']],
    ['grund/bokning/index.ts', ['kod', 'bygg', ...DATABASEN, 'klick-sidan-1', 'spelserver']],
    ['tjanster/server/start.ts', ['kod', 'spelserver']],
    ['tjanster/server/Dockerfile', ['kod', 'spelserver']],
    ['grund/ko/index.ts', ['kod', 'dealerworker']],
    // Kedjan i Python körs i samma avbild, men bara när den själv, containern eller det som den läser ändras.
    ['tjanster/dealerworker/start.ts', ['kod', 'dealerworker']],
    ['tjanster/dealerworker/pythonlikt.ts', ['kod', 'dealerworker']],
    ['tjanster/dealerworker/Dockerfile', ['kod', 'dealerworker', 'pythonkedjan']],
    ['tjanster/dealerworker/prov/avbild.ts', ['kod', 'dealerworker']],
    ['tjanster/dealerworker/steg.ts', ['kod', 'dealerworker', 'pythonkedjan']],
    ['tjanster/dealerworker/python/bygge/ny.py', ['kod', 'dealerworker', 'pythonkedjan']],
    ['ytor/webb/sida.tsx', ['kod', 'bygg', 'klick-sidan-1']],
    ['visning/bild/index.ts', ['kod', 'klick-bordet-1']],
    ['visning/ljud/index.ts', ['kod', 'klick-film']],
    ['prov/databas/kluster.ts', ['kod', ...DATABASEN]],
  ];
  for (const [fil, jobb] of fall) assert.deepEqual(plan([fil]).jobb, jobb, fil);
  assert.deepEqual(plan(['visning/bild/index.ts', 'visning/ljud/index.ts', 'nystart/PLAN.md']).jobb, ['kod', 'klick-bordet-1', 'klick-film']);
  assert.equal(plan(['visning/bild/index.ts']).skal['klick-bordet-1'], 'visning/bild/index.ts');
});

test('varje fil i ett paket som nås räknas, också en ny, en borttagen och en som inte är kod', (t) => {
  const plan = planen(t);
  for (const fil of ['grund/pengar/finns-inte.ts', 'grund/pengar/schema/001.sql', 'grund/pengar/LAS-MIG.md', 'grund/pengar/package.json']) {
    assert.deepEqual(plan([fil]).jobb, plan(['grund/pengar/index.ts']).jobb, fil);
  }
});

test('ett nytt paket kommer med av sig självt', (t) => {
  const plan = planen(t, {
    'grund/ranta/package.json': paket('ranta'),
    'grund/ranta/index.ts': 'export const ranta = 1;\n',
    'grund/pengar/package.json': paket('pengar', ['ranta']),
  });
  assert.deepEqual(plan(['grund/ranta/index.ts']).jobb, plan(['grund/pengar/index.ts']).jobb);
});

test('devDependencies räknas bara när en fil som jobbet når namnger paketet', (t) => {
  // Bokningen har ljudet i devDependencies, men inget databasprov läser det.
  assert.deepEqual(planen(t)(['visning/ljud/index.ts']).jobb, ['kod', 'klick-film']);
  const plan = planen(t, { 'grund/lista/prov/lista.test.ts': "const { ljud } = await import('@scout/ljud');\n" });
  assert.deepEqual(plan(['visning/ljud/index.ts']).databasmappar, ['grund/lista/prov']);
});

test('ett paket utan någon som läser det ger bara kod', (t) => {
  const plan = planen(t, { 'grund/ensam/package.json': paket('ensam'), 'grund/ensam/index.ts': '\n' });
  assert.deepEqual(plan(['grund/ensam/index.ts']).jobb, ['kod']);
});

test('en dörr i prov/klick räknar dörren och inte hela paketet, och en dörr som inte finns räknar allt', (t) => {
  const medDorr = (dorr: string): ReturnType<typeof planen> => planen(t, {
    'prov/klick/package.json': paket('prov-klick', [], { exports: { './docka': './docka/index.ts', './borta': './borta.ts' } }),
    'prov/klick/docka/index.ts': "import './ben.ts';\n",
    'prov/klick/docka/ben.ts': '\n',
    'tjanster/dealerworker/prov/avbild.ts': `import '@scout/prov-klick/${dorr}';\n`,
  });
  const plan = medDorr('docka');
  for (const fil of ['prov/klick/docka/index.ts', 'prov/klick/docka/ben.ts', 'prov/klick/package.json']) assert.ok(plan([fil]).jobb.includes('dealerworker'), fil);
  // prov/klick/start.ts startar webben. Den nås inte genom dockan.
  for (const fil of ['prov/klick/start.ts', 'ytor/webb/sida.tsx']) {
    assert.ok(!plan([fil]).jobb.includes('dealerworker'), fil);
    for (const dorr of ['borta', 'okand']) assert.ok(medDorr(dorr)([fil]).jobb.includes('dealerworker'), `${dorr}: ${fil}`);
  }
});

test('filer, mappar och program som bara står som text räknas', (t) => {
  const fall: [string, string][] = [
    ["new URL('../../../../visning/karta/varlden.json', import.meta.url)", 'visning/karta/varlden.json'],
    ["join(ROT, 'visning/karta/varlden.json')", 'visning/karta/varlden.json'],
    ["spawn(process.execPath, ['visning/karta/rita.ts'])", 'visning/karta/lander.json'],
    ["readdirSync(join(ROT, 'visning/karta'))", 'visning/karta/ny.json'],
    ['readFileSync(join(ROT, `visning/karta/${land}.json`))', 'visning/karta/ny.json'],
    ["await import('@scout/karta/rita')", 'visning/karta/ny.json'],
  ];
  for (const [kod, fil] of fall) {
    const plan = planen(t, {
      'visning/karta/package.json': paket('karta'),
      'visning/karta/varlden.json': '{}',
      'visning/karta/rita.ts': "readFileSync(new URL('./lander.json', import.meta.url));\n",
      'visning/karta/lander.json': '{}',
      'prov/klick/startat/sidan/c.test.ts': `${kod};\n`,
    });
    assert.deepEqual(plan([fil]).jobb, ['kod', 'klick-sidan-3'], kod);
  }
});

test('en fil som läser sin egen mapp utan att namnge den räknar hela mappen', (t) => {
  for (const kod of ['readdirSync(import.meta.dirname)', "readdirSync(new URL('.', import.meta.url))"]) {
    const plan = planen(t, { 'prov/klick/bilder/alla.ts': `${kod};\n`, 'prov/klick/bilder/ett.ts': '\n', 'prov/klick/startat/studion/studion.test.ts': "import '../../bilder/alla.ts';\n" });
    assert.deepEqual(plan(['prov/klick/bilder/ett.ts']).jobb, ['kod', 'klick-studion-1'], kod);
  }
});

test('ett prov räknas bara av jobbet som kör det', (t) => {
  const plan = planen(t);
  assert.deepEqual(plan(['prov/klick/startat/bordet/bord.test.ts']).jobb, ['kod', 'klick-bordet-1']);
  for (const [namn, jobbet] of [['studion', 'klick-studion-1'], ['gra-studion', 'klick-studion-2'], ['uppladdningen', 'klick-studion-2'], ['dealern', 'klick-studion-3'], ['egna-filer', 'klick-studion-4']] as const) {
    assert.deepEqual(plan([`prov/klick/startat/studion/${namn}.test.ts`]).jobb, ['kod', jobbet], namn);
  }
  // Webben och servern läser bokningen, men aldrig dess prov.
  assert.deepEqual(plan(['grund/bokning/prov/b1.test.ts']).jobb, ['kod', ...DATABASEN]);
});

test('i paketen under prov/ räknas en hjälpfil bara av jobben vars prov når den, men allt osäkert av alla', (t) => {
  const plan = planen(t);
  assert.deepEqual(plan(['prov/klick/startat/sidan/hjalp.ts']).jobb, ['kod', 'klick-sidan-2']);
  assert.deepEqual(plan(['prov/klick/start.ts']).jobb, ['kod', 'klick-sidan-1']);
  const klicken = ['kod', ...Object.keys(JOBB).filter((id) => id.startsWith('klick-'))];
  // En borttagen fil syns inte längre i koden, och en fil som inte är kod kan läsas på ett sätt som inte syns.
  for (const fil of ['prov/klick/borttagen.ts', 'prov/klick/package.json', 'prov/klick/bild.json']) assert.deepEqual(plan([fil]).jobb, klicken, fil);
});

test('bara dokument under nystart/ ger bara kod', (t) => {
  const plan = planen(t);
  assert.deepEqual(plan(['nystart/PLAN.md', 'nystart/korfiler/led.mjs']), { jobb: ['kod'], databasmappar: [], skal: {} });
  for (const fil of ['nystart.ts', 'ytor/nystart/sida.tsx', 'package.json']) assert.deepEqual(plan(['nystart/PLAN.md', fil]).jobb, ALLA, fil);
});

test('en fil som inte hör till något paket ger allt, och det gör också en tom lista', (t) => {
  const plan = planen(t);
  for (const fil of ['package.json', 'tsconfig.json', 'vercel.json', '.github/workflows/ci.yml', 'verktyg/ciplan.ts', 'verktyg/prov.ts', 'grund/losfil.ts', 'nymapp/kod.ts', '.dockerignore']) {
    const { jobb, databasmappar, skal } = plan(['nystart/PLAN.md', 'visning/bild/index.ts', fil]);
    assert.deepEqual(jobb, ALLA, fil);
    assert.deepEqual(databasmappar, []);
    assert.equal(skal['bygg'], `${fil} hör inte till något paket`);
  }
  assert.deepEqual(plan([]).jobb, ALLA);
});

test('granser.json och dokument utanför paketen räknas av jobben som namnger dem', (t) => {
  for (const fil of ['granser.json', 'AGENTS.md']) {
    assert.deepEqual(planen(t)([fil]).jobb, ['kod'], fil);
    const plan = planen(t, { 'tjanster/server/start.ts': `readFileSync(new URL('../../${fil}', import.meta.url));\n` });
    assert.deepEqual(plan([fil]).jobb, ['kod', 'spelserver'], fil);
  }
});

test('en ändrad låsfil ger jobben för våra egna paket i den, och annars allt', (t) => {
  const plan = planen(t);
  assert.deepEqual(plan(['package-lock.json'], ['visning/bild']).jobb, ['kod', 'klick-bordet-1']);
  assert.deepEqual(plan(['package-lock.json', 'visning/ljud/index.ts'], ['visning/bild']).jobb, ['kod', 'klick-bordet-1', 'klick-film']);
  assert.deepEqual(plan(['package-lock.json'], null).jobb, ALLA);
  assert.deepEqual(plan(['package-lock.json']).jobb, ALLA);
  // Ett paket som inte finns i repot går inte att följa.
  assert.deepEqual(plan(['package-lock.json'], ['borta']).jobb, ALLA);
});

test('ett jobb vars prov inte hittas är ett fel, aldrig ett jobb som inte behövs', (t) => {
  const rot = tillfalligMapp(t);
  const filer = Object.fromEntries(Object.entries(LITET).filter(([fil]) => !fil.startsWith('prov/klick/startat/film/')));
  skriv(rot, { ...filer, 'prov/klick/startat/film/hjalp.ts': '\n' });
  assert.throws(() => valjJobb(lasRepot(rot, Object.keys(filer)), ['visning/bild/index.ts']), /Planen vet inte vilka prov det här kör: node verktyg\/prov\.ts prov\/klick\/startat\/film/);
});

// ---------------------------------------------------------------------------------------------------------------
// Databasproven

test('bara mapparna med databasprov som berörs körs, och bara i de jobb som får en fil', (t) => {
  const { jobb, databasmappar } = planen(t)(['grund/lista/index.ts']);
  assert.deepEqual(databasmappar, ['grund/lista/prov']);
  assert.deepEqual(jobb, ['kod', 'databas-1']);
});

test('berörs mer än hälften av databasproven körs alla', (t) => {
  const { jobb, databasmappar } = planen(t)(['grund/pengar/index.ts']);
  assert.deepEqual(databasmappar, []);
  assert.ok(DATABASEN.every((id) => jobb.includes(id)));
});

test('ligger ett annat slags prov under mappen, eller har den ett udda namn, körs alla databasprov', (t) => {
  const inuti = planen(t, { 'grund/lista/prov/inre/package.json': paket('inre'), 'grund/lista/prov/inre/inre.test.ts': '\n' });
  const udda = planen(t, { 'grund/lista/[prov] x/udda.test.ts': "import '../index.ts';\n" });
  for (const plan of [inuti, udda]) {
    const { jobb, databasmappar } = plan(['grund/lista/index.ts']);
    assert.deepEqual(databasmappar, []);
    assert.deepEqual(jobb, ['kod', ...DATABASEN]);
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Låsfilen

test('låsfilen: bara rader för våra egna paket går att följa', () => {
  const las = (rader: object, mer: object = {}): string => JSON.stringify({ name: 'scout', lockfileVersion: 3, ...mer, packages: { '': { name: 'scout' }, ...rader } });
  const pengar = { 'grund/pengar': { name: '@scout/pengar' }, 'node_modules/@scout/pengar': { resolved: 'grund/pengar', link: true } };
  const three = { 'node_modules/three': { version: '1.0.0', integrity: 'sha512-a' } };
  const fore = las({ ...pengar, ...three });
  const fall: [string, string, string[] | null][] = [
    ['ett beroende till', las({ ...pengar, ...three, 'grund/pengar': { name: '@scout/pengar', dependencies: { '@scout/ranta': '*' } } }), ['grund/pengar']],
    ['ett nytt eget paket', las({ ...pengar, ...three, 'grund/ranta': {}, 'node_modules/@scout/ranta': { resolved: 'grund/ranta', link: true } }), ['grund/ranta']],
    ['ett borttaget eget paket', las(three), ['grund/pengar']],
    ['ett flyttat paket', las({ ...pengar, ...three, 'node_modules/@scout/pengar': { resolved: 'grund/kassa', link: true } }), ['grund/kassa', 'grund/pengar']],
    ['ingen skillnad', fore, []],
    ['en ny version utifrån', las({ ...pengar, 'node_modules/three': { version: '2.0.0', integrity: 'sha512-b' } }), null],
    ['samma version med en annan summa', las({ ...pengar, 'node_modules/three': { version: '1.0.0', integrity: 'sha512-b' } }), null],
    ['ett paket utifrån under ett eget', las({ ...pengar, ...three, 'grund/pengar/node_modules/three': { version: '2.0.0' } }), null],
    ['ett borttaget paket utifrån', las(pengar), null],
    ['ett eget paket som byts mot ett utifrån', las({ ...pengar, ...three, 'node_modules/@scout/pengar': { version: '1.0.0' } }), null],
    ['roten', las({ ...pengar, ...three, '': { name: 'scout', devDependencies: { three: '1' } } }), null],
    ['formen', las({ ...pengar, ...three }, { lockfileVersion: 4 }), null],
  ];
  for (const [namn, efter, paketen] of fall) assert.deepEqual(lasfilensPaket(fore, efter), paketen, namn);
});

// ---------------------------------------------------------------------------------------------------------------
// Ändringen, ur Git

type Git = (...argument: string[]) => string;
/** Det lilla repot med en basgren och en ändring, sammanslagna som GitHub gör: HEAD har basgrenen som första förälder. */
function sammanslagning(t: TestContext, andra: (rot: string) => void): { rot: string; git: Git } {
  const rot = tillfalligMapp(t);
  const git: Git = (...argument) => {
    const svar = spawnSync('git', ['-c', 'user.name=prov', '-c', 'user.email=prov@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...argument], { cwd: rot, encoding: 'utf8' });
    assert.equal(svar.status, 0, `git ${argument.join(' ')}: ${svar.stderr}`);
    return svar.stdout.trim();
  };
  git('init', '--quiet', '--initial-branch=main');
  skriv(rot, LITET);
  git('add', '-A');
  git('commit', '--quiet', '-m', 'bas');
  git('checkout', '--quiet', '-b', 'pr');
  andra(rot);
  git('add', '-A');
  git('commit', '--quiet', '-m', 'ändring');
  git('checkout', '--quiet', 'main');
  // Det som main har fått under tiden är inte PR:ens ändring.
  skriv(rot, { 'grund/pengar/annat.ts': 'export const b = 2;\n' });
  git('add', '-A');
  git('commit', '--quiet', '-m', 'main går vidare');
  git('merge', '--quiet', '--no-ff', '-m', 'sammanslagning', 'pr');
  return { rot, git };
}

const PR: Handelse = { namn: 'pull_request', bas: 'main', gren: 'refs/pull/7/merge', fore: undefined };
const push = (fore: string | undefined): Handelse => ({ namn: 'push', bas: '', gren: 'refs/heads/main', fore });
const planFor = (rot: string, handelse: Handelse): string[] => planera(rot, () => handelse).jobb;
const nyBild = (rot: string): void => skriv(rot, { 'visning/bild/index.ts': 'export const bild = 2;\n' });
const nyPlan = (rot: string): void => skriv(rot, { 'nystart/PLAN.md': 'ny plan\n' });

test('en PR mot main ger jobben för PR:ens egen ändring, också när main har gått vidare', (t) => {
  const { rot } = sammanslagning(t, nyBild);
  assert.deepEqual(andradeFiler(rot, PR), ['visning/bild/index.ts']);
  assert.deepEqual(planFor(rot, PR), ['kod', 'klick-bordet-1']);
  assert.deepEqual(planFor(sammanslagning(t, nyPlan).rot, PR), ['kod']);
});

test('en flyttad fil räknas där den låg och där den hamnar', (t) => {
  const { rot } = sammanslagning(t, (mapp) => renameSync(join(mapp, 'visning/ljud/index.ts'), join(mapp, 'visning/bild/ljud.ts')));
  assert.deepEqual(planFor(rot, PR), ['kod', 'klick-bordet-1', 'klick-film']);
  const { rot: ut } = sammanslagning(t, (mapp) => renameSync(join(mapp, 'nystart/PLAN.md'), join(mapp, 'visning/bild/PLAN.md')));
  assert.deepEqual(planFor(ut, PR), ['kod', 'klick-bordet-1']);
});

test('en PR mot en annan gren än main ger allt, också när den bara ändrar dokument', (t) => {
  const { rot } = sammanslagning(t, nyPlan);
  for (const bas of ['jakob/kod', 'Main', 'main ', 'refs/heads/main', '', undefined]) assert.deepEqual(planFor(rot, { ...PR, bas }), ALLA, bas);
});

test('en mergad PR på main riktas mot main före mergen', (t) => {
  const { rot, git } = sammanslagning(t, nyBild);
  assert.deepEqual(planFor(rot, push(git('rev-parse', 'HEAD^1'))), ['kod', 'klick-bordet-1']);
});

test('allt annat på main ger allt', (t) => {
  const { rot, git } = sammanslagning(t, nyBild);
  const [forsta, andra] = [git('rev-parse', 'HEAD^1'), git('rev-parse', 'HEAD^2')];
  // Flera commits i samma push: main stod inte där före pushen, och de andra syns inte i skillnaden.
  for (const fore of [git('rev-parse', 'HEAD^1^1'), andra, '0'.repeat(40), '', undefined]) assert.deepEqual(planFor(rot, push(fore)), ALLA, fore);
  assert.deepEqual(planFor(rot, { ...push(forsta), gren: 'refs/heads/annan' }), ALLA);
  // En vanlig commit.
  nyPlan(rot);
  const innan = git('rev-parse', 'HEAD');
  git('commit', '--quiet', '-am', 'direkt på main');
  assert.deepEqual(planFor(rot, push(innan)), ALLA);
  assert.deepEqual(planFor(rot, PR), ALLA);
});

test('en sammanslagning av fler än två grenar ger allt', (t) => {
  const { rot, git } = sammanslagning(t, nyBild);
  git('reset', '--quiet', '--hard', 'HEAD^1');
  git('checkout', '--quiet', '-b', 'tredje');
  nyPlan(rot);
  git('commit', '--quiet', '-am', 'tredje');
  git('checkout', '--quiet', 'main');
  const fore = git('rev-parse', 'HEAD');
  git('merge', '--quiet', '--no-ff', '-m', 'tre föräldrar', 'pr', 'tredje');
  assert.equal(git('rev-list', '--parents', '-n', '1', 'HEAD').split(' ').length, 4);
  assert.deepEqual(planFor(rot, push(fore)), ALLA);
  assert.deepEqual(planFor(rot, PR), ALLA);
});

test('för hand, en okänd händelse och en mapp utanför Git ger allt', (t) => {
  const { rot, git } = sammanslagning(t, nyPlan);
  for (const namn of ['workflow_dispatch', 'schedule', 'pull_request_target', '', undefined]) assert.deepEqual(planFor(rot, { ...PR, namn, fore: git('rev-parse', 'HEAD^1') }), ALLA, namn);
  const utanfor = tillfalligMapp(t);
  writeFileSync(join(utanfor, '.git'), 'inget repo\n');
  assert.deepEqual(planFor(utanfor, PR), ALLA);
});

test('ett fel i planen ger allt, och felet står i skälet', (t) => {
  const { rot } = sammanslagning(t, nyPlan);
  const kastar = planera(rot, () => { throw new Error('händelsen gick inte att läsa'); });
  assert.deepEqual(kastar.jobb, ALLA);
  assert.equal(kastar.skal['bygg'], 'fel i planen: händelsen gick inte att läsa');
  const trasig = sammanslagning(t, (mapp) => skriv(mapp, { 'visning/bild/package.json': '{' }));
  assert.deepEqual(planFor(trasig.rot, PR), ALLA);
});

test('låsfilen jämförs mellan basen och sammanslagningen', (t) => {
  const las = (rader: object): string => JSON.stringify({ packages: rader });
  const egen = sammanslagning(t, (mapp) => skriv(mapp, { 'package-lock.json': las({ 'visning/bild': {} }) }));
  // Filen är ny, så det finns inget att jämföra med.
  assert.deepEqual(planFor(egen.rot, PR), ALLA);
  egen.git('checkout', '--quiet', '-b', 'nasta');
  skriv(egen.rot, { 'package-lock.json': las({ 'visning/bild': { dependencies: {} } }) });
  egen.git('commit', '--quiet', '-am', 'eget paket');
  egen.git('checkout', '--quiet', 'main');
  egen.git('merge', '--quiet', '--no-ff', '-m', 'nästa', 'nasta');
  assert.deepEqual(planFor(egen.rot, PR), ['kod', 'klick-bordet-1']);
});

/** Kör programmet som jobbet plan gör, i en hämtning med två commits. */
function kor(t: TestContext, rot: string, miljo: Record<string, string>): { slutkod: number | null; logg: string; svar: string } {
  const mapp = tillfalligMapp(t);
  const hamtad = join(mapp, 'repo');
  assert.equal(spawnSync('git', ['clone', '--quiet', '--depth', '2', '-c', 'core.autocrlf=false', pathToFileURL(rot).href, hamtad]).status, 0);
  writeFileSync(join(mapp, 'svar'), '');
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const { status, stdout, stderr } = spawnSync(process.execPath, [PROGRAM], {
    cwd: hamtad, encoding: 'utf8',
    env: { ...env, GITHUB_OUTPUT: join(mapp, 'svar'), GITHUB_EVENT_NAME: '', GITHUB_BASE_REF: '', GITHUB_REF: '', GITHUB_EVENT_PATH: '', ...miljo },
  });
  return { slutkod: status, logg: stdout + stderr, svar: readFileSync(join(mapp, 'svar'), 'utf8') };
}

test('programmet skriver svaret till GitHub och skälen i loggen', (t) => {
  const { rot, git } = sammanslagning(t, (mapp) => skriv(mapp, { 'grund/lista/index.ts': 'export const lista = [1];\n' }));
  const vantat = 'jobb=["kod","databas-1"]\ndatabasmappar=grund/lista/prov\n';
  const iPr = kor(t, rot, { GITHUB_EVENT_NAME: 'pull_request', GITHUB_BASE_REF: 'main', GITHUB_REF: 'refs/pull/7/merge' });
  assert.equal(iPr.slutkod, 0, iPr.logg);
  assert.equal(iPr.svar, vantat);
  assert.match(iPr.logg, /^kod: körs alltid\nbygg: behövs inte\ndatabas-1: körs, grund\/lista\/index\.ts\n/);
  assert.match(iPr.logg, /^Databasproven i: grund\/lista\/prov$/m);

  const handelse = join(tillfalligMapp(t), 'handelse.json');
  writeFileSync(handelse, JSON.stringify({ before: git('rev-parse', 'HEAD^1') }));
  const paMain = { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_PATH: handelse };
  assert.equal(kor(t, rot, paMain).svar, vantat);

  const allt = `jobb=${JSON.stringify(ALLA)}\ndatabasmappar=\n`;
  assert.equal(kor(t, rot, { GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REF: 'refs/heads/main' }).svar, allt);
  writeFileSync(handelse, 'inte json');
  const trasig = kor(t, rot, paMain);
  assert.equal(trasig.slutkod, 0, trasig.logg);
  assert.equal(trasig.svar, allt);
  assert.match(trasig.logg, /^bygg: körs, fel i planen: /m);
});

// ---------------------------------------------------------------------------------------------------------------
// Det riktiga repot

const repot = lasRepot(REPOT);

// Planen räknar delarna själv, eftersom köraren behöver npm ci. Skiljer de sig åt får ett jobb noll filer eller fel filer.
test('planen och databaskörarens egen sökning ger samma filer, för alla och för mapparna i en plan', () => {
  const planer = [...repot.paket.keys()].map((mapp) => ({ mapp, ...valjJobb(repot, [`${mapp}/package.json`]) })).filter(({ jobb }) => jobb.some((id) => id.startsWith('databas-')));
  // Körarna ligger i olika paket och läser inte varandra, så den andra får svara själv.
  const kod = "const { hittaDatabasprov } = await import('./prov/databas/kor.ts');\nconsole.log(JSON.stringify(JSON.parse(process.argv[1]).map((mappar) => hittaDatabasprov('.', mappar))));";
  const svar = spawnSync(process.execPath, ['--input-type=module', '-e', kod, JSON.stringify([[], ...planer.map((plan) => plan.databasmappar)])], { cwd: REPOT, encoding: 'utf8' });
  assert.equal(svar.status, 0, svar.stderr);
  const [alla, ...urval] = JSON.parse(svar.stdout) as string[][];
  assert.deepEqual(repot.databasproven(), alla);
  assert.ok(planer.some((plan) => plan.databasmappar.length > 0) && planer.some((plan) => plan.databasmappar.length === 0));
  for (const [i, { mapp, jobb }] of planer.entries()) {
    const filer = urval[i] ?? [];
    assert.ok(filer.every((fil) => alla?.includes(fil)), mapp);
    assert.deepEqual(jobb.filter((id) => id.startsWith('databas-')), DATABASEN.filter((_, del) => (valjDel(filer, `${del + 1}/4`) ?? []).length > 0), mapp);
  }
});

/**
 * Filer som går upp ur sitt paket utan att säga vart, och alltså kan läsa något som planen inte ser. Alla är lästa: de
 * hittar repots rot, och det de sedan läser står med hela sökvägen eller hör ändå till jobbet.
 */
const GAR_UPP = [
  'grund/slump/stickprov.ts',
  'prov/databas/kluster.test.ts',
  'prov/databas/kor.test.ts',
  'prov/databas/kor.ts',
  'prov/klick/startprogram/bygget.ts',
  'tjanster/dealerworker/jobb/latt-bord.ts',
  'tjanster/dealerworker/jobb/startinnehall.ts',
  'tjanster/dealerworker/miljo.ts',
  'tjanster/dealerworker/prov/avbild.ts',
  'tjanster/dealerworker/prov/miljo.test.ts',
  'tjanster/dealerworker/prov/tung-docka.ts',
  'tjanster/spelserver/karnsumma.ts',
  'verktyg/avbild.ts',
  'verktyg/repo.ts',
  'ytor/studio/next.config.ts',
  'ytor/webb/next.config.ts',
];

test('ingen ny fil läser något utanför sitt paket utan att planen ser det', () => {
  const hittade = new Set(Object.values(JOBB).flatMap((kommando) => [...jobbetLaser(repot, kommando).filer].filter((fil) => repot.namnger(fil).rot)));
  assert.deepEqual([...hittade].sort(), GAR_UPP, "Skriv hela sökvägen i en sträng, som '../../grund/bolag/index.ts', eller läs filen och lägg den i GAR_UPP.");
});
