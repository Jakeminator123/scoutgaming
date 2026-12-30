import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { hittaDatabasprov, korProvfiler, valjDel } from './kor.ts';

const REPO = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const GRONT = `import test from 'node:test'; test('grönt', () => {});`;

function trad(t: TestContext, filer: Record<string, string>): string {
  const rot = mkdtempSync(join(tmpdir(), 'scout-kor-'));
  t.after(() => rmSync(rot, { recursive: true, force: true, maxRetries: 5 }));
  for (const [fil, text] of Object.entries(filer)) {
    mkdirSync(dirname(join(rot, fil)), { recursive: true });
    writeFileSync(join(rot, fil), text);
  }
  return rot;
}
const paket = (namn: string, falt?: string): string =>
  JSON.stringify({ name: namn, ...(falt ? { [falt]: { '@scout/prov-databas': '0.0.0' } } : {}) });

test('utan mapp körs varje paket som använder provdatabasen, och provdatabasen själv', (t) => {
  const rot = trad(t, {
    'package.json': paket('roten'),
    'prov/databas/package.json': paket('@scout/prov-databas'),
    'prov/databas/a.test.ts': GRONT,
    'grund/x/package.json': paket('@scout/grund-x', 'devDependencies'),
    'grund/x/prov/djupt/b.test.ts': GRONT,
    'grund/x/hjalp.ts': '',
    'grund/x/node_modules/y/c.test.ts': GRONT,
    'grund/x/klient/package.json': paket('@scout/klient'),
    'grund/x/klient/d.test.ts': GRONT,
    'grund/utan/package.json': paket('@scout/grund-utan'),
    'grund/utan/e.test.ts': GRONT,
  });
  assert.deepEqual(hittaDatabasprov(rot), ['grund/x/prov/djupt/b.test.ts', 'prov/databas/a.test.ts']);
  assert.deepEqual(hittaDatabasprov(rot, ['grund/x/', 'grund\\x\\prov']), ['grund/x/klient/d.test.ts', 'grund/x/prov/djupt/b.test.ts']);
});

test('i repot hittar köraren sina egna prov och databasens', () => {
  const filer = hittaDatabasprov(REPO);
  assert.equal(new Set(filer).size, filer.length);
  assert.ok(filer.includes('prov/databas/kor.test.ts'));
  assert.ok(filer.some((fil) => fil.startsWith('grund/databas/')));
});

test('en mapp utanför repot, ett val, en okänd mapp och en mapp utan prov nekas', (t) => {
  const rot = trad(t, { 'grund/x/a.test.ts': GRONT, 'grund/tom/hjalp.ts': '', 'node_modules/y/b.test.ts': GRONT });
  for (const mapp of ['../annat', 'grund/../../annat', '/grund/x', 'C:\\grund', '--help', '', 'node_modules/y']) {
    assert.throws(() => hittaDatabasprov(rot, [mapp]), /Ogiltig mapp/, mapp);
  }
  assert.throws(() => hittaDatabasprov(rot, ['grund/finns-inte']), /finns inte/);
  assert.throws(() => hittaDatabasprov(rot, ['grund/x/a.test.ts']), /finns inte/, 'en fil är ingen mapp');
  assert.throws(() => hittaDatabasprov(rot, ['grund/x', 'grund/tom']), /inga provfiler i grund\/tom/);
  assert.throws(() => hittaDatabasprov(rot), /Hittade inga databasprov/, 'noll filer är ett fel');
});

test('en hel körning ger talen, och ett tecken i mappens namn gömmer ingen fil', async (t) => {
  const rot = trad(t, { 'a/[bord]/a.test.ts': GRONT, 'a/b.test.ts': GRONT });
  assert.deepEqual(await korProvfiler(rot, ['a/[bord]/a.test.ts', 'a/b.test.ts'], { tyst: true }),
    { tests: 2, pass: 2, fail: 0, cancelled: 0, skipped: 0, todo: 0 });
  await assert.rejects(korProvfiler(rot, []), /Inga provfiler/);
});

