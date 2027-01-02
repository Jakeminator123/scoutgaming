// Figurens mått på bordet ska vara bordets egna. Riggens egna tal jämförs med games av gor-facit.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kortHorn, skomynning } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import * as bordet from '../figur/bordet.ts';
import { add, CARD, cross, dot, fackMitt, length, LIVE, LIVE_CAMERA, liveShoeCard, MARKEN, MARKERBRICKA, mul, sub, unit, type Vec3 } from '../figur/bordet.ts';
import { bordetsTal } from './gor-facit.ts';

const nara = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) < 1e-9);

test('kortet är lika stort som på bordet', () => {
  const [hornet, bredvid, , langsmed] = kortHorn({ mitt: [0, 0, 0], vridning: 0, skala: 1 }) as [Vec3, Vec3, Vec3, Vec3];
  assert.ok(Math.abs(CARD.width - length(sub(bredvid, hornet))) < 1e-9);
  assert.ok(Math.abs(CARD.height - length(sub(langsmed, hornet))) < 1e-9);
  assert.equal(CARD.thickness, MATT.kort.tjocklek);
  assert.equal(CARD.corner, MATT.kort.horn);
});

test('filten, kanten, golvet och kameran är bordets', () => {
  const { filt, sarg, golv, kamera } = MATT;
  assert.deepEqual(LIVE.felt, { centre: filt.mitt, radius: filt.radie, edgeZ: filt.bakkant, widthAtEdge: filt.bredd });
  assert.equal(LIVE.edge[2], filt.bakkant);
  assert.equal(LIVE.rail.width, sarg.bredd);
  assert.equal(LIVE.rail.above, sarg.over);
  assert.equal(LIVE.floor.feltOverFloor, golv.underFilten);
  assert.equal(LIVE_CAMERA.height, kamera.hojd);
  // Dealern sitter under filten och står bakom kanten.
  assert.ok(LIVE.floor.seatOverFloor > 0 && LIVE.floor.seatOverFloor < golv.underFilten);
  for (const { shouldersMiddle } of Object.values(LIVE.dealer.styles)) assert.ok(shouldersMiddle[2] < filt.bakkant && shouldersMiddle[1] > 0);
});

test('kortet i skon står i skons mynning, med långsidan tvärs över den', () => {
  const kort = liveShoeCard();
  const { mitt, lang, kort: kortsida, ut } = skomynning(MATT);
  assert.deepEqual([kort.centre, kort.long, kort.short, kort.out], [mitt, lang, kortsida, ut]);
  assert.ok(nara(cross(kort.short, kort.long), kort.out) || nara(cross(kort.long, kort.short), kort.out));
  // Kortet ligger mellan framsidans fyra hörn, 1 mm innanför den.
  const [motDealern, motSpelarna] = MATT.sko.framsida as unknown as [Vec3, Vec3];
  assert.ok(dot(unit(sub(motDealern, motSpelarna)), kort.long) > 0.999);
  assert.ok(Math.abs(dot(sub(kort.centre, motSpelarna), kort.out) + 0.001) < 1e-9);
});

test('markern är bordets, och brickans tolv fack ligger jämnt mellan kantväggarna', () => {
  assert.deepEqual(MARKEN, { radie: MATT.marker.radie, hojd: MATT.marker.hojd });
  assert.equal(MARKERBRICKA.z, MATT.filt.bakkant);
  const facken = Array.from({ length: MARKERBRICKA.antal }, (_, i) => fackMitt(i + 1));
  const steg = facken[1]! - facken[0]!;
  // En marker på högkant ryms i facket, och det yttersta facket börjar vid kantväggen.
  assert.ok(steg > 2 * MARKEN.radie);
  assert.ok(nara(facken, facken.map((_, i) => MARKERBRICKA.x + MARKERBRICKA.vagg + steg * (i + 0.5))));
  assert.ok(Math.abs(facken.at(-1)! + steg / 2 + MARKERBRICKA.vagg - (MARKERBRICKA.x + MARKERBRICKA.bredd)) < 1e-9);
});

test('varje tal i bordet.ts jämförs med games av gor-facit.ts', () => {
  const raknar = new Set(['sub', 'add', 'mul', 'dot', 'cross', 'length', 'unit']);
  assert.deepEqual(Object.keys(bordetsTal()).toSorted(), Object.keys(bordet).filter((namn) => !raknar.has(namn)).toSorted());
});

test('listorna är egna, så att ingen kan ändra bordets mått genom dem', () => {
  liveShoeCard().centre[0] = 9;
  assert.notEqual(liveShoeCard().centre[0], 9);
  assert.notEqual(LIVE.felt.centre, MATT.filt.mitt);
});

test('vektorerna räknar rätt', () => {
  const [a, b]: [Vec3, Vec3] = [[1, 2, 3], [4, -5, 6]];
  assert.deepEqual(add(a, b), [5, -3, 9]);
  assert.deepEqual(sub(a, b), [-3, 7, -3]);
  assert.deepEqual(mul(a, 2), [2, 4, 6]);
  assert.equal(dot(a, b), 12);
  assert.deepEqual(cross(a, b), [27, 6, -13]);
  assert.equal(length([2, 3, 6]), 7);
  assert.deepEqual(unit([0, 0, 5]), [0, 0, 1]);
  assert.deepEqual(unit([0, 0, 0]), [0, 0, 0]);
});
