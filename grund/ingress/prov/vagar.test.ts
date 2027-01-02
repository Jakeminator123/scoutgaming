import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arBordsId, bordUrVag, provaIngress, signera, signeradVag } from '../index.ts';
import { anrop, BORD, FEL_METOD, INGRESS, NEKAD, signerat, SKO, SLAGEN, VAG } from './hjalp.ts';

const METODER = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'get', ''];
const osignerat = (metod: string, url: string, extra: Record<string, string> = {}) =>
  provaIngress(anrop(metod, url, Object.entries({ host: 'motor.example.test', ...extra })), INGRESS);

// Fall ur den gamla koden

test('ett spelbords egen adress nekas, också när den är signerad', () => {
  for (const url of ['/prov-bolag/blackjack/prov-bord', '/prov-bolag/blackjack/prov-bord?launch=a.b.c', '/prov-bolag/poker/prov-bord', '/admin/blackjack/prov-bord', '/prov-bolag/blackjack']) {
    assert.deepEqual(osignerat('GET', url), NEKAD, url);
    for (const slag of SLAGEN) assert.deepEqual(provaIngress({ ...signerat(slag), url }, INGRESS), NEKAD, url);
  }
});

test('sidor, konton och Admin har ingen väg till spelservern, och bara signaturen byts i huvudena', () => {
  for (const url of [
    '/api/auth/session', '/api/auth/login', '/api/auth/lab/check', '/api/auth/access', '/__vercel/lab/session', '/api/internal', '/api/table?requestId=a%20b',
    '/admin-app/api/videos/prov', '/admin-app/api/../project', '/api/bo/config', '/api/bo/%75sers', '//api/bo/users', '/speech-stream', '/lipsync-worker', '/game',
  ]) for (const metod of METODER) assert.equal(signeradVag(metod, url), null, `${metod} ${url}`);

  const huvuden = signera(new Headers({
    'x-scout-hemlighet': 'pahittad', 'x-scout-labb': 'pahittad', origin: INGRESS.publikAdress, cookie: 'scout_session=prov',
  }), INGRESS);
  assert.deepEqual(Object.fromEntries(huvuden), {
    cookie: 'scout_session=prov', origin: INGRESS.publikAdress, 'x-forwarded-host': 'spel.example.test', 'x-forwarded-proto': 'https',
    'x-scout-hemlighet': INGRESS.hemlighet, 'x-scout-publik-adress': INGRESS.publikAdress,
  });
});

test('kommandot har en enda exakt väg', () => {
  assert.equal(signeradVag('POST', VAG.kommando), 'kommando');
  for (const url of [
    '/api/shared-room', '/api/shared-room/', `${VAG.kommando}/`, `${VAG.kommando}?aktor=annan`, `${VAG.kommando}#del`, ` ${VAG.kommando}`, `${VAG.kommando}\n`,
    `/api/shared-room/${BORD.toUpperCase()}/command`, `/api/shared-room/%30${BORD.slice(1)}/command`, `/api/shared-room/%2530${BORD.slice(1)}/command`,
    `/api/shared-room//${BORD}/command`, `/api/shared-room/${BORD}0/command`, '/api/shared-room/bord-1/command', `/api/shared-room/${BORD}/other`,
    `/x${VAG.kommando}`, `https://motor.example.test${VAG.kommando}`,
  ]) {
    assert.equal(signeradVag('POST', url), null, url);
    assert.deepEqual(provaIngress({ ...signerat('kommando'), url }, INGRESS), NEKAD, url);
  }
});

// Nya fall

test('hälsa och version är öppna på spelserverns egen värd, med rätt metod och utan fråga', () => {
  assert.deepEqual(osignerat('GET', '/halsa'), { ok: true, slag: 'halsa' });
  for (const metod of ['GET', 'HEAD']) assert.deepEqual(osignerat(metod, '/version'), { ok: true, slag: 'version' });

  for (const metod of METODER) {
    if (metod !== 'GET') assert.deepEqual(osignerat(metod, '/halsa'), FEL_METOD, `${metod} /halsa`);
    if (metod !== 'GET' && metod !== 'HEAD') assert.deepEqual(osignerat(metod, '/version'), FEL_METOD, `${metod} /version`);
    for (const url of ['/halsa?x=1', '/halsa/', '/Halsa', '/%68alsa', '/version?x=1', '/version/', '/versioner', '/', '']) {
      assert.deepEqual(osignerat(metod, url), NEKAD, `${metod} ${url}`);
    }
    // Fel värd får aldrig veta att vägen finns, inte ens med en giltig signatur.
    for (const url of ['/halsa', '/version']) {
      assert.deepEqual(osignerat(metod, url, { host: 'spel.example.test' }), NEKAD, `${metod} ${url} på fel värd`);
      assert.deepEqual(provaIngress({ ...signerat('kommando', { host: 'spel.example.test' }), method: metod, url }, INGRESS), NEKAD);
    }
  }
  assert.deepEqual(osignerat('GET', '/version', { upgrade: 'websocket' }), NEKAD);
  assert.deepEqual(osignerat('POST', '/version', { upgrade: 'websocket' }), FEL_METOD);
});

