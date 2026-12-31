// Det lokala läget. Det vanliga läget prövas i ingress.test.ts, som är oförändrat.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspect } from 'node:util';
import { IngressFel, lasIngress, lasLokalIngress, provaIngress, signera, type Ingress, type Signerad } from '../index.ts';
import { anrop, MILJO as PA_NATET, NEKAD, SLAGEN, VAG, type Anrop } from './hjalp.ts';

type Miljo = Readonly<Record<string, string | undefined>>;

const WEBBEN = 'http://localhost:3000';
const MOTORN = 'http://127.0.0.1:4000';
const LOKALT = { PUBLIK_ADRESS: WEBBEN, SPELSERVER_ADRESS: MOTORN, INGRESS_HEMLIGHET: PA_NATET.INGRESS_HEMLIGHET };
const ADRESSERNA = ['PUBLIK_ADRESS', 'SPELSERVER_ADRESS'] as const;

const fel = (kod: string, variabel: string) => (e: unknown): boolean => e instanceof IngressFel && e.kod === kod && e.variabel === variabel;
const nekas = (miljo: Miljo, variabel: string, vad?: string): void =>
  assert.throws(() => lasLokalIngress(miljo), fel('ingress_ogiltig', variabel), vad ?? inspect(miljo));

// Inställningen

test('två lokala adresser med var sin port godtas, och osatt ger null', () => {
  assert.deepEqual(lasLokalIngress(LOKALT), { publikAdress: WEBBEN, spelserverAdress: MOTORN, hemlighet: LOKALT.INGRESS_HEMLIGHET });
  const vardar = ['localhost', '127.0.0.1', '[::1]'];
  for (const webben of vardar) {
    for (const motorn of vardar) {
      const adresser = { PUBLIK_ADRESS: `http://${webben}:3000`, SPELSERVER_ADRESS: `http://${motorn}:4000` };
      assert.equal(lasLokalIngress({ ...LOKALT, ...adresser })?.spelserverAdress, adresser.SPELSERVER_ADRESS, inspect(adresser));
    }
  }
  assert.equal(lasLokalIngress({}), null);
  assert.equal(lasLokalIngress({ PUBLIK_ADRESS: '', SPELSERVER_ADRESS: '', INGRESS_HEMLIGHET: '' }), null);
  for (const variabel of Object.keys(LOKALT)) {
    for (const varde of [undefined, '']) assert.throws(() => lasLokalIngress({ ...LOKALT, [variabel]: varde }), fel('ingress_saknas', variabel), variabel);
  }
});

test('varje tecken på molnet nekar för sig, före allt annat', () => {
  // Skrivna för hand: försvinner ett namn ur koden ska det synas här.
  const tecken = {
    NODE_ENV: 'production',
    VERCEL: '1', VERCEL_ENV: 'preview', VERCEL_REGION: 'arn1', VERCEL_URL: 'prov.example.test',
    VERCEL_PROJECT_PRODUCTION_URL: 'spel.example.test', VERCEL_GIT_COMMIT_SHA: '0'.repeat(40),
    RENDER: 'true', RENDER_SERVICE_ID: 'prov', RENDER_GIT_COMMIT: '0'.repeat(40),
    AWS_LAMBDA_FUNCTION_NAME: 'prov', LAMBDA_TASK_ROOT: '/var/task',
  };
  const miljoer: Record<string, Miljo> = {
    'lokala adresser': LOKALT, 'rätta adresser på nätet': PA_NATET, 'inga adresser': {},
    'en adress saknas': { ...LOKALT, PUBLIK_ADRESS: undefined }, 'fel hemlighet': { ...LOKALT, INGRESS_HEMLIGHET: 'kort' },
  };
  for (const [namn, varde] of Object.entries(tecken)) {
    for (const [vad, miljo] of Object.entries(miljoer)) nekas({ ...miljo, [namn]: varde }, 'INGRESS_LAGE', `${namn}, ${vad}`);
    // En tom text är osatt. Vilket annat värde som helst är ett tecken, utom i NODE_ENV.
    assert.ok(lasLokalIngress({ ...LOKALT, [namn]: '' }), `${namn} tom`);
    if (namn !== 'NODE_ENV') for (const annat of ['0', 'false', ' ']) nekas({ ...LOKALT, [namn]: annat }, 'INGRESS_LAGE', `${namn}=${annat}`);
  }
  for (const NODE_ENV of ['development', 'test', undefined]) assert.ok(lasLokalIngress({ ...LOKALT, NODE_ENV }), NODE_ENV);
});

