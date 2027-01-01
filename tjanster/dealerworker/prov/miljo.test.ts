// Miljön: ett fel nämner variabeln, aldrig värdet. Mapparna i proven finns inte, för miljön läser aldrig disken.
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { inspect } from 'node:util';
import { lasMiljo, modellatkomst, personfilerOppna, Startfel } from '../miljo.ts';

const REPOT = resolve(import.meta.dirname, '../../..');
// Provadressen sätts ihop av delar, så att ingen rad i repot ser ut som en riktig inloggning.
const INLOGG = ['dealerworker', 'hemligt-ord'].join(':');
const adressMed = (schema: string, slut = ''): string => `${schema}://${INLOGG}@db.example.test/scout${slut}`;
const UTE = resolve(REPOT, '..', 'hemlig-plats');
const HEL = {
  DEALERWORKER_DATABAS_URL: adressMed('postgresql', '?sslmode=verify-full'),
  DEALERWORKER_MAPP: join(UTE, 'arbete'),
  DEALERWORKER_FILMAPP: join(UTE, 'filer'),
};
type Namn = keyof typeof HEL;
const NAMNEN = Object.keys(HEL) as Namn[];

/** Modelltjänstens två värden. Programmet startar utan dem. */
const MODELL = { DEALERWORKER_MODELLTJANST_ADRESS: 'https://hemlig-tjanst.example.test', DEALERWORKER_MODELLTJANST_NYCKEL: 'hemligt-ord' };

/** Starten nekas med variabelns namn, och inget av det som stod i miljön syns någonstans i felet. */
function nekas(byten: Partial<Record<Namn | keyof typeof MODELL, string | undefined>>, namn: Namn, text: RegExp): void {
  const miljo = { ...HEL, ...byten };
  assert.throws(() => lasMiljo(miljo), (fel) => {
    assert.ok(fel instanceof Startfel);
    assert.equal(fel.kod, 'miljo');
    assert.match(fel.message, text);
    assert.ok(fel.message.includes(namn), fel.message);
    assert.equal(fel.cause, undefined);
    // Stacken bär filernas egna sökvägar, så där prövas bara det som är hemligt.
    for (const varde of Object.values(miljo)) if (varde?.trim()) assert.ok(!fel.message.includes(varde), fel.message);
    assert.doesNotMatch(inspect(fel, { showHidden: true }), /hemlig|example\.test/);
    return true;
  });
}

test('en hel miljö ger adressen och de två mapparna, och övriga variabler följer inte med', () => {
  assert.deepEqual(lasMiljo({ ...HEL, ANNAN_NYCKEL: 'hemligt' }), {
    databas: HEL.DEALERWORKER_DATABAS_URL, mapp: HEL.DEALERWORKER_MAPP, filmapp: HEL.DEALERWORKER_FILMAPP,
  });
});

test('miljön kommer bara ur argumentet', (t) => {
  const fore = { ...process.env };
  t.after(() => {
    for (const namn of NAMNEN) if (fore[namn] === undefined) delete process.env[namn];
  });
  Object.assign(process.env, HEL);
  assert.throws(() => lasMiljo({}), /DEALERWORKER_DATABAS_URL saknas/);
});

test('en variabel som saknas eller är tom nämns vid namn', () => {
  for (const namn of NAMNEN) for (const varde of [undefined, '', '  ']) nekas({ [namn]: varde }, namn, /saknas\.$/);
});

test('en adress som inte duger nekas utan att visas', () => {
  for (const adress of [
    'hemligt-ord',
    adressMed('https', '?sslmode=verify-full'),
    'postgresql://db.example.test/scout?sslmode=verify-full',
    adressMed('postgresql'),
    adressMed('postgresql', '?sslmode=disable'),
  ]) nekas({ DEALERWORKER_DATABAS_URL: adress }, 'DEALERWORKER_DATABAS_URL', /är inte en adress/);
});

test('mapparna måste vara fulla sökvägar', () => {
  const halva = ['hemlig', './hemlig', '../hemlig', ...(process.platform === 'win32' ? ['C:hemlig', '\\hemlig', '/hemlig'] : ['C:/hemlig'])];
  for (const namn of ['DEALERWORKER_MAPP', 'DEALERWORKER_FILMAPP'] as const) {
    for (const varde of halva) nekas({ [namn]: varde }, namn, /är inte en full sökväg/);
  }
});

test('mapparna får inte ligga i repot, inte heller genom en omväg', () => {
  for (const namn of ['DEALERWORKER_MAPP', 'DEALERWORKER_FILMAPP'] as const) {
    for (const varde of [REPOT, join(REPOT, 'tmp'), join(REPOT, '..tmp'), `${UTE}/../${REPOT.split(/[\\/]/).at(-1)}/tmp`]) {
      nekas({ [namn]: varde }, namn, /ligger i repot/);
    }
  }
  // En mapp vars namn bara börjar som repots ligger utanför.
  assert.equal(lasMiljo({ ...HEL, DEALERWORKER_MAPP: `${REPOT}-arbete` }).mapp, `${REPOT}-arbete`);
});

test('mapparna får inte ligga i varandra', () => {
  for (const [mapp, filmapp] of [['a', 'a'], ['a', 'a/b'], ['a/b', 'a'], ['a', 'c/../a/b']] as const) {
    const byten = { DEALERWORKER_MAPP: `${UTE}/${mapp}`, DEALERWORKER_FILMAPP: `${UTE}/${filmapp}` };
    nekas(byten, 'DEALERWORKER_MAPP', /DEALERWORKER_FILMAPP ligger i varandra/);
  }
  assert.ok(lasMiljo({ ...HEL, DEALERWORKER_MAPP: join(UTE, 'a'), DEALERWORKER_FILMAPP: join(UTE, 'ab') }));
});

test('bara exakt ja öppnar grinden för filer med en verklig person', () => {
  assert.equal(personfilerOppna({}), false);
  for (const varde of ['', ' ', 'nej', 'JA', 'Ja', ' ja', 'ja ', 'jaa', 'true', '1']) assert.equal(personfilerOppna({ PERSONFILER_OPPNA: varde }), false, `"${varde}"`);
  assert.equal(personfilerOppna({ PERSONFILER_OPPNA: 'ja' }), true);
});

test('modelltjänstens adress och nyckel ges bara tillsammans, hindrar aldrig starten och syns aldrig i ett fel', () => {
  assert.deepEqual(modellatkomst(MODELL), { adress: MODELL.DEALERWORKER_MODELLTJANST_ADRESS, nyckel: MODELL.DEALERWORKER_MODELLTJANST_NYCKEL });
  assert.equal(modellatkomst({}), null);
  for (const namn of Object.keys(MODELL)) for (const varde of [undefined, '', '  ']) assert.equal(modellatkomst({ ...MODELL, [namn]: varde }), null, namn);
  const startad = lasMiljo(HEL);
  for (const byten of [MODELL, { DEALERWORKER_MODELLTJANST_ADRESS: 'inte en adress' }]) assert.deepEqual(lasMiljo({ ...HEL, ...byten }), startad);
  nekas({ ...MODELL, DEALERWORKER_MAPP: undefined }, 'DEALERWORKER_MAPP', /saknas\.$/);
});
