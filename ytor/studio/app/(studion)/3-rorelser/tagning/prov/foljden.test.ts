import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Filmval } from '@scout/innehall-filmklipp/foljdval';
import { valbaraFilmer } from '@scout/innehall-filmklipp/foljdval';
import { tagning as ord } from '../../../../../texter/tagning.ts';
import { flytta, type Foljdrad, fraga, kanFolja, motsInte, type Onskat } from '../foljden.ts';

const STALLNINGAR: string[] = [];
/** Där kortet ligger heter ställningen lika för alla, men varje plats och kort har sin egen, som i listan. */
function stallningen(namn: string, mal: Filmval['mal']): number {
  const en = namn === 'lagt' ? JSON.stringify(mal) : namn;
  if (!STALLNINGAR.includes(en)) STALLNINGAR.push(en);
  return STALLNINGAR.indexOf(en);
}
const film = (handling: string, fran: string, till: string, mal: Filmval['mal'] = {}): Filmval =>
  ({ id: [handling, fran, till, JSON.stringify(mal)].join('/'), handling, mal, fran, till, borjar: stallningen(fran, mal), slutar: stallningen(till, mal) });
const kort = (plats: number, nr: number) => ({ plats, hand: 1, kort: nr });
/** Påhittade ställningar, så att inget hänger på listans namn. */
const TILL = film('till-skon', 'vila', 'sko');
const DRA = film('dra-kort', 'sko', 'grepp');
const GIVAR = [1, 2].flatMap((plats) => [1, 2].map((nr) => film('ge-kort', 'grepp', 'lagt', kort(plats, nr))));
const HEM = [1, 2].flatMap((plats) => [1, 2].flatMap((nr) => ['vila', 'sko'].map((till) => film('hand-hem', 'lagt', till, kort(plats, nr)))));
const PEKAR = [1, 2].flatMap((plats) => [1, 2].map((nr) => film('peka', 'vila', 'vila', kort(plats, nr))));
const FILMER = [...GIVAR, ...HEM, TILL, DRA, ...PEKAR];

const delarna = (onskat: Onskat, forra?: Filmval) => {
  const { fragor, film: vald } = fraga(FILMER, onskat, forra);
  return { fragor: fragor.map(({ del, valt, filmer }) => [del, valt, filmer.length]), vald };
};

test('rörelsen väljs först, varje val begränsar nästa, och en fråga med ett svar ställs inte', () => {
  assert.deepEqual(delarna({}), { fragor: [['rorelse', null, 5]], vald: null });
  assert.deepEqual(delarna({ rorelse: 'till-skon' }), { fragor: [['rorelse', 'till-skon', 5]], vald: TILL });
  const { fragor, vald } = delarna({ rorelse: 'ge-kort', plats: '2/1/', kort: '2' });
  assert.deepEqual(fragor, [['rorelse', 'ge-kort', 5], ['plats', '2/1/', 2], ['kort', '2', 2]]);
  assert.equal(vald, GIVAR[3]);
  // Ett val som inte finns längre, för att rörelsen byttes, ger förvalet.
  assert.equal(delarna({ rorelse: 'ge-kort', plats: '9/1/', kort: '9' }).vald, GIVAR[0]);
});

test('efter en rörelse går bara det som börjar där den slutar, och handen går bara hem från kortet som den lade', () => {
  assert.deepEqual(kanFolja(FILMER, TILL), [DRA]);
  // En ensam rörelse är redan vald.
  assert.deepEqual(delarna({}, TILL), { fragor: [], vald: DRA });
  const { fragor, vald } = delarna({}, GIVAR[3]);
  assert.deepEqual(fragor, [['vag', 'lagt/vila', 2]]);
  assert.deepEqual([vald?.mal, vald?.till], [kort(2, 2), 'vila']);
  assert.equal(delarna({ vag: 'lagt/sko' }, GIVAR[3]).vald?.till, 'sko');
  // Går flera platser och kort bra är den förras förvalda.
  assert.equal(delarna({ rorelse: 'peka' }, PEKAR[3]).vald, PEKAR[3]);
});

