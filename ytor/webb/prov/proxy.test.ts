import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { csp } from '@scout/visning-utseende/csp';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server.js';
import { NextRequest } from 'next/server.js';
import konfiguration from '../next.config.ts';
import { config, proxy } from '../proxy.ts';
import { LANKVAG, SIDOR } from '../sidor.ts';

const PUBLIK = 'https://webb.example.test';
const SPEL = 'https://spel.example.test';
const BORD = '0b7f3c1e-5d2a-4f6b-8c9d-1e2f3a4b5c6d';
const KOMMANDO = `/api/shared-room/${BORD}/command`;
const SKOBEVIS = `/api/shared-room/${BORD}/skobevis?sko=${BORD}`;
const SKOLISTA = `/api/shared-room/${BORD}/skobevis`;
const BOLAGSLISTA = `/api/shared-room/${BORD}/bolagsbevis`;
const BOLAGSBEVIS = `${BOLAGSLISTA}?sko=${BORD}`;
const hemlighet = 'prov-'.repeat(8);
const STUDIO = 'https://studio.example.test';
/** Tecknen på att processen går i molnet, samma som i grund/ingress. Datorn som kör provet kan ha egna värden. */
const MOLNET = [
  'VERCEL', 'VERCEL_ENV', 'VERCEL_REGION', 'VERCEL_URL', 'VERCEL_PROJECT_PRODUCTION_URL', 'VERCEL_GIT_COMMIT_SHA',
  'RENDER', 'RENDER_SERVICE_ID', 'RENDER_GIT_COMMIT', 'AWS_LAMBDA_FUNCTION_NAME', 'LAMBDA_TASK_ROOT',
];
const VARIABLER = ['PUBLIK_ADRESS', 'SPELSERVER_ADRESS', 'INGRESS_HEMLIGHET', 'STUDIO_ADRESS', 'INGRESS_LAGE', 'NODE_ENV', 'FILVARD', 'FILVAG', ...MOLNET];
const fore = VARIABLER.map((namn) => [namn, process.env[namn]] as const);

const satt = (varden: Readonly<Record<string, string | undefined>>): void => {
  for (const [namn, varde] of Object.entries(varden)) {
    if (varde === undefined) delete process.env[namn];
    else process.env[namn] = varde;
  }
};
const BORDET = '/provbolaget/blackjack/kvallsbordet';
const kopplad = { PUBLIK_ADRESS: PUBLIK, SPELSERVER_ADRESS: SPEL, INGRESS_HEMLIGHET: hemlighet };
/** Den egna datorn: webben på localhost och spelservern på 127.0.0.1. */
const LOKAL_PUBLIK = 'http://localhost:4720';
const LOKALT_SPEL = 'http://127.0.0.1:4721';
const lokalt = { PUBLIK_ADRESS: LOKAL_PUBLIK, SPELSERVER_ADRESS: LOKALT_SPEL, INGRESS_HEMLIGHET: hemlighet, INGRESS_LAGE: 'lokalt' };

beforeEach(() => satt(Object.fromEntries(VARIABLER.map((namn) => [namn, undefined]))));
afterEach(() => {
  satt(Object.fromEntries(fore));
  mock.restoreAll();
});

const kor = (vag: string, init: { method?: string; headers?: Record<string, string> } = {}, bas = PUBLIK): Headers =>
  proxy(new NextRequest(bas + vag, init)).headers;
/** Huvudet som sidan, rutten eller spelservern får. */
const vidare = (svar: Headers, namn: string): string | null => svar.get(`x-middleware-request-${namn}`);
const nonceUr = (regel: string | null): string | undefined => /'nonce-([^']+)'/.exec(regel ?? '')?.[1];
const tillSidan = (svar: Headers): boolean => svar.get('x-middleware-next') === '1' && svar.get('x-middleware-rewrite') === null;

test('varje svar har en ny nonce, samma på begäran och svaret', () => {
  const [forsta, andra] = [kor('/'), kor('/')];
  const nonce = nonceUr(forsta.get('content-security-policy'));
  assert.ok(nonce);
  assert.notEqual(nonce, nonceUr(andra.get('content-security-policy')));
  assert.equal(vidare(forsta, 'x-nonce'), nonce);
  assert.equal(vidare(forsta, 'content-security-policy'), forsta.get('content-security-policy'));
  assert.doesNotMatch(forsta.get('content-security-policy')!, /unsafe-eval|ws:/);
});

