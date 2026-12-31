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

test('den längsta följden hittas också när ett tidigt val hade stängt vägen, hur klippen än är valda', () => {
  const alla = ['BA', 'DA', 'AB', 'DB', 'BC'].map((namn) => klipp(namn, namn[0]!, namn[1]!));
  for (let i = 0; i < alla.length; i++) {
    const { foljd, utanfor } = iFoljd([...alla.slice(i), ...alla.slice(0, i)]);
    assert.equal(namnen(foljd), 'DB BA AB BC');
    assert.equal(namnen(utanfor), 'DA');
  }
  // Vilan är början bara när ingen annan början ger en längre följd.
  const hem = [klipp('hem-1', 'skon', 'A1'), klipp('hem-2', 'skon', 'A1')];
  assert.equal(namnen(iFoljd([klipp('till', 'A1', 'skon'), ...hem]).foljd), 'hem-1 till hem-2');
  assert.equal(namnen(iFoljd([klipp('till', 'A1', 'skon'), hem[0]!]).foljd), 'till hem-1');
});

test('många klipp med för många vägar att pröva ger ändå en följd där varje par möts', () => {
  const mellan = (stallen: string, finns: (i: number, j: number) => boolean): Namngivet[] =>
    [...stallen].flatMap((a, i) => [...stallen].flatMap((b, j) => (i !== j && finns(i, j) ? [klipp(a + b, a, b)] : [])));
  const alla = mellan('ABCDEFGH', (i, j) => (i * 3 + j) % 4 !== 0);
  const { foljd, utanfor } = iFoljd(alla);
  for (const [i, ett] of foljd.slice(1).entries()) assert.ok(motas(foljd[i]!, ett));
  assert.equal(foljd.length + utanfor.length, alla.length);
  // Hittar den avbrutna sökningen inget längre gäller följden utan sökning.
  const farre = mellan('ABCDE', (i, j) => (i * i + j * 2) % 5 !== 4);
  assert.equal(namnen(iFoljd(farre).foljd), 'AB BA AD DB BC CB BD DC CD DE EA AE EC CE EB');
});
