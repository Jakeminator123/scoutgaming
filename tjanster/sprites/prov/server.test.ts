// Servern: hälsofrågan, nyckelkravet, de fasta svaren, tystnaden när något saknas och de färdiga filerna.
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { FASTA_SVAR } from '../chatt/chatt.ts';
import type { Dealern } from '../dealern.ts';
import { HANDELSER, STORSTA_KROPP } from '../kontrakt.ts';
import { talnyckel } from '../tal/tal.ts';
import { anropa, fraga, FRAGA, NYCKEL, starta, tomDisk, tomMapp } from './hjalp.ts';

const TID = { timeout: 15_000 };
/** En dealer som räknar frågorna, för proven där ingen fråga ska komma fram. */
function raknad(svar: Awaited<ReturnType<Dealern>> = { text: 'Hej.' }) {
  const fragor: unknown[] = [];
  const dealern: Dealern = async (fragan) => (fragor.push(fragan), svar);
  return { dealern, fragor };
}

test('hälsofrågan svarar utan nyckel, och en okänd adress får 404', TID, async (t) => {
  const port = await starta(t);
  for (const metod of ['GET', 'HEAD']) {
    const svar = await anropa(port, '/halsa?x=1', { metod });
    assert.equal(svar.status, 200, metod);
    assert.match(svar.huvuden['cache-control'] ?? '', /no-store/);
    if (metod === 'GET') assert.deepEqual(svar.json(), { lever: true });
  }
  for (const vag of ['/', '/halsa/x', '/fraga/x', '/filer', '/minne/bord-1.json']) assert.equal((await anropa(port, vag)).status, 404, vag);
  assert.equal((await anropa(port, '/halsa', { metod: 'POST' })).status, 404);
});

test('frågan kräver nyckeln, och utan den når ingenting dealern', TID, async (t) => {
  const { dealern, fragor } = raknad();
  const port = await starta(t, { dealern });
  const nekade = [undefined, '', NYCKEL, `Bearer ${NYCKEL}x`, `Bearer ${NYCKEL.slice(1)}`, `bearer ${NYCKEL}`, `Basic ${NYCKEL}`, 'Bearer '];
  for (const authorization of nekade) {
    const huvuden = { 'content-type': 'application/json', ...(authorization === undefined ? {} : { authorization }) };
    const svar = await anropa(port, '/fraga', { metod: 'POST', huvuden, kropp: JSON.stringify(FRAGA) });
    assert.equal(svar.status, 401, String(authorization));
    assert.doesNotMatch(svar.text, new RegExp(NYCKEL));
  }
  // Nyckeln i adressen räknas inte.
  assert.equal((await anropa(port, `/fraga?nyckel=${NYCKEL}`, { metod: 'POST', huvuden: { 'content-type': 'application/json' }, kropp: JSON.stringify(FRAGA) })).status, 401);
  const get = await anropa(port, '/fraga', { huvuden: { authorization: `Bearer ${NYCKEL}` } });
  assert.deepEqual([get.status, get.huvuden.allow], [405, 'POST']);
  assert.deepEqual(fragor, []);
  assert.equal((await fraga(port, FRAGA)).status, 200);
  assert.deepEqual(fragor, [FRAGA]);
});

test('utan nyckel i miljön, eller med en för kort, är frågans väg stängd och hälsofrågan öppen', TID, async (t) => {
  for (const nyckel of [null, '', 'kort-nyckel']) {
    const { dealern, fragor } = raknad();
    const port = await starta(t, { nyckel, dealern });
    for (const authorization of [`Bearer ${nyckel ?? ''}`, 'Bearer ', `Bearer ${NYCKEL}`]) {
      assert.equal((await fraga(port, FRAGA, { authorization })).status, 503, `${nyckel}: ${authorization}`);
    }
    assert.equal((await anropa(port, '/halsa')).status, 200);
    assert.deepEqual(fragor, []);
  }
});

test('varje händelse får sitt fasta svar, som följer kontraktet', TID, async (t) => {
  const port = await starta(t);
  for (const handelse of HANDELSER) {
    const svar = await fraga(port, handelse === 'chatt' ? { ...FRAGA, handelse, text: 'Hur går det?' } : { ...FRAGA, handelse });
    assert.equal(svar.status, 200, handelse);
    assert.match(svar.huvuden['content-type'] ?? '', /^application\/json/);
    assert.match(svar.huvuden['cache-control'] ?? '', /no-store/);
    assert.deepEqual(svar.json(), FASTA_SVAR[handelse]);
  }
});