test('en rad flyttas ett steg men aldrig utanför listan, och raderna som inte möts pekas ut', () => {
  const rader: Foljdrad[] = [TILL, DRA, GIVAR[0]!].map((en, nr) => ({ nr, film: en }));
  const numren = (lista: readonly Foljdrad[]) => lista.map(({ nr }) => nr);
  assert.deepEqual(motsInte(rader), []);
  assert.deepEqual(numren(flytta(rader, 1, -1)), [1, 0, 2]);
  assert.deepEqual(numren(flytta(rader, 1, 1)), [0, 2, 1]);
  assert.deepEqual([flytta(rader, 0, -1), flytta(rader, 2, 1), flytta(rader, 9, 1)], [rader, rader, rader]);
  assert.deepEqual(motsInte(flytta(rader, 1, -1)), [0, 2]);
  // Hem från ett annat kort än det som lades. Ställningarna heter lika, men filmen går inte att dela där.
  const hem = (nr: number): Foljdrad[] => [GIVAR[0]!, HEM[nr]!].map((en, plats) => ({ nr: plats, film: en }));
  assert.deepEqual([motsInte(hem(0)), motsInte(hem(2))], [[], [1]]);
});

test('vägen ut och vägen in på samma plats heter olika, i listan, i frågan och i den delade filmen', () => {
  for (const handling of ['marker', 'forsakring']) {
    const [ut, hem] = (['ut', 'in'] as const).map((riktning) => film(handling, 'vila', 'vila', { plats: 3, riktning }));
    assert.notEqual(ord.foljd.vad(ut!), ord.foljd.vad(hem!), handling);
    assert.notEqual(ord.foljd.delar.plats.svar(ut!), ord.foljd.delar.plats.svar(hem!), handling);
    assert.equal(fraga([ut!, hem!], { plats: '3/1/in' }).film, hem, handling);
    assert.notEqual(ord.ledet({ handling, plats: 3, riktning: 'ut' }), ord.ledet({ handling, plats: 3, riktning: 'in' }), handling);
  }
  const marker = (riktning?: 'ut' | 'in') => ord.ledet({ handling: 'marker', plats: 3, hand: 2, ...(riktning && { riktning }) });
  // Utan riktning, som i ett eget klipp, står bara platsen.
  assert.deepEqual([marker('ut'), marker('in'), marker()], ['Betalar ut marker till plats 3, hand 2', 'Tar in marker från plats 3, hand 2', 'Marker på plats 3, hand 2']);
});

test('två delningar till samma hand skiljs åt av handen som kortet tas från, i frågan, i orden och i den delade filmen', () => {
  const [narmast, andra] = [film('dela', 'vila', 'sko', { plats: 3, hand: 3 }), film('dela', 'vila', 'sko', { plats: 3, hand: 3, franHand: 1 })];
  assert.deepEqual(['3/3/', '3/3//1'].map((plats) => fraga([narmast, andra], { plats }).film), [narmast, andra]);
  assert.deepEqual([narmast, andra].map(ord.foljd.vad), ['Delar korten på plats 3, hand 3', 'Delar korten på plats 3, hand 3, från hand 1']);
  assert.notEqual(ord.foljd.delar.plats.svar(narmast), ord.foljd.delar.plats.svar(andra));
  assert.equal(ord.ledet({ handling: 'dela', plats: 3, hand: 3, franHand: 1 }), 'Delar korten på plats 3, hand 3, från hand 1');
});

test('varje film i listan går att välja, och två olika heter aldrig lika', () => {
  const filmer = valbaraFilmer();
  const namn = new Set<string>();
  for (const en of filmer) {
    const { plats, hand, kort: nr, riktning, franHand } = en.mal;
    const onskat = { rorelse: en.handling, plats: [plats ?? 'dealern', hand ?? 1, riktning ?? '', ...(franHand ? [franHand] : [])].join('/'), kort: String(nr ?? 'inget'), vag: `${en.fran}/${en.till}` };
    const { fragor, film: vald } = fraga(filmer, onskat);
    assert.equal(vald, en, en.id);
    for (const { del, filmer: svaren } of fragor) {
      assert.equal(new Set(svaren.map(({ film: svar }) => ord.foljd.delar[del].svar(svar))).size, svaren.length, `${en.id}: ${del}`);
    }
    namn.add(`${ord.foljd.vad(en)}. ${ord.foljd.vag(en)}`);
  }
  assert.equal(namn.size, filmer.length);
});