test('den som frågar kan inte skicka egen nonce, säkerhetsregel eller interna huvuden', () => {
  const svar = kor('/chef?a=1', {
    headers: {
      'x-nonce': 'egen',
      'content-security-policy': "script-src 'nonce-egen'",
      'content-security-policy-report-only': "script-src 'nonce-egen'",
      'x-scout-vag': '/spelbolag',
      'x-scout-hemlighet': 'egen',
      'x-scout-konto': 'egen',
    },
  });
  assert.equal(vidare(svar, 'x-scout-vag'), '/chef?a=1');
  assert.notEqual(vidare(svar, 'x-nonce'), 'egen');
  assert.doesNotMatch([...svar.values()].join('\n'), /egen/);
});

test('plattformens adress och kakorna når våra egna sidor och rutter', () => {
  const huvuden = { 'x-vercel-forwarded-for': '192.0.2.1', 'x-forwarded-for': '192.0.2.1', cookie: '__Host-scout=a; annan=b' };
  const svar = kor('/api/halsa', { headers: huvuden });
  for (const [namn, varde] of Object.entries(huvuden)) assert.equal(vidare(svar, namn), varde);
});

test('sidorna går vidare som sidor, också när spelet är kopplat', () => {
  satt(kopplad);
  for (const vag of ['/', '/visning', '/chef', '/spelbolag', '/logga-in?till=%2Fchef', '/studio', '/finns-inte']) {
    const svar = kor(vag);
    assert.ok(tillSidan(svar), vag);
    assert.equal(vidare(svar, 'x-scout-vag'), vag);
    assert.equal(vidare(svar, 'x-scout-hemlighet'), null);
  }
});

test('kommandot och skobevisets vägar går signerade till spelservern och sparas aldrig', () => {
  satt(kopplad);
  for (const [method, vag] of [['POST', KOMMANDO], ['GET', SKOBEVIS], ['GET', SKOLISTA], ['GET', BOLAGSLISTA], ['GET', BOLAGSBEVIS]] as const) {
    const svar = kor(vag, {
      method,
      headers: { 'x-scout-hemlighet': 'egen', 'x-forwarded-host': 'annan.example.test', forwarded: 'host=annan.example.test', range: 'bytes=2-7', 'x-real-ip': '192.0.2.1' },
    });
    assert.equal(svar.get('x-middleware-rewrite'), SPEL + vag);
    assert.equal(vidare(svar, 'x-scout-hemlighet'), hemlighet);
    assert.equal(vidare(svar, 'x-scout-publik-adress'), PUBLIK);
    assert.equal(vidare(svar, 'x-forwarded-host'), 'webb.example.test');
    assert.equal(vidare(svar, 'x-forwarded-proto'), 'https');
    assert.equal(vidare(svar, 'range'), 'bytes=2-7');
    for (const namn of ['forwarded', 'x-real-ip', 'x-nonce', 'x-scout-vag']) assert.equal(vidare(svar, namn), null, namn);
    assert.equal(svar.get('x-vercel-enable-rewrite-caching'), '0');
    assert.equal(svar.get('cdn-cache-control'), 'no-store');
    // Hemligheten finns bara på begäran som går vidare.
    for (const [namn, varde] of svar) if (namn !== 'x-middleware-request-x-scout-hemlighet') assert.ok(!varde.includes(hemlighet), namn);
  }
});

test('spelservern får webbens egna kakor och inga andra', () => {
  satt(kopplad);
  const med = kor(KOMMANDO, { method: 'POST', headers: { cookie: 'annan=1; __Host-spelare=a; _vercel_jwt=2' } });
  assert.equal(vidare(med, 'cookie'), '__Host-spelare=a');
  assert.equal(vidare(kor(KOMMANDO, { method: 'POST', headers: { cookie: 'annan=1' } }), 'cookie'), null);
});

test('ingen annan väg eller metod signeras', () => {
  satt(kopplad);
  for (const [method, vag] of [
    ['GET', KOMMANDO],
    ['POST', SKOBEVIS],
    ['POST', SKOLISTA],
    ['POST', BOLAGSLISTA],
    ['POST', BOLAGSBEVIS],
    ['GET', `${BOLAGSLISTA}?bolag=${BORD}`],
    ['GET', `/shared-room/${BORD}`],
    ['POST', `${KOMMANDO}?a=1`],
    ['POST', `${KOMMANDO}/`],
    ['POST', KOMMANDO.replace('command', '%63ommand')],
    // Bara webbens egen server frågar om bokföringen.
    ['GET', '/api/drift/bocker'],
    ['GET', '/halsa'],
    ['GET', '/version'],
  ] as const) {
    const svar = kor(vag, { method });
    assert.ok(tillSidan(svar), `${method} ${vag}`);
    assert.equal(vidare(svar, 'x-scout-hemlighet'), null);
  }
});

