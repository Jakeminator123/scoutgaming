// Bordet öppnas av det första läget, hur sent det än kommer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nyttLage } from './lage.ts';
import { oppnat, ramtext } from './oppnat.ts';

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
