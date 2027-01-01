import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { csp } from '@scout/visning-utseende/csp';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server.js';
import { NextRequest } from 'next/server.js';
import konfiguration from '../next.config.ts';
import { config, proxy } from '../proxy.ts';
import { SIDOR } from '../sidor.ts';
import { studioadress } from '../steg.ts';
import { PUBLIK, tomMiljo } from './miljohjalp.ts';
import { MOLNMILJO } from './pahittat-moln.ts';

tomMiljo();

const STUDION = 'https://studion.example.test';
/** Sidorna som ritar i 3D. */
const I_3D = ['/studio/2-docka', '/studio/3-rorelser', '/studio/4-gra-studio', '/studio/5-lagg-ut'];
/** Listsidorna med scenernas stillbilder. De ritar inget i 3D. */
const MED_BILDER = ['/studio', '/studio/bibliotek/scener', '/studio/bibliotek/dealrar'];
const nextConfig = { basePath: konfiguration.basePath! };

const kor = (vag: string, headers: Record<string, string> = {}): Headers =>
  proxy(new NextRequest(STUDION + vag, { headers, nextConfig })).headers;
/** Huvudet som sidan får. */
const vidare = (svar: Headers, namn: string): string | null => svar.get(`x-middleware-request-${namn}`);

test('varje svar har en ny nonce, samma på begäran och svaret', () => {
  const [forsta, andra] = [kor('/studio'), kor('/studio')];
  const regel = forsta.get('content-security-policy');
  const nonce = /'nonce-([^']+)'/.exec(regel ?? '')?.[1];
  assert.ok(nonce);
  assert.notEqual(regel, andra.get('content-security-policy'));
  assert.equal(vidare(forsta, 'x-nonce'), nonce);
  assert.equal(vidare(forsta, 'content-security-policy'), regel);
  assert.doesNotMatch(regel!, /unsafe-eval|ws:/);
  assert.match(regel!, /(?:^|; )frame-ancestors 'self'(?:;|$)/);
});

test('bara steg 2 till 5 får det som 3D behöver, och frågan i adressen ändrar inget', () => {
  const regel = (vag: string): string => kor(vag).get('content-security-policy')!;
  for (const vag of [...I_3D, '/studio/4-gra-studio?bord=vinrod']) {
    assert.match(regel(vag), /'wasm-unsafe-eval'/, vag);
    assert.match(regel(vag), /(?:^|; )img-src [^;]*blob:/, vag);
    assert.equal(vidare(kor(vag), 'content-security-policy')?.includes("'wasm-unsafe-eval'"), true, vag);
  }
  const andra = [...SIDOR.map((sida) => studioadress(sida.vag)).filter((vag) => !I_3D.includes(vag)), '/studio/3-rorelser/x', '/studio/4-gra-studio/x', '/studio/x?/4-gra-studio'];
  assert.equal(andra.length, 9);
  for (const vag of andra) assert.doesNotMatch(regel(vag), /wasm-unsafe-eval|blob:/, vag);
  // Steg 5 får exakt det som steg 4 har, och inget mer.
  const utanNonce = (vag: string): string => regel(vag).replace(/'nonce-[^']+'/g, "'nonce'");
  assert.equal(utanNonce('/studio/5-lagg-ut'), utanNonce('/studio/4-gra-studio'));
});

