// Trycken genom det öppnade bordet: ett kommando i taget, det osäkra, nejet och vägen ut. Nätet är påhittat, resten är den
// riktiga koden. Den riktiga spelservern provas i prov/hand.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FELKODER } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Tryck } from '../tryck.ts';
import { BORD, nyHand, nyttLage, rundlage } from './lage.ts';
import { lugn, nummer, oppnat } from './oppnat.ts';

const mark = (oren = 500): Tryck => ({ slag: 'mark', mark: oren });
const REDO: Tryck = { slag: 'redo' }, ANGRA: Tryck = { slag: 'angra' };
/** Mitt insatsfönster med 5 kr på min ruta, så att varje knapp i fönstret är öppen. */
const fonstret = (version: number, over: Parameters<typeof nyttLage>[0] = {}) => nyttLage({ version, mina: [3], insatser: { 3: { main: 500 } }, ...over });
const ok = (kropp: string, version: number, mer: object = {}) =>
  Response.json({ result: { op: (JSON.parse(kropp) as { op: string }).op, version }, replay: false, snapshot: { roomId: BORD }, ...mer });
const nej = (kod: keyof typeof FELKODER) => Response.json({ kod, begaran: 'begaran-1' }, { status: FELKODER[kod] });
const tappat = (): never => { throw new TypeError('Nätet försvann.'); };
type Svara = Parameters<typeof oppnat>[0];
/** Bordet är öppet i version 1. Rundans tur går vid tiden 0, för där börjar provets klocka. */
function oppet(svara: Svara, nyttId?: (nr: number) => string, forst = fonstret(1)) {
  const h = oppnat(svara, nyttId);
  h.lage(forst);
  return { ...h, kommando: () => h.bord.las().kommando, ops: () => h.anrop.map(({ kropp }) => (JSON.parse(kropp) as { op: string }).op) };
}

test('två tryck i samma ögonblick ger ett anrop och ett nummer, också från en lyssnare', async () => {
  const h = oppet((_, { kropp }) => ok(kropp, 2));
  h.bord.lyssna(() => { h.bord.tryck(REDO); });
  h.bord.tryck(mark()); h.bord.tryck(mark()); h.bord.tryck(ANGRA);
  assert.deepEqual(h.kommando(), { lage: 'skickar', tryck: mark() });
  await lugn();
  h.bord.tryck(mark());
  assert.deepEqual([h.ops(), h.antalNummer()], [['bet'], 1]);
  assert.equal(h.anrop[0]!.adress, `/api/shared-room/${BORD}/command`);
});

test('knapparna väntar tills läget har nått svarets version', async () => {
  const h = oppet((nr, { kropp }) => ok(kropp, nr === 1 ? 5 : 6));
  h.bord.tryck(mark());
  await lugn();
  h.lage(fonstret(4));
  assert.equal(h.kommando().lage, 'skickar', 'läget är äldre än svaret');
  h.bord.tryck(mark());
  await lugn();
  assert.equal(h.anrop.length, 1);
  h.lage(fonstret(5));
  assert.deepEqual(h.kommando(), { lage: 'ledig', nej: null });
  // Nästa gång hinner läget före svaret.
  h.bord.tryck(mark());
  h.lage(fonstret(6));
  assert.equal(h.kommando().lage, 'skickar', 'svaret är inte känt');
  await lugn();
  assert.deepEqual([h.kommando().lage, h.anrop.length, h.antalNummer()], ['ledig', 2, 2]);
});

test('saldot är lägets. Svarets läge och belopp visas aldrig', async () => {
  const annat = nyttLage({ version: 9, me: { available: 7 } });
  const h = oppet((_, { kropp }) => ok(kropp, 2, { result: { op: 'bet', version: 2, reserved: 99_993 }, snapshot: annat }));
  h.bord.tryck(mark());
  await lugn();
  assert.equal(h.bord.las().bild!.saldo, 100_000);
  h.lage(fonstret(2, { me: { available: 99_500 } }));
  assert.equal(h.bord.las().bild!.saldo, 99_500);
});