test('är spelet inte kopplat går anropet till vår egen 404, och loggen har bara namnet', () => {
  const logg = mock.method(console, 'error', () => {});
  assert.ok(tillSidan(kor(KOMMANDO, { method: 'POST' })));
  assert.equal(logg.mock.callCount(), 0);

  satt({ PUBLIK_ADRESS: PUBLIK });
  assert.ok(tillSidan(kor(KOMMANDO, { method: 'POST' })));
  assert.deepEqual(logg.mock.calls[0]?.arguments, ['Spelservern är inte kopplad: ingress_saknas SPELSERVER_ADRESS']);

  satt({ ...kopplad, PUBLIK_ADRESS: 'http://localhost:4440' });
  assert.ok(tillSidan(kor(KOMMANDO, { method: 'POST' })));
  assert.deepEqual(logg.mock.calls[1]?.arguments, ['Spelservern är inte kopplad: ingress_ogiltig PUBLIK_ADRESS']);
});

test('på den egna datorn går kommando och skobevis signerade till den lokala adressen, också i ett färdigt bygge', () => {
  for (const NODE_ENV of [undefined, 'development', 'production']) {
    satt({ ...lokalt, NODE_ENV });
    for (const [method, vag] of [['POST', KOMMANDO], ['GET', SKOBEVIS]] as const) {
      const svar = kor(vag, { method, headers: { 'x-scout-hemlighet': 'egen', 'x-forwarded-host': 'annan.example.test', cookie: 'annan=1; __Host-spelare=a' } }, LOKAL_PUBLIK);
      assert.equal(svar.get('x-middleware-rewrite'), LOKALT_SPEL + vag, NODE_ENV);
      assert.equal(vidare(svar, 'x-scout-hemlighet'), hemlighet);
      assert.equal(vidare(svar, 'x-scout-publik-adress'), LOKAL_PUBLIK);
      assert.equal(vidare(svar, 'x-forwarded-host'), 'localhost:4720');
      assert.equal(vidare(svar, 'cookie'), '__Host-spelare=a');
      for (const [namn, varde] of svar) if (namn !== 'x-middleware-request-x-scout-hemlighet') assert.ok(!varde.includes(hemlighet), namn);
    }
    const sidan = kor('/chef', {}, LOKAL_PUBLIK);
    assert.ok(tillSidan(sidan));
    assert.equal(vidare(sidan, 'x-scout-hemlighet'), null);
  }
});

test('i molnet är det lokala läget ett fel, också med rätta adresser, och det vanliga läget är som förut', () => {
  const logg = mock.method(console, 'error', () => {});
  for (const namn of MOLNET) {
    for (const adresser of [lokalt, { ...kopplad, INGRESS_LAGE: 'lokalt' }]) {
      satt({ ...adresser, NODE_ENV: 'production', [namn]: '1' });
      const svar = kor(KOMMANDO, { method: 'POST' });
      assert.ok(tillSidan(svar), namn);
      assert.equal(vidare(svar, 'x-scout-hemlighet'), null);
      assert.deepEqual(logg.mock.calls.at(-1)?.arguments, ['Spelservern är inte kopplad: ingress_ogiltig INGRESS_LAGE'], namn);
    }
    satt({ ...kopplad, INGRESS_LAGE: undefined });
    assert.equal(kor(KOMMANDO, { method: 'POST' }).get('x-middleware-rewrite'), SPEL + KOMMANDO, namn);
    satt({ [namn]: undefined });
  }
  assert.equal(logg.mock.callCount(), MOLNET.length * 2);
});

test('läget gissas aldrig: bara det exakta ordet öppnar för den egna datorn, och en blandning nekas', () => {
  const logg = mock.method(console, 'error', () => {});
  const nekas = (varden: Readonly<Record<string, string | undefined>>, variabel: string): void => {
    satt({ ...lokalt, ...varden });
    assert.ok(tillSidan(kor(KOMMANDO, { method: 'POST' })), JSON.stringify(varden));
    assert.deepEqual(logg.mock.calls.at(-1)?.arguments, [`Spelservern är inte kopplad: ingress_ogiltig ${variabel}`]);
  };
  for (const INGRESS_LAGE of [undefined, '', 'Lokalt', ' lokalt', 'lokal', '1', 'true']) nekas({ INGRESS_LAGE }, 'PUBLIK_ADRESS');
  nekas({ PUBLIK_ADRESS: PUBLIK }, 'PUBLIK_ADRESS');
  nekas({ SPELSERVER_ADRESS: SPEL }, 'SPELSERVER_ADRESS');
  assert.equal(logg.mock.callCount(), 9);
});

