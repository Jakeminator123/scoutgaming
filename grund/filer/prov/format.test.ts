// Filernas form: vad som får en sökväg, vad som är en giltig post och vad som får en publik adress.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  FILTYPER,
  type Filpost,
  filsokvag,
  lasFilsokvag,
  provaFilpost,
  publikAdress,
  sammaFiltyp,
  SLAG,
  type Slag,
  STORSTA_FIL,
} from '../format.ts';

const ID = '3f2b8c14-9d5e-4a7b-8c21-0e6f5d4c3b2a';
const AVTRYCK = 'ab'.repeat(32);
const VARD = 'lokal.public.blob.vercel-storage.com';
const post = (andrat: Record<string, unknown> = {}): Record<string, unknown> => ({
  store: 'blob',
  path: `bakgrunder/${ID}/${AVTRYCK}.png`,
  sha256: AVTRYCK,
  bytes: 10,
  contentType: 'image/png',
  ...andrat,
});

test('varje slag utom rigg får en sökväg som går att läsa tillbaka, för varje filtyp', () => {
  for (const slag of SLAG.filter((namn) => namn !== 'rigg')) {
    for (const [typ, filslut] of Object.entries(FILTYPER)) {
      const path = filsokvag(slag, ID, AVTRYCK, typ);
      assert.equal(path, `${slag}/${ID}/${AVTRYCK}.${filslut}`);
      assert.deepEqual(lasFilsokvag(path), { slag, id: ID, sha256: AVTRYCK, filslut });
      assert.deepEqual(provaFilpost(post({ path, contentType: typ })), post({ path, contentType: typ }));
    }
  }
  assert.throws(() => filsokvag('rigg', ID, AVTRYCK, 'model/gltf-binary'), RangeError);
  assert.equal(lasFilsokvag(`rigg/${ID}/${AVTRYCK}.glb`), null);
});

test('SVG har ingen sökväg och är ingen giltig post', () => {
  assert.throws(() => filsokvag('bakgrunder', ID, AVTRYCK, 'image/svg+xml'), RangeError);
  const path = `bakgrunder/${ID}/${AVTRYCK}.svg`;
  assert.equal(lasFilsokvag(path), null);
  assert.equal(provaFilpost(post({ path, contentType: 'image/svg+xml' })), null);
  assert.equal(provaFilpost(post({ contentType: 'image/svg+xml' })), null);
});

test('en sökväg utanför formen nekas', () => {
  for (const path of [
    '',
    `../${ID}/${AVTRYCK}.png`,
    `bakgrunder/../${AVTRYCK}.png`,
    `bakgrunder/${ID}/../${AVTRYCK}.png`,
    `/bakgrunder/${ID}/${AVTRYCK}.png`,
    `Bakgrunder/${ID}/${AVTRYCK}.png`,
    `bakgrunder/${ID.toUpperCase()}/${AVTRYCK}.png`,
    `bakgrunder/${ID}/${AVTRYCK.toUpperCase()}.png`,
    `bakgrunder/${ID}/${AVTRYCK}.PNG`,
    `bakgrunder/${ID}/${AVTRYCK}.png\n`,
    `bakgrunder/${ID}/${AVTRYCK}.png?x=1`,
    `bakgrunder/${ID}/${AVTRYCK.slice(1)}.png`,
    `rum/${ID}/${AVTRYCK}.png`,
    `bakgrunder/bolaget/${ID}/${AVTRYCK}.png`,
  ]) {
    assert.equal(lasFilsokvag(path), null, path);
    assert.equal(provaFilpost(post({ path })), null, path);
  }
  assert.throws(() => filsokvag('rum' as Slag, ID, AVTRYCK, 'image/png'), RangeError);
  assert.throws(() => filsokvag('bord', '../x', AVTRYCK, 'image/png'), RangeError);
  assert.throws(() => filsokvag('bord', ID, 'kort', 'image/png'), RangeError);
  // Ett namn som alla objekt har är ingen filtyp.
  assert.throws(() => filsokvag('bord', ID, AVTRYCK, 'constructor'), RangeError);
});

test('en post som inte stämmer med sig själv nekas', () => {
  for (const andrat of [
    { sha256: 'cd'.repeat(32) },
    { contentType: 'image/jpeg' },
    { contentType: 'constructor' },
    { store: 'repo' },
    { bytes: 0 },
    { bytes: 1.5 },
    { bytes: '10' },
    { bytes: STORSTA_FIL + 1 },
    { path: null },
  ]) {
    assert.equal(provaFilpost(post(andrat)), null, JSON.stringify(andrat));
  }
  for (const varde of [null, undefined, 'text', 1, [], {}]) assert.equal(provaFilpost(varde), null);
  assert.equal(provaFilpost(post({ bytes: STORSTA_FIL }))?.bytes, 1024 ** 3);
});

test('posten blir ett nytt objekt med exakt de fem fälten', () => {
  const fil = post({ id: ID, slag: 'bakgrunder', personId: null });
  const svar: Filpost | null = provaFilpost(fil);
  assert.deepEqual(svar, post());
  assert.notEqual(svar, fil);
});

test('en persons fil är giltig i det privata lagret och aldrig i det publika', () => {
  const path = filsokvag('personer', ID, AVTRYCK, 'image/png');
  assert.notEqual(provaFilpost(post({ path })), null);
  assert.equal(provaFilpost(post({ path, store: 'public' })), null);
  assert.throws(() => publikAdress(path, VARD), RangeError);
  assert.notEqual(provaFilpost(post({ store: 'public' })), null);
});

test('den publika adressen kräver vår sökväg och ett publikt lager', () => {
  const path = filsokvag('bakgrunder', ID, AVTRYCK, 'image/png');
  assert.equal(publikAdress(path, VARD), `https://${VARD}/${path}`);
  assert.throws(() => publikAdress('bakgrunder/x.png', VARD), RangeError);
  for (const vard of [
    '',
    'lokal.private.blob.vercel-storage.com',
    `${VARD}.example.com`,
    `${VARD}/x`,
    `x@${VARD}`,
    `https://${VARD}`,
    'public.blob.vercel-storage.com',
  ]) {
    assert.throws(() => publikAdress(path, vard), RangeError, vard);
  }
});

test('teckenkodningen godtas bara för JSON och glTF', () => {
  assert.equal(sammaFiltyp('image/png', 'image/png'), true);
  assert.equal(sammaFiltyp('Image/PNG', 'image/png'), true);
  for (const typ of ['application/json', 'model/gltf+json']) {
    assert.equal(sammaFiltyp(`${typ}; charset=utf-8`, typ), true);
    assert.equal(sammaFiltyp(`${typ}; charset="UTF-8"`, typ), true);
    assert.equal(sammaFiltyp(`${typ}; charset=latin1`, typ), false);
    assert.equal(sammaFiltyp(`${typ}; charset=utf-8; x=1`, typ), false);
  }
  assert.equal(sammaFiltyp('image/png; charset=utf-8', 'image/png'), false);
  assert.equal(sammaFiltyp('text/html', 'image/png'), false);
  assert.equal(sammaFiltyp('', 'image/png'), false);
});

test('format.ts importerar ingenting, så webbläsaren kan läsa den', () => {
  const kalla = readFileSync(new URL('../format.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(kalla, /^\s*import\b|\bimport\s*\(|\bfrom\s*['"]/m);
});