test('ett osäkert tryck: bara Försök igen går, med samma byte, och ingen insats går emellan', async () => {
  const h = oppet((nr, { kropp }) => (nr < 4 ? tappat() : ok(kropp, 2, { replay: true })));
  h.bord.tryck(mark());
  await h.gaLugnt(500);
  assert.deepEqual([h.kommando(), h.anrop.length], [{ lage: 'osakert', vag: null }, 2]);
  h.lage(fonstret(3, { windowId: 'fonster-2' }));
  for (const tryck of [mark(), ANGRA, REDO, { slag: 'ruta', ruta: 5 }, { slag: 'lamna' }] as Tryck[]) h.bord.tryck(tryck);
  await h.gaLugnt(60_000);
  assert.deepEqual([h.kommando().lage, h.anrop.length], ['osakert', 2], 'inte heller i nästa fönster');
  h.bord.forsokIgen(); h.bord.forsokIgen();
  assert.deepEqual(h.kommando(), { lage: 'skickar', tryck: mark(), osaker: true });
  await lugn();
  assert.deepEqual([h.kommando().lage, h.anrop.length], ['osakert', 3]);
  h.bord.forsokIgen();
  await lugn();
  assert.deepEqual(h.kommando(), { lage: 'ledig', nej: null }, 'läget har redan nått svarets version');
  assert.deepEqual([new Set(h.anrop.map(({ kropp }) => kropp)).size, h.antalNummer(), h.anrop.length], [1, 1, 4]);
  h.bord.forsokIgen();
  await lugn();
  assert.equal(h.anrop.length, 4, 'inget osäkert tryck finns');
});

test('401 ger alltid Logga in, 403 och 404 Till lobbyn, och knapparna öppnas igen', async () => {
  const med401403 = (Object.keys(FELKODER) as (keyof typeof FELKODER)[]).filter((kod) => [401, 403, 404].includes(FELKODER[kod]));
  assert.ok(med401403.length >= 8);
  for (const kod of med401403) {
    const vag = kod === 'NOT_YOUR_BOX' ? null : FELKODER[kod] === 401 ? 'loggaIn' : 'lobby';
    const h = oppet((nr, { kropp }) => (nr === 1 ? nej(kod) : ok(kropp, 2)));
    h.bord.tryck(mark());
    await lugn();
    assert.deepEqual(h.kommando(), { lage: 'ledig', nej: { kod, vag } }, kod);
    h.bord.tryck(mark());
    await lugn();
    assert.equal(h.anrop.length, 2, `${kod}: nästa tryck går`);
    assert.equal(h.kommando().lage, 'skickar');
  }
});

test('ett osäkert tryck som sedan får 401 eller 403 har också en väg ut, och behåller sitt nummer', async () => {
  for (const [kod, vag] of [['ej_inloggad', 'loggaIn'], ['AUTHORITY_REJECTED', 'lobby'], ['spelet_stangt', 'lobby']] as const) {
    const h = oppet((nr, { kropp }) => (nr === 1 ? tappat() : nr < 4 ? nej(kod) : ok(kropp, 1)));
    h.bord.tryck(mark());
    await h.gaLugnt(500);
    assert.deepEqual(h.kommando(), { lage: 'osakert', vag }, kod);
    h.bord.forsokIgen();
    await lugn();
    assert.deepEqual(h.kommando(), { lage: 'osakert', vag }, `${kod}: igen`);
    h.bord.forsokIgen();
    await lugn();
    assert.deepEqual([h.kommando().lage, h.antalNummer(), new Set(h.anrop.map(({ kropp }) => kropp)).size], ['ledig', 1, 1]);
  }
});

test('ett vanligt nej ligger kvar till nästa tryck, eller tills fönstret, rundan eller turen byts', async () => {
  const nytt: Record<string, Parameters<typeof nyttLage>[0]> = { windowId: { windowId: 'fonster-2' }, roundId: { roundId: 'runda-2' }, turnSeq: { turnSeq: 1 } };
  for (const [vad, over] of Object.entries(nytt)) for (const kod of ['LIMITS', 'NOT_YOUR_BOX', 'AUTHORITY_REJECTED'] as const) {
    const h = oppet(() => nej(kod));
    h.bord.tryck(mark());
    await lugn();
    const fore = h.kommando();
    assert.equal(fore.lage === 'ledig' && fore.nej?.kod, kod);
    h.lage(fonstret(2));
    assert.equal(h.kommando(), fore, 'samma fönster');
    h.lage(fonstret(3, over));
    const kvar = kod === 'AUTHORITY_REJECTED';
    assert.equal(h.kommando() === fore, kvar, `${kod} när ${vad} byts`);
    h.bord.tryck({ slag: 'ruta', ruta: 5 });
    assert.deepEqual(h.kommando(), { lage: 'ledig', nej: null }, 'att välja en ruta är också ett tryck');
  }
});

