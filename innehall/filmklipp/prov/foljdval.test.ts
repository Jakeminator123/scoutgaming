// Filmerna att välja bland, ur den riktiga listan och en påhittad. Ett fel om den riktiga listan säger aldrig vilken film det
// gäller eller hur många de är, för loggen är publik.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Lista, Rad } from '@scout/innehall-rorelser/paket/format';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { avtryckFor, idFor, valbaraFilmer } from '../foljdval.ts';
import { foreslaSnitt } from '../tagning.ts';
import { avtryck, HELA, KAPADE } from './smalistor.ts';

test('varje val i listan har ett eget id, och id:t går tillbaka till en film som gör just det', () => {
  const filmer = valbaraFilmer();
  assert.ok(filmer.length > 0, 'Listan har ingen film att välja, så provet prövar inget.');
  const avtrycken = avtryckFor(filmer.map(({ id }) => id));
  assert.ok(avtrycken?.length === filmer.length, 'Ett id går inte tillbaka till sin film.');
  assert.ok(new Set(filmer.map(({ id }) => id)).size === filmer.length && new Set(avtrycken).size === filmer.length, 'Två val har samma id eller samma film.');
  const raderna = new Map(LISTA.rader.map((rad) => [rad.avtryck, rad]));
  const gor = filmer.every(({ handling, mal, fran, till }, i) => {
    const rad = raderna.get(avtrycken[i]!)!;
    return rad.handling === handling && JSON.stringify(rad.mal ?? {}) === JSON.stringify(mal) &&
      LISTA.poser[rad.fran]!.ankare === fran && LISTA.poser[rad.till]!.ankare === till;
  });
  assert.ok(gor, 'Ett val leder till en film som gör något annat.');
  assert.ok(idFor(avtrycken)?.every((id, i) => id === filmer[i]!.id), 'Ett avtryck går inte tillbaka till sitt id.');
  // Allt som dealern kan göra går att välja.
  const handlingar = new Set(LISTA.rader.flatMap(({ handling }) => handling ?? []));
  assert.ok(handlingar.size === new Set(filmer.map(({ handling }) => handling)).size, 'En handling i listan går inte att välja.');
});

test('varken avtryck, segment, kategori eller mapp följer med', () => {
  const filmer = valbaraFilmer();
  assert.ok(filmer.every((film) => Object.keys(film).sort().join() === 'borjar,fran,handling,id,mal,slutar,till'), 'Ett val har ett fält för mycket.');
  assert.ok(filmer.every(({ mal }) => Object.keys(mal).every((falt) => ['plats', 'hand', 'kort', 'riktning', 'franHand'].includes(falt))), 'Ett mål har ett fält för mycket.');
  assert.ok(!/[0-9a-f]{12}/.test(JSON.stringify(filmer)), 'Ett val ser ut att bära ett avtryck.');
  // Valen är desamma med andra kategorier, mappar och avtryck.
  const andra: Lista = { ...HELA, rader: HELA.rader.map((rad, i) => ({ ...rad, avtryck: avtryck(100 + i), kategori: 'annan', mapp: 'L9', segment: [`${i}`] })) };
  assert.deepEqual(valbaraFilmer(andra), valbaraFilmer(HELA));
});

test('id:t säger handlingen, ankarna och målet, och en serie går inte att välja', () => {
  assert.deepEqual(valbaraFilmer(HELA).map(({ id }) => id), [
    'hamta/vilar/vid-lucka', 'ta/vid-lucka/greppet', 'lagg/greppet/greppet/plats-2/hand-1/kort-1', 'lagg/greppet/greppet/plats-5/hand-1/kort-1',
    'lagg/greppet/vilar/kort-1', 'vinka/vilar/vilar',
  ]);
  assert.deepEqual(valbaraFilmer(KAPADE).find(({ handling }) => handling === 'skjut'), {
    id: 'skjut/soder/soder/plats-3/riktning-ut', handling: 'skjut', mal: { plats: 3, riktning: 'ut' }, fran: 'soder', till: 'soder', borjar: 2, slutar: 2,
  });
});

test('två val möts precis när en film går att dela efter dem, också när ankaret heter lika för varje plats och kort', () => {
  const svaren = new Set<boolean>();
  for (const lista of [LISTA, KAPADE]) {
    const filmer = valbaraFilmer(lista);
    const alla = avtryckFor(filmer.map(({ id }) => id), lista)!;
    const avtrycken = new Map(filmer.map(({ id }, i) => [id, alla[i]!]));
    // En film för varje ställning räcker, för det är bara den som avgör.
    const [forst, sedan] = [new Map(filmer.map((film) => [film.slutar, film])), new Map(filmer.map((film) => [film.borjar, film]))];
    for (const a of forst.values()) {
      const sammaNamn = [...sedan.values()].filter(({ fran }) => fran === a.till);
      const egen = sammaNamn.findIndex(({ borjar }) => borjar === a.slutar);
      // Den egna ställningen och grannen i listan. Alla par hade tagit flera sekunder.
      for (const b of sammaNamn.filter((_, plats) => plats === egen || plats === (egen + 1) % sammaNamn.length)) {
        const { snitt } = foreslaSnitt(lista, [avtrycken.get(a.id)!, avtrycken.get(b.id)!], { forsta: 0, sista: 999 });
        assert.ok((snitt !== null) === (a.slutar === b.borjar), 'Två val säger fel om de möts.');
        svaren.add(snitt !== null);
      }
    }
  }
  assert.equal(svaren.size, 2, 'Provet har både filmer som möts och filmer som inte gör det.');
});

test('gör flera filmer samma sak går samma film före som i förslaget till snitt', () => {
  const { niva: _, ...utanNiva } = HELA.rader[2]!;
  const parkerad: Rad = { ...utanNiva, avtryck: avtryck(32) };
  const senare: Rad = { ...HELA.rader[2]!, avtryck: avtryck(33) };
  const id = valbaraFilmer(HELA)[2]!.id;
  const utan = HELA.rader.filter((rad) => rad !== HELA.rader[2]);
  const fall: [readonly Rad[], number][] = [
    [[parkerad, ...HELA.rader, senare], 3], [[senare, parkerad, ...HELA.rader], 33], [[parkerad, ...utan, senare], 33], [[...utan, parkerad], 32],
  ];
  for (const [rader, vantat] of fall) {
    const lista = { ...HELA, rader };
    assert.deepEqual(avtryckFor([id], lista), [avtryck(vantat)]);
    assert.equal(foreslaSnitt(lista, [avtryck(6)], { forsta: 0, sista: 90 }).snitt!.led[2]!.rorelse!.avtryck, avtryck(vantat));
  }
});

test('följden behåller sin ordning och sina upprepningar, och ett enda okänt id ger null', () => {
  const [hamta, ta, lagg] = valbaraFilmer(HELA).map(({ id }) => id) as [string, string, string];
  assert.deepEqual(avtryckFor([hamta, ta, lagg, lagg], HELA), [1, 2, 3, 3].map(avtryck));
  assert.deepEqual(avtryckFor([], HELA), []);
  assert.deepEqual(idFor([1, 2, 3, 3].map(avtryck), HELA), [hamta, ta, lagg, lagg]);
  assert.deepEqual([idFor([], HELA), idFor([avtryck(1), avtryck(99)], HELA)], [[], null]);
  for (const okant of ['', 'hamta', `${hamta}/`, avtryck(1), 'toString']) assert.equal(avtryckFor([hamta, okant], HELA), null, okant);
});
