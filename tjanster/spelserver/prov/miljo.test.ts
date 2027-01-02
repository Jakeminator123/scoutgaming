// Varje variabel prövas, och felet bär dess namn men aldrig värdet. Siffran är raden i det gamla provet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { secureRandom } from '@scout/grund-slump/kalla';
import { skapaSpelserver } from '@scout/tjanster-spelserver';
import { sparradPool, INGRESS, INGRESSMILJO, MOTOR, PUBLIK, START } from './hjalp.ts';
import { stangServern } from '../avstangning.ts';
import { lasMiljo, StartFel, type Startmiljo } from '../miljo.ts';
import { oppnaEfterProv } from '../start.ts';
import { provaDatabasen, provaServern } from '../startkontroll.ts';

type Miljo = Record<string, string | undefined>;

const LOSENORD = 'hemligt-provlosenord';
const adress = (val: { roll?: string; vard?: string; databas?: string; fraga?: string } = {}): string =>
  `postgresql://${val.roll ?? 'spelserver'}:${LOSENORD}@${val.vard ?? 'db.example.test'}/${val.databas ?? 'spel'}${val.fraga ?? '?sslmode=verify-full'}`;
const COMMIT = 'abcdef0123456789abcdef0123456789abcdef01';
const LOKALT: Miljo = { PORT: '4710', ...INGRESSMILJO, SPELSERVER_DATABAS_URL: adress() };
const PRODUKTION: Miljo = {
  ...LOKALT, NODE_ENV: 'production', SPELSERVER_COMMIT: COMMIT, SPELSERVER_DATABAS_VARD: 'db.example.test', SPELSERVER_DATABAS_NAMN: 'spel',
};
/** Allt på samma dator: webben på localhost, spelservern och databasen på 127.0.0.1. */
const EGEN_DATOR: Miljo = {
  ...LOKALT, PUBLIK_ADRESS: 'http://localhost:4720', SPELSERVER_ADRESS: 'http://127.0.0.1:4710', INGRESS_LAGE: 'lokalt',
  SPELSERVER_DATABAS_URL: adress({ vard: '127.0.0.1:5432' }),
};

/** Felet ska vara exakt koden och variabelns namn. Då kan inget värde stå i det. */
function nekas(miljo: Miljo, kod: string, variabel: string, vad = ''): void {
  assert.throws(() => lasMiljo(miljo), (fel) => {
    assert.ok(fel instanceof StartFel, `${vad} ${String(fel)}`);
    assert.deepEqual([fel.kod, fel.variabel, fel.message, fel.cause], [kod, variabel, `${kod}: ${variabel}`, undefined], vad);
    return true;
  }, vad);
}

// runtime 131
test('bara de listade variablerna läses, och inget annat följer med', () => {
  const lasta = new Set<string>();
  const miljo = new Proxy<Miljo>({ ...PRODUKTION, ANNAN_HEMLIGHET: 'aldrig', NODE_OPTIONS: '--require=/aldrig.js' }, {
    get(mal, namn) {
      lasta.add(String(namn));
      return Reflect.get(mal, namn) as string | undefined;
    },
    ownKeys: () => assert.fail('hela miljön kopierades'),
  });
  const last = lasMiljo(miljo);
  assert.deepEqual([...lasta].sort(), [
    'INGRESS_HEMLIGHET', 'INGRESS_LAGE', 'NODE_ENV', 'PORT', 'PUBLIK_ADRESS', 'SPELSERVER_ADRESS', 'SPELSERVER_COMMIT',
    'SPELSERVER_DATABAS_NAMN', 'SPELSERVER_DATABAS_URL', 'SPELSERVER_DATABAS_VARD', 'SPRITES_ADRESS',
  ]);
  assert.deepEqual(last, {
    port: 4710, vard: '0.0.0.0', produktion: true, ingress: INGRESS, commit: COMMIT,
    databas: { adress: adress(), vantadVard: 'db.example.test', vantatNamn: 'spel' },
  } satisfies Startmiljo);
  assert.ok(Object.isFrozen(last) && Object.isFrozen(last.databas));
});

