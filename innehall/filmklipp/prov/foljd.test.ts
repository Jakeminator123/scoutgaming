import assert from 'node:assert/strict';
import { test } from 'node:test';
import { iFoljd, motas, type Motesklipp } from '../foljd.ts';
import { KLIPP } from './provklipp.ts';

type Namngivet = Motesklipp & { readonly namn: string };
function klipp(namn: string, fran: string, till: string, resten: Partial<Motesklipp> = {}): Namngivet {
  const { generation, kamera, bordsform } = KLIPP;
  return { namn, fran: { namn: fran, version: '1' }, till: { namn: till, version: '1' }, generation, kamera, bordsform, plats: null, hand: null, kort: null, ...resten };
}
const kortet = (plats: 1 | 4 | null, kort: number, fran = 'skon', till = 'skon'): Namngivet =>
  klipp(plats ? `P${plats}C${kort}` : `DC${kort}`, fran, till, { plats, hand: plats && 1, kort });
const namnen = (lista: readonly Namngivet[]): string => lista.map(({ namn }) => namn).join(' ');

test('en skarv kräver samma ankare, version, generation, kamera, bord och dealer', () => {
  const [a, b] = [klipp('a', 'vila', 'skon'), klipp('b', 'skon', 'vila')];
  assert.equal(motas(a, b), true);
  assert.equal(motas(b, b), false);
  const fel: readonly Partial<Motesklipp>[] = [
    { fran: { namn: 'vila', version: '1' } },
    { fran: { namn: 'skon', version: '2' } },
    { generation: 'prov-2' },
    { kamera: 'kamera-2' },
    { bordsform: 'rak' },
    { dealer: 'dealer-2' },
  ];
  for (const andring of fel) assert.equal(motas(a, { ...b, ...andring }), false, JSON.stringify(andring));
});

test('korten spelas i givens ordning mellan vägen till skon och vägen därifrån', () => {
  const [till, bort] = [klipp('till', 'vila', 'skon'), klipp('bort', 'skon', 'gest')];
  const alla = [bort, kortet(null, 2), kortet(4, 2), kortet(null, 1), kortet(1, 2), till, kortet(4, 1), kortet(1, 1)];
  const { foljd, utanfor } = iFoljd(alla);
  assert.equal(namnen(foljd), 'till P1C1 P4C1 DC1 P1C2 P4C2 DC2 bort');
  assert.deepEqual(utanfor, []);
  // Utan en början som inget slutar i börjar den med det första kortet, och två lika vägar hem väljs efter vad som följer.
  assert.equal(namnen(iFoljd([kortet(null, 1), kortet(4, 1)]).foljd), 'P4C1 DC1');
  const hem = (namn: string, mal: string): Namngivet => ({ ...kortet(1, 1, 'lagt', mal), namn });
  const delat = iFoljd([hem('hem-vila', 'vila'), hem('hem-skon', 'skon'), kortet(4, 1), kortet(1, 1, 'byte', 'lagt')]);
  assert.equal(namnen(delat.foljd), 'P1C1 hem-skon P4C1');
  assert.equal(namnen(delat.utanfor), 'hem-vila');
});

test('klipp ur olika generationer blandas aldrig, och varje par i följden möts', () => {
  const annan = (ett: Namngivet): Namngivet => ({ ...ett, namn: `${ett.namn}-ny`, generation: 'prov-2' });
  const alla = [annan(kortet(1, 1)), kortet(4, 1), kortet(1, 1), annan(kortet(null, 1)), kortet(null, 1), klipp('ensam', 'x', 'y')];
  const { foljd, utanfor } = iFoljd(alla);
  assert.equal(new Set(foljd.map(({ generation }) => generation)).size, 1);
  for (const [i, ett] of foljd.slice(1).entries()) assert.ok(motas(foljd[i]!, ett));
  assert.equal(foljd.length + utanfor.length, alla.length);
});

test('det som blir utanför räknas upp i den ordning det kom, och den längsta följden gäller', () => {
  const [ensam, fel] = [kortet(1, 1, 'x', 'y'), klipp('fel', 'skon', 'vila', { fran: { namn: 'skon', version: '2' } })];
  const { foljd, utanfor } = iFoljd([fel, klipp('till', 'vila-2', 'skon'), ensam, kortet(4, 1)]);
  assert.equal(namnen(foljd), 'till P4C1');
  assert.equal(namnen(utanfor), 'fel P1C1');
  assert.deepEqual(iFoljd([]), { foljd: [], utanfor: [] });
  assert.equal(namnen(iFoljd([ensam]).foljd), 'P1C1');
});