test('studion får sina egna sidor, filer och anrop, med bara Scouts kaka och utan webbens säkerhetsregel', () => {
  satt({ ...kopplad, STUDIO_ADRESS: STUDIO });
  for (const [method, vag] of [
    ['GET', '/studio'], ['HEAD', '/studio/4-gra-studio'], ['GET', '/studio/finns-inte?a=1&b=%2F'], ['POST', '/studio/api/prov'],
    ['GET', '/studio//ond.example.test/x'], ['GET', '/studio/_next/static/a.js'],
  ] as const) {
    const svar = kor(vag, {
      method,
      headers: {
        cookie: 'annan=1; __Host-spelare=a; __Host-scout=b; __Host-bolag=c; _vercel_jwt=2',
        'x-scout-vag': '/egen', 'x-scout-konto': 'egen', 'x-nonce': 'egen', 'content-security-policy': 'egen', 'sec-fetch-site': 'same-origin',
      },
    });
    assert.equal(svar.get('x-middleware-rewrite'), STUDIO + vag);
    assert.equal(vidare(svar, 'cookie'), '__Host-scout=b');
    assert.equal(vidare(svar, 'sec-fetch-site'), 'same-origin');
    assert.equal(svar.get('content-security-policy'), null);
    // Varken ingressens hemlighet eller något som bara proxyn får sätta följer med.
    assert.deepEqual([...svar.keys()].filter((namn) => /x-scout-|x-nonce|content-security/.test(namn)), [], vag);
    assert.ok([...svar.values()].every((varde) => !varde.includes(hemlighet) && !varde.includes('egen')), vag);
  }
  assert.equal(vidare(kor('/studio', { headers: { cookie: 'annan=1; __Host-spelare=a' } }), 'cookie'), null);
  // Också den som är utloggad ser studions adress i svaret. Den skyddar inget: det gör studions egen prövning.
  assert.equal(kor('/studio/4-gra-studio').get('x-middleware-rewrite'), `${STUDIO}/studio/4-gra-studio`);
});

test('studions sidor och anrop sparas aldrig, men de färdiga filerna får sparas', () => {
  satt({ PUBLIK_ADRESS: PUBLIK, STUDIO_ADRESS: STUDIO });
  const sparas = (vag: string) => {
    const svar = kor(vag);
    return [svar.get('x-vercel-enable-rewrite-caching'), svar.get('cdn-cache-control')];
  };
  for (const vag of ['/studio', '/studio/1-input', '/studio/api/prov', '/studio/_next/image?url=a', '/studio/_next/staticx']) assert.deepEqual(sparas(vag), ['0', 'no-store'], vag);
  assert.deepEqual(sparas('/studio/_next/static/a.js'), [null, null]);
});

test('en annan väg går aldrig till studion, och utan giltig adress blir det vår egen 404', () => {
  satt({ PUBLIK_ADRESS: PUBLIK, STUDIO_ADRESS: STUDIO });
  for (const vag of ['/', '/studion', '/studio-2', '/visning/studio/3-rorelser', '/chef/studio', '/studio/../chef']) assert.ok(tillSidan(kor(vag)), vag);

  for (const STUDIO_ADRESS of [undefined, '', 'studio.example.test', `${STUDIO}/studio`, 'http://studio.example.test', PUBLIK]) {
    satt({ STUDIO_ADRESS });
    for (const vag of ['/studio', '/studio/4-gra-studio', '/studio/_next/static/a.js']) {
      const svar = kor(vag);
      assert.ok(tillSidan(svar), `${STUDIO_ADRESS} ${vag}`);
      assert.equal(vidare(svar, 'x-scout-vag'), vag);
      assert.ok(svar.get('content-security-policy'));
    }
  }
});

test('varje svar säger att bara vår egen adress får rama in sidan', () => {
  satt(kopplad);
  for (const [method, vag] of [['GET', '/'], ['HEAD', '/visning'], ['GET', '/finns-inte'], ['POST', KOMMANDO]] as const) {
    assert.match(kor(vag, { method }).get('content-security-policy') ?? '', /(?:^|; )frame-ancestors 'self'(?:;|$)/, vag);
  }
});

