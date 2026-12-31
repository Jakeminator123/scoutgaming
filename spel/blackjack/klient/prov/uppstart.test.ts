// Bordet öppnas av det första läget, hur sent det än kommer, och efter ett avbrott är det nästa läge som gör det färskt igen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { skarmen } from '../skarm.ts';
import { TEXTER } from '../texter.ts';
import { FORNYA_MS } from '../vanta.ts';
import { BORD, nyHand, nyttLage, rundlage } from './lage.ts';
import { type Anrop, lugn, oppnat, ramtext } from './oppnat.ts';

const LAGET = ramtext(nyttLage({ mina: [0] }));
const LEDIG = { lage: 'ledig', nej: null };
const bygg = () => oppnat(() => assert.fail('inget kommando ska skickas'));

test('bara ett godkänt läge öppnar bordet, och då finns ingen tidsgräns kvar', () => {
  const h = bygg();
  let hort = 0;
  h.bord.lyssna(() => { hort++; });
  assert.deepEqual(h.bord.las(), { bild: null, anslutning: { lage: 'ansluter' }, sen: false, kommando: LEDIG });
  h.hand('message', { data: '{"type":"annat"}' });
  assert.equal(h.bord.las().bild, null);
  h.hand('message', { data: LAGET });
  assert.equal(h.bord.las().bild?.saldo, 100_000);
  assert.equal(h.bord.las().anslutning.lage, 'ansluten');
  assert.ok(hort > 0);
  h.ga(60_000);
  assert.equal(h.bord.sen, false);
});

test('30 s utan läge: lyssnarna får veta det, försöken fortsätter och ett sent läge öppnar ändå bordet', () => {
  const h = bygg();
  const horda: boolean[] = [];
  h.bord.lyssna(() => { throw new Error('en trasig lyssnare'); });
  const slapp = h.bord.lyssna(() => { horda.push(h.bord.sen); });
  h.ga(29_999);
  assert.deepEqual([h.bord.sen, horda], [false, []]);
  h.ga(1);
  assert.deepEqual([h.bord.sen, horda], [true, [true]]);
  h.hand('close', { code: 1006, reason: '' }); h.ga(250);
  assert.deepEqual([h.kontakter.length, h.bord.sen], [2, true]);
  h.hand('message', { data: LAGET });
  assert.equal(h.bord.sen, false);
  assert.equal(horda.at(-1), false, 'lyssnarna får veta att väntan är över');
  assert.equal(h.bord.las().bild?.saldo, 100_000);
  const antal = horda.length;
  slapp(); h.hand('close', { code: 1006, reason: '' });
  assert.equal(horda.length, antal);
});

test('las byter objekt när bara sen ändras, och är annars samma objekt', () => {
  // useSyncExternalStore jämför objekten. Med samma objekt ritas Ladda om aldrig.
  const h = bygg();
  const forst = h.bord.las();
  h.ga(29_999);
  assert.equal(h.bord.las(), forst, 'inget har ändrats');
  h.ga(1);
  const sent = h.bord.las();
  assert.notEqual(sent, forst);
  assert.deepEqual([sent.sen, sent.bild, h.bord.las() === sent], [true, null, true]);
  h.hand('message', { data: LAGET });
  const oppet = h.bord.las();
  assert.notEqual(oppet, sent);
  assert.deepEqual([oppet.sen, oppet.bild?.saldo, h.bord.las() === oppet], [false, 100_000, true]);
});

test('ett nej är inget att ladda om', () => {
  const h = bygg();
  h.ga(30_000);
  h.hand('close', { code: 1008, reason: 'spelet_stangt' }); h.ga(250); h.hand('close', { code: 1008, reason: 'spelet_stangt' });
  assert.deepEqual([h.bord.sen, h.bord.las()], [false, { bild: null, anslutning: { lage: 'slut', skal: 'spelet_stangt' }, sen: false, kommando: LEDIG }]);
  assert.equal(h.timrar.size, 0);
});

const bryt = (h: ReturnType<typeof bygg>, code = 1006, reason = ''): void => h.hand('close', { code, reason });
/** Vägen ut som spelaren ser. */
const knappen = (h: ReturnType<typeof bygg>) => skarmen({ oppning: h.bord.las(), tryck: 0, ord: TEXTER.sv }).knapp?.val ?? null;