// runtime 153
test('en port, en adress eller ett läge som går att tolka på två sätt nekas', () => {
  for (const PORT of ['0', '65536', '99999', '100000', '-1', '4710.5', ' 4710', '4710\n', '04710', '0x10', '1e3', 'http']) {
    nekas({ ...LOKALT, PORT }, 'miljo_ogiltig', 'PORT', PORT);
  }
  for (const [PORT, port] of [['1', 1], ['65535', 65_535]] as const) assert.equal(lasMiljo({ ...LOKALT, PORT }).port, port);
  for (const PUBLIK_ADRESS of ['http://spel.example.test', `${PUBLIK}/`, `${PUBLIK}/vag`, `${PUBLIK}:443`, 'https://localhost', 'https://127.0.0.1']) {
    nekas({ ...LOKALT, PUBLIK_ADRESS }, 'ingress_ogiltig', 'PUBLIK_ADRESS', PUBLIK_ADRESS);
  }
  for (const NODE_ENV of ['Production', 'prod', 'development', 'test', ' production']) nekas({ ...LOKALT, NODE_ENV }, 'miljo_ogiltig', 'NODE_ENV', NODE_ENV);
});

test('bara production lyssnar utåt', () => {
  for (const NODE_ENV of [undefined, '']) {
    const { vard, produktion } = lasMiljo({ ...LOKALT, NODE_ENV });
    assert.deepEqual([vard, produktion], ['127.0.0.1', false]);
  }
  assert.equal(lasMiljo(PRODUKTION).vard, '0.0.0.0');
});

// runtime 175
test('databasens adress måste vara hel och kräva ett prövat certifikat, och de gamla nycklarna gör ingen skillnad', () => {
  for (const fraga of ['', '?sslmode=disable', '?sslmode=prefer', '?sslmode=verify-full&host=annan.example.test', '?ssl=false']) {
    nekas({ ...LOKALT, SPELSERVER_DATABAS_URL: adress({ fraga }) }, 'miljo_ogiltig', 'SPELSERVER_DATABAS_URL', fraga);
  }
  for (const trasig of ['inte en adress', `mysql://spelserver:${LOSENORD}@db.example.test/spel?sslmode=verify-full`, 'postgresql://db.example.test/spel?sslmode=verify-full']) {
    nekas({ ...LOKALT, SPELSERVER_DATABAS_URL: trasig }, 'miljo_ogiltig', 'SPELSERVER_DATABAS_URL', trasig);
  }
  const gamla = { CROUPIER_GAME_DATABASE_URL: 'gammal', CROUPIER_CLOUD_DATA_ROOT: '/var/data', LAB_VIDEO_ARCHIVE: '1', PUBLIC_URL: PUBLIK };
  assert.deepEqual(lasMiljo({ ...LOKALT, ...gamla }), lasMiljo(LOKALT));
  for (const namn of Object.keys(LOKALT)) assert.throws(() => lasMiljo({ ...LOKALT, ...gamla, [namn]: undefined }), StartFel, namn);
});

// single-origin 22
test('spelservern startar aldrig utan hela ingressen', () => {
  assert.deepEqual(lasMiljo(LOKALT).ingress, { publikAdress: PUBLIK, spelserverAdress: MOTOR, hemlighet: INGRESSMILJO.INGRESS_HEMLIGHET });
  for (const namn of ['PUBLIK_ADRESS', 'SPELSERVER_ADRESS', 'INGRESS_HEMLIGHET']) {
    for (const varde of [undefined, '']) nekas({ ...LOKALT, [namn]: varde }, 'ingress_saknas', namn);
  }
  nekas({ ...LOKALT, INGRESS_HEMLIGHET: 'for-kort' }, 'ingress_ogiltig', 'INGRESS_HEMLIGHET');
  nekas({ ...LOKALT, SPELSERVER_ADRESS: 'http://motor.example.test' }, 'ingress_ogiltig', 'SPELSERVER_ADRESS');
  nekas({ ...LOKALT, SPELSERVER_ADRESS: PUBLIK }, 'ingress_ogiltig', 'SPELSERVER_ADRESS');
});