test('ett tryck på en ruta när jag redan sitter skickar inget, och nästa mark hamnar där', async () => {
  const h = oppet((_, { kropp }) => ok(kropp, 2));
  const valda = () => h.bord.las().bild!.rutor.filter(({ vald }) => vald).map(({ ruta }) => ruta);
  assert.deepEqual(valda(), [3]);
  h.bord.tryck({ slag: 'ruta', ruta: 5 });
  await lugn();
  assert.deepEqual([valda(), h.anrop.length], [[5], 0]);
  h.bord.tryck(mark(1_000));
  await lugn();
  assert.deepEqual(JSON.parse(h.anrop[0]!.kropp), { op: 'bet', windowId: 'fonster-1', seat: 5, field: 'main', chip: 1_000, commandId: nummer(1) });
});

test('utan anslutning går inget tryck, men det osäkra går att skicka igen', async () => {
  const h = oppet((nr, { kropp }) => (nr < 3 ? tappat() : ok(kropp, 1)));
  h.hand('close', { code: 1006, reason: '' });
  h.bord.tryck(mark());
  await lugn();
  assert.equal(h.anrop.length, 0);
  h.ga(250);
  h.lage(fonstret(1));
  h.bord.tryck(mark());
  await h.gaLugnt(500);
  h.hand('close', { code: 1006, reason: '' });
  assert.deepEqual([h.bord.las().anslutning.lage, h.kommando().lage], ['ansluter_igen', 'osakert']);
  h.bord.forsokIgen();
  await lugn();
  assert.deepEqual([h.kommando().lage, h.anrop.length, h.antalNummer()], ['ledig', 3, 1]);
});

test('avbrott mellan trycket och svaret: läget på den nya anslutningen öppnar inget, och omförsöket är samma kommando', async () => {
  // Servern gör insatsen direkt och minns numret, men de två första svaren når aldrig fram.
  const gjorda = new Set<string>();
  const h = oppet((nr, { kropp }) => {
    const { commandId } = JSON.parse(kropp) as { commandId: string }, replay = gjorda.has(commandId);
    gjorda.add(commandId);
    return nr < 3 ? new Promise(() => {}) : ok(kropp, 2, { replay });
  });
  h.bord.tryck(mark());
  await lugn();
  h.hand('close', { code: 1006, reason: '' });
  await h.gaLugnt(250);
  h.lage(fonstret(2, { insatser: { 3: { main: 1_000 } } }));
  h.bord.tryck(mark());
  await lugn();
  assert.deepEqual([h.bord.las().anslutning.lage, h.kommando(), h.anrop.length], ['ansluten', { lage: 'skickar', tryck: mark() }, 1]);
  await h.gaLugnt(30_000);
  assert.deepEqual([h.kommando().lage, h.anrop.length], ['osakert', 2]);
  h.bord.tryck(mark()); h.bord.forsokIgen();
  await lugn();
  assert.deepEqual([h.kommando().lage, h.anrop.length, new Set(h.anrop.map(({ kropp }) => kropp)).size, h.antalNummer(), [...gjorda]], ['ledig', 3, 1, 1, [nummer(1)]]);
});

test('ett stängt bord skickar inget mer: stang, och servern som säger slut', async () => {
  for (const hur of ['stang', 'slut'] as const) for (const nar of ['ledig', 'på väg', 'osäkert'] as const) {
    const h = oppet(() => (nar === 'på väg' ? new Promise(() => {}) : tappat()));
    if (nar !== 'ledig') h.bord.tryck(mark());
    await h.gaLugnt(nar === 'osäkert' ? 500 : 0);
    const fore = h.anrop.length;
    if (hur === 'stang') h.bord.stang();
    else for (let i = 0; i < 2; i++) { h.hand('close', { code: 1008, reason: 'spelet_stangt' }); h.ga(250); }
    h.bord.tryck(mark()); h.bord.forsokIgen();
    await h.gaLugnt(60_000);
    assert.deepEqual([h.anrop.length, h.timrar.size], [fore, 0], `${hur}, ${nar}`);
    if (nar === 'på väg') assert.equal(h.anrop[0]!.signal.aborted, true);
  }
});