test('varje signerad väg har en enda metod, och 405 kräver giltig signatur', () => {
  const RATT = { kommando: 'POST', skobevis: 'GET', bolagsbevis: 'GET', bocker: 'GET', anslutning: 'GET' };
  for (const slag of SLAGEN) {
    for (const metod of METODER) {
      const ratt = metod === RATT[slag];
      assert.equal(signeradVag(metod, VAG[slag]), ratt ? slag : null, `${metod} ${slag}`);
      if (!ratt) assert.deepEqual(provaIngress({ ...signerat(slag), method: metod }, INGRESS), FEL_METOD, `${metod} ${slag}`);
      // Utan signatur är svaret detsamma för en väg som finns och en som inte finns.
      assert.deepEqual(osignerat(metod, VAG[slag]), NEKAD, `${metod} ${slag}, osignerad`);
    }
  }
  const utanVag = { headers: signerat('kommando').headers, rawHeaders: [] };
  assert.deepEqual(provaIngress(utanVag, INGRESS), NEKAD);
});

test('skobeviset har ingen fråga eller exakt en: skons id, för chefen och för bolaget', () => {
  for (const slag of ['skobevis', 'bolagsbevis'] as const) {
    const vag = `/api/shared-room/${BORD}/${slag}`;
    for (const url of [vag, `${vag}?sko=${SKO}`]) {
      assert.equal(signeradVag('GET', url), slag, url);
      assert.partialDeepStrictEqual(provaIngress({ ...signerat(slag), url }, INGRESS), { ok: true, slag }, url);
      assert.deepEqual(provaIngress({ ...signerat(slag), url, method: 'POST' }, INGRESS), FEL_METOD, url);
      assert.deepEqual(osignerat('POST', url), NEKAD, url);
    }
    for (const url of [
      `${vag}?`, `${vag}?sko=`, `${vag}?sko=${SKO.toUpperCase()}`, `${vag}?sko=${SKO}&sko=${SKO}`, `${vag}?x=1&sko=${SKO}`, `${vag}/?sko=${SKO}`, `${vag}?sko=${SKO}#del`,
      `${vag}Xsko=${SKO}`, `${vag}/`, `${vag}#del`, `${vag}\n`, `${vag}?bolag=${SKO}`, `${vag}?sko=${SKO}&bolag=${SKO}`,
      `/api/shared-room/${BORD.toUpperCase()}/${slag}`, `/api/shared-room/bord-1/${slag}`, `/api/shared-room/bord-1/${slag}?sko=${SKO}`,
    ]) {
      assert.equal(signeradVag('GET', url), null, url);
      assert.deepEqual(provaIngress({ ...signerat(slag), url }, INGRESS), NEKAD, url);
    }
  }
});

test('bokföringens väg är exakt, utan fråga', () => {
  assert.equal(signeradVag('GET', VAG.bocker), 'bocker');
  for (const url of [
    `${VAG.bocker}/`, `${VAG.bocker}?`, `${VAG.bocker}?spelare=${SKO}`, `${VAG.bocker}#del`, `${VAG.bocker}\n`, `/x${VAG.bocker}`, '/api/drift', '/api/drift/', '/api/drift/bocker/1',
    '/api/Drift/bocker', '/api/drift/%62ocker', '/api//drift/bocker', `/api/shared-room/${BORD}/bocker`,
  ]) {
    assert.equal(signeradVag('GET', url), null, url);
    assert.deepEqual(provaIngress({ ...signerat('bocker'), url }, INGRESS), NEKAD, url);
  }
});

test('bordets id är ett UUID i små bokstäver, av vilken version som helst', () => {
  for (const id of [BORD, SKO, '00000000-0000-0000-0000-000000000000', 'ffffffff-ffff-ffff-ffff-ffffffffffff']) {
    assert.equal(arBordsId(id), true, id);
    assert.equal(bordUrVag(`/shared-room/${id}`), id);
  }
  for (const id of [
    BORD.toUpperCase(), 'halsa', 'bord-1', '', '..', '%2e%2e', `%30${BORD.slice(1)}`, `${BORD}/`, `${BORD}/..`, `${BORD}#del`, `${BORD}?x=1`, `${BORD}?`, `${BORD}\n`,
    ` ${BORD}`, `/${BORD}`, BORD.replaceAll('-', ''), `{${BORD}}`, `${BORD}0`, BORD.slice(1), BORD.replace('0', 'g'),
  ]) {
    assert.equal(arBordsId(id), false, id);
    assert.equal(bordUrVag(`/shared-room/${id}`), null, id);
    assert.equal(signeradVag('GET', `/shared-room/${id}`), null, id);
  }
  for (const varde of [undefined, null, 1, {}, [BORD]]) assert.equal(arBordsId(varde), false);
  for (const varde of [undefined, null, 1, {}, [VAG.anslutning], BORD, `/x${VAG.anslutning}`, `/shared-room//${BORD}`, `//shared-room/${BORD}`, `/Shared-room/${BORD}`]) {
    assert.equal(bordUrVag(varde), null, String(varde));
  }
});
