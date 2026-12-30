import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server.js';
import { NextRequest } from 'next/server.js';
import konfiguration from '../next.config.ts';
import { config, proxy } from '../proxy.ts';

const PUBLIK = 'https://webb.example.test';
const SPEL = 'https://spel.example.test';
const BORD = '0b7f3c1e-5d2a-4f6b-8c9d-1e2f3a4b5c6d';
const KOMMANDO = `/api/shared-room/${BORD}/command`;
const SKOBEVIS = `/api/shared-room/${BORD}/skobevis?sko=${BORD}`;
const hemlighet = 'prov-'.repeat(8);
const STUDIO = 'https://studio.example.test';
const VARIABLER = ['PUBLIK_ADRESS', 'SPELSERVER_ADRESS', 'INGRESS_HEMLIGHET', 'STUDIO_ADRESS'];
const fore = VARIABLER.map((namn) => [namn, process.env[namn]] as const);

const satt = (varden: Readonly<Record<string, string | undefined>>): void => {
  for (const [namn, varde] of Object.entries(varden)) {
    if (varde === undefined) delete process.env[namn];
    else process.env[namn] = varde;
  }
};
const kopplad = { PUBLIK_ADRESS: PUBLIK, SPELSERVER_ADRESS: SPEL, INGRESS_HEMLIGHET: hemlighet };

beforeEach(() => satt(Object.fromEntries(VARIABLER.map((namn) => [namn, undefined]))));
afterEach(() => {
  satt(Object.fromEntries(fore));
  mock.restoreAll();
});

const kor = (vag: string, init: { method?: string; headers?: Record<string, string> } = {}): Headers =>
  proxy(new NextRequest(PUBLIK + vag, init)).headers;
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

test('kommando och skobevis går signerade till spelservern och sparas aldrig', () => {
  satt(kopplad);
  for (const [method, vag] of [['POST', KOMMANDO], ['GET', SKOBEVIS]] as const) {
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
    ['GET', `/shared-room/${BORD}`],
    ['POST', `${KOMMANDO}?a=1`],
    ['POST', `${KOMMANDO}/`],
    ['POST', KOMMANDO.replace('command', '%63ommand')],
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

test('next.config.ts har de andra rubrikerna, och säkerhetsregeln står bara i proxyn', async () => {
  const [alla, ...fler] = (await konfiguration.headers?.()) ?? [];
  assert.equal(fler.length, 0);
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
