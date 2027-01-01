// Miljön: ett fel nämner variabeln, aldrig värdet. Mapparna i proven finns inte, för miljön läser aldrig disken.
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { inspect } from 'node:util';
import { lasMiljo, modellatkomst, personfilerOppna, rorelsemapp, Startfel } from '../miljo.ts';
import { ANNAT_PROJEKT, FORVAXLAD, MOLNMILJO } from './pahittat-moln.ts';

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
const { DEALERWORKER_FILMAPP: _, ...UTAN_FILMAPP } = HEL;
/** En hel miljö i produktionen. */
const MOLN = { ...UTAN_FILMAPP, ...MOLNMILJO };
const nyckelMed = (...delar: string[]): string => ['vercel', 'blob', ...delar].join('_');

/** Modelltjänstens två värden. Programmet startar utan dem. */
const MODELL = { DEALERWORKER_MODELLTJANST_ADRESS: 'https://hemlig-tjanst.example.test', DEALERWORKER_MODELLTJANST_NYCKEL: 'hemligt-ord' };

/** Starten nekas med variabelns namn, och inget av det som stod i miljön syns någonstans i felet. */
function nekas(byten: NodeJS.ProcessEnv, namn: string, text: RegExp, hel: NodeJS.ProcessEnv = HEL): void {
  const miljo = { ...hel, ...byten };
  assert.throws(() => lasMiljo(miljo), (fel) => {
    assert.ok(fel instanceof Startfel);
    assert.equal(fel.kod, 'miljo');
    assert.match(fel.message, text);
    assert.ok(fel.message.includes(namn), fel.message);
    assert.equal(fel.cause, undefined);
    // Stacken bär filernas egna sökvägar, så där prövas bara det som är hemligt.
    for (const varde of Object.values(miljo)) if (varde?.trim()) assert.ok(!fel.message.includes(varde), fel.message);
    assert.doesNotMatch(inspect(fel, { showHidden: true }), /hemlig|example\.test|privatprov|publiktprov|annatprov/i);
    return true;
  });
}

