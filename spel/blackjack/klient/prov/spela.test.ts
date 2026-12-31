// Trycken genom det öppnade bordet: ett kommando i taget, det osäkra, nejet och vägen ut. Nätet är påhittat, resten är den
// riktiga koden. Den riktiga spelservern provas i prov/hand.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FELKODER } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Tryck } from '../tryck.ts';
import { BORD, nyttLage } from './lage.ts';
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
/** Bordet är öppet i version 1. */
function oppet(svara: Svara, nyttId?: (nr: number) => string) {
  const h = oppnat(svara, nyttId);
  h.lage(fonstret(1));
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
  assert.deepEqual(h.kommando(), { lage: 'skickar', tryck: mark() });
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
