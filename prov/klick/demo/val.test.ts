import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Demostopp } from './utlaggning.ts';
import { lasDemoval } from './val.ts';

const HEMLIG = ['bara', 'ett', 'prov'].join('-');
const VARD = 'db.example.test';
/** Hopsatt av delar, så att den aldrig ser ut som en riktig adress. */
const adress = (roll = 'webb', vard = VARD, slut = 'demo?sslmode=verify-full'): string =>
  `${['postgresql', '//'].join(':')}${[[roll, HEMLIG].join(':'), vard].join('@')}:5432/${slut}`;
const MALET = ['--vard', VARD, '--databas', 'demo'];

/** Nejet är en egen mening utan något ur kommandoraden eller adressen. */
function nekas(argument: readonly string[], miljo: NodeJS.ProcessEnv, text: RegExp): void {
  assert.throws(() => lasDemoval(argument, miljo), (fel: Error) => {
    assert.ok(fel instanceof Demostopp);
    assert.match(fel.message, text);
    for (const ord of [HEMLIG, 'example', ':5432']) assert.ok(!fel.message.includes(ord), `felet säger ${ord}`);
    return true;
  });
}

test('en okänd flagga, ett löst ord och ett lösenord som argument nekas, och det som skrevs upprepas aldrig', () => {
  for (const argument of [
    [HEMLIG], [`--${HEMLIG}`], ['--losenord', HEMLIG], [`--losenord=${HEMLIG}`], ['--utan-bygge', HEMLIG], [`--utan-bygge=${HEMLIG}`],
    ['--', HEMLIG], [...MALET, HEMLIG], [...MALET, '--vard', HEMLIG], ['--port', '4740', '--port', '4743'], ['--med-spel'], ['--vard'],
  ]) {
    nekas(argument, { SCOUT_WEBB_ADRESS: adress() }, /--utan-bygge och --port <nr>, eller --vard <värd> och --databas <namn>.*\n.*lösenord/);
  }
});

test('utan mål gäller den egna datorn, också när en adress står i miljön, och porten läses som i start.ts', () => {
  assert.deepEqual(lasDemoval([], { SCOUT_WEBB_ADRESS: adress() }), { mal: 'egen', bygg: true });
  assert.deepEqual(lasDemoval(['--utan-bygge', '--port', '4740'], {}), { mal: 'egen', bygg: false, port: 4740 });
  // Den övre gränsen är startprogrammets och prövas i start.test.ts.
  for (const port of ['80', '65535', '4e3', HEMLIG]) nekas(['--port', port], {}, /^Porten ska vara ett heltal från 1024 till \d+\./);
  nekas(['--port='], {}, /--port ska ha ett nummer efter sig/);
});

test('en databas som redan finns kräver exakt rätt värd, databas och roll, och nejet säger aldrig adressen', () => {
  assert.deepEqual(lasDemoval(MALET, { SCOUT_WEBB_ADRESS: adress() }), { mal: 'databas', adress: adress() });
  nekas(MALET, {}, /SCOUT_WEBB_ADRESS saknas/);
  nekas(MALET, { SCOUT_WEBB_ADRESS: HEMLIG }, /Databasens adress måste vara/);
  nekas(MALET, { SCOUT_WEBB_ADRESS: adress('webb', VARD, 'demo?sslmode=disable') }, /TLS/);
  for (const vard of ['db.example.test.invalid', 'pooler.example.test', 'localhost']) nekas(MALET, { SCOUT_WEBB_ADRESS: adress('webb', vard) }, /Värden/);
  for (const databas of ['demo2', 'Demo']) nekas(MALET, { SCOUT_WEBB_ADRESS: adress('webb', VARD, `${databas}?sslmode=verify-full`) }, /Databasen i/);
  for (const roll of ['migrator', 'spelserver', 'studio', 'Webb']) nekas(MALET, { SCOUT_WEBB_ADRESS: adress(roll) }, /rollen webb/);
});

test('värden och databasen anges tillsammans, och aldrig med den egna datorns flaggor', () => {
  const miljo = { SCOUT_WEBB_ADRESS: adress() };
  for (const argument of [MALET.slice(0, 2), MALET.slice(2), ['--vard='], ['--utan-bygge', '--databas', 'demo']]) nekas(argument, miljo, /anges tillsammans/);
  for (const flaggor of [['--utan-bygge'], ['--port', '4740']]) nekas([...MALET, ...flaggor], miljo, /bara den egna datorn/);
  // En tom text är ett fel värde, inte en flagga som saknas.
  nekas(['--vard=', '--databas='], miljo, /Värden/);
});
