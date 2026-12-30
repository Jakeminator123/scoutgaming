import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server.js';
import { NextRequest } from 'next/server.js';
import konfiguration from '../next.config.ts';
import { config, proxy } from '../proxy.ts';

const STUDION = 'https://studion.example.test';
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