test('en fråga som inte följer kontraktet avvisas och når aldrig dealern', TID, async (t) => {
  const { dealern, fragor } = raknad();
  const port = await starta(t, { dealern });
  const fel = async (kropp: unknown, huvuden?: Record<string, string>) => {
    const svar = await fraga(port, kropp, huvuden);
    return [svar.status, (svar.json() as { fel: string }).fel];
  };
  assert.deepEqual(await fel('{ inte json'), [400, 'Frågan är inte JSON.']);
  assert.deepEqual(await fel(''), [400, 'Frågan är inte JSON.']);
  assert.deepEqual(await fel({ ...FRAGA, saldo: 100 }), [400, 'Okänt fält: saldo.']);
  assert.deepEqual(await fel({ ...FRAGA, plats: 9 }), [400, 'plats ska vara ett heltal från 0 till 6.']);
  assert.deepEqual(await fel(FRAGA, { 'content-type': 'text/plain' }), [415, 'Frågan skickas som application/json.']);
  // För stor, med längden sagd i förväg och utan.
  const stor = JSON.stringify({ ...FRAGA, handelse: 'chatt', text: 'x'.repeat(STORSTA_KROPP) });
  assert.deepEqual(await fel(stor), [413, `Frågan får vara högst ${STORSTA_KROPP} byte.`]);
  assert.deepEqual(await fel(stor, { 'transfer-encoding': 'chunked' }), [413, `Frågan får vara högst ${STORSTA_KROPP} byte.`]);
  assert.deepEqual(fragor, []);
});

test('dealern är tyst, med 204 och utan innehåll, när svaret saknas, går sönder, bryter kontraktet eller dröjer', TID, async (t) => {
  const tysta: Record<string, Dealern> = {
    saknas: async () => null,
    'går sönder': async () => Promise.reject(new Error('prov')),
    'kastar direkt': () => {
      throw new Error('prov');
    },
    'okänt fält': async () => ({ text: 'Du vann.', utfall: 'vinst' }) as never,
    'utan text': async () => ({ stamning: 'glad' }) as never,
    'väg utanför filerna': async () => ({ text: 'Hej.', klipp: '/filer/klipp/../minne/bord-1.json' }),
    dröjer: async () => (await vanta(300), { text: 'För sent.' }),
  };
  for (const [namn, dealern] of Object.entries(tysta)) {
    const port = await starta(t, { dealern, svarstidMs: 40 });
    const svar = await fraga(port, FRAGA);
    assert.deepEqual([svar.status, svar.text], [204, ''], namn);
    // Servern lever efteråt.
    assert.equal((await anropa(port, '/halsa')).status, 200, namn);
  }
});

test('svaret får ljud, mun och klipp bara när filerna finns på disken', TID, async (t) => {
  const disk = tomDisk(t);
  const port = await starta(t, { disk });
  const ord = FASTA_SVAR.satt_sig;
  assert.deepEqual((await fraga(port, FRAGA)).json(), ord);

  const nyckel = talnyckel(FRAGA.dealer, ord.text);
  mkdirSync(join(disk.mapp('klipp'), FRAGA.dealer));
  writeFileSync(join(disk.mapp('klipp'), FRAGA.dealer, `${ord.stamning}.mp4`), 'klipp');
  // En mun utan sitt ljud lämnas inte ut.
  writeFileSync(join(disk.mapp('mun'), `${nyckel}.json`), '{}');
  assert.deepEqual((await fraga(port, FRAGA)).json(), { ...ord, klipp: `/filer/klipp/${FRAGA.dealer}/glad.mp4` });

  writeFileSync(join(disk.mapp('tal'), `${nyckel}.mp3`), 'ljud');
  const helt = (await fraga(port, FRAGA)).json() as Record<string, string>;
  assert.deepEqual(helt, { ...ord, ljud: `/filer/tal/${nyckel}.mp3`, mun: `/filer/mun/${nyckel}.json`, klipp: `/filer/klipp/${FRAGA.dealer}/glad.mp4` });
  // Vägarna i svaret går att hämta, utan nyckel.
  for (const [falt, innehall] of [['ljud', 'ljud'], ['mun', '{}'], ['klipp', 'klipp']] as const) assert.equal((await anropa(port, helt[falt]!)).text, innehall, falt);
  // En annan dealer har inget av det.
  assert.deepEqual((await fraga(port, { ...FRAGA, dealer: 'annan' })).json(), ord);
});

