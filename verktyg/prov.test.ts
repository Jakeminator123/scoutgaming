import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { hittaProv, valjDel } from './prov.ts';

const REPO = join(import.meta.dirname, '..');
const PROV = join(import.meta.dirname, 'prov.ts');
const GRONT = "import { test } from 'node:test';\ntest('går', () => {});\n";
const ROTT = "import { test } from 'node:test';\ntest('faller', () => { throw new Error('avsiktligt'); });\n";

const kor = (filer: Record<string, string>, ...argument: string[]) => korFil(PROV, filer, ...argument);

/** Kör ett program i en tillfällig mapp med filerna. */
function korFil(program: string, filer: Record<string, string>, ...argument: string[]): { slutkod: number | null; text: string } {
  const rot = mkdtempSync(join(tmpdir(), 'prov-'));
  try {
    writeFileSync(join(rot, 'package.json'), '{"type":"module"}');
    for (const [fil, innehall] of Object.entries(filer)) {
      mkdirSync(join(rot, dirname(fil)), { recursive: true });
      writeFileSync(join(rot, fil), innehall);
    }
    // Den här variabeln gör att en node --test inne i ett prov alltid slutar med kod 0.
    const { NODE_TEST_CONTEXT: _, ...env } = process.env;
    const svar = spawnSync(process.execPath, [program, ...argument], { cwd: rot, env, encoding: 'utf8', timeout: 60_000 });
    return { slutkod: svar.status, text: svar.stdout + svar.stderr };
  } finally {
    rmSync(rot, { recursive: true, force: true, maxRetries: 5 });
  }
}

test('noll provfiler är ett fel, också när de finns i mappar som inte räknas', () => {
  const svar = kor({ 'a/kod.ts': '', 'nystart/x.test.ts': GRONT, 'a/node_modules/x.test.ts': GRONT, 'a/dist/x.test.ts': GRONT });
  assert.equal(svar.slutkod, 1);
  assert.match(svar.text, /Hittade inga provfiler/);
});

test('en prov/ utan provfil är ett fel, fast andra mappar har prov', () => {
  const svar = kor({ 'a/prov/regler.tset.ts': GRONT, 'b/prov/regler.test.ts': GRONT });
  assert.equal(svar.slutkod, 1);
  assert.match(svar.text, /a\/prov\/ har ingen provfil/);
  assert.doesNotMatch(svar.text, /b\/prov/);
});

test('en felstavad provfil är ett fel, också bredvid koden och bredvid ett rätt stavat prov', () => {
  for (const namn of ['kassa.tset.ts', 'kassa.tests.ts', 'kassa.spec.ts', 'kassa.test.mts', 'kassa.test.tsx', 'kassa.Test.ts', 'kassa.ts']) {
    const svar = kor({ 'a/regler.test.ts': GRONT, [`a/${namn}`]: ROTT });
    assert.equal(svar.slutkod, 1, namn);
    assert.ok(svar.text.includes(`a/${namn} har prov men körs inte`), svar.text);
  }
  // En hjälpfil får städa efter sig utan att vara ett prov.
  const hjalp = "import { after, type TestContext } from 'node:test';\nexport const stada = (_: TestContext) => after(() => {});\n";
  assert.equal(kor({ 'a/regler.test.ts': GRONT, 'a/hjalp.ts': hjalp }).slutkod, 0);
});

test('en provfil som inte kör något prov är ett fel, fast Node säger att den är grön', () => {
  const importen = "import { describe, test } from 'node:test';\n";
  for (const [kod, skal] of [
    ['export {};\n', /a\.test\.ts: inget prov gick igenom/],
    [`${importen}process.exit(0);\ntest('når aldrig hit', () => {});\n`, /a\.test\.ts: inget prov gick igenom/],
    [`${importen}describe('tom svit', () => {});\n`, /a\.test\.ts: inget prov gick igenom/],
    [`${GRONT}test.skip('hoppas', () => {});\n`, /a\.test\.ts: hoppas: provet hoppas över/],
    [`${GRONT}test('hoppas', { skip: 'skäl' }, () => {});\n`, /a\.test\.ts: hoppas: provet hoppas över/],
    [`${GRONT}test.todo('senare', () => { throw new Error(); });\n`, /a\.test\.ts: senare: provet hoppas över/],
  ] as const) {
    const svar = kor({ 'a.test.ts': kod, 'b.test.ts': GRONT });
    assert.equal(svar.slutkod, 1, kod);
    assert.match(svar.text, skal);
    assert.doesNotMatch(svar.text, /b\.test\.ts/);
  }
});

