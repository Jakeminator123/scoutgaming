import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exempel } from '../../../texter/visning/exempel.ts';
import { forval } from '../nytt-spel/spelval.ts';
import { bolagUrAdress, DIN_DEALER, nyttSpelAdress, scenerUrAdress, scennamn, scenUrAdress, visatBolag } from '../scen.ts';

const [scout, bolagA, bolagB] = exempel.bolag;
const fragan = (adress: string) => new URL(adress, 'http://localhost').searchParams;

test('scenen har rummets namn, och ett bytt bord syns i namnet', () => {
  for (const scen of exempel.scener) assert.equal(scennamn(scen), scen.namn);
  const [forsta] = exempel.scener;
  const bytt = scennamn({ ...forsta, bord: forsta.bord === 'blatt' ? 'vinrott' : 'blatt' });
  assert.ok(bytt.startsWith(forsta.namn) && bytt !== forsta.namn, bytt);
});

test('scenen från steg 5 ligger först i Nytt spel och är förvald, med samma namn och dealer', () => {
  assert.ok(bolagA);
  const val = { bakgrund: 'gron', bord: 'blatt' } as const;
  const fraga = fragan(nyttSpelAdress(val, bolagA));
  const scener = scenerUrAdress(fraga);
  assert.deepEqual(scener, [{ id: 'din-scen', namn: scennamn(val), dealer: DIN_DEALER, ...val }, ...exempel.scener]);
  assert.equal(forval(scener).scen, 'din-scen');
  assert.equal(bolagUrAdress(fraga), bolagA);
});

test('två scener heter aldrig lika, också när rummet och bordet är ett exempels', () => {
  for (const { bakgrund, bord, namn } of exempel.scener) {
    const scener = scenerUrAdress(fragan(nyttSpelAdress({ bakgrund, bord }, scout)));
    assert.equal(scener.length, exempel.scener.length);
    assert.equal(new Set(scener.map((en) => en.namn)).size, scener.length);
    assert.equal(scener[0].namn, namn);
    assert.equal(scener[0].dealer, DIN_DEALER);
  }
});

test('ett okänt värde i adressen ger bara exemplen', () => {
  const [{ bakgrund, bord }] = exempel.scener;
  // toString finns på alla objekt i JavaScript, men är ingen bakgrund.
  for (const rad of ['', 'bakgrund=studio', 'bakgrund=rymden&bord=vinrott', 'bakgrund=studio&bord=lila', 'bakgrund=toString&bord=vinrott&bolag=x']) {
    const fraga = new URLSearchParams(rad);
    assert.deepEqual(scenUrAdress(fraga), { bakgrund, bord }, rad);
    assert.deepEqual(scenerUrAdress(fraga), exempel.scener, rad);
    assert.equal(bolagUrAdress(fraga), bolagA, rad);
  }
});

test('Nytt spel visas hos ett annat bolag än Scout när något sådant är valt', () => {
  assert.ok(bolagA && bolagB);
  assert.equal(visatBolag([scout, bolagB]), bolagB);
  assert.equal(visatBolag([scout]), scout);
});
