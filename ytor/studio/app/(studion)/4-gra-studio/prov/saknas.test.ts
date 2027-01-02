// Det som saknas, mot kartans eget underlag. Inget prov nämner ett antal ur listan.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { graStudio as ord, saknadtext } from '../../../../texter/gra-studio.ts';
import { laget, type Ruta } from '../../3-rorelser/karta.ts';
import { kartunderlag } from '../../3-rorelser/underlag.ts';
import { detSomSaknas, type Saknadgrupp } from '../saknas.ts';

const { rutor } = kartunderlag();
const utanRorelse = (ids: readonly string[]): readonly Ruta[] => rutor.map((ruta) => (ids.includes(ruta.id) ? { ...ruta, vagar: [] } : ruta));
const hal = (bland: readonly Ruta[]) => bland.filter((ruta) => laget(ruta, { bara: 'allt', hogstaNiva: null }) !== 'finns').map(({ id }) => id).toSorted();

/** Gruppen som rutornas id:n igen: varje plats gånger varje kort. */
const utrullad = ({ handling, hand, riktning, franHand, platser, kort }: Saknadgrupp): string[] =>
  (platser.length > 0 ? platser : [null]).flatMap((plats) => (kort.length > 0 ? kort : [null]).map((nr) =>
    [handling, plats && `p${plats}`, hand && `h${hand}`, nr && `k${nr}`, riktning, franHand && `f${franHand}`].filter(Boolean).join('.')));

test('grupperna ger tillbaka precis de rutor som är hål', () => {
  // Det andra underlaget har en lucka mitt i en hand, en hel hand och dealerns kort: då måste en grupp delas.
  const luckor = utanRorelse(['ge-kort.p2.h1.k5', 'ge-kort.p3.h1.k5', 'ge-kort.p3.h1.k6', 'ge-kort.p1.h2.k2', 'ge-kort.k4', 'samla-in', 'samla-in.p7']);
  for (const underlag of [rutor, luckor]) {
    const halen = hal(underlag);
    assert.ok(halen.length > 0);
    assert.deepEqual(detSomSaknas(underlag).flatMap(utrullad).toSorted(), halen);
  }
});

test('en rörelse som krävs och saknas står först, med sitt namn', () => {
  assert.ok(detSomSaknas(rutor).every(({ kravs }) => !kravs), 'något som krävs saknas redan i listan');
  const saknas = detSomSaknas(utanRorelse(['ge-kort.p2.h1.k5', 'samla-in.p3', 'samla-in.p4', 'ge-kort.p5.h3.k2', 'ge-kort.p6.h3.k2']));
  assert.deepEqual(saknas.filter(({ kravs }) => kravs).map(saknadtext), ['Kort 5 till plats 2', 'Samla in från plats 3–4']);
  assert.deepEqual(saknas.slice(0, 2).map(({ kravs }) => kravs), [true, true]);
  assert.ok(saknas.length > 2);
  assert.match(ord.underDealer(saknas.filter(({ kravs }) => kravs).map(saknadtext), true), /saknas: Kort 5 till plats 2 och Samla in från plats 3–4\.$/);
  // Hand 3 står med som de andra: den går att välja i Korten.
  const tredje = saknas.filter(({ handling, hand }) => handling === 'ge-kort' && hand === 3);
  assert.deepEqual(tredje.map(saknadtext), ['Kort 2 till plats 5–6, hand 3']);
});

test('två delningar till samma hand som saknas är två rader, och den ena säger varifrån kortet tas', () => {
  const delningar = (saknas: readonly Saknadgrupp[]) => saknas.filter(({ handling }) => handling === 'dela').map(saknadtext);
  assert.deepEqual(delningar(detSomSaknas(rutor)), []);
  assert.deepEqual(delningar(detSomSaknas(utanRorelse(['dela.p2.h3', 'dela.p2.h3.f1', 'dela.p4.h3.f1']))), ['Dela på plats 2, hand 3', 'Dela på plats 2 och 4, hand 3, från hand 1']);
});

test('saknas inget är listan tom, och meningen under Dealer säger det', () => {
  assert.deepEqual(detSomSaknas(rutor.filter((ruta) => !hal(rutor).includes(ruta.id))), []);
  for (const harDocka of [true, false]) assert.match(ord.underDealer([], harDocka), /Inget som en runda kräver saknas\.$/);
});