test('en lokal adress och en på nätet nekas åt båda hållen, i båda lägena', () => {
  const lokalWebb = { ...LOKALT, SPELSERVER_ADRESS: PA_NATET.SPELSERVER_ADRESS };
  const lokalMotor = { ...LOKALT, PUBLIK_ADRESS: PA_NATET.PUBLIK_ADRESS };
  nekas(lokalWebb, 'SPELSERVER_ADRESS');
  nekas(lokalMotor, 'PUBLIK_ADRESS');
  nekas(PA_NATET, 'PUBLIK_ADRESS');
  assert.throws(() => lasIngress(lokalWebb), fel('ingress_ogiltig', 'PUBLIK_ADRESS'));
  assert.throws(() => lasIngress(lokalMotor), fel('ingress_ogiltig', 'SPELSERVER_ADRESS'));
});

test('bara exakt http, den egna datorn och en port är en lokal adress', () => {
  const fall: Record<string, readonly string[]> = {
    'en annan värd': [
      'http://bord.example.test', 'http://bord.example.test:5000', 'http://203.0.113.9:5000', 'http://0.0.0.0:5000', 'http://[::]:5000',
      'http://127.0.0.2:5000', 'http://localhost.example.test:5000', 'http://localhost.:5000', 'http://127.0.0.1.example.test:5000',
    ],
    'ett annat protokoll': ['https://localhost:5000', 'https://127.0.0.1:5000', 'https://[::1]:5000', 'ws://localhost:5000', 'localhost:5000'],
    'ingen port': ['http://localhost', 'http://127.0.0.1', 'http://localhost:', 'http://localhost:80', 'http://[::1]:80'],
    'mer än en origin': [
      'http://localhost:5000/', 'http://localhost:5000/vag', 'http://localhost:5000?x=1', 'http://localhost:5000#x',
      'http://nagon@localhost:5000', 'http://nagon:prov@localhost:5000', 'http://localhost:5000@bord.example.test',
    ],
    'en annan skrivning': [
      'http://localhost:5000\n', ' http://localhost:5000', 'http://local\nhost:5000', 'http://LOCALHOST:5000', 'http://127.1:5000',
      'http://2130706433:5000', 'http://localhost:05000', 'http://localhost:99999', 'inte en adress',
    ],
  };
  for (const [vad, varden] of Object.entries(fall)) {
    for (const varde of varden) for (const variabel of ADRESSERNA) nekas({ ...LOKALT, [variabel]: varde }, variabel, `${vad}: ${variabel} ${JSON.stringify(varde)}`);
  }
});

test('samma port på båda nekas, också med olika värdnamn', () => {
  for (const SPELSERVER_ADRESS of ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://[::1]:3000']) {
    nekas({ ...LOKALT, SPELSERVER_ADRESS }, 'SPELSERVER_ADRESS');
  }
});

test('hemligheten har samma krav som i det vanliga läget', () => {
  const lang = 'prov-'.repeat(10);
  for (const INGRESS_HEMLIGHET of ['a'.repeat(31), `${lang}\n`, `${lang}\r\nx-prov: 1`, `${lang} ${lang}`, `${lang}å`, `${lang}\u007f`, 'å'.repeat(32)]) {
    nekas({ ...LOKALT, INGRESS_HEMLIGHET }, 'INGRESS_HEMLIGHET');
    assert.throws(() => lasIngress({ ...PA_NATET, INGRESS_HEMLIGHET }), fel('ingress_ogiltig', 'INGRESS_HEMLIGHET'));
  }
  assert.equal(lasLokalIngress({ ...LOKALT, INGRESS_HEMLIGHET: 'a'.repeat(32) })?.hemlighet, 'a'.repeat(32));
});

test('felet bär aldrig värdet, inte heller molnets', () => {
  const fallen: (readonly [Miljo, string])[] = [[{ ...LOKALT, VERCEL_URL: 'hemligt-varde' }, 'INGRESS_LAGE']];
  for (const variabel of Object.keys(LOKALT)) {
    for (const varde of ['hemligt-varde', 'http://hemligt-varde:1', 'http://hemligt-varde@[::1]:1', 'http://[hemligt-varde']) {
      fallen.push([{ ...LOKALT, [variabel]: varde }, variabel]);
    }
  }
  for (const [miljo, variabel] of fallen) {
    assert.throws(() => lasLokalIngress(miljo), (e: unknown) => {
      assert.ok(e instanceof IngressFel);
      assert.equal(e.cause, undefined);
      assert.doesNotMatch(inspect(e, { showHidden: true, depth: 5 }), /hemligt-varde/);
      assert.equal(e.message, `${variabel} är ogiltig.`);
      return true;
    });
  }
});

