// Vägarna för bordsbilden, samtalet och glömskan: nyckeln, formen, avslagen, loggen och det som händer när anslutningen bryts.
import assert from 'node:assert/strict';
import { mkdirSync, rmSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { lokalaSvar } from '../chatt/lokala-svar.ts';
import type { Samtalsdealer } from '../chatt/samtalet.ts';
import { provaAvslag, provaKlart, provaSamtalssvar, provaTystnad, STORSTA_BILD, STORSTA_KROPP } from '../kontrakt.ts';
import { provaUt } from '../server.ts';
import { ANNAN, BILD, BORDET, NU, SAMTAL, SPELARE, SVARET, uuid } from './former.ts';
import { anropa, fangaLoggen, nasta, NYCKEL, skicka, starta, tomDisk, trog } from './hjalp.ts';

const TID = { timeout: 15_000 };
const HOS_DEALER = { bolag: BORDET.bolag, dealer: BORDET.dealer, spelare: SPELARE };
const VAGAR: readonly (readonly [vag: string, form: object, storst: number])[] = [
  ['/bordsbild', BILD, STORSTA_BILD], ['/samtal', SAMTAL, STORSTA_KROPP], ['/glom/hos-dealer', HOS_DEALER, STORSTA_KROPP], ['/glom/spelaren', { spelare: SPELARE }, STORSTA_KROPP],
];
/** Formen med blanksteg efter, precis så många byte. */
const fyllTill = (form: object, byte: number): string => JSON.stringify(form) + ' '.repeat(byte - Buffer.byteLength(JSON.stringify(form)));
/** En klocka som startar en minut före bilden och sedan står på bildens tid. */
function klocka() {
  const tid = { nu: NU - 60_000 };
  return { tid, nu: () => tid.nu };
}
async function startad(t: Parameters<typeof starta>[0], val: Parameters<typeof starta>[1] = {}) {
  const { tid, nu } = klocka();
  const port = await starta(t, { nu, ...val });
  tid.nu = NU;
  return { port, tid };
}

test('varje väg tar emot sin form och svarar med en av kontraktets, och inget utöver dess fält', TID, async (t) => {
  fangaLoggen(t);
  const { port } = await startad(t, { disk: tomDisk(t) });
  const bild = await skicka(port, '/bordsbild', BILD);
  assert.deepEqual([bild.status, provaKlart(bild.json())], [200, { ok: true, varde: { klart: true } }]);
  const svar = await skicka(port, '/samtal', SAMTAL);
  const provat = provaSamtalssvar(svar.json());
  assert.ok(provat.ok && svar.status === 200);
  assert.deepEqual(Object.keys(svar.json() as object).sort(), ['fraga', 'gallerMs', 'id', 'runda', 'stamning', 'text', 'version']);
  assert.match(svar.huvuden['cache-control'] ?? '', /no-store/);
  for (const [vag, form] of [['/glom/hos-dealer', HOS_DEALER], ['/glom/spelaren', { spelare: SPELARE }]] as const) {
    const glomt = await skicka(port, vag, form);
    assert.deepEqual([glomt.status, glomt.json()], [200, { klart: true }], vag);
  }
  // Efter glömskan är frågans id förbrukat. En tystnad är också ett svar.
  const tyst = await skicka(port, '/samtal', SAMTAL);
  assert.deepEqual([tyst.status, provaTystnad(tyst.json())], [200, { ok: true, varde: { tyst: 'fel' } }]);
});

test('de tre avslagen kommer med 409 och kontraktets orsak', TID, async (t) => {
  fangaLoggen(t);
  const { port } = await startad(t);
  const avslag = async (vag: string, form: object): Promise<unknown> => {
    const svar = await skicka(port, vag, form);
    assert.equal(svar.status, 409);
    const provat = provaAvslag(svar.json());
    return provat.ok ? provat.varde.orsak : assert.fail(provat.fel);
  };
  assert.equal(await avslag('/samtal', SAMTAL), 'okant_bord');
  assert.equal(await avslag('/bordsbild', { ...BILD, skickad: NU + 2001 }), 'klockan_skiljer');
  assert.equal((await skicka(port, '/bordsbild', BILD)).status, 200);
  assert.equal(await avslag('/bordsbild', BILD), 'gammal_version');
  assert.equal(await avslag('/samtal', { ...SAMTAL, version: 8 }), 'gammal_version');
  assert.equal(await avslag('/samtal', { ...SAMTAL, bolag: uuid('b') }), 'okant_bord');
});

test('varje väg kräver nyckeln, POST, JSON, rätt storlek och kontraktets form', TID, async (t) => {
  fangaLoggen(t);
  const disk = tomDisk(t);
  let fragor = 0;
  const { port } = await startad(t, { disk, samtalsdealer: async (u, avbrott) => (fragor++, lokalaSvar(u, avbrott)) });
  const stangd = await starta(t, { nyckel: null });
  for (const [vag, form, storst] of VAGAR) {
    for (const authorization of ['', 'Bearer ', NYCKEL, `Bearer ${NYCKEL}x`]) {
      const nekad = await skicka(port, vag, form, { authorization });
      assert.deepEqual([nekad.status, nekad.json()], [401, { fel: 'Nyckeln saknas eller är fel.' }], vag);
    }
    assert.equal((await skicka(stangd, vag, form)).status, 503, vag);
    const get = await anropa(port, vag, { huvuden: { authorization: `Bearer ${NYCKEL}` } });
    assert.deepEqual([get.status, get.huvuden.allow], [405, 'POST'], vag);
    assert.equal((await skicka(port, vag, form, { 'content-type': 'text/plain' })).status, 415, vag);
    const fylld = fyllTill(form, storst + 1);
    for (const huvuden of [undefined, { 'transfer-encoding': 'chunked' }]) assert.equal((await skicka(port, vag, fylld, huvuden)).status, 413, vag);
    for (const kropp of ['', '{ inte json', '[]', 'null']) assert.equal((await skicka(port, vag, kropp)).status, 400, `${vag}: ${kropp}`);
    for (const falt of ['sko', 'doltKort', 'kontoId', 'epost']) {
      const okant = await skicka(port, vag, { ...form, [falt]: 1 });
      assert.deepEqual([okant.status, okant.json()], [400, { fel: `Okänt fält: ${falt}.` }], vag);
    }
  }
  assert.equal(fragor, 0);
  // Inget av det kom fram: bordet är fortfarande okänt. Den största kroppen som får finnas tas emot.
  assert.equal((await skicka(port, '/samtal', SAMTAL)).status, 409);
  assert.equal((await skicka(port, '/bordsbild', fyllTill(BILD, STORSTA_BILD))).status, 200);
  for (const vag of ['/samtal/', '/glom', '/bordsbild/1', '/minne/spelare']) assert.equal((await skicka(port, vag, SAMTAL)).status, 404, vag);
  // Hälsofrågan är öppen och säger inget om det som har hänt.
  assert.equal((await anropa(port, '/halsa')).text, '{"lever":true}');
});

test('loggen och felen bär aldrig namn, ord, saldo, kort eller spelarens referens', TID, async (t) => {
  const logg = fangaLoggen(t);
  const disk = tomDisk(t);
  const { port, tid } = await startad(t, { disk });
  const svaren: string[] = [];
  const ta = async (vag: string, form: object): Promise<void> => void svaren.push((await skicka(port, vag, form)).text);
  await ta('/samtal', SAMTAL);
  await ta('/bordsbild', BILD);
  await ta('/bordsbild', BILD);
  await ta('/bordsbild', { ...BILD, platser: [{ ...BILD.platser[0], namn: 'provspelare@example.test' }] });
  for (const [nr, text] of ['Mitt hemliga ord är sommarregn', 'Vad har jag?', 'Kom ihåg att jag gillar sommarregn', 'Kom ihåg att jag heter Provperson A'].entries()) {
    await skicka(port, '/samtal', { ...SAMTAL, id: uuid(String(nr)), text });
  }
  await ta('/samtal', { ...SAMTAL, text: 'sommarregn\nsommarregn' });
  tid.nu += 1;
  await ta('/bordsbild', nasta(BILD, tid.nu));
  // En glömska som disken säger nej till: svaret ber om ett nytt försök.
  const hinder = join(disk.mapp('minne'), 'svar', `${uuid('0')}.json.ny`);
  mkdirSync(hinder);
  const nej = await skicka(port, '/glom/spelaren', { spelare: SPELARE });
  assert.deepEqual([nej.status, nej.json()], [500, { fel: 'Det gick inte. Skicka samma sak igen.' }]);
  rmSync(hinder, { recursive: true });
  assert.equal((await skicka(port, '/glom/spelaren', { spelare: SPELARE })).status, 200);

  const allt = [...logg, ...svaren].join('\n');
  for (const falt of ['okant_bord', 'gammal_version', '"utfall":"svar"', '"utfall":"klart"', '"utfall":"fel"', BORDET.bolag]) assert.ok(allt.includes(falt), falt);
  for (const hemligt of ['rovspelare', 'sommarregn', 'rovperson', '97500', '97 500', '8♠', 'K♦', 'A♣', SPELARE.slice(0, 12), ANNAN.slice(0, 12), NYCKEL, disk.rot, 'sprites-prov-']) {
    assert.ok(!allt.includes(hemligt), hemligt);
  }
});

test('när spelservern lägger på avbryts arbetet, och samma fråga får komma igen', TID, async (t) => {
  fangaLoggen(t);
  const { svara, signaler } = trog();
  let hangs = true;
  const samtalsdealer: Samtalsdealer = (u, avbrott) => (hangs ? svara(u, avbrott) : lokalaSvar(u, avbrott));
  const { port } = await startad(t, { samtalsdealer });
  await skicka(port, '/bordsbild', BILD);
  const anrop = http.request({ host: '127.0.0.1', port, path: '/samtal', method: 'POST', agent: false, headers: { authorization: `Bearer ${NYCKEL}`, 'content-type': 'application/json' } });
  anrop.on('error', () => undefined);
  anrop.end(JSON.stringify(SAMTAL));
  while (signaler.length === 0) await vanta(2, undefined, { signal: t.signal });
  assert.equal(signaler[0]!.aborted, false);
  anrop.destroy();
  while (!signaler[0]!.aborted) await vanta(2, undefined, { signal: t.signal });
  hangs = false;
  assert.ok(provaSamtalssvar((await skicka(port, '/samtal', SAMTAL)).json()).ok);
});

test('en dealer som kastar direkt ger tystnad, och processen lever när anslutningen har stängts', TID, async (t) => {
  fangaLoggen(t);
  let trasig = true;
  const samtalsdealer: Samtalsdealer = (u, avbrott) => {
    if (trasig) throw new Error('prov');
    return lokalaSvar(u, avbrott);
  };
  const { port } = await startad(t, { samtalsdealer });
  await skicka(port, '/bordsbild', BILD);
  assert.deepEqual((await skicka(port, '/samtal', SAMTAL)).json(), { tyst: 'fel' });
  // Anslutningen stängs först när svaret har gått ut, och då avbryts arbetet. Ett löfte som ingen lyssnar på fäller provet här.
  trasig = false;
  assert.ok(provaSamtalssvar((await skicka(port, '/samtal', { ...SAMTAL, id: uuid('9') })).json()).ok);
});

test('en kropp som aldrig blir klar bryts, och servern tar nästa anrop', TID, async (t) => {
  fangaLoggen(t);
  const { port } = await startad(t, { kroppensTidMs: 30 });
  const anrop = http.request({ host: '127.0.0.1', port, path: '/bordsbild', method: 'POST', agent: false, headers: { authorization: `Bearer ${NYCKEL}`, 'content-type': 'application/json' } });
  const brutet = new Promise<string>((klar) => anrop.once('error', () => klar('brutet')).once('response', () => klar('svar')));
  anrop.write('{"bolag":');
  assert.equal(await brutet, 'brutet');
  assert.equal((await skicka(port, '/bordsbild', BILD)).status, 200);
});

test('en form som inte följer kontraktet lämnar aldrig tjänsten', (t) => {
  const logg = fangaLoggen(t);
  assert.deepEqual(provaUt(SVARET), [200, SVARET]);
  for (const form of [{ ...SVARET, saldo: 97_500 }, { ...SVARET, text: 'Provspelare 2\nhar 18' }, { tyst: 'trott' }, { orsak: 'okant_bord', bord: 'x' }, { klart: true, antal: 2 }]) {
    assert.deepEqual(provaUt(form as never), [500, { fel: 'Det gick inte.' }]);
  }
  assert.equal(logg.length, 5);
  assert.doesNotMatch(logg.join('\n'), /97500|Provspelare/);
});
