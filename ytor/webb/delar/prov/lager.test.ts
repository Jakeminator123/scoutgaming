import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bildadress, lageradress, lasLager } from '../lager.ts';

const PATH = `scener/00000000-0000-4000-8000-000000000301/${'a'.repeat(64)}.webp`;

test('bolagets val får en adress i den form som scenen kräver, också utan lager, och bara för en fil i det publika lagret', () => {
  const adress = lageradress({ store: 'public', path: PATH });
  assert.equal(adress, `/${PATH}`);
  for (const store of ['blob', 'repo'] as const) assert.equal(lageradress({ store, path: PATH }), null, store);
});

test('bilden får lagrets adress, ur sökvägen och ur bolagets val, och null utan lager och för en trasig sökväg', () => {
  const molnet = lasLager({ FILVARD: 'lager.example.test' });
  const datorn = lasLager({ FILVAG: '/lokala-filer/publikt', INGRESS_LAGE: 'lokalt' });
  for (const vag of [PATH, lageradress({ store: 'public', path: PATH })]) {
    assert.equal(bildadress(vag, molnet), `https://lager.example.test/${PATH}`);
    assert.equal(bildadress(vag, datorn), `/lokala-filer/publikt/${PATH}`);
    assert.equal(bildadress(vag, null), null);
  }
  for (const trasig of [
    null, '', '/', `//ond.example.test/${PATH}`, `https://ond.example.test/${PATH}`, 'data:image/webp;base64,AA', `../${PATH}`, `scener/../${PATH}`, `${PATH}?a=1`, `${PATH}#a`,
    `\\${PATH}`, `${PATH}/`, `${PATH}\n`, 'scener//a.jpg', PATH.replace('scener', 'personer'), PATH.replace('.webp', '.svg'), 'prov/scen-1.webp',
  ]) {
    for (const lager of [molnet, datorn]) assert.equal(bildadress(trasig, lager), null, String(trasig));
  }
});

test('lagret är värden, eller en väg på den egna adressen i det lokala läget, och bara publika filer får en adress', () => {
  const FILVARD = 'lager.example.test';
  const FILVAG = '/lokala-filer/publikt';
  const lagret = (miljo: Parameters<typeof lasLager>[0]) => {
    const lager = lasLager(miljo);
    if (!lager) return null;
    for (const store of ['blob', 'repo'] as const) assert.equal(lager.adress({ store, path: PATH }), null, store);
    return [lager.vard, lager.adress({ store: 'public', path: PATH })];
  };
  const MOLNET = [FILVARD, `https://${FILVARD}/${PATH}`];
  const DATORN = [null, `${FILVAG}/${PATH}`];
  assert.deepEqual(lagret({ FILVARD }), MOLNET);
  assert.deepEqual(lagret({ FILVARD, FILVAG, INGRESS_LAGE: 'lokalt' }), MOLNET);
  assert.deepEqual(lagret({ FILVAG, INGRESS_LAGE: 'lokalt' }), DATORN);
  assert.equal(lagret({}), null);
  for (const INGRESS_LAGE of [undefined, '', 'Lokalt', '1']) assert.equal(lagret({ FILVAG, INGRESS_LAGE }), null, INGRESS_LAGE);

  for (const trasig of ['', 'lager', `https://${FILVARD}`, `${FILVARD}/a`, `${FILVARD}:443`, `${FILVARD} *`, `a@${FILVARD}`, `${FILVARD}\n`]) {
    assert.equal(lagret({ FILVARD: trasig }), null, trasig);
    assert.deepEqual(lagret({ FILVARD: trasig, FILVAG, INGRESS_LAGE: 'lokalt' }), DATORN, trasig);
  }
  for (const trasig of ['', '/', 'lokala-filer', `/${FILVAG}`, `${FILVAG}/`, '/\\ond.example.test', '/a/../b', '/a?b', `https://${FILVARD}`]) {
    assert.equal(lagret({ FILVAG: trasig, INGRESS_LAGE: 'lokalt' }), null, trasig);
  }
});