test('med INGRESS_LAGE=lokalt ligger båda adresserna på den egna datorn, och servern lyssnar bara där', () => {
  for (const NODE_ENV of [undefined, '']) {
    const { ingress, vard, produktion } = lasMiljo({ ...EGEN_DATOR, NODE_ENV });
    assert.deepEqual([ingress, vard, produktion], [
      { publikAdress: 'http://localhost:4720', spelserverAdress: 'http://127.0.0.1:4710', hemlighet: INGRESSMILJO.INGRESS_HEMLIGHET }, '127.0.0.1', false,
    ]);
  }
  for (const INGRESS_LAGE of [undefined, '']) nekas({ ...EGEN_DATOR, INGRESS_LAGE }, 'ingress_ogiltig', 'PUBLIK_ADRESS', 'utan läget');
  for (const INGRESS_LAGE of ['Lokalt', 'lokal', ' lokalt', 'lokalt\n', 'produktion', '1']) {
    nekas({ ...EGEN_DATOR, INGRESS_LAGE }, 'miljo_ogiltig', 'INGRESS_LAGE', INGRESS_LAGE);
    nekas({ ...PRODUKTION, INGRESS_LAGE }, 'miljo_ogiltig', 'INGRESS_LAGE', INGRESS_LAGE);
  }
  // En på den egna datorn och en på nätet går aldrig ihop, i något av lägena.
  nekas({ ...EGEN_DATOR, PUBLIK_ADRESS: PUBLIK }, 'ingress_ogiltig', 'PUBLIK_ADRESS');
  nekas({ ...EGEN_DATOR, SPELSERVER_ADRESS: MOTOR }, 'ingress_ogiltig', 'SPELSERVER_ADRESS');
  nekas({ ...LOKALT, PUBLIK_ADRESS: EGEN_DATOR['PUBLIK_ADRESS'] }, 'ingress_ogiltig', 'PUBLIK_ADRESS');
  nekas({ ...LOKALT, SPELSERVER_ADRESS: EGEN_DATOR['SPELSERVER_ADRESS'] }, 'ingress_ogiltig', 'SPELSERVER_ADRESS');
});

test('i det lokala läget ligger också databasen på den egna datorn, i det vanliga får den ligga på nätet', () => {
  for (const vard of ['127.0.0.1', '127.0.0.1:5433', 'localhost:5432', '[::1]:5432']) {
    const SPELSERVER_DATABAS_URL = adress({ vard });
    assert.equal(lasMiljo({ ...EGEN_DATOR, SPELSERVER_DATABAS_URL }).databas.adress, SPELSERVER_DATABAS_URL);
  }
  const andra = [
    'db.example.test', '192.0.2.1', '0.0.0.0', '127.0.0.2', '[::2]', 'localhost.', 'localhost.example.test', '127.0.0.1.example.test',
    '127.0.0.1%2Cdb.example.test',
  ];
  for (const vard of andra) {
    const SPELSERVER_DATABAS_URL = adress({ vard });
    nekas({ ...EGEN_DATOR, SPELSERVER_DATABAS_URL }, 'miljo_ogiltig', 'SPELSERVER_DATABAS_URL', vard);
    // Den väntade värden öppnar inte heller läget.
    nekas({ ...EGEN_DATOR, SPELSERVER_DATABAS_URL, SPELSERVER_DATABAS_VARD: 'db.example.test' }, 'miljo_ogiltig', 'SPELSERVER_DATABAS_URL', vard);
    assert.equal(lasMiljo({ ...LOKALT, SPELSERVER_DATABAS_URL }).databas.adress, SPELSERVER_DATABAS_URL, vard);
  }
});