test('en hel miljö ger adressen och de två mapparna, och övriga variabler följer inte med', () => {
  assert.deepEqual(lasMiljo({ ...HEL, ANNAN_NYCKEL: 'hemligt' }), {
    databas: HEL.DEALERWORKER_DATABAS_URL, mapp: HEL.DEALERWORKER_MAPP, filer: { slag: 'lokalt', filmapp: HEL.DEALERWORKER_FILMAPP },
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

test('rörelsepaketets mapp är valfri på den egna datorn, ska vara en full sökväg utanför repot och nekas i produktionen', () => {
  const med = (DEALERWORKER_RORELSEPAKET?: string): NodeJS.ProcessEnv => ({ DEALERWORKER_RORELSEPAKET });
  for (const varde of [undefined, '', '  ']) assert.equal(rorelsemapp(med(varde)), null, `"${varde}"`);
  const mapp = join(UTE, 'paketet');
  assert.equal(rorelsemapp(med(mapp)), mapp);
  assert.deepEqual(lasMiljo({ ...HEL, ...med(mapp) }), lasMiljo(HEL));
  // Jobbet svarar bara med en kod, så en mapp med fel form syns redan i starten.
  nekas(med('../hemlig'), 'DEALERWORKER_RORELSEPAKET', /är inte en full sökväg/);
  nekas(med(join(REPOT, 'tmp')), 'DEALERWORKER_RORELSEPAKET', /ligger i repot/);
  for (const varde of [mapp, '']) nekas(med(varde), 'DEALERWORKER_RORELSEPAKET', /bara på den egna datorn/, MOLN);
});

test('i produktionen ger de fyra variablerna molnets lager', () => {
  // Modelltjänstens två värden är inte lagrens, och hindrar inte starten här heller.
  assert.deepEqual(lasMiljo({ ...MOLN, ...MODELL, ANNAN_NYCKEL: 'hemligt', DEBUG_NIVA: '1', EGEN_BLOB_MAPP: 'hemligt' }), {
    databas: HEL.DEALERWORKER_DATABAS_URL,
    mapp: HEL.DEALERWORKER_MAPP,
    filer: {
      slag: 'molnet', privatNyckel: MOLNMILJO.DEALERWORKER_PRIVAT_NYCKEL, publikNyckel: MOLNMILJO.DEALERWORKER_PUBLIK_NYCKEL, publikVard: MOLNMILJO.DEALERWORKER_PUBLIK_VARD,
    },
  });
});

test('i produktionen krävs alla fyra, och en nyckel måste ha leverantörens form', () => {
  for (const namn of ['DEALERWORKER_PRIVAT_NYCKEL', 'DEALERWORKER_PRIVAT_VARD', 'DEALERWORKER_PUBLIK_NYCKEL', 'DEALERWORKER_PUBLIK_VARD'] as const) {
    for (const varde of [undefined, '', '  ']) nekas({ [namn]: varde }, namn, /saknas\.$/, MOLN);
    if (namn.endsWith('_VARD')) continue;
    for (const varde of ['hemligt', nyckelMed('rw', '', 'hemligt'), nyckelMed('rw', 'a-b', 'hemligt'), nyckelMed('client', 'Annat', 'hemligt'), `${MOLN[namn]}\n`]) {
      nekas({ [namn]: varde }, namn, /är inte en nyckel till ett av leverantörens lager/, MOLN);
    }
  }
});

test('två nycklar till samma lager nekas, hur lagrets id än är skrivet', () => {
  const privat = MOLN.DEALERWORKER_PRIVAT_NYCKEL;
  const lager = privat.split('_')[3]!;
  for (const publik of [privat, nyckelMed('rw', lager, 'annan-hemlig'), nyckelMed('rw', lager.toLowerCase(), 'annan-hemlig'), nyckelMed('rw', lager.toUpperCase(), 'annan-hemlig')]) {
    // Värden följer den publika nyckeln, så det är bara lagret som är fel.
    nekas({ DEALERWORKER_PUBLIK_NYCKEL: publik, DEALERWORKER_PUBLIK_VARD: FORVAXLAD.DEALERWORKER_PUBLIK_VARD }, 'DEALERWORKER_PUBLIK_NYCKEL', /hör till samma lager/, MOLN);
  }
});

test('värden måste vara den som nyckelns lager har, i båda lagren', () => {
  for (const [namn, atkomst, fel] of [['DEALERWORKER_PRIVAT_VARD', 'private', 'public'], ['DEALERWORKER_PUBLIK_VARD', 'public', 'private']] as const) {
    const vard = MOLN[namn];
    for (const varde of [
      FORVAXLAD[namn], `https://${vard}`, `${vard}/`, `${vard}.example.test`, vard.toUpperCase(), vard.replace(`.${atkomst}.`, `.${fel}.`), 'hemlig.example.test',
    ]) {
      nekas({ [namn]: varde }, namn, /är inte värden till lagret/, MOLN);
    }
  }
});

test('en privat nyckel till ett annat projekts privata lager nekas, för där ser varje fil ut att vara borta', () => {
  nekas(ANNAT_PROJEKT, 'DEALERWORKER_PRIVAT_VARD', /är inte värden till lagret som DEALERWORKER_PRIVAT_NYCKEL hör till/, MOLN);
});

test('i produktionen nekas den lokala filmappen och varje namn som leverantörens paket läser själv, också tomma', () => {
  for (const varde of [HEL.DEALERWORKER_FILMAPP, '']) nekas({ DEALERWORKER_FILMAPP: varde }, 'DEALERWORKER_FILMAPP', /bara på den egna datorn/, MOLN);
  for (const namn of [
    'BLOB_READ_WRITE_TOKEN', 'BLOB_STORE_ID', 'VERCEL_BLOB_API_URL', 'NEXT_PUBLIC_VERCEL_BLOB_API_URL', 'VERCEL_BLOB_RETRIES', 'VERCEL_BLOB_PROXY_THROUGH_ALTERNATIVE_API',
    'DEBUG', 'NEXT_PUBLIC_DEBUG',
  ]) for (const varde of ['hemligt', '']) nekas({ [namn]: varde }, namn, /läses av leverantörens paket/, MOLN);
});

test('bara exakt production ger molnets lager, och annars läses molnets variabler aldrig', () => {
  for (const NODE_ENV of [undefined, '', 'development', 'test', 'Production', 'production ']) {
    const miljo: NodeJS.ProcessEnv = { ...HEL, NODE_ENV, BLOB_READ_WRITE_TOKEN: 'hemligt', DEBUG: 'hemligt' };
    for (const namn of Object.keys(MOLNMILJO)) {
      if (namn !== 'NODE_ENV') Object.defineProperty(miljo, namn, { enumerable: true, get: () => assert.fail(`${namn} lästes`) });
    }
    assert.deepEqual(lasMiljo(miljo).filer, { slag: 'lokalt', filmapp: HEL.DEALERWORKER_FILMAPP }, `"${NODE_ENV}"`);
  }
});
