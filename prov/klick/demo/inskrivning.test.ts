import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { PassThrough } from 'node:stream';
import { text } from 'node:stream/consumers';
import { test } from 'node:test';
import { setImmediate as tangenterna } from 'node:timers/promises';
import { rensadMiljo } from '../startprogram/databasen.ts';
import { oppnaInskrivning } from './inskrivning.ts';
import { Demostopp } from './utlaggning.ts';

const HEMLIG = ['bara', 'ett', 'prov'].join('-');
const [ENTER, BACKSTEG, CTRL_C, PIL_UPP] = ['\r', '\x7f', '\x03', '\x1b[A'];

/** En terminal i minnet. lagen är varje byte av läget: sant när terminalen inte skriver något själv. */
function terminal() {
  const lagen: boolean[] = [];
  let skrivet = '';
  const inn = Object.assign(new PassThrough(), { isTTY: true, setRawMode: (ra: boolean) => void lagen.push(ra) });
  const ut = Object.assign(new PassThrough(), { isTTY: true });
  ut.on('data', (bit) => (skrivet += String(bit)));
  return { inn, ut, lagen, skrivet: () => skrivet, ...oppnaInskrivning(inn, ut)! };
}

const avbruten = (fel: Error): boolean => fel instanceof Demostopp && fel.message.startsWith('Avbrutet.');

test('utan en terminal åt båda hållen, eller när den inte kan dölja svaret, går det inte att fråga', () => {
  const setRawMode = (): void => {};
  for (const [inn, ut] of [[{}, {}], [{ isTTY: true, setRawMode }, {}], [{ setRawMode }, { isTTY: true }], [{ isTTY: true }, { isTTY: true }]]) {
    const strom = new PassThrough();
    assert.equal(oppnaInskrivning(Object.assign(new PassThrough(), inn), Object.assign(strom, ut)), null);
    assert.equal(strom.read(), null);
  }
});

test('ett dolt svar syns aldrig, inte heller hur långt det är, och backsteg och inklistring fungerar', async () => {
  const synligt = new Set<string>();
  for (const [skriv, svaret] of [
    [`${HEMLIG}${ENTER}`, HEMLIG], [`a${ENTER}`, 'a'], [ENTER, ''], [`${HEMLIG}xå${BACKSTEG}${BACKSTEG}${ENTER}`, HEMLIG],
    [`${PIL_UPP}${ENTER}${HEMLIG}`, ''],
  ] as const) {
    const { inn, lagen, skrivet, fraga } = terminal();
    inn.write(skriv);
    assert.equal(await fraga('Lösenord:', { dolt: true }), svaret);
    synligt.add(skrivet());
    assert.deepEqual(lagen, [true, false]);
  }
  // Samma utskrift för varje svar: bara frågan och en ny rad.
  assert.deepEqual([...synligt], ['Lösenord: \n']);

  const { inn, skrivet, fraga } = terminal();
  for (const tecken of HEMLIG) inn.write(tecken);
  inn.write(ENTER);
  assert.equal(await fraga('Lösenord:', { dolt: true }), HEMLIG);
  // Det synliga svaret syns, och pil upp hämtar aldrig fram det förra.
  inn.write(`${PIL_UPP}scout${ENTER}`);
  assert.equal(await fraga('Namn:'), 'scout');
  assert.match(skrivet(), /Namn: .*scout/s);
  assert.ok(!skrivet().includes(HEMLIG));
});

test('Ctrl+C, en stängd inskrivning och en terminal som försvinner avbryter, och terminalen är som förut', async () => {
  for (const dolt of [true, false]) {
    for (const avbryt of ['ctrl-c', 'stang', 'borta'] as const) {
      const { inn, lagen, skrivet, fraga, stang } = terminal();
      const svaret = fraga('Lösenord:', { dolt });
      const nej = assert.rejects(svaret, avbruten, avbryt);
      inn.write('halva');
      await tangenterna();
      if (avbryt === 'ctrl-c') inn.write(CTRL_C);
      if (avbryt === 'stang') stang();
      if (avbryt === 'borta') inn.end();
      await nej;
      assert.deepEqual(lagen, [true, false], avbryt);
      assert.ok(skrivet().endsWith('\n'));
      assert.equal(skrivet().includes('halva'), !dolt);
      stang();
      await assert.rejects(fraga('En till:'), avbruten);
      assert.ok(!skrivet().includes('En till'));
    }
  }
});

test('kommandot utan terminal säger nej direkt: inget startas, inget ansluts och svar genom ett rör tas inte emot', async () => {
  let anslutningar = 0;
  const databas = createServer((ett) => void (anslutningar++, ett.destroy())).listen(0, '127.0.0.1');
  await once(databas, 'listening');
  // Databasen, webben och studion lägger alla en mapp här när de startar.
  const mapp = await mkdtemp(join(tmpdir(), 'scout-demoprov-'));
  const adress = `${['postgresql', '//'].join(':')}${[['webb', HEMLIG].join(':'), '127.0.0.1'].join('@')}:${(databas.address() as AddressInfo).port}/demo?sslmode=verify-full`;
  try {
    for (const argument of [['--utan-bygge', '--port', '4740'], ['--vard', '127.0.0.1', '--databas', 'demo']]) {
      const barn = spawn(process.execPath, [join(import.meta.dirname, '../demo.ts'), ...argument], {
        env: { ...rensadMiljo(), TEMP: mapp, TMP: mapp, TMPDIR: mapp, SCOUT_WEBB_ADRESS: adress }, windowsHide: true, timeout: 60_000,
      });
      barn.stdin.on('error', () => {}).end(`scout-prov\n${HEMLIG}\n${HEMLIG}\n`);
      const [ut, fel, [slutkod]] = await Promise.all([text(barn.stdout), text(barn.stderr), once(barn, 'close')]);
      assert.deepEqual([slutkod, ut], [1, '']);
      assert.match(fel, /^Kommandot frågar efter lösenord och ska köras i ett vanligt terminalfönster\. På Windows: PowerShell, inte Git Bash\.\nInget är startat\.\n$/);
      assert.deepEqual(await readdir(mapp), []);
    }
    assert.equal(anslutningar, 0);
  } finally {
    databas.close();
    await rm(mapp, { recursive: true, force: true });
  }
});