test('det vanliga läget läser bara sina tre variabler och öppnas inte av INGRESS_LAGE', () => {
  const lasta = new Set<string>();
  const vakt = (miljo: Miljo): Miljo => new Proxy(miljo, {
    get(mal, namn) {
      lasta.add(String(namn));
      return mal[String(namn)];
    },
    ownKeys: () => assert.fail('miljön räknades upp'),
  });
  assert.deepEqual(lasIngress(vakt({ ...PA_NATET, INGRESS_LAGE: 'lokalt' })), lasIngress(PA_NATET));
  assert.deepEqual([...lasta].sort(), Object.keys(PA_NATET).sort());

  assert.throws(() => lasIngress({ ...LOKALT, INGRESS_LAGE: 'lokalt' }), fel('ingress_ogiltig', 'PUBLIK_ADRESS'));
  // Ett bygge på nätet har tecknen, och där är de inget fel.
  assert.ok(lasIngress({ ...PA_NATET, NODE_ENV: 'production', VERCEL: '1', RENDER: 'true' }));
  // Inte heller det lokala läget räknar upp miljön: den kan bära annat än det som får läsas.
  assert.ok(lasLokalIngress(vakt(LOKALT)));
});

// Signaturen

const last = lasLokalIngress(LOKALT);
assert.ok(last);
const INGRESS: Ingress = last;
const prova = (fraga: Anrop) => provaIngress(fraga, INGRESS);

/** Ett anrop från webbläsaren på WEBBEN, signerat och skickat till MOTORN. andra byter eller tar bort ett huvud efteråt. */
function signerat(slag: Signerad, andra: Record<string, string | undefined> = {}, ingress = INGRESS): Anrop {
  const huvuden = signera(new Headers({
    origin: WEBBEN, cookie: 'scout_session=prov', 'x-forwarded-proto': 'http', ...(slag === 'anslutning' ? { connection: 'Upgrade', upgrade: 'websocket' } : {}),
  }), ingress);
  huvuden.set('host', '127.0.0.1:4000');
  for (const [namn, varde] of Object.entries(andra)) {
    if (varde === undefined) huvuden.delete(namn);
    else huvuden.set(namn, varde);
  }
  return anrop(slag === 'kommando' ? 'POST' : 'GET', VAG[slag], [...huvuden]);
}

test('signerat går igenom för alla tre slagen, med webbens värd och utan signaturen kvar', () => {
  for (const slag of SLAGEN) {
    const svar = prova(signerat(slag));
    assert.ok(svar.ok && 'huvuden' in svar, slag);
    assert.equal(svar.slag, slag);
    assert.equal(svar.huvuden['host'], 'localhost:3000', slag);
    assert.equal(svar.huvuden['origin'], WEBBEN, slag);
    assert.deepEqual(Object.keys(svar.huvuden).filter((namn) => /^x-(?:scout|forwarded)-/.test(namn)), [], slag);
  }
});

test('värden, signaturen, ursprunget och kakan prövas lika hårt som på nätet', () => {
  for (const slag of SLAGEN) {
    for (const andra of [
      { host: 'localhost:3000' }, { host: 'localhost:4000' }, { host: '127.0.0.1' }, { host: '127.0.0.1:4001' }, { host: undefined },
      { 'x-scout-hemlighet': 'fel' }, { 'x-scout-hemlighet': `${INGRESS.hemlighet.slice(0, -1)}#` }, { 'x-scout-hemlighet': undefined },
      { 'x-scout-publik-adress': 'http://127.0.0.1:3000' }, { 'x-scout-publik-adress': undefined },
      { 'x-forwarded-host': '127.0.0.1:3000' }, { 'x-forwarded-host': undefined },
      { 'x-forwarded-proto': 'http' }, { 'x-forwarded-proto': undefined },
    ]) assert.deepEqual(prova(signerat(slag, andra)), NEKAD, `${slag} ${inspect(andra)}`);
  }
  for (const andra of [
    { origin: 'http://127.0.0.1:3000' }, { origin: 'http://localhost:3001' }, { origin: 'http://localhost' }, { origin: MOTORN },
    { origin: 'https://localhost:3000' }, { origin: 'null' }, { origin: undefined },
    { cookie: undefined }, { cookie: '' }, { upgrade: undefined }, { authorization: 'prov' },
  ]) assert.deepEqual(prova(signerat('anslutning', andra)), NEKAD, inspect(andra));
});

test('en signatur för nätet går inte in lokalt, och en lokal går inte in på nätet, fast hemligheten är densamma', () => {
  const natet = lasIngress(PA_NATET);
  assert.ok(natet);
  assert.equal(natet.hemlighet, INGRESS.hemlighet);
  for (const slag of SLAGEN) {
    assert.deepEqual(prova(signerat(slag, {}, natet)), NEKAD, slag);
    assert.deepEqual(provaIngress(signerat(slag, { host: 'motor.example.test' }), natet), NEKAD, slag);
  }
});