test('en fil som hänger avbryts och får ett namn', () => {
  const svar = korFil('start.ts', {
    'a.test.ts': "import { test } from 'node:test';\ntest('väntar', () => new Promise(() => { setInterval(() => {}, 1000); }));\n",
    'start.ts': `import { korProv } from ${JSON.stringify(pathToFileURL(PROV).href)};\nconsole.log('FEL', (await korProv(['a.test.ts'], 1000)).join());\n`,
  });
  assert.equal(svar.slutkod, 0, svar.text);
  assert.match(svar.text, /^FEL a\.test\.ts: .*rött/m);
});

test('ett filter som gömmer proven är ett fel', () => {
  process.env.NODE_OPTIONS = '--test-name-pattern=finnsinte';
  try {
    assert.equal(kor({ 'a.test.ts': GRONT }).slutkod, 1);
  } finally {
    delete process.env.NODE_OPTIONS;
  }
});

test('bara provet av varje commit får hoppas över', () => {
  const namn = 'repot: storlek och filtyper i varje commit i PR:en';
  const kod = `${GRONT}test('${namn}', { skip: 'ingen basgren är känd' }, () => {});\n`;
  assert.equal(kor({ 'verktyg/repo.test.ts': kod }).slutkod, 0);
  assert.equal(kor({ 'verktyg/annan.test.ts': kod }).slutkod, 1);
});

test('utan mapp körs inte proven i prov/klick/startat, men de nämns och formen prövas ändå', () => {
  const filer = { 'a/x.test.ts': GRONT, 'prov/klick/y.test.ts': GRONT, 'prov/klick/startat/z.test.ts': ROTT };
  const svar = kor(filer);
  assert.equal(svar.slutkod, 0, svar.text);
  assert.doesNotMatch(svar.text, /faller/);
  assert.match(svar.text, /prov\/klick\/startat\/ som inte körs här: 1\. De körs med: node verktyg\/prov\.ts prov\/klick\n/);
  // Resten av prov/klick körs alltid, och en körning där inget blir kvar är inte grön.
  assert.equal(kor({ ...filer, 'prov/klick/y.test.ts': ROTT }).slutkod, 1);
  assert.equal(kor({ 'prov/klick/startat/z.test.ts': GRONT }).slutkod, 1);
  const felstavad = kor({ ...filer, 'prov/klick/startat/z.tset.ts': GRONT });
  assert.equal(felstavad.slutkod, 1);
  assert.match(felstavad.text, /prov\/klick\/startat\/z\.tset\.ts har prov men körs inte/);
  assert.match(kor({ ...filer, 'prov/klick/startat/prov/hjalp.ts': '' }).text, /startat\/prov\/ har ingen provfil/);
});

test('med mapp körs proven i prov/klick/startat, och ett rött prov ger rött', () => {
  const filer = { 'prov/klick/y.test.ts': GRONT, 'prov/klick/startat/z.test.ts': ROTT };
  for (const mapp of ['prov/klick', 'prov/klick/startat', '.']) {
    const svar = kor(filer, mapp);
    assert.equal(svar.slutkod, 1, mapp);
    assert.match(svar.text, /avsiktligt/);
    assert.doesNotMatch(svar.text, /körs inte här/);
  }
  assert.equal(kor({ ...filer, 'prov/klick/startat/z.test.ts': GRONT }, 'prov/klick').slutkod, 0);
});

test('slutkoden följer proven, och ett argument begränsar körningen till en mapp', () => {
  const filer = { 'a/prov/x.test.ts': GRONT, 'b/[bord]/(spelare)/y.test.ts': ROTT };
  assert.equal(kor(filer, 'a').slutkod, 0);
  assert.equal(kor(filer, 'b').slutkod, 1);
  const alla = kor(filer);
  assert.equal(alla.slutkod, 1);
  assert.match(alla.text, /går/);
  assert.match(alla.text, /avsiktligt/);
  assert.equal(kor(filer, 'finns-inte').slutkod, 1);
});

const paket = (namn: string, falt = 'x'): string => JSON.stringify({ name: namn, type: 'module', [falt]: { '@scout/prov-databas': '*' } });

