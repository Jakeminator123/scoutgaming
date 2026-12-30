import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PROVLEDER } from '@scout/prov-klick/provdocka';
import { HANDPROFILER, LEDLISTA, MIMIK } from '../format.ts';

const spegelvand = (namn: string) => namn.replace(/Left|Right/, (s) => (s === 'Left' ? 'Right' : 'Left'));

test('ledlistan har båda sidorna och varje finger, och inget namn två gånger', () => {
  const { leder, hals, hand } = LEDLISTA;
  assert.equal(new Set([...leder, ...hals]).size, leder.length + hals.length);
  assert.ok(hals.length > 0);
  for (const namn of leder) assert.ok(leder.includes(spegelvand(namn)), `${namn} saknar den andra sidan`);
  const fingerleder = ['Left', 'Right'].flatMap((s) => hand.fingrar.flatMap((f) => hand.styrleder.map((n) => `${s}Hand${f}${n}`)));
  assert.deepEqual(leder.filter((l) => /Hand./.test(l)).toSorted(), fingerleder.toSorted());
  assert.equal(hand.handled, 0);
});

test('provdockan har alla leder i listan, så att proven gäller en docka som godkänns', () => {
  const har = PROVLEDER.map((l) => l.namn);
  assert.deepEqual(LEDLISTA.leder.filter((l) => !har.includes(l)), []);
  assert.equal(har.filter((l) => LEDLISTA.hals.includes(l)).length, 1);
});

test('varje ansiktsform finns en gång, och en form med sida finns på båda sidorna', () => {
  const former = [...MIMIK.gemensam, ...MIMIK.personextra];
  assert.equal(new Set(former).size, former.length);
  for (const form of former) assert.ok(former.includes(spegelvand(form)), `${form} saknar den andra sidan`);
});

test('blickprovets kurvor har ett värde från 0 till 1 för varje tid', () => {
  const { namn, tider, ...kurvor } = MIMIK.blickprov;
  assert.ok(namn);
  assert.equal(tider[0], 0);
  assert.ok(tider.every((t, i) => !i || t > tider[i - 1]!));
  assert.deepEqual(Object.keys(kurvor).toSorted(), ['blink', 'mun', 'ner', 'upp']);
  for (const [slag, kurva] of Object.entries(kurvor)) {
    assert.equal(kurva.length, tider.length, slag);
    assert.ok(kurva.every((v) => v >= 0 && v <= 1), slag);
    // Provet börjar och slutar med ett stilla ansikte, och varje kurva gör något.
    assert.deepEqual([kurva[0], kurva.at(-1)], [0, 0], slag);
    assert.ok(Math.max(...kurva) > 0, slag);
  }
});

test('handprofilerna är mått på en hand', () => {
  assert.ok(HANDPROFILER.referensMm > 1400 && HANDPROFILER.referensMm < 2100);
  const profiler = Object.entries(HANDPROFILER.profiler);
  assert.ok(profiler.length > 0);
  for (const [namn, { langd, handrygg, bredd, tjocklek, fingerbredd }] of profiler) {
    // Handryggen är en del av handens längd, och fyra fingrar får plats i bredden.
    assert.ok(langd > 0.08 * HANDPROFILER.referensMm && langd < 0.13 * HANDPROFILER.referensMm, namn);
    assert.ok(handrygg > langd / 2 && handrygg < 0.7 * langd, namn);
    assert.ok(bredd > 4 * fingerbredd && bredd < handrygg, namn);
    assert.ok(tjocklek > fingerbredd && tjocklek < bredd / 2, namn);
  }
});