test('i molnet stoppar det lokala läget starten, också med rätta adresser', () => {
  for (const tecken of [{ NODE_ENV: 'production' }, { RENDER: 'true' }, { RENDER_SERVICE_ID: 'prov' }, { RENDER_GIT_COMMIT: COMMIT }, { VERCEL: '1' }]) {
    nekas({ ...EGEN_DATOR, ...tecken }, 'ingress_ogiltig', 'INGRESS_LAGE', JSON.stringify(tecken));
    nekas({ ...PRODUKTION, INGRESS_LAGE: 'lokalt', ...tecken }, 'ingress_ogiltig', 'INGRESS_LAGE', JSON.stringify(tecken));
  }
  // Tecknen betyder inget i det vanliga läget.
  assert.deepEqual(lasMiljo({ ...PRODUKTION, RENDER: 'true', RENDER_SERVICE_ID: 'prov' }), lasMiljo(PRODUKTION));
});

test('på den egna datorn går de sju frågorna i starten igenom, utan att röra databasen', async (t) => {
  const { ingress, vard } = lasMiljo(EGEN_DATOR);
  const pool = sparradPool();
  const { server } = skapaSpelserver({ ingress, pool, slump: secureRandom(), klocka: { nu: () => START }, commit: null, karnsumma: null });
  t.after(() => stangServern(server, 0));
  await oppnaEfterProv(server, { port: 0, vard, stopp: new AbortController().signal }, (bas) => provaServern(bas, ingress));
  const adress = server.address();
  assert.ok(adress && typeof adress === 'object');
  assert.deepEqual([adress.address, pool.fragor], ['127.0.0.1', []]);
});

// single-origin 67
test('gamla namn på adresserna läses inte', () => {
  const gamla = { CROUPIER_CLOUD_LAYOUT: 'separate-hosts', BO_URL: 'https://bo.example.test', CROUPIER_PUBLIC_ORIGIN: 'https://annan.example.test' };
  assert.deepEqual(lasMiljo({ ...LOKALT, ...gamla }).ingress, INGRESS);
});

// studio-aliases 54
test('saknas alla tre nekas starten, till skillnad från webben', () => {
  nekas({ ...LOKALT, PUBLIK_ADRESS: undefined, SPELSERVER_ADRESS: undefined, INGRESS_HEMLIGHET: undefined }, 'ingress_saknas', 'PUBLIK_ADRESS');
});

// cloud-config 402
test('varje obligatorisk variabel stoppar starten med sitt namn', () => {
  assert.doesNotThrow(() => lasMiljo(PRODUKTION));
  for (const [namn, kod] of [['PORT', 'miljo_saknas'], ['SPELSERVER_DATABAS_URL', 'miljo_saknas']] as const) {
    for (const varde of [undefined, '']) nekas({ ...LOKALT, [namn]: varde }, kod, namn);
  }
  for (const namn of ['SPELSERVER_DATABAS_VARD', 'SPELSERVER_DATABAS_NAMN']) {
    for (const varde of [undefined, '']) {
      nekas({ ...PRODUKTION, [namn]: varde }, 'miljo_saknas', namn);
      assert.doesNotThrow(() => lasMiljo({ ...PRODUKTION, NODE_ENV: '', [namn]: varde }), 'krävs bara i production');
    }
  }
  for (const vard of ['DB.example.test', 'https://db.example.test', 'db.example.test/spel', '-db']) {
    nekas({ ...LOKALT, SPELSERVER_DATABAS_VARD: vard }, 'miljo_ogiltig', 'SPELSERVER_DATABAS_VARD', vard);
  }
  for (const namn of ['1spel', 'spel;drop', 'a'.repeat(64)]) nekas({ ...LOKALT, SPELSERVER_DATABAS_NAMN: namn }, 'miljo_ogiltig', 'SPELSERVER_DATABAS_NAMN', namn);
});

// cloud-config 413
test('ett fel i databasen stoppar starten, och bara dess kod följer med', async () => {
  const fel = Object.assign(new Error(`relation saknas i ${adress()}`), { code: '42P01' });
  const pool = { ...sparradPool(), query: () => Promise.reject(fel) };
  await assert.rejects(provaDatabasen(pool, lasMiljo(LOKALT)), { name: 'StartFel', kod: 'databas_onadd', message: 'databas_onadd: SPELSERVER_DATABAS_URL: 42P01' });
});