test('en färdig fil lämnas ut med rätt typ, utan nyckel, och bara för läsning', TID, async (t) => {
  const disk = tomDisk(t);
  mkdirSync(join(disk.mapp('klipp'), 'provdealer'));
  writeFileSync(join(disk.mapp('klipp'), 'provdealer', 'glad.mp4'), 'klippets innehåll');
  writeFileSync(join(disk.mapp('tal'), 'abc.mp3'), 'ljud');
  writeFileSync(join(disk.mapp('mun'), 'abc.json'), '{"mun":[]}');
  const port = await starta(t, { disk });

  const klipp = await anropa(port, '/filer/klipp/provdealer/glad.mp4?v=1');
  assert.deepEqual([klipp.status, klipp.text], [200, 'klippets innehåll']);
  assert.deepEqual(
    [klipp.huvuden['content-type'], klipp.huvuden['content-length'], klipp.huvuden['x-content-type-options']],
    ['video/mp4', String(Buffer.byteLength('klippets innehåll')), 'nosniff'],
  );
  assert.equal((await anropa(port, '/filer/tal/abc.mp3')).huvuden['content-type'], 'audio/mpeg');
  assert.equal((await anropa(port, '/filer/mun/abc.json')).text, '{"mun":[]}');
  const huvud = await anropa(port, '/filer/klipp/provdealer/glad.mp4', { metod: 'HEAD' });
  assert.deepEqual([huvud.status, huvud.text, huvud.huvuden['content-type']], [200, '', 'video/mp4']);
  for (const metod of ['POST', 'PUT', 'DELETE']) {
    assert.equal((await anropa(port, '/filer/klipp/provdealer/glad.mp4', { metod, kropp: 'nytt' })).status, 404, metod);
  }
  assert.equal((await anropa(port, '/filer/klipp/provdealer/glad.mp4')).text, 'klippets innehåll');
});

test('filvägen lämnar aldrig ut något utanför de tre mapparna, en okänd filtyp, en mapp eller en fil som saknas', TID, async (t) => {
  const disk = tomDisk(t);
  writeFileSync(join(disk.rot, 'hemlig.mp4'), 'utanför mapparna');
  writeFileSync(join(disk.mapp('minne'), 'bord-1.json'), 'minnet');
  writeFileSync(join(disk.mapp('chatt'), 'provdealer.json'), 'personligheten');
  writeFileSync(join(disk.mapp('klipp'), 'anteckning.txt'), 'okänd typ');
  mkdirSync(join(disk.mapp('klipp'), 'mapp.mp4'));
  // En länk i klippens mapp som pekar ut ur den.
  const utanfor = tomMapp(t);
  writeFileSync(join(utanfor, 'hemlig.mp4'), 'utanför disken');
  symlinkSync(utanfor, join(disk.mapp('klipp'), 'ut'), 'junction');
  const port = await starta(t, { disk });

  const nekas = [
    '/filer/klipp/../hemlig.mp4', '/filer/klipp/%2e%2e/hemlig.mp4', '/filer/klipp/..%2fhemlig.mp4', '/filer/klipp/..\\hemlig.mp4', '/filer/../hemlig.mp4',
    '/filer/hemlig.mp4', '/filer/klipp/../minne/bord-1.json', '/filer/minne/bord-1.json', '/filer/chatt/provdealer.json', '/filer/klipp/anteckning.txt',
    '/filer/klipp/mapp.mp4', '/filer/klipp/ut/hemlig.mp4', '/filer/klipp/saknas.mp4', '/filer/klipp/', '/filer/klipp', '/filer/',
  ];
  for (const vag of nekas) {
    const svar = await anropa(port, vag);
    assert.deepEqual([svar.status, svar.json()], [404, { fel: 'Filen finns inte.' }], vag);
  }
});

test('utan disk finns inga filer, och frågan får ändå sitt svar i ord', TID, async (t) => {
  const port = await starta(t);
  assert.equal((await anropa(port, '/filer/klipp/provdealer/glad.mp4')).status, 404);
  assert.deepEqual((await fraga(port, FRAGA)).json(), FASTA_SVAR.satt_sig);
});
