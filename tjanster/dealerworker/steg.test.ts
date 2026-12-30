// Node är programmet som startas, så proven går på alla datorer. Tiderna är rymliga: en lastad dator startar Node långsamt.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import process from 'node:process';
import { type TestContext, test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { antalTradar, korProgram, lasGranser, raderUr, Stegfel, type Stegskal, textUr } from './steg.ts';

const LANGE = 120_000;
const HANGER = { timeout: LANGE };
const EVIGT = 'setInterval(() => {}, 1000);';

async function nyMapp(t: TestContext): Promise<string> {
  const mapp = await mkdtemp(join(tmpdir(), 'scout-steg-'));
  t.after(() => rm(mapp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  return mapp;
}

const nod = (mapp: string, kod: string) => ({ program: process.execPath, argument: ['-e', kod], mapp, tid: LANGE });

/** Väntar in felet och prövar dess skäl. */
async function felet(korning: Promise<unknown>, skal: Stegskal): Promise<Stegfel> {
  const fel = await korning.then(() => assert.fail('programmet gav inget fel'), (orsak: unknown) => orsak);
  assert.ok(fel instanceof Stegfel, String(fel));
  assert.equal(fel.skal, skal);
  return fel;
}

const lever = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
async function dor(pid: number): Promise<void> {
  assert.ok(pid > 0);
  for (let forsok = 0; lever(pid); forsok++) {
    assert.ok(forsok < 300, 'processen lever kvar');
    await vanta(100);
  }
}

/** Läser den första raden och lämnar resten. */
async function forstaRaden(ut: AsyncIterable<Uint8Array>): Promise<string> {
  let text = '';
  for await (const bit of ut) {
    text += Buffer.from(bit).toString();
    if (text.includes('\n')) break;
  }
  return text.slice(0, text.indexOf('\n'));
}

let slutade = 0;
async function* evigIndata(): AsyncGenerator<Uint8Array> {
  try {
    for (;;) yield new Uint8Array(65_536);
  } finally {
    slutade++;
  }
}

test('programmet ser inga av workerns hemligheter, och dess hemmapp är jobbets mapp', HANGER, async (t) => {
  const mapp = await nyMapp(t);
  process.env.SCOUT_PROV_HEMLIGT = 'far-inte-synas';
  t.after(() => delete process.env.SCOUT_PROV_HEMLIGT);
  const kod = `require('fs').writeFileSync('har.txt', 'ja');
    const { homedir, tmpdir } = require('os');
    console.log(JSON.stringify({ miljo: process.env, hem: homedir(), tillfalligt: tmpdir() }));`;
  const svar = JSON.parse(await textUr({ ...nod(mapp, kod), miljo: { EGEN: 'med' } })) as {
    miljo: Record<string, string>;
    hem: string;
    tillfalligt: string;
  };
  assert.equal(svar.miljo.EGEN, 'med');
  assert.equal(svar.hem, mapp);
  assert.equal(svar.tillfalligt, mapp);
  assert.equal(await readFile(join(mapp, 'har.txt'), 'utf8'), 'ja', 'programmet står i jobbets mapp');
  const lista = ['PATH', 'LANG', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'EGEN'];
  // Node lägger själv till de här på Windows.
  const windows = ['SYSTEMROOT', 'WINDIR', 'USERPROFILE', 'SYSTEMDRIVE', 'HOMEDRIVE', 'HOMEPATH', 'LOGONSERVER', 'USERDOMAIN', 'USERNAME'];
  const far = new Set([...lista, ...(process.platform === 'win32' ? windows : [])]);
  assert.deepEqual(Object.keys(svar.miljo).filter((namn) => !far.has(namn.toUpperCase())), []);
});

test('ett avbrott stoppar programmet, och ett redan avbrutet jobb startar inget', HANGER, async (t) => {
  const mapp = await nyMapp(t);
  const avbrott = new AbortController();
  // Programmet struntar i den snälla signalen.
  const korning = korProgram({
    ...nod(mapp, `process.on('SIGTERM', () => {}); console.log(process.pid); ${EVIGT}`),
    avbryt: avbrott.signal,
    las: async (ut) => {
      const pid = Number(await forstaRaden(ut));
      avbrott.abort();
      for await (const _ of ut);
      return pid;
    },
  });
  await felet(korning, 'avbrutet');

  let laste = false;
  const las = async (): Promise<void> => void (laste = true);
  await felet(korProgram({ ...nod(mapp, `require('fs').writeFileSync('startade', '')`), avbryt: avbrott.signal, las }), 'avbrutet');
  await vanta(500);
  assert.equal(laste || existsSync(join(mapp, 'startade')), false);
});

test('trådarna följer kvot och minne, minst en och aldrig fler än kärnorna', () => {
  const GIB = 2 ** 30;
  const fall: [string | null, string | null, number, number | null][] = [
    ['100000 100000\n', `${2 * GIB}\n`, 16, 1],
    ['150000 100000', null, 16, 2],
    ['max 100000', String(2 * GIB), 16, 2],
    ['max 100000', 'max', 16, null],
    ['-1 100000', '9223372036854771712', 16, null],
    [null, null, 16, null],
    ['400000 100000', null, 2, 2],
    // Node har redan sänkt kärnorna till kvoten.
    ['200000 100000', null, 2, 2],
    ['100000 100000', String(2 * GIB), 1, 1],
    ['100000 100000', String(GIB / 2), 2, 1],
  ];
  for (const [cpu, minne, karnor, vantat] of fall) assert.equal(antalTradar({ cpu, minne, karnor }), vantat, `${cpu}, ${minne}, ${karnor}`);

  const ur = (filer: Record<string, string>) => {
    const { cpu, minne } = lasGranser((fil) => filer[fil.replace('/sys/fs/cgroup/', '')] ?? null);
    return [cpu, minne];
  };
  const v1 = { 'cpu/cpu.cfs_quota_us': '50000\n', 'cpu/cpu.cfs_period_us': '100000\n', 'memory/memory.limit_in_bytes': '7' };
  assert.deepEqual(ur(v1), ['50000 100000', '7']);
  assert.deepEqual(ur({ ...v1, 'cpu.max': 'max 100000', 'memory.max': 'max' }), ['max 100000', 'max'], 'v2 går först');
  assert.deepEqual(ur({}), [null, null]);

  // Som i en container: kvoten är precis de kärnor som Node räknar med. Programmet ser fler och måste få talet.
  const karnor = availableParallelism();
  assert.equal(antalTradar(lasGranser((fil) => (fil.endsWith('/cpu.max') ? `${karnor * 100_000} 100000` : null))), karnor);
});

test('en kodare som dör ger ett fel, inte en väntan', HANGER, async (t) => {
  const mapp = await nyMapp(t);
  const las = forstaRaden;
  assert.equal((await felet(korProgram({ ...nod(mapp, 'process.exit(4)'), indata: evigIndata(), las }), 'slutkod')).slutkod, 4);

  // Här kommer nästa ruta aldrig.
  const hanger = { [Symbol.asyncIterator]: () => ({ next: () => new Promise<never>(() => {}) }) };
  assert.equal((await felet(korProgram({ ...nod(mapp, 'process.exit(5)'), indata: hanger, las }), 'slutkod')).slutkod, 5);

  // Den som har läst nog och är nöjd har inte misslyckats.
  const nojd = `process.stdin.once('data', () => { console.log('nog'); process.stdin.destroy(); process.exitCode = 0; });`;
  assert.equal(await korProgram({ ...nod(mapp, nojd), indata: evigIndata(), las }), 'nog');
  await vanta(100);
  assert.equal(slutade, 2, 'ingen fortsätter att läsa rutor åt ett program som är borta');
});

test('tidsgränsen stoppar ett program som hänger', HANGER, async (t) => {
  const start = performance.now();
  await felet(textUr({ ...nod(await nyMapp(t), EVIGT), tid: 1_500 }), 'tid');
  assert.ok(performance.now() - start >= 1_400);
});

test('det som programmet har startat dör också, och håller aldrig kvar väntan', HANGER, async (t) => {
  const mapp = await nyMapp(t);
  // Barnbarnet ärver rören. Det slutar själv till sist, så att ett rött prov inte lämnar något efter sig. På Windows dör
  // annars ett barn till Node av sig självt med Node, så där är det löst från programmet.
  const medBarnbarn = (sedan: string): string => `
    const barnbarn = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 90000)'], {
      stdio: 'inherit', windowsHide: true, detached: process.platform === 'win32',
    });
    console.log(process.pid + ' ' + barnbarn.pid);
    ${sedan}`;
  const kor = async (sedan: string, gor: (programmet: number, avbryt: () => void) => Promise<void>) => {
    const avbrott = new AbortController();
    let barnbarn = 0;
    const las = async (ut: AsyncIterable<Uint8Array>): Promise<void> => {
      const [programmet = 0, dess = 0] = (await forstaRaden(ut)).split(' ').map(Number);
      barnbarn = dess;
      await gor(programmet, () => avbrott.abort());
    };
    const [utfall] = await Promise.allSettled([korProgram({ ...nod(mapp, sedan), avbryt: avbrott.signal, las })]);
    return { utfall, barnbarn };
  };

  const dodat = await kor(medBarnbarn(EVIGT), async (_, avbryt) => avbryt());
  assert.equal(dodat.utfall.status, 'rejected');
  await dor(dodat.barnbarn);

  // Programmet är redan klart. Linux dödar resten direkt. Windows hittar det inte, men väntan tar slut vid avbrottet.
  const start = performance.now();
  const kvar = await kor(medBarnbarn('barnbarn.unref();'), async (programmet, avbryt) => {
    await dor(programmet);
    if (process.platform === 'win32') avbryt();
  });
  assert.ok(performance.now() - start < 80_000, 'barnbarnet höll kvar väntan');
  if (process.platform === 'win32') {
    assert.equal(kvar.utfall.status, 'rejected');
    process.kill(kvar.barnbarn);
  } else assert.equal(kvar.utfall.status, 'fulfilled');
  await dor(kvar.barnbarn);
});

test('ett program som saknas, och en mapp som saknas', HANGER, async (t) => {
  const mapp = await nyMapp(t);
  await felet(textUr({ ...nod(mapp, ''), program: 'scout-finns-inte' }), 'saknas');
  await felet(textUr({ ...nod(mapp, ''), program: join(mapp, 'scout-finns-inte') }), 'saknas');
  await felet(textUr(nod(join(mapp, 'finns-inte'), '')), 'startade_inte');
});

test('slutkoden når jobbet, och det halva svaret ser aldrig helt ut', HANGER, async (t) => {
  let helt = false;
  const korning = korProgram({
    ...nod(await nyMapp(t), `console.log('halva'); process.exitCode = 3;`),
    las: async (ut) => {
      for await (const _ of ut);
      helt = true;
    },
  });
  assert.equal((await felet(korning, 'slutkod')).slutkod, 3);
  assert.equal(helt, false);
});

test('felets text har programmets namn men ingen sökväg', HANGER, async (t) => {
  const mapp = await nyMapp(t);
  const fel = await felet(textUr(nod(mapp, 'console.error(process.cwd()); process.exitCode = 3;')), 'slutkod');
  assert.equal(fel.message, `${basename(process.execPath)} slutade med ett fel (3)`);
  assert.ok(fel.logg.includes(basename(mapp)), 'loggen har det programmet skrev');
  const saknas = await felet(textUr({ ...nod(mapp, ''), program: join(mapp, 'kodare') }), 'saknas');
  assert.equal(saknas.message, 'kodare finns inte på datorn');
  for (const { message } of [fel, saknas]) {
    for (const hemligt of [basename(mapp), dirname(process.execPath)]) assert.ok(!message.includes(hemligt), message);
  }
});

test('loggen är slutet av det programmet skrev', HANGER, async (t) => {
  const kod = `process.stderr.write('BORJAN' + 'x'.repeat(200000) + 'SLUTET'); process.exitCode = 1;`;
  const { logg } = await felet(textUr(nod(await nyMapp(t), kod)), 'slutkod');
  assert.ok(logg.endsWith('SLUTET'));
  assert.equal(logg.length, 65_536);
});

test('text är högst en megabyte', HANGER, async (t) => {
  const mapp = await nyMapp(t);
  const skriv = (antal: number): string => `process.stdout.write('x'.repeat(${antal}))`;
  assert.equal((await textUr(nod(mapp, skriv(1_048_576)))).length, 1_048_576);
  await felet(textUr(nod(mapp, skriv(1_048_577))), 'for_mycket_ut');
  await felet(textUr(nod(mapp, `const mer = () => process.stdout.write('x'.repeat(65536), mer); mer();`)), 'for_mycket_ut');
});

test('rader kommer hela och i ordning, också när svaret är större än en text får vara', HANGER, async (t) => {
  const ANTAL = 60_000;
  // Bitarna slutar var som helst: mitt i en rad och mitt i ett å. Den sista raden har inget radslut.
  const kod = `process.stdout.write(Array.from({ length: ${ANTAL} }, (_, i) => 'ååååååååå ' + i).join('\\n'))`;
  let nasta = 0;
  let langd = 0;
  const ta = (rad: string): void => {
    assert.equal(rad, `ååååååååå ${nasta}`);
    nasta++;
    langd += Buffer.byteLength(rad);
  };
  await raderUr({ ...nod(await nyMapp(t), kod), hogst: 4_000_000, ta });
  assert.equal(nasta, ANTAL);
  assert.ok(langd > 1_048_576);
});

test('ett program som aldrig slutar skriva rader stoppas vid taket', HANGER, async (t) => {
  const mapp = await nyMapp(t);
  const kor = (kod: string): Promise<void> => raderUr({ ...nod(mapp, kod), hogst: 100_000, ta: () => {} });
  await kor(`process.stdout.write('x\\n'.repeat(50000))`);
  await felet(kor(`process.stdout.write('x\\n'.repeat(50000) + 'x')`), 'for_manga_rader');
  // Det andra byter aldrig rad.
  for (const bit of ['x\\n', 'xx']) {
    await felet(kor(`const mer = () => process.stdout.write('${bit}'.repeat(5000), mer); mer();`), 'for_manga_rader');
  }
});

test('kastar las eller indata dör programmet, och det felet lämnas vidare', HANGER, async (t) => {
  const mapp = await nyMapp(t);
  const mitt = new Error('mitt eget fel');
  const kod = `console.log(process.pid); process.stdin.resume(); ${EVIGT}`;
  let pid = 0;
  const lasPid = async (ut: AsyncIterable<Uint8Array>): Promise<void> => void (pid = Number(await forstaRaden(ut)));

  await assert.rejects(korProgram({ ...nod(mapp, kod), las: async (ut) => lasPid(ut).then(() => Promise.reject(mitt)) }), (fel) => fel === mitt);
  await dor(pid);

  pid = 0;
  const indata = async function* (): AsyncGenerator<Uint8Array> {
    yield new Uint8Array(10);
    while (pid === 0) await vanta(20);
    throw mitt;
  };
  await assert.rejects(korProgram({ ...nod(mapp, kod), indata: indata(), las: lasPid }), (fel) => fel === mitt);
  await dor(pid);
});

test('stora data går in och ut samtidigt, och den som läser långsamt bromsar den som skriver', HANGER, async (t) => {
  const BITAR = 200;
  const facit = createHash('sha256');
  let skickade = 0;
  const indata = async function* (): AsyncGenerator<Uint8Array> {
    for (let nr = 0; nr < BITAR; nr++) {
      const bit = new Uint8Array(262_144).fill(nr);
      facit.update(bit);
      skickade++;
      yield bit;
    }
  };
  const fick = await korProgram({
    ...nod(await nyMapp(t), 'process.stdin.pipe(process.stdout)'),
    indata: indata(),
    las: async (ut) => {
      await vanta(2_000);
      assert.ok(skickade < BITAR / 2, `${skickade} bitar skickades innan någon läste`);
      const summa = createHash('sha256');
      for await (const bit of ut) summa.update(bit);
      return summa.digest('hex');
    },
  });
  assert.equal(skickade, BITAR);
  assert.equal(fick, facit.digest('hex'));
});

test('slutar las läsa i förtid får programmet skriva klart', HANGER, async (t) => {
  const mapp = await nyMapp(t);
  const kod = `process.stdout.write('forst\\n' + 'x'.repeat(5000000), () => require('fs').writeFileSync('klart', ''));`;
  assert.equal(await korProgram({ ...nod(mapp, kod), las: forstaRaden }), 'forst');
  assert.ok(existsSync(join(mapp, 'klart')));
});