test('bara bordets sida får kanalens adress, och värden kommer ur inställningen, aldrig ur begäran', () => {
  const kallor = (vag: string, init = {}, bas = PUBLIK): string => /connect-src ([^;]*)/.exec(kor(vag, init, bas).get('content-security-policy') ?? '')?.[1] ?? '';
  // Utan inställningen finns inget bord att öppna.
  assert.equal(kallor(BORDET), "'self'");
  satt({ PUBLIK_ADRESS: PUBLIK });
  assert.equal(kallor(BORDET), "'self' wss://webb.example.test");
  assert.equal(kallor(`${BORDET}?a=1`), "'self' wss://webb.example.test");
  assert.equal(kallor(BORDET, { headers: { host: 'ond.example.test', 'x-forwarded-host': 'ond.example.test' } }, 'https://ond.example.test'), "'self' wss://webb.example.test");
  for (const vag of ['/', '/lobby', '/provbolaget', '/provbolaget/blackjack', `${BORDET}/mer`, '/provbolaget/okant/kvallsbordet', '/chef/blackjack/kvallsbordet', '/provbolaget/blackjack/Bord']) {
    assert.equal(kallor(vag), "'self'", vag);
  }
  satt({ PUBLIK_ADRESS: 'https://webb.example.test/x' });
  assert.equal(kallor(BORDET), "'self'");
  satt({ PUBLIK_ADRESS: LOKAL_PUBLIK });
  assert.equal(kallor(BORDET), "'self' wss://localhost:4720");
});

/** Säkerhetsregeln på svaret, och samma regel räknad ur valen med svarets egen nonce. Sidan ska få den ordagrant. */
function reglerna(vag: string, val: Omit<Parameters<typeof csp>[0], 'nonce'>, bas = PUBLIK): [string | null, string] {
  const svar = kor(vag, {}, bas);
  const regel = svar.get('content-security-policy');
  if (tillSidan(svar)) assert.equal(vidare(svar, 'content-security-policy'), regel, vag);
  return [regel, csp({ nonce: nonceUr(regel)!, ...val })];
}

test('3D släpps fram bara vid ett bord, och sidan med den hemliga koden har samma regel som utan lager', () => {
  satt({ ...kopplad, FILVARD: 'lager.example.test' });
  for (const vag of [BORDET, `${BORDET}?a=1`]) {
    const [regel, vantad] = reglerna(vag, { bord: 'webb.example.test', tredimension: true, lager: 'lager.example.test' });
    assert.equal(regel, vantad, vag);
    assert.match(regel!, /'wasm-unsafe-eval'/);
    for (const del of ['img-src', 'media-src', 'connect-src']) assert.match(regel!, new RegExp(`(?:^|; )${del} [^;]*https://lager\\.example\\.test(?: |;|$)`), del);
  }
  for (const vag of [LANKVAG, `${LANKVAG}?t=x`, '/api/konto/logga-in', KOMMANDO]) {
    const [regel, vantad] = reglerna(vag, {});
    assert.equal(regel, vantad, vag);
    assert.doesNotMatch(regel!, /wasm-unsafe-eval|blob:|lager/, vag);
  }
});

test('varje sida som går att lämna utan omladdning får hämta bilder ur lagret, men inget annat, och aldrig 3D', () => {
  const sidorna = [
    ...SIDOR.map(({ vag }) => vag).filter((vag) => vag !== LANKVAG && vag !== '/[bolag]/[spel]/[spelbord]').map((vag) => vag.replaceAll(/\[\w+\]/g, 'provbolaget')),
    // Också sidor som inte finns: därifrån går det att gå hem, och vidare till lobbyn.
    '/lobby?bolag=provbolaget', '/provbolaget/blackjack', `${BORDET}/mer`, '/provbolaget/okant/kvallsbordet', '/chef/blackjack/kvallsbordet', '/lobby/mer', `/?till=${BORDET}`,
  ];
  for (const vag of ['/', '/lobby', '/spelbolag/provbolaget', '/spelbolag/provbolaget/nytt']) assert.ok(sidorna.includes(vag), vag);
  satt({ ...kopplad, FILVARD: 'lager.example.test' });
  for (const vag of sidorna) {
    const [regel, vantad] = reglerna(vag, { lager: 'lager.example.test' });
    assert.equal(regel, vantad, vag);
    // Lagrets värd står en enda gång, och bara bland bilderna.
    assert.deepEqual(regel!.split('; ').filter((del) => del.includes('lager')), ["img-src 'self' data: https://lager.example.test"], vag);
    assert.doesNotMatch(regel!, /wasm-unsafe-eval|blob:/, vag);
  }
  // Utan lager, med en trasig värd och med filerna på den egna adressen är regeln den vanliga.
  for (const miljo of [{ FILVARD: undefined }, { FILVARD: 'lager.example.test; script-src *' }]) {
    satt(miljo);
    for (const vag of sidorna) assert.equal(...reglerna(vag, {}));
  }
  satt({ ...lokalt, FILVARD: undefined, FILVAG: '/lokala-filer/publikt' });
  for (const vag of sidorna) assert.equal(...reglerna(vag, {}, LOKAL_PUBLIK));
});