test('ett fel innan något har skickats låser inga knappar', async () => {
  const h = oppet((_, { kropp }) => ok(kropp, 2), (nr) => (nr === 1 ? 'inget uuid' : nummer(nr)));
  h.bord.tryck(mark());
  await lugn();
  assert.deepEqual([h.kommando(), h.anrop.length], [{ lage: 'ledig', nej: { kod: '', vag: null } }, 0]);
  h.bord.tryck(mark());
  await lugn();
  assert.equal(h.anrop.length, 1);
});

test('las byter objekt när bara kommandot ändras, och en lyssnare som kastar stoppar ingen annan', async () => {
  const h = oppet(() => nej('LIMITS'));
  const sett: string[] = [];
  h.bord.lyssna(() => { throw new Error('en trasig lyssnare'); });
  h.bord.lyssna(() => { sett.push(h.bord.las().kommando.lage); });
  const fore = h.bord.las();
  h.bord.tryck(mark());
  assert.ok(h.bord.las() !== fore && h.bord.las().bild === fore.bild);
  await lugn();
  assert.deepEqual(sett, ['skickar', 'ledig']);
  assert.equal(h.bord.las(), h.bord.las());
});

const PLAN = { id: 'plan-1', startAt: 0, endAt: 0, turnAt: 0 };
/** Min tur med alla drag, och frågan om försäkring. serverNow är 1 000. */
const turen = (version: number, over: Parameters<typeof rundlage>[1] = {}) =>
  rundlage([nyHand(3)], { version, mina: [3], plan: PLAN, turnSeq: version, runda: { legalActions: ['hit', 'stand', 'double', 'split'] }, ...over });
const esset = (version: number, over: Parameters<typeof rundlage>[1] = {}) =>
  turen(version, { me: { insuranceDue: true }, runda: { phase: 'insurance', legalActions: [] }, ...over });
/** De nya trycken, läget de görs i, och nästa hand eller fönster där samma knapp finns igen. */
const NYA: readonly [string, Tryck, Bordslage, Bordslage][] = [
  ['dubbla', { slag: 'drag', drag: 'double' }, turen(1), turen(9, { roundId: 'runda-2' })],
  ['dela', { slag: 'drag', drag: 'split' }, turen(1), turen(9, { roundId: 'runda-2' })],
  ['försäkra', { slag: 'forsakra', ja: true }, esset(1), esset(9, { roundId: 'runda-2' })],
  ['avstå försäkring', { slag: 'forsakra', ja: false }, esset(1), esset(9, { roundId: 'runda-2' })],
  ['sidoinsats', { slag: 'sido', falt: 'pp', mark: 500 }, fonstret(1), fonstret(9, { windowId: 'fonster-2' })],
  ['alla mina rutor', { slag: 'alla', mark: 500 }, fonstret(1, { mina: [3, 4] }), fonstret(9, { mina: [3, 4], windowId: 'fonster-2' })],
  ['rensa', { slag: 'rensa' }, fonstret(1), fonstret(9, { windowId: 'fonster-2' })],
  ['dubbla insatsen', { slag: 'dubblaInsatsen' }, fonstret(1), fonstret(9, { windowId: 'fonster-2' })],
  ['fyll på', { slag: 'pafyllning' }, fonstret(1), fonstret(9, { windowId: 'fonster-2' })],
];

test('varje nytt tryck: två i samma ögonblick ger ett anrop, och knapparna väntar på läget', async () => {
  for (const [namn, tryck, lage, nasta] of NYA) {
    const h = oppet((_, { kropp }) => ok(kropp, 2), undefined, lage);
    h.bord.tryck(tryck); h.bord.tryck(tryck);
    await lugn();
    h.bord.tryck(tryck);
    await lugn();
    assert.deepEqual([h.anrop.length, h.antalNummer(), h.kommando().lage], [1, 1, 'skickar'], namn);
    h.lage(nasta);
    assert.equal(h.kommando().lage, 'ledig', namn);
  }
});

