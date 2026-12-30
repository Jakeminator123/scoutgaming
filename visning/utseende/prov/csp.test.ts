import assert from 'node:assert/strict';
import { test } from 'node:test';
import { csp, type Cspval } from '../csp.ts';

const nonce = 'a'.repeat(22) + '==';
const las = (val: Partial<Cspval> = {}): Map<string, string[]> =>
  new Map(
    csp({ nonce, ...val })
      .split('; ')
      .map((del) => del.split(' '))
      .map(([namn, ...kallor]) => [namn!, kallor]),
  );

test('en nonce är det enda undantaget för skript, och en annan sajt får inte rama in sidan', () => {
  const regler = las();
  assert.deepEqual(regler.get('default-src'), ["'none'"]);
  assert.deepEqual(regler.get('script-src'), ["'self'", `'nonce-${nonce}'`]);
  assert.deepEqual(regler.get('frame-ancestors'), ["'self'"]);
  assert.deepEqual(regler.get('base-uri'), ["'none'"]);
  // En nonce här hade stängt av 'unsafe-inline' för dialogen och rullistan.
  assert.deepEqual(regler.get('style-src'), ["'self'", "'unsafe-inline'"]);
});

test('unsafe-eval och ws: finns bara under utveckling, och skript får aldrig unsafe-inline', () => {
  const allt = { tredimension: true, bord: 'spel.example.test', lager: 'filer.example.test' };
  assert.doesNotMatch(csp({ nonce, ...allt }), /'unsafe-eval'|\bws:/);
  const utveckling = las({ ...allt, utveckling: true });
  assert.ok(utveckling.get('script-src')?.includes("'unsafe-eval'"));
  assert.ok(utveckling.get('connect-src')?.includes('ws:'));
  for (const val of [{}, allt, { utveckling: true }]) assert.ok(!las(val).get('script-src')?.includes("'unsafe-inline'"));
});

test('ett val gäller bara sidan som ber om det', () => {
  const fore = csp({ nonce });
  const bordssidan = las({ tredimension: true, bord: 'spel.example.test', lager: 'filer.example.test' });
  assert.ok(bordssidan.get('script-src')?.includes("'wasm-unsafe-eval'"));
  assert.deepEqual(bordssidan.get('connect-src'), ["'self'", 'blob:', 'https://filer.example.test', 'wss://spel.example.test']);
  assert.deepEqual(bordssidan.get('media-src'), ["'self'", 'blob:', 'https://filer.example.test']);
  assert.deepEqual(bordssidan.get('worker-src'), ["'self'", 'blob:']);

  // Lobbyn behöver bara lagrets bilder.
  const lobbyn = las({ lager: 'filer.example.test' });
  assert.deepEqual(lobbyn.get('img-src'), ["'self'", 'data:', 'https://filer.example.test']);
  assert.deepEqual(lobbyn.get('connect-src'), ["'self'"]);
  assert.deepEqual(lobbyn.get('media-src'), ["'self'"]);

  assert.equal(csp({ nonce }), fore);
  assert.doesNotMatch(fore, /blob:|https:|wss:|wasm/);
});

test('ett värde kan inte lägga till en egen regel', () => {
  for (const fel of [{ nonce: '' }, { nonce: "x'; script-src *" }, { bord: 'a.test; script-src *' }, { lager: 'a.test *' }, { lager: '*' }, { lager: '' }]) {
    assert.throws(() => csp({ nonce, ...fel }), /har fel form/);
  }
});