test('ett överhoppat, ett todo, ett rött och en fil utan prov fäller en riktig körning', async (t) => {
  const prov = (rad: string): string => `import test from 'node:test'; test('grönt', () => {}); ${rad}`;
  const rot = trad(t, {
    'skip.test.ts': prov(`test('x', { skip: 'ingen databas' }, () => {});`),
    'svit.test.ts': prov(`test.describe('x', { skip: true }, () => { test('y', () => {}); });`),
    'todo.test.ts': prov(`test.todo('x');`),
    'rott.test.ts': prov(`test('x', () => { throw new Error('rött'); });`),
    'avbrutet.test.ts': prov(`test('x', { timeout: 50 }, () => new Promise((klar) => setTimeout(klar, 5_000)));`),
    'tom.test.ts': 'export {};',
    'tomsvit.test.ts': `import test from 'node:test'; test.describe('x', () => {});`,
  });
  for (const [fil, fel] of [
    ['skip.test.ts', /"skipped":1/], ['svit.test.ts', /svit\.test\.ts: x hoppas över/], ['todo.test.ts', /"todo":1/],
    ['rott.test.ts', /"fail":1/], ['avbrutet.test.ts', /"cancelled":[1-9]/],
    ['tom.test.ts', /tom\.test\.ts: saknar prov/], ['tomsvit.test.ts', /tomsvit\.test\.ts: saknar prov/],
  ] as const) {
    await assert.rejects(korProvfiler(rot, [fil], { tyst: true }), fel, fil);
  }
});

test('en fil som avslutar sig i förtid är ett fel, fast slutkoden är 0 och ett prov hann bli grönt', async (t) => {
  const rot = trad(t, {
    'gront.test.ts': GRONT,
    'mitt-i.test.ts': `${GRONT} setImmediate(() => process.exit(0));
      test('hinner aldrig falla', async () => { await new Promise((klar) => setTimeout(klar, 200)); throw new Error('rött'); });`,
    'i-stadningen.test.ts': `import test, { after } from 'node:test'; test('grönt', () => {}); after(() => process.exit(0));`,
  });
  for (const fil of ['mitt-i.test.ts', 'i-stadningen.test.ts']) {
    await assert.rejects(korProvfiler(rot, ['gront.test.ts', fil], { tyst: true }), (fel: Error) => {
      assert.match(fel.message, new RegExp(`${fil.replace('.', '\\.')}: .*avslutades innan alla prov var klara`));
      assert.doesNotMatch(fel.message, /gront\.test\.ts/, 'bara filen som avslutade sig får skulden');
      return true;
    }, fil);
  }
});

test('det som ett prov skriver ut räknas aldrig som utfallet', async (t) => {
  const falskt = ['tests 9', 'pass 9', 'fail 0', 'cancelled 0', 'skipped 0', 'todo 0'];
  const rot = trad(t, {
    'skriver.test.ts': `import test from 'node:test';
      console.log(${JSON.stringify([...falskt, ...falskt.map((rad) => `# ${rad}`)].join('\n'))});
      test('x', { skip: 'ingen databas' }, () => {});`,
  });
  await assert.rejects(korProvfiler(rot, ['skriver.test.ts'], { tyst: true }), /"tests":1,"pass":0,.*"skipped":1/);
});

test('utan databas blir ett databasprov rött, aldrig överhoppat', async (t) => {
  const dorr = new URL('./index.ts', import.meta.url).href;
  const rot = trad(t, {
    'db.test.ts': `import test from 'node:test'; import { nyProvdatabas } from ${JSON.stringify(dorr)};
      test('behöver databasen', async (t) => { await nyProvdatabas(t); });`,
    // En server som inte svarar: porten 1 på den egna datorn.
    'dott.json': JSON.stringify({ port: 1, ca: '', losenord: { provadmin: 'x', provagare: 'x' } }),
  });
  for (const nyckelfil of ['saknas.json', 'dott.json']) {
    await assert.rejects(
      korProvfiler(rot, ['db.test.ts'], { tyst: true, miljo: { SCOUT_PROVKLUSTER: join(rot, nyckelfil) } }),
      /"pass":0,"fail":1,"cancelled":0,"skipped":0/, nyckelfil,
    );
  }
});

test('delarna tar tillsammans varje fil precis en gång, och en trasig eller tom del är ett fel', () => {
  const filer = hittaDatabasprov(REPO);
  for (const n of [1, 2, 3, 4, 7]) {
    const delar = Array.from({ length: n }, (_, i) => valjDel(filer, `${i + 1}/${n}`));
    assert.deepEqual(delar.flat().sort(), filer, `${n} delar`);
    assert.ok(Math.max(...delar.map((del) => del.length)) - Math.min(...delar.map((del) => del.length)) <= 1, `${n} delar`);
  }
  for (const del of ['', '0/4', '5/4', '1/0', '1', '1/4/2', ' 1/4', '-1/4', '1/100', 'a/b']) assert.throws(() => valjDel(filer, del), /Ogiltig del/, del);
  assert.throws(() => valjDel(['a.test.ts'], '2/2'), /har inga provfiler/);
});