test('bordsbilden är avstängd utan adress, och med den krävs nyckeln och referensens hemlighet', () => {
  const SPRITES = { SPRITES_ADRESS: 'https://sprites.example.test', SPRITES_NYCKEL: 'prov-nyckel-'.repeat(3), SPRITES_REFERENSHEMLIGHET: 'prov-referens-'.repeat(3) };
  // Utan adress läses inte ens de andra två, så ett trasigt värde stoppar ingen.
  for (const SPRITES_ADRESS of [undefined, '']) assert.deepEqual(lasMiljo({ ...PRODUKTION, ...SPRITES, SPRITES_NYCKEL: 'kort', SPRITES_ADRESS }), lasMiljo(PRODUKTION));
  for (const bas of [LOKALT, PRODUKTION]) {
    assert.deepEqual(lasMiljo({ ...bas, ...SPRITES, SPRITES_ADRESS: 'https://sprites.example.test/' }).sprites, {
      adress: 'https://sprites.example.test', nyckel: SPRITES.SPRITES_NYCKEL, referenshemlighet: SPRITES.SPRITES_REFERENSHEMLIGHET,
    });
    for (const namn of ['SPRITES_NYCKEL', 'SPRITES_REFERENSHEMLIGHET']) {
      for (const varde of [undefined, '']) nekas({ ...bas, ...SPRITES, [namn]: varde }, 'miljo_saknas', namn);
      for (const varde of ['x'.repeat(31), `${'x'.repeat(32)} x`, `${'x'.repeat(32)}\n`, 'å'.repeat(32)]) nekas({ ...bas, ...SPRITES, [namn]: varde }, 'miljo_ogiltig', namn);
    }
    // Referensens hemlighet används till inget annat.
    for (const varde of [SPRITES.SPRITES_NYCKEL, INGRESSMILJO.INGRESS_HEMLIGHET]) {
      nekas({ ...bas, ...SPRITES, SPRITES_REFERENSHEMLIGHET: varde }, 'miljo_ogiltig', 'SPRITES_REFERENSHEMLIGHET');
    }
    for (const SPRITES_ADRESS of [
      'sprites.example.test', 'http://sprites.example.test', 'https://sprites.example.test/vag', 'https://sprites.example.test?a=1', 'https://a:b@sprites.example.test',
      'https://', 'ftp://127.0.0.1', ' https://sprites.example.test', 'http://127.0.0.1.example.test',
    ]) nekas({ ...bas, ...SPRITES, SPRITES_ADRESS }, 'miljo_ogiltig', 'SPRITES_ADRESS', SPRITES_ADRESS);
  }
  // Klartext går bara till den egna datorn, och aldrig i production.
  for (const SPRITES_ADRESS of ['http://127.0.0.1:4900', 'http://localhost:4900', 'http://[::1]:4900']) {
    assert.equal(lasMiljo({ ...LOKALT, ...SPRITES, SPRITES_ADRESS }).sprites?.adress, SPRITES_ADRESS);
    nekas({ ...PRODUKTION, ...SPRITES, SPRITES_ADRESS }, 'miljo_ogiltig', 'SPRITES_ADRESS', SPRITES_ADRESS);
  }
});

test('commiten är SPELSERVER_COMMIT, sedan värdens egen, annars null', () => {
  const annan = '1'.repeat(40);
  const commit = (miljo: Miljo): string | null => lasMiljo({ ...LOKALT, ...miljo }).commit;
  assert.equal(commit({}), null);
  assert.equal(commit({ SPELSERVER_COMMIT: '', RENDER_GIT_COMMIT: '' }), null);
  assert.equal(commit({ RENDER_GIT_COMMIT: annan }), annan);
  assert.equal(commit({ SPELSERVER_COMMIT: COMMIT.toUpperCase(), RENDER_GIT_COMMIT: annan }), COMMIT);
  for (const namn of ['SPELSERVER_COMMIT', 'RENDER_GIT_COMMIT']) {
    for (const varde of ['a'.repeat(39), 'a'.repeat(41), 'g'.repeat(40), `${COMMIT}\n`]) nekas({ ...LOKALT, [namn]: varde }, 'miljo_ogiltig', namn);
  }
});
