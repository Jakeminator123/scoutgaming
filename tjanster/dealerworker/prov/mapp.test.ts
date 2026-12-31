// Mapparna på en riktig disk. Allt ligger i datorns tillfälliga mapp och tas bort efteråt.
import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';
import { oppnaMappar } from '../mapp.ts';
import { Startfel } from '../miljo.ts';
import { Jobbstopp, type Mappar } from '../typer.ts';

const A = '00000000-0000-4000-8000-0000000000aa';
const B = '00000000-0000-4000-8000-0000000000bb';
const KODEN = pathToFileURL(join(import.meta.dirname, '../mapp.ts')).href;

/** En tom plats. rot är mappen som dealerworkern får, och bredvid den kan en länk peka ut. */
async function plats(t: TestContext): Promise<{ yta: string; rot: string; jobb: string }> {
  const yta = await realpath(await mkdtemp(join(tmpdir(), 'scout-mapp-')));
  t.after(() => rm(yta, { recursive: true, force: true, maxRetries: 5 }));
  return { yta, rot: join(yta, 'rot'), jobb: join(yta, 'rot', 'jobb') };
}

async function oppna(t: TestContext, rot: string): Promise<Mappar> {
  const mappar = await oppnaMappar(rot);
  t.after(() => mappar.slapp());
  return mappar;
}