test('utan mapp körs inga prov som behöver provdatabasen, men felen i mapparna syns ändå', () => {
  const filer = {
    'prov/databas/package.json': paket('@scout/prov-databas'),
    'prov/databas/kluster.test.ts': ROTT,
    'grund/a/package.json': paket('@scout/grund-a', 'devDependencies'),
    'grund/a/prov/djupt/a.test.ts': ROTT,
    'grund/b/package.json': paket('@scout/grund-b', 'dependencies'),
    'grund/b/b.test.ts': ROTT,
    'verktyg/v.test.ts': GRONT,
  };
  const svar = kor(filer);
  assert.equal(svar.slutkod, 0, svar.text);
  assert.match(svar.text, /3 provfiler .*node prov\/databas\/kor\.ts/);
  assert.equal(kor(filer, 'grund/a').slutkod, 1, 'en mapp som anges körs alltid');
  assert.match(kor({ ...filer, 'grund/a/b.spec.ts': GRONT }).text, /grund\/a\/b\.spec\.ts har prov men körs inte/);
  // Ett paket inne i ett annat svarar för sig: prov/databas/kor.ts tar inte klienten.
  const klient = { 'grund/a/klient/package.json': paket('@scout/klient'), 'grund/a/klient/k.test.ts': ROTT };
  assert.match(kor({ ...filer, ...klient }).text, /grund\/a\/klient\/k\.test\.ts: faller: rött/);
});

test('varje provfil i repot har precis en körare', () => {
  const rot = REPO.replaceAll('\\', '/');
  const { filer, egna } = hittaProv(rot);
  // Körarna ligger i olika paket och läser inte varandra, så den andra får svara själv.
  const kod = "const { hittaDatabasprov } = await import('./prov/databas/kor.ts');\nconsole.log(JSON.stringify(hittaDatabasprov('.')));";
  const svar = spawnSync(process.execPath, ['--input-type=module', '-e', kod], { cwd: rot, encoding: 'utf8' });
  assert.equal(svar.status, 0, svar.stderr);
  assert.deepEqual(JSON.parse(svar.stdout), egna);
  // En provfil som bara har hoppats över av båda saknas i den hela listan.
  assert.deepEqual([...filer, ...egna].sort(), hittaProv(rot, '.').filer);
});

test('mer än en mapp nekas, i stället för att bara den första körs', () => {
  const svar = kor({ 'a/x.test.ts': GRONT, 'b/y.test.ts': ROTT }, 'a', 'b');
  assert.equal(svar.slutkod, 1);
  assert.match(svar.text, /högst en mapp/);
  assert.doesNotMatch(svar.text, /går/);
});

test('med provfiler körs precis de, och en fil som inte finns eller inte är en provfil nekas', () => {
  const filer = { 'a/x.test.ts': GRONT, 'a/y.test.ts': ROTT, 'a/z.test.ts': GRONT, 'a/kod.ts': '' };
  for (const valda of [['a/x.test.ts'], ['a/z.test.ts', 'a/x.test.ts']]) {
    const svar = kor(filer, ...valda);
    assert.equal(svar.slutkod, 0, svar.text);
    assert.match(svar.text, new RegExp(`^ℹ tests ${valda.length}$`, 'm'));
  }
  assert.equal(kor(filer, 'a/x.test.ts', 'a/y.test.ts').slutkod, 1);
  for (const valda of [['a/borta.test.ts'], ['a/x.test.ts', 'a/borta.test.ts'], ['a/x.test.ts', 'a/kod.ts'], ['a/x.test.ts', 'a']]) {
    const svar = kor(filer, ...valda);
    assert.equal(svar.slutkod, 1, valda.join(' '));
    assert.doesNotMatch(svar.text, /går/, valda.join(' '));
  }
});

test('med --del körs var n:te fil i mappen, och delarna tar tillsammans varje fil en gång', () => {
  const filer = { 'a/x.test.ts': GRONT, 'a/y.test.ts': ROTT, 'a/z.test.ts': GRONT };
  const forsta = kor(filer, 'a', '--del', '1/2');
  assert.equal(forsta.slutkod, 0, forsta.text);
  assert.match(forsta.text, /Del 1\/2: 2 av 3 provfiler/);
  const andra = kor(filer, 'a', '--del', '2/2');
  assert.equal(andra.slutkod, 1);
  assert.match(andra.text, /avsiktligt/);
  const namn = ['a', 'b', 'c', 'd', 'e'];
  for (const n of [1, 2, 3, 5]) assert.deepEqual(Array.from({ length: n }, (_, i) => valjDel(namn, `${i + 1}/${n}`) ?? []).flat().sort(), namn);
});

test('en trasig del, en tom del och en flagga utan mapp nekas, i stället för att allt eller inget körs', () => {
  const filer = { 'a/x.test.ts': GRONT };
  for (const argument of [['a', '--del'], ['a', '--del', '0/2'], ['a', '--del', '3/2'], ['a', '--del', '2/2'], ['a', '--annat', '1/2'], ['--del', '1/2'], ['a', '--del', '1/2', 'b']]) {
    const svar = kor(filer, ...argument);
    assert.equal(svar.slutkod, 1, argument.join(' '));
    assert.doesNotMatch(svar.text, /går/, argument.join(' '));
  }
  for (const del of ['', '0/2', '3/2', '1', 'a/b']) assert.equal(valjDel(['a'], del), null, del);
});