test('ett avbrott och en ny anslutning utan läge: Ladda om 30 s efter avbrottet, och ett sent läge tar bort den', () => {
  const h = bygg();
  h.lage(nyttLage({ version: 2, mina: [0] }));
  h.ga(60_000);
  bryt(h); h.ga(250); h.hand('open', {});
  // Ett äldre läge gör inte bordet färskt.
  h.lage(nyttLage({ version: 1, mina: [0] }));
  h.ga(29_749);
  assert.deepEqual([h.kontakter.length, h.bord.sen, knappen(h)], [2, false, null]);
  h.ga(1);
  assert.deepEqual([h.bord.sen, h.bord.las().sen, knappen(h), h.bord.las().bild?.saldo], [true, true, 'laddaOm', 100_000], 'den senaste bilden ligger kvar');
  h.ga(40_000);
  h.lage(nyttLage({ version: 2, mina: [0], me: { available: 90_000 } }));
  assert.deepEqual([h.bord.sen, knappen(h), h.bord.las().anslutning.lage, h.bord.las().bild?.saldo], [false, null, 'ansluten', 90_000]);
  h.ga(600_000);
  assert.deepEqual([h.bord.sen, knappen(h)], [false, null], 'ett tyst bord som har fått sitt läge är lugnt');
});

test('de 30 sekunderna räknas från det första avbrottet, och börjar om först efter ett läge', () => {
  const h = bygg();
  h.ga(20_000); bryt(h); h.ga(9_999);
  assert.equal(h.bord.sen, false);
  h.ga(1);
  assert.equal(h.bord.sen, true, 'före det första läget räknas de från att bordet öppnades');
  h.hand('message', { data: LAGET });
  // Varje kod är en ny status. Ingen av dem ger mer tid.
  bryt(h, 1006); h.ga(10_000); bryt(h, 1012); h.ga(10_000); bryt(h, 1011); h.ga(9_999);
  assert.equal(h.bord.sen, false);
  h.ga(1);
  assert.equal(h.bord.sen, true);
  h.hand('message', { data: LAGET });
  bryt(h); h.ga(20_000); h.hand('message', { data: LAGET }); h.ga(20_000);
  assert.equal(h.bord.sen, false, 'läget kom i tid');
  bryt(h); h.ga(29_999);
  assert.equal(h.bord.sen, false);
  h.ga(1);
  assert.equal(h.bord.sen, true);
});

test('ett osäkert tryck som skickas om efter 30 s: Ladda om finns först när servern har svarat', async () => {
  // Knappen byts på samma plats. Ett dubbelklick på Försök igen hade annars laddat om sidan och tappat numret.
  let svara: (svar: Response) => void = () => {};
  const h = oppnat((nr) => (nr < 3 ? Promise.reject(new TypeError('Nätet försvann.')) : new Promise((klar) => { svara = klar; })));
  const laget = () => [h.bord.sen, h.bord.las().kommando.lage, knappen(h)];
  h.lage(nyttLage({ version: 1, mina: [3] }));
  h.bord.tryck({ slag: 'mark', mark: 500 });
  await h.gaLugnt(500);
  bryt(h); await h.gaLugnt(250); h.hand('open', {});
  await h.gaLugnt(29_750);
  assert.deepEqual(laget(), [true, 'osakert', 'forsokIgen']);
  h.bord.forsokIgen();
  assert.deepEqual(laget(), [true, 'skickar', null]);
  await h.gaLugnt(9_999);
  assert.deepEqual(laget(), [true, 'skickar', null], 'svaret dröjer');
  await h.gaLugnt(1);
  assert.deepEqual(laget(), [true, 'osakert', 'forsokIgen'], 'tidsgränsen');
  h.bord.forsokIgen();
  await lugn();
  svara(Response.json({ result: { op: 'bet', version: 5 }, replay: true, snapshot: { roomId: BORD } }));
  await lugn();
  assert.deepEqual(laget(), [true, 'skickar', 'laddaOm'], 'servern har sagt ja, och bara läget saknas');
  assert.deepEqual([h.anrop.length, new Set(h.anrop.map(({ kropp }) => kropp)).size, h.antalNummer()], [4, 1, 1]);
  h.lage(nyttLage({ version: 5, mina: [3] }));
  assert.deepEqual(laget(), [false, 'ledig', null]);
});