test('lagrets värd: allt i steg 2 till 5, bara bilder på listsidorna och ingenting på de andra. Utan värd är regeln den vanliga', (t) => {
  t.after(tomMiljo);
  /** Sidans regel, och samma regel räknad ur valen med svarets egen nonce. De ska vara lika tecken för tecken. */
  const lika = (vag: string, val: Omit<Parameters<typeof csp>[0], 'nonce'>): string => {
    const regel = kor(vag).get('content-security-policy')!;
    assert.equal(regel, csp({ nonce: /'nonce-([^']+)'/.exec(regel)![1]!, ...val }), vag);
    return regel;
  };
  const alla = SIDOR.map(({ vag }) => studioadress(vag));
  const andra = [...alla.filter((vag) => !I_3D.includes(vag) && !MED_BILDER.includes(vag)), '/studio/finns-inte', '/studio/bibliotek', '/studio/bibliotek/scener/x'];
  assert.equal(andra.length, 6);
  const lager = 'lagret.example.test';
  const medLagret = (regel: string): string[] => regel.split('; ').filter((del) => del.includes(lager));

  process.env.FILVARD = lager;
  for (const vag of MED_BILDER) {
    const regel = lika(vag, { lager });
    assert.deepEqual(medLagret(regel), [`img-src 'self' data: https://${lager}`], vag);
    assert.doesNotMatch(regel, /wasm-unsafe-eval|blob:/, vag);
  }
  for (const vag of I_3D) {
    assert.deepEqual(medLagret(lika(vag, { tredimension: true, lager })).map((del) => del.split(' ')[0]), ['img-src', 'media-src', 'connect-src'], vag);
  }
  for (const vag of andra) assert.deepEqual(medLagret(lika(vag, {})), [], vag);

  for (const varde of [undefined, '', 'https://lagret.example.test', 'lagret.example.test; script-src *', 'lagret.example.test/a']) {
    if (varde === undefined) delete process.env.FILVARD;
    else process.env.FILVARD = varde;
    for (const vag of I_3D) lika(vag, { tredimension: true });
    for (const vag of [...MED_BILDER, ...andra]) lika(vag, {});
  }
});

test('proxyn läser inte miljo.ts, för då följer databasen med i varje anrop', () => {
  const lasta = new Set<string>();
  const folj = (fil: string): void => {
    if (lasta.has(fil)) return;
    lasta.add(fil);
    for (const [, nasta] of readFileSync(join(import.meta.dirname, '..', fil), 'utf8').matchAll(/^import (?!type ).* from '\.\/([^']+)';$/gm)) folj(nasta!);
  };
  folj('proxy.ts');
  assert.deepEqual([...lasta].sort(), ['filer.ts', 'lagerval.ts', 'proxy.ts', 'sidor.ts', 'steg.ts', 'varden.ts']);
});

test('sidan får hela den publika vägen, med /studio och frågan', () => {
  for (const vag of ['/studio', '/studio/1-input', '/studio/4-gra-studio?a=1', '/studio/finns-inte']) {
    const svar = kor(vag);
    assert.equal(vidare(svar, 'x-scout-vag'), vag);
    assert.equal(svar.get('x-middleware-next'), '1');
    assert.equal(svar.get('x-middleware-rewrite'), null);
  }
});

test('den som frågar kan inte skicka egen nonce, säkerhetsregel eller interna huvuden', () => {
  const svar = kor('/studio/1-input', {
    'x-nonce': 'egen',
    'content-security-policy': "script-src 'nonce-egen'",
    'content-security-policy-report-only': "script-src 'nonce-egen'",
    'x-scout-vag': '/studio/egen',
    'x-scout-hemlighet': 'egen',
    'x-scout-konto': 'egen',
  });
  assert.equal(vidare(svar, 'x-scout-vag'), '/studio/1-input');
  assert.equal(vidare(svar, 'x-scout-konto'), null);
  assert.doesNotMatch([...svar.values()].join('\n'), /egen/);
});

test('kakan, värden och det som webbläsaren säger om avsändaren går orört till sidan', () => {
  const huvuden = { cookie: '__Host-scout=a', host: 'studion.example.test', origin: 'https://ond.exempel.invalid', 'sec-fetch-site': 'cross-site' };
  const svar = kor('/studio', huvuden);
  for (const [namn, varde] of Object.entries(huvuden)) assert.equal(vidare(svar, namn), varde);
});

test('bara rutterna får webbens adress som värd, och avsändaren skrivs aldrig om', (t) => {
  t.after(tomMiljo);
  const fraga = { host: 'studion.example.test', 'x-forwarded-host': 'studion.example.test', 'x-forwarded-proto': 'http' };
  const avsandaren = { cookie: '__Host-scout=a', origin: 'https://ond.exempel.invalid', 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors' };
  const fick = (vag: string) => {
    const svar = kor(vag, { ...fraga, ...avsandaren });
    for (const [namn, varde] of Object.entries(avsandaren)) assert.equal(vidare(svar, namn), varde, `${vag} ${namn}`);
    return Object.fromEntries(Object.keys(fraga).map((namn) => [namn, vidare(svar, namn)]));
  };
  // Utan webbens adress ändras inget, och då nekar rutten.
  assert.deepEqual(fick('/studio/api/filer/tillstand'), fraga);
  process.env.PUBLIK_ADRESS = PUBLIK;
  for (const vag of ['/studio/api/filer/tillstand', '/studio/api/fil/x']) {
    assert.deepEqual(fick(vag), { host: 'webb.example.test', 'x-forwarded-host': 'webb.example.test', 'x-forwarded-proto': 'https' }, vag);
  }
  for (const vag of ['/studio', '/studio/2-docka', '/studio/apiet', '/studio/x/api/fil']) assert.deepEqual(fick(vag), fraga, vag);
});

test('ett svar från en rutt kan aldrig köras som en sida', () => {
  for (const vag of ['/studio/api/fil/x', '/studio/api/filer/tillstand']) {
    assert.equal(kor(vag).get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'; sandbox", vag);
  }
});

test('proxyn körs för varje sida i studion, också den första, men inte för färdiga filer', () => {
  const korsFor = (url: string): boolean => unstable_doesMiddlewareMatch({ config, url, nextConfig });
  for (const vag of ['/studio', '/studio?a=1', '/studio/1-input', '/studio/finns-inte', '/studio/_next/staticx', '/studio/icon.svgx']) assert.ok(korsFor(vag), vag);
  for (const vag of ['/studio/_next/static/a.js', '/studio/_next/image', '/studio/icon.svg', '/studion', '/']) assert.ok(!korsFor(vag), vag);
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

// Molnets lager --------------------------------------------------------------------------------------------------

/** Varje direktiv för sig, utan svarets egen nonce. */
const direktiv = (vag: string): Record<string, string[]> => {
  const regel = kor(vag).get('content-security-policy')!.replace(/'nonce-[^']+'/, "'nonce'");
  return Object.fromEntries(regel.split('; ').map((del) => del.split(' ')).map(([namn, ...kallor]) => [namn!, kallor]));
};
const SIDORNA = SIDOR.map(({ vag }) => studioadress(vag));

test('med molnets lager får varje sida skicka filer till leverantörens adress, och inget annat i regeln ändras', (t) => {
  t.after(tomMiljo);
  t.after(() => delete process.env.FILVARD);
  const andra = ['/studio/finns-inte', '/studio/2-docka/x', '/studio/api', '/studio/api/filer/tillstand', '/studio/api/fil/x', '/studio/api/finns-inte'];
  for (const egen of [{}, { FILVARD: 'lagret.example.test' }]) {
    tomMiljo();
    Object.assign(process.env, egen);
    const lokalt = Object.fromEntries([...SIDORNA, ...andra].map((vag) => [vag, direktiv(vag)]));
    Object.assign(process.env, MOLNMILJO);
    for (const vag of SIDORNA) {
      const vantat = { ...lokalt[vag], 'connect-src': [...lokalt[vag]!['connect-src']!, 'https://vercel.com/api/blob/'] };
      assert.deepEqual(direktiv(vag), vantat, vag);
      assert.doesNotMatch(JSON.stringify(vantat), /\*/, vag);
    }
    for (const vag of andra) assert.deepEqual(direktiv(vag), lokalt[vag], vag);
  }
});

test('lokalt, och när inställningarna inte går ihop, får ingen sida skicka något utanför webben', (t) => {
  t.after(tomMiljo);
  const lokalt = { FILLAGER: 'http://localhost:4870/lokala-filer/lager', FILLAGER_NYCKEL: 'prov_'.repeat(8) };
  const miljoer: Record<string, Record<string, string>> = {
    'det lokala lagret': { PUBLIK_ADRESS: 'http://localhost:4870', ...lokalt },
    'båda lägena': { ...MOLNMILJO, ...lokalt },
    'fel nyckel': { ...MOLNMILJO, STUDIO_PRIVAT_NYCKEL: 'https://ond.example.test; script-src *' },
    'webben på http': { ...MOLNMILJO, PUBLIK_ADRESS: 'http://localhost:4870' },
    'ett av paketets namn': { ...MOLNMILJO, BLOB_STORE_ID: 'prov' },
  };
  for (const [vad, miljo] of Object.entries(miljoer)) {
    tomMiljo();
    Object.assign(process.env, miljo);
    for (const vag of SIDORNA) assert.doesNotMatch(kor(vag).get('content-security-policy')!, /https?:|\*/, `${vad} ${vag}`);
  }
});