test('utan lager har bordet samma regel som förut, och en trasig värd stoppar ingen sida', () => {
  const FILVAG = '/lokala-filer/publikt';
  for (const miljo of [
    {}, { FILVARD: '' }, { FILVARD: 'https://lager.example.test' }, { FILVARD: 'lager.example.test; script-src *' }, { FILVARD: 'lager.example.test/a' },
    // Vägen på den egna adressen gäller bara i det lokala läget.
    { FILVAG }, { FILVAG, INGRESS_LAGE: 'Lokalt' },
  ]) {
    satt({ ...kopplad, FILVARD: undefined, FILVAG: undefined, INGRESS_LAGE: undefined, ...miljo });
    const [regel, vantad] = reglerna(BORDET, { bord: 'webb.example.test' });
    assert.equal(regel, vantad, JSON.stringify(miljo));
  }
  satt({ ...lokalt, FILVARD: undefined, FILVAG });
  const [regel, vantad] = reglerna(BORDET, { bord: 'localhost:4720', tredimension: true }, LOKAL_PUBLIK);
  assert.equal(regel, vantad);
  assert.doesNotMatch(regel!, /https:/);
  assert.equal(...reglerna('/lobby', {}, LOKAL_PUBLIK));
});

test('proxyn läser inte miljo.ts, för då följer databasen med i varje anrop', () => {
  const lasta = new Set<string>();
  const folj = (fil: string): void => {
    if (lasta.has(fil)) return;
    lasta.add(fil);
    for (const [, nasta] of readFileSync(fil, 'utf8').matchAll(/^import (?!type )[^;]* from '(\.[^']+)';$/gm)) folj(join(fil, '..', nasta!));
  };
  const webben = join(import.meta.dirname, '..');
  folj(join(webben, 'proxy.ts'));
  assert.deepEqual([...lasta].map((fil) => fil.slice(webben.length + 1).replaceAll('\\', '/')).sort(), [
    'adress.ts', 'delar/lager.ts', 'ingress.ts', 'kakor.ts', 'proxy.ts', 'sidor.ts', 'studion.ts', 'ursprung.ts',
  ]);
});

test('next.config.ts har de andra rubrikerna, och säkerhetsregeln står bara i proxyn', async () => {
  const [alla, ...fler] = (await konfiguration('phase-development-server').headers?.()) ?? [];
  // Sidans adress bär koden ur mejlet. Den sista raden gäller, så den egna står efter den allmänna.
  assert.deepEqual(fler, [{ source: LANKVAG, headers: [{ key: 'Referrer-Policy', value: 'strict-origin' }] }]);
  assert.equal(alla?.source, '/:path*');
  assert.deepEqual(
    alla.headers.map(({ key }) => key),
    ['X-Content-Type-Options', 'Referrer-Policy', 'Strict-Transport-Security', 'Permissions-Policy'],
  );
});

test('proxyn körs för sidor, rutter och förhämtningar men inte för färdiga filer', () => {
  const korsFor = (url: string, headers = {}): boolean => unstable_doesMiddlewareMatch({ config, url, headers });
  for (const vag of ['/', '/chef', '/api/halsa', KOMMANDO, '/finns-inte', '/icon.svgx', '/_next/staticx', '/studio', '/studio/_next/static/a.js']) assert.ok(korsFor(vag), vag);
  assert.ok(korsFor('/chef', { 'next-router-prefetch': '1', purpose: 'prefetch' }));
  for (const vag of ['/_next/static/a.js', '/_next/image', '/icon.svg']) assert.ok(!korsFor(vag), vag);
});