test('ett nej efter ett avbrott har sin egen väg ut, och ett bord som stängs under avbrottet lämnar ingen timer', () => {
  for (const vantan of [250, 40_000]) {
    const h = bygg();
    h.hand('message', { data: LAGET });
    bryt(h, 1008, 'spelet_stangt'); h.ga(vantan); bryt(h, 1008, 'spelet_stangt');
    assert.deepEqual([h.bord.sen, knappen(h), h.timrar.size], [false, 'lobby', 0]);
    h.ga(60_000);
    assert.deepEqual([h.bord.sen, knappen(h)], [false, 'lobby']);
  }
  for (const fran of ['sidan', 'en lyssnare']) {
    const h = bygg();
    h.hand('message', { data: LAGET });
    if (fran === 'en lyssnare') h.bord.lyssna(() => h.bord.stang());
    bryt(h);
    if (fran === 'sidan') h.bord.stang();
    assert.deepEqual([h.bord.sen, h.timrar.size], [false, 0], fran);
  }
});

test('Återanslut når anslutningen', () => {
  const h = bygg();
  for (let i = 0; i < 40 && h.bord.las().anslutning.lage !== 'bruten'; i++) { h.hand('close', { code: 1006, reason: '' }); h.ga(5_000); }
  const fore = h.kontakter.length;
  h.bord.ateranslut();
  assert.deepEqual([h.kontakter.length, h.bord.las().anslutning.lage], [fore + 1, 'ansluter_igen']);
});

test('stang två gånger lämnar ingen timer, ingen lyssnare och ingen anslutning', () => {
  for (const medLage of [false, true]) {
    const h = bygg();
    let hort = 0;
    h.bord.lyssna(() => { hort++; });
    if (medLage) h.hand('message', { data: LAGET });
    const fore = hort;
    h.bord.stang(); h.bord.stang();
    const timrar = h.timrar.size;
    h.ga(120_000);
    assert.deepEqual([timrar, h.natet.size, h.kontakter.length, h.kontakter[0]!.hand.size, h.kontakter[0]!.readyState, hort], [0, 0, 1, 0, 3, fore]);
  }
});

const ALLA = [0, 1, 2, 3, 4, 5, 6];
/** Sju rutor med en annans insats, och ingen till mig. */
const fullt = (version: number, over: Parameters<typeof nyttLage>[0] = {}) =>
  nyttLage({ version, andras: ALLA, insatser: Object.fromEntries(ALLA.map((ruta) => [ruta, { main: 500 }])), ...over });
const opAv = ({ kropp }: Anrop): string => (JSON.parse(kropp) as { op: string }).op;
const ja = (anrop: Anrop) => Response.json({ result: { op: opAv(anrop), version: 1, waiting: true }, replay: false, snapshot: { roomId: BORD } });
/** Kön och trycken delar nät. koar är hur många gånger kön har skickat. */
function medKo(svara: Parameters<typeof oppnat>[0] = (_, anrop) => ja(anrop)) {
  const h = oppnat(svara);
  return { ...h, koar: () => h.anrop.filter((ett) => opAv(ett) === 'wait').length, ko: () => h.bord.las().bild!.ko };
}

test('kön börjar när bordet är fullt, förnyas, och slutar när en ruta är ledig eller min', async () => {
  const h = medKo();
  h.lage(nyttLage({ mina: [3] }));
  await h.gaLugnt(FORNYA_MS);
  assert.deepEqual([h.koar(), h.ko()], [0, null], 'den som sitter köar inte');
  h.lage(fullt(2));
  await h.gaLugnt(0);
  assert.deepEqual([h.koar(), h.ko()], [1, 'vantar']);
  await h.gaLugnt(FORNYA_MS * 2);
  assert.equal(h.koar(), 3);
  // Också mitt i en runda: ingen vet när den är slut.
  const runda = (andras: number[], version: number) => rundlage(ALLA.map((ruta) => nyHand(ruta)), { andras, version });
  h.lage(runda(ALLA, 3));
  await h.gaLugnt(FORNYA_MS);
  assert.deepEqual([h.koar(), h.ko()], [4, 'vantar']);
  h.lage(runda([0, 1, 2, 3, 4, 5], 4));
  await h.gaLugnt(FORNYA_MS * 3);
  assert.deepEqual([h.koar(), h.ko(), h.bord.las().bild!.konsol.rutor], [4, 'ledig', [6]]);
  h.lage(nyttLage({ version: 5, mina: [6], andras: [0, 1, 2, 3, 4, 5] }));
  await h.gaLugnt(FORNYA_MS * 3);
  assert.deepEqual([h.koar(), h.ko()], [4, null]);
  h.lage(nyttLage({ version: 6 }));
  assert.equal(h.ko(), null, 'den som har fått en ruta och lämnat den står inte i kö längre');
});