test('varje nytt tryck: ett tappat svar mitt i rundan skickas om med samma byte, också när nästa hand har börjat', async () => {
  for (const [namn, tryck, lage, nasta] of NYA) {
    const h = oppet((nr, { kropp }) => (nr < 3 ? tappat() : ok(kropp, 2, { replay: true })), undefined, lage);
    h.bord.tryck(tryck);
    await h.gaLugnt(500);
    assert.deepEqual([h.kommando().lage, h.anrop.length], ['osakert', 2], namn);
    h.hand('close', { code: 1006, reason: '' }); h.ga(250);
    h.lage(nasta);
    h.bord.tryck(tryck);
    await lugn();
    assert.equal(h.anrop.length, 2, `${namn}: ett nytt tryck går inte emellan`);
    h.bord.forsokIgen();
    await lugn();
    assert.deepEqual([h.kommando().lage, h.anrop.length, new Set(h.anrop.map(({ kropp }) => kropp)).size, h.antalNummer()], ['ledig', 3, 1, 1], namn);
    const { roundId, windowId } = JSON.parse(h.anrop[2]!.kropp) as Record<string, string>;
    assert.ok(roundId !== 'runda-2' && windowId !== 'fonster-2', `${namn}: numret är den gamla handens`);
  }
});

test('ett tryck från förra handen eller förra turen når aldrig nästa', async () => {
  // Trycket tolkas mot läget som visas. Har bordet gått vidare bär det nästa läges nummer, eller så finns knappen inte.
  const h = oppet((_, { kropp }) => ok(kropp, 2), undefined, turen(1));
  h.lage(turen(2, { runda: { legalActions: ['hit', 'stand'] } }));
  for (const drag of ['double', 'split'] as const) h.bord.tryck({ slag: 'drag', drag });
  h.lage(esset(3, { me: { insuranceDue: false } }));
  h.bord.tryck({ slag: 'forsakra', ja: true }); h.bord.tryck({ slag: 'forsakra', ja: false });
  await lugn();
  assert.equal(h.anrop.length, 0);
});

test('efter pausen väntar knapparna tills läget visar den, och inte på en version', async () => {
  const paus: Tryck = { slag: 'paus' }, till = 90_000;
  const svar = (kropp: string) => ok(kropp, 0, { result: { op: 'pause', pausedUntil: till } });
  const h = oppet((_, { kropp }) => svar(kropp));
  h.bord.tryck(paus); h.bord.tryck(paus);
  await lugn();
  for (const lage of [fonstret(1), fonstret(7), fonstret(8, { me: { pausedUntil: till - 1 } })]) h.lage(lage);
  h.bord.tryck(mark());
  assert.deepEqual([h.kommando(), h.anrop.length], [{ lage: 'skickar', tryck: paus }, 1], 'läget visar inte hela pausen');
  h.lage(fonstret(8, { me: { pausedUntil: till } }));
  assert.deepEqual([h.kommando(), h.bord.las().bild!.pausadTill, h.bord.las().bild!.konsol.paus], [{ lage: 'ledig', nej: null }, till, false]);
  // Den som tittar får läget med samma version. Ett omförsök långt efteråt väntar inte på en paus som redan är slut.
  const tittar = oppet((_, { kropp }) => svar(kropp), undefined, nyttLage());
  tittar.bord.tryck(paus);
  await lugn();
  tittar.lage(nyttLage({ me: { pausedUntil: till } }));
  assert.equal(tittar.kommando().lage, 'ledig');
  const sent = oppet((_, { kropp }) => svar(kropp));
  sent.bord.tryck(paus);
  await lugn();
  sent.lage(fonstret(2, { serverNow: till }));
  assert.equal(sent.kommando().lage, 'ledig');
});

test('efter Rensa går det att ångra i samma fönster, tills servern har sagt ja till nästa insats', async () => {
  const tomt = (version: number, over: Parameters<typeof nyttLage>[0] = {}) => nyttLage({ version, mina: [3], ...over });
  const h = oppet((nr, { kropp }) => (nr === 2 ? nej('INSUFFICIENT_BALANCE') : ok(kropp, nr + 1)));
  const angra = () => h.bord.las().bild!.konsol.angra;
  h.bord.tryck({ slag: 'rensa' });
  await lugn();
  h.lage(tomt(2));
  assert.equal(angra(), true);
  h.bord.tryck(mark());
  await lugn();
  assert.equal(angra(), true, 'ett nej ändrar inget på servern');
  h.bord.tryck(ANGRA);
  await lugn();
  h.lage(tomt(4));
  assert.deepEqual([h.ops(), angra()], [['clear', 'bet', 'undo'], false]);
  // I nästa fönster finns inget att ångra.
  const g = oppet((_, { kropp }) => ok(kropp, 2));
  g.bord.tryck({ slag: 'rensa' });
  await lugn();
  g.lage(tomt(3, { windowId: 'fonster-2' }));
  assert.equal(g.bord.las().bild!.konsol.angra, false);
});