/** En riktig process. Svaret kommer när den har skrivit sin första rad. */
async function starta(t: TestContext, kod: string, val: { cwd?: string; arg?: string }): Promise<{ process: ChildProcess; rad: string }> {
  const process_ = spawn(process.execPath, ['--input-type=module', '-e', `${kod}; setInterval(() => {}, 1000)`, val.arg ?? ''], {
    cwd: val.cwd, stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(() => doda(process_));
  const [rad] = (await once(process_.stdout!, 'data')) as [Buffer];
  return { process: process_, rad: rad.toString().trim() };
}

async function doda(barn: ChildProcess): Promise<void> {
  if (barn.exitCode !== null || barn.signalCode !== null) return;
  barn.kill('SIGKILL');
  await once(barn, 'exit');
}

const lank = (mal: string, namn: string): Promise<void> => symlink(mal, namn, 'junction');
const arStartfel = (kod: string) => (fel: unknown): boolean => {
  assert.ok(fel instanceof Startfel, String(fel));
  assert.equal(fel.kod, kod);
  assert.match(fel.message, /DEALERWORKER_MAPP/);
  assert.doesNotMatch(fel.message, /scout-mapp|[\\/]rot/);
  return true;
};
const arStopp = (kod: string, omtag: boolean) => (fel: unknown): boolean => {
  assert.ok(fel instanceof Jobbstopp, String(fel));
  assert.deepEqual([fel.kod, fel.omtag, fel.message, fel.cause], [kod, omtag, kod, undefined]);
  return true;
};

test('första starten skapar mappen och ett slumpat id, och nästa start får samma', async (t) => {
  const { rot, jobb } = await plats(t);
  const forsta = await oppnaMappar(rot);
  assert.match(forsta.arbetare, /^dator-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.deepEqual((await readdir(rot)).sort(), ['arbetare', 'jobb']);
  assert.deepEqual(await readdir(jobb), []);
  await forsta.slapp();
  assert.equal((await oppna(t, rot)).arbetare, forsta.arbetare);

  const annan = await plats(t);
  assert.notEqual((await oppna(t, annan.rot)).arbetare, forsta.arbetare);
});

test('två samtidiga första starter ger ett id och en vinnare', async (t) => {
  const { rot } = await plats(t);
  const svar = await Promise.allSettled([oppna(t, rot), oppna(t, rot), oppna(t, rot)]);
  assert.equal(svar.filter(({ status }) => status === 'fulfilled').length, 1);
  for (const ett of svar) if (ett.status === 'rejected') arStartfel('mapp_upptagen')(ett.reason);
  assert.deepEqual((await readdir(rot)).sort(), ['arbetare', 'jobb']);
});

test('en annan process nekas så länge den första lever, och en död process låser inget', async (t) => {
  const { rot, jobb } = await plats(t);
  const { process: annan, rad } = await starta(
    t,
    `const { oppnaMappar } = await import(${JSON.stringify(KODEN)}); const m = await oppnaMappar(process.argv[1]); await m.oppna('${A}'); console.log(m.arbetare)`,
    { arg: rot },
  );
  await writeFile(join(jobb, A, 'halv.bin'), 'x');
  await assert.rejects(oppnaMappar(rot), arStartfel('mapp_upptagen'));
  assert.ok(existsSync(join(jobb, A, 'halv.bin')), 'den som nekas rör inget');

  await doda(annan);
  const mappar = await oppna(t, rot);
  assert.equal(mappar.arbetare, rad, 'den nya svarar för den gamlas rader');
  assert.deepEqual(await mappar.kvar(), [A]);
  assert.equal(await mappar.tom(A), true);
  assert.deepEqual(await mappar.kvar(), []);
});

test('två jobb delar aldrig mapp, och bara det ena töms', async (t) => {
  const { rot, jobb } = await plats(t);
  const mappar = await oppna(t, rot);
  const [a, b] = [await mappar.oppna(A), await mappar.oppna(B)];
  const [filA, filB] = [await a.plats('ut/variant.glb'), await b.plats('ut/variant.glb')];
  assert.equal(filA, join(jobb, A, 'ut', 'variant.glb'));
  assert.equal(filB, join(jobb, B, 'ut', 'variant.glb'));
  await writeFile(filA, 'a');
  await writeFile(filB, 'b');
  assert.deepEqual((await mappar.kvar()).toSorted(), [A, B]);

  assert.equal(await mappar.tom(A), true);
  assert.equal(existsSync(join(jobb, A)), false);
  assert.equal(await readFile(filB, 'utf8'), 'b');
  assert.deepEqual(await mappar.kvar(), [B]);
});

test('samma jobb får en tom mapp nästa gång, också efter ett avbrott', async (t) => {
  const { rot, jobb } = await plats(t);
  const mappar = await oppna(t, rot);
  await writeFile(await (await mappar.oppna(A)).plats('gammal.txt'), 'x');
  await mappar.oppna(A);
  assert.deepEqual(await readdir(join(jobb, A)), []);
  assert.equal(await mappar.tom(B), true, 'en mapp som aldrig har funnits är tom');
});

test('plats nekar allt som inte är enkla namn i mappen', async (t) => {
  const { yta, rot, jobb } = await plats(t);
  const mapp = await (await oppna(t, rot)).oppna(A);
  const nekade = [
    '..', '../x', '../../arbetare', 'a/../../x', 'a/..', '.', './x', 'a/./b', '', '/', 'a/', '/a', 'a//b',
    join(yta, 'x'), '/etc/x', 'C:/x', 'C:\\x', 'C:x', 'c:', 'a:b', 'a.txt:dold', '\\x', 'a\\b', '..\\x', '\\\\server\\x',
    'a.', 'a./b', '...', 'a ', ' a', 'a\0b', 'a\n', 'å', '%2e%2e', '~', '*',
    'con', 'NUL', 'nul.txt', 'a/Aux', 'com1', 'LPT9.glb', 'con/x',
  ];
  for (const namn of nekade) await assert.rejects(mapp.plats(namn), arStopp('okant', false), JSON.stringify(namn));
  for (const namn of [undefined, null, 7, ['..']]) await assert.rejects(mapp.plats(namn as unknown as string), arStopp('okant', false));
  assert.deepEqual(await readdir(join(jobb, A)), [], 'ett nekat namn skapar inga mappar');
  assert.deepEqual((await readdir(rot)).sort(), ['arbetare', 'jobb']);
  assert.deepEqual(await readdir(yta), ['rot']);

  for (const namn of ['a', 'a.b', '.dold', '..a', 'a/b/c-1_2.webp', 'console', 'com10', 'A1']) {
    assert.equal(await mapp.plats(namn), join(jobb, A, ...namn.split('/')));
  }
});

test('en länk i mappen leder aldrig ut, varken när en fil läggs eller när mappen töms', async (t) => {
  const { yta, rot, jobb } = await plats(t);
  const mappar = await oppna(t, rot);
  const mapp = await mappar.oppna(A);
  const ute = join(yta, 'ute');
  await mkdir(join(ute, 'finns'), { recursive: true });
  await writeFile(join(ute, 'viktig.txt'), 'x');
  await lank(ute, join(jobb, A, 'lank'));
  for (const namn of ['lank', 'lank/x', 'lank/ny/x', 'lank/finns/x']) await assert.rejects(mapp.plats(namn), arStopp('okant', false), namn);
  assert.deepEqual((await readdir(ute)).sort(), ['finns', 'viktig.txt'], 'inget skapas på andra sidan');

  assert.equal(await mappar.tom(A), true);
  assert.deepEqual((await readdir(ute)).sort(), ['finns', 'viktig.txt'], 'inget raderas på andra sidan');
});

test('är jobb/ utbytt mot en länk raderas inget', async (t) => {
  const { yta, rot, jobb } = await plats(t);
  const mappar = await oppna(t, rot);
  await mappar.oppna(A);
  const ute = join(yta, 'ute');
  await mkdir(join(ute, A), { recursive: true });
  await rename(jobb, join(rot, 'undan'));
  await lank(ute, jobb);
  assert.equal(await mappar.tom(A), false);
  await assert.rejects(mappar.oppna(A), arStopp('lagring', true));
  assert.deepEqual(await readdir(ute), [A]);
  await mappar.slapp();
  await assert.rejects(oppnaMappar(rot), arStartfel('mapp_frammande'));
  assert.deepEqual(await readdir(ute), [A]);
});

test('en fil som inte går att ta bort ger aldrig svaret tom', async (t) => {
  const { rot, jobb } = await plats(t);
  const mappar = await oppna(t, rot);
  await writeFile(await (await mappar.oppna(A)).plats('a/b/c/last/fil.txt'), 'x');
  const last = join(jobb, A, 'a', 'b', 'c', 'last');
  // Windows vägrar när en process står i mappen. På Linux räcker det att mappen inte går att skriva i.
  let slapp = (): Promise<void> => chmod(last, 0o700);
  if (process.platform === 'win32') {
    const { process: barn } = await starta(t, `console.log('klar')`, { cwd: last });
    slapp = () => doda(barn);
  } else {
    await chmod(last, 0o500);
    t.after(() => slapp().catch(() => {}));
  }
  const start = performance.now();
  assert.equal(await mappar.tom(A), false);
  assert.ok(performance.now() - start < 15_000, 'svaret dröjer inte längre för att filen ligger djupt');
  assert.deepEqual(await mappar.kvar(), [A]);
  await assert.rejects(mappar.oppna(A), arStopp('lagring', true), 'jobbet får aldrig en mapp med gamla filer');
  await slapp();
  assert.equal(await mappar.tom(A), true);
  assert.deepEqual(await mappar.kvar(), []);
});

test('tidpunkten för städningen överlever en omstart, och en trasig fil räknas som aldrig städat', async (t) => {
  const { rot } = await plats(t);
  const forsta = await oppnaMappar(rot);
  assert.equal(await forsta.senastStadat(), null);
  const [igar, nu] = [new Date('2026-01-01T03:04:05.678Z'), new Date('2026-01-02T03:04:05.678Z')];
  await forsta.sparaStadat(igar);
  await forsta.sparaStadat(nu);
  assert.deepEqual((await readdir(rot)).sort(), ['arbetare', 'jobb', 'stadad'], 'inget halvt ligger kvar');
  await forsta.slapp();
  const mappar = await oppna(t, rot);
  assert.deepEqual(await mappar.senastStadat(), nu);

  const hel = nu.toISOString();
  for (const text of ['', 'igår', hel.slice(0, 10), hel.slice(0, -1), `${hel}\n`, '2026-13-01T00:00:00.000Z', '0']) {
    await writeFile(join(rot, 'stadad'), text);
    assert.equal(await mappar.senastStadat(), null, JSON.stringify(text));
  }
});

test('en tidpunkt som inte går att skriva ger lagring utan sökväg, och den gamla står kvar', async (t) => {
  const { rot } = await plats(t);
  const gammal = await oppnaMappar(rot);
  const nu = new Date('2026-01-01T03:04:05.678Z');
  await gammal.sparaStadat(nu);
  await gammal.slapp();
  const mappar = await oppna(t, rot);
  await assert.rejects(gammal.sparaStadat(new Date()), arStopp('lagring', true), 'efter slapp kan mappen vara en annan process');
  // En mapp med samma namn som den nya filen: skrivningen faller innan den gamla är rörd.
  await mkdir(join(rot, 'stadad-ny'));
  await assert.rejects(mappar.sparaStadat(new Date()), arStopp('lagring', true));
  assert.deepEqual(await mappar.senastStadat(), nu);
});

test('försvinner jobb/ går det inte att läsa att mappen är tom', async (t) => {
  const { rot, jobb } = await plats(t);
  const mappar = await oppna(t, rot);
  await mappar.oppna(A);
  await rename(jobb, join(rot, 'undan'));
  assert.equal(await mappar.tom(A), false);
  await assert.rejects(mappar.kvar(), arStopp('lagring', true));
});

test('en tömd mapp kommer inte tillbaka genom ett gammalt handtag', async (t) => {
  const { rot, jobb } = await plats(t);
  const mappar = await oppna(t, rot);
  const mapp = await mappar.oppna(A);
  assert.equal(await mappar.tom(A), true);
  for (const namn of ['sen.txt', 'ut/sen.txt']) await assert.rejects(mapp.plats(namn), arStopp('lagring', true), namn);
  assert.deepEqual(await readdir(jobb), []);
});

test('ett jobb-id som inte är ett uuid når aldrig disken', async (t) => {
  const { rot } = await plats(t);
  const mappar = await oppna(t, rot);
  for (const id of ['..', '', '.', `../jobb/${A}`, `${A}/..`, A.toUpperCase(), `${A}\n`]) {
    await assert.rejects(mappar.oppna(id), arStopp('okant', false), JSON.stringify(id));
    assert.equal(await mappar.tom(id), false, JSON.stringify(id));
  }
  assert.deepEqual((await readdir(rot)).sort(), ['arbetare', 'jobb']);
});

test('något främmande i jobb/ nekar starten, och inget rörs', async (t) => {
  const { rot, jobb } = await plats(t);
  const forsta = await oppnaMappar(rot);
  await forsta.oppna(A);
  await forsta.slapp();
  await writeFile(join(jobb, 'semester.txt'), 'x');
  await assert.rejects(oppnaMappar(rot), arStartfel('mapp_frammande'));
  assert.deepEqual((await readdir(jobb)).sort(), [A, 'semester.txt']);

  // En nekad start håller inte kvar spärren.
  await rm(join(jobb, 'semester.txt'));
  const mappar = await oppna(t, rot);
  // Det som kommer dit senare räknas inte som ett jobb och raderas inte.
  await writeFile(join(jobb, 'semester.txt'), 'x');
  assert.deepEqual(await mappar.kvar(), [A]);
  assert.equal(await mappar.tom(A), true);
  assert.deepEqual(await readdir(jobb), ['semester.txt']);
});

test('mappar utan ett id är någon annans, och ett trasigt id nekas', async (t) => {
  const { rot, jobb } = await plats(t);
  await mkdir(join(jobb, A), { recursive: true });
  await assert.rejects(oppnaMappar(rot), arStartfel('mapp_frammande'));
  assert.deepEqual(await readdir(rot), ['jobb'], 'inget id skrivs i en mapp som inte är vår');
  assert.deepEqual(await readdir(jobb), [A]);

  for (const id of ['', 'ett namn', `${A}\n`, '../x']) {
    await writeFile(join(rot, 'arbetare'), id);
    await assert.rejects(oppnaMappar(rot), arStartfel('mapp_frammande'), JSON.stringify(id));
  }
});

test('en mapp som inte går att skapa ger lagring utan sökväg', async (t) => {
  const { yta } = await plats(t);
  await writeFile(join(yta, 'fil'), 'x');
  await assert.rejects(oppnaMappar(join(yta, 'fil', 'rot')), arStartfel('lagring'));
});

test('efter slapp rörs inget, för då kan mappen vara en annan process', async (t) => {
  const { rot, jobb } = await plats(t);
  const gammal = await oppnaMappar(rot);
  await gammal.oppna(A);
  await gammal.slapp();
  await gammal.slapp();
  await oppna(t, rot);
  assert.equal(await gammal.tom(A), false);
  await assert.rejects(gammal.oppna(B), arStopp('lagring', true));
  assert.deepEqual(await readdir(jobb), [A]);
});