test('kön vilar i en paus och utan kontakt, börjar av sig själv när pausen är slut, och slutar när bordet stängs', async () => {
  const h = medKo();
  h.lage(fullt(1, { me: { pausedUntil: 60_000 } }));
  await h.gaLugnt(58_000);
  assert.deepEqual([h.koar(), h.ko()], [0, null]);
  // Läget säger att servern var vid 1 000 när provets klocka stod på 0.
  await h.gaLugnt(1_000);
  assert.deepEqual([h.koar(), h.ko()], [1, 'vantar'], 'inget nytt läge kom');
  h.hand('close', { code: 1006, reason: '' });
  await h.gaLugnt(FORNYA_MS * 2);
  assert.equal(h.koar(), 1);
  h.lage(fullt(2, { serverNow: 80_000 }));
  await h.gaLugnt(0);
  assert.equal(h.koar(), 2, 'genast när kontakten är tillbaka');
  h.bord.stang();
  await h.gaLugnt(FORNYA_MS * 3);
  assert.deepEqual([h.koar(), h.timrar.size], [2, 0]);
  const g = medKo();
  g.lage(fullt(1));
  await g.gaLugnt(0);
  for (let i = 0; i < 2; i++) { g.hand('close', { code: 1008, reason: 'spelet_stangt' }); g.ga(250); }
  await g.gaLugnt(FORNYA_MS * 3);
  assert.deepEqual([g.koar(), g.timrar.size], [1, 0], 'servern sa slut');
});

test('en köplats som är på väg avbryts när bordet stängs, och inget skickas efteråt', async () => {
  for (const hur of ['stang', 'slut'] as const) {
    const h = medKo(() => new Promise(() => {}));
    h.lage(fullt(1));
    await h.gaLugnt(0);
    assert.deepEqual([h.koar(), h.anrop[0]!.signal.aborted], [1, false]);
    if (hur === 'stang') h.bord.stang();
    else for (let i = 0; i < 2; i++) { h.hand('close', { code: 1008, reason: 'spelet_stangt' }); h.ga(250); }
    assert.equal(h.anrop[0]!.signal.aborted, true, hur);
    await h.gaLugnt(FORNYA_MS * 3);
    assert.deepEqual([h.koar(), h.timrar.size], [1, 0], hur);
  }
});

test('kön låser aldrig en knapp, vad den än får för svar', async () => {
  const svaren: [string, Parameters<typeof oppnat>[0]][] = [
    ['aldrig', () => new Promise(() => {})], ['tappat', () => { throw new TypeError('Nätet försvann.'); }],
    ['nekat', () => Response.json({ kod: 'NO_ROOM', begaran: 'begaran-1' }, { status: 409 })], ['utloggad', () => Response.json({ kod: 'ej_inloggad', begaran: 'begaran-1' }, { status: 401 })],
  ];
  for (const [namn, svar] of svaren) {
    const h = medKo((nr, anrop) => (opAv(anrop) === 'wait' ? svar(nr, anrop) : ja(anrop)));
    h.lage(fullt(1));
    await h.gaLugnt(600);
    assert.ok(h.koar() > 0, namn);
    assert.deepEqual(h.bord.las().kommando, LEDIG, namn);
    h.bord.tryck({ slag: 'paus' });
    await lugn();
    assert.equal(opAv(h.anrop.at(-1)!), 'pause', `${namn}: trycket går ändå`);
  }
});
