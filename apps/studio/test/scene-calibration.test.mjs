// Kalibrering dealer ↔ bord (scene/geometry.mjs): avvikelse per plats, minsta kvadrat för skala och
// förskjutning, och omräkning till Admins kompositionsfält dealer {scale, x, y} (stageGeometry).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  activeDealerFit, calibrationPairs, compositionFromPlacement, dealerPlacement, fitDealerToTable, fitScaleOffset, getTableGeometry,
  placementDeviations, placementFromComposition, planeToScene, seatPositionName,
} from '../scene/geometry.mjs';
import { stageGeometry } from '../../../packages/presentation/compositor/geometry.js';
import { validateCompositionSettings, defaultCompositionSettings } from '../../../packages/presentation/contracts/composition-settings.mjs';
import { INHERITED_FILM_BANK_ID, registeredFilmedProfileById } from '../../../packages/presentation/contracts/filmed-profiles/registry.mjs';

const read = path => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/studio-root/coordinates/${path}.json`, import.meta.url)), 'utf8'));
const near = (actual, expected, message, epsilon = 1e-6) => assert.ok(Math.abs(actual - expected) < epsilon, `${message}: ${actual} ≠ ${expected}`);

test('plats → dealerns position: dator 1–7, mobilens tre platser runt position 4', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(i => seatPositionName(i, 7)), ['1', '2', '3', '4', '5', '6', '7']);
  assert.deepEqual([0, 1, 2].map(i => seatPositionName(i, 3)), ['3', '4', '5']);
});

test('minsta kvadrat återskapar en känd skala och förskjutning exakt', () => {
  const truth = { s: .61, x: 512.5, y: -210.25 };
  const plane = [[110, 1025], [253, 1075], [396, 1105], [540, 1115], [684, 1105], [827, 1075], [970, 1025], [540, 895]];
  const pairs = plane.map(([cx, cy], i) => ({ name: String(i), label: '', seat: i, plane: { cx, cy }, target: { x: truth.x + truth.s * cx, y: truth.y + truth.s * cy } }));
  const fit = fitScaleOffset(pairs);
  near(fit.s, truth.s, 's', 1e-12); near(fit.x, truth.x, 'x', 1e-9); near(fit.y, truth.y, 'y', 1e-9);
  // Med brus: lösningen är minimum (varje liten ändring ökar kvadratsumman).
  const noisy = pairs.map((pair, i) => ({ ...pair, target: { x: pair.target.x + (i % 2 ? 3 : -2), y: pair.target.y + (i % 3) - 1 } }));
  const best = fitScaleOffset(noisy), cost = f => noisy.reduce((sum, p) => sum + (f.x + f.s * p.plane.cx - p.target.x) ** 2 + (f.y + f.s * p.plane.cy - p.target.y) ** 2, 0);
  for (const delta of [{ s: 1e-4 }, { s: -1e-4 }, { x: .05 }, { x: -.05 }, { y: .05 }, { y: -.05 }]) {
    assert.ok(cost({ ...best, ...Object.fromEntries(Object.entries(delta).map(([k, d]) => [k, best[k] + d])) }) > cost(best), JSON.stringify(delta));
  }
  assert.throws(() => fitScaleOffset(pairs.slice(0, 1)), /minst två/);
  assert.throws(() => fitScaleOffset([pairs[0], { ...pairs[0] }]), /samma punkt/);
});

test('Admins fält dealer {scale, x, y} ↔ placering, samma tal som produktens stageGeometry', () => {
  const dealer = read('dealers/palma-man');
  for (const layout of ['desktop', 'mobile']) {
    for (const composition of [{ scale: 1, x: 0, y: 0 }, { scale: 1.37, x: .021, y: -.118 }, { scale: .52, x: -.3, y: .4 }]) {
      const placement = placementFromComposition(dealer, composition, layout);
      const stage = stageGeometry({ layout, stage: { [layout]: composition } });
      near(placement.s, stage.s, `${layout} s`); near(placement.x, stage.x, `${layout} x`); near(placement.y, stage.y, `${layout} y`);
      const back = compositionFromPlacement(dealer, placement, layout);
      near(back.scale, composition.scale, 'scale'); near(back.x, composition.x, 'x'); near(back.y, composition.y, 'y');
    }
  }
});

test('palma-man på olivbordet: avvikelsen per plats i px, och passningen minskar den', () => {
  const dealer = read('dealers/palma-man'), table = read('tables/olive-blackjack-v1');
  for (const layout of ['desktop', 'mobile']) {
    const geometry = getTableGeometry(table, layout);
    const before = placementDeviations(dealerPlacement(dealer, table, geometry, layout), calibrationPairs(dealer, geometry));
    assert.equal(before.rows.length, layout === 'desktop' ? 8 : 4, 'platser + dealerns kort');
    assert.deepEqual(before.rows.map(row => row.name), layout === 'desktop' ? ['1', '2', '3', '4', '5', '6', '7', 'dealer'] : ['3', '4', '5', 'dealer']);
    for (const row of before.rows) near(row.distance, Math.hypot(row.dx, row.dy), 'avstånd');
    const result = fitDealerToTable(dealer, geometry, layout);
    assert.equal(result.placement.rule, 'fit');
    assert.ok(result.deviation.rms < before.rms, `${layout}: ${result.deviation.rms} < ${before.rms}`);
    // Det sparade (avrundade) värdet ritar samma placering som scenen använder.
    const used = dealerPlacement(dealer, table, geometry, layout, result.composition);
    near(used.s, result.placement.s, 's'); near(used.x, result.placement.x, 'x'); near(used.y, result.placement.y, 'y');
    near(used.contactY, geometry.contactY, 'bordsremsan följer bordets kontaktrad');
    // Avrundningen till 6 decimaler flyttar inget mer än en tiondels pixel.
    const exact = fitScaleOffset(result.pairs);
    for (const pair of result.pairs) {
      const a = planeToScene(used, pair.plane.cx, pair.plane.cy), b = { x: exact.x + exact.s * pair.plane.cx, y: exact.y + exact.s * pair.plane.cy };
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < .1, `${layout} ${pair.name}`);
    }
    // Admins validator godtar värdet i kompositionsinställningarna.
    const settings = defaultCompositionSettings();
    settings[layout].dealer = result.composition;
    assert.doesNotThrow(() => validateCompositionSettings(settings));
  }
});

test('Standardbankens bordsmall: dealern landar redan på platserna; passningen tar bara bort 3 px överlapp', () => {
  // Standardbankens egen film: profilens plan, kort och landningar, och kroppsmåttet bordsmallen mättes mot.
  const bank = registeredFilmedProfileById(INHERITED_FILM_BANK_ID);
  const dealer = { plane: bank.plane, card: bank.card, positions: bank.positions, body: { crownY: 152, handY: 835, waistY: 735, cropHeight: 910 } }, table = read('tables/paow-gron-filt-v1');
  const geometry = getTableGeometry(table, 'desktop');
  const before = placementDeviations(dealerPlacement(dealer, table, geometry, 'desktop'), calibrationPairs(dealer, geometry));
  assert.ok(before.max < 2, `mallen ${before.max}`);
  const after = fitDealerToTable(dealer, geometry, 'desktop').deviation;
  assert.ok(after.max <= before.max + 1e-6 && after.rms < .2, `efter ${after.rms}`);
});

test('scenens dealerFit gäller bara sitt bord och sin dealer, och bara inom Admins gränser', () => {
  const fit = { table: 'olive-blackjack-v1', dealer: 'palma-man', desktop: { scale: 1.1, x: .01, y: -.02 } };
  assert.deepEqual(activeDealerFit(fit, 'desktop', 'olive-blackjack-v1', 'palma-man'), { scale: 1.1, x: .01, y: -.02 });
  assert.equal(activeDealerFit(fit, 'mobile', 'olive-blackjack-v1', 'palma-man'), null);
  assert.equal(activeDealerFit(fit, 'desktop', 'navy-blackjack-v1', 'palma-man'), null);
  assert.equal(activeDealerFit(fit, 'desktop', 'olive-blackjack-v1', 'kevin-v3'), null);
  assert.equal(activeDealerFit({ ...fit, desktop: { scale: 5, x: 0, y: 0 } }, 'desktop', 'olive-blackjack-v1', 'palma-man'), null);
  assert.equal(activeDealerFit({ ...fit, desktop: { scale: 1, x: 3, y: 0 } }, 'desktop', 'olive-blackjack-v1', 'palma-man'), null);
  assert.equal(activeDealerFit(null, 'desktop', 'olive-blackjack-v1', 'palma-man'), null);
  const dealer = { ...read('dealers/palma-man'), positions: { 4: { cx: 540, cy: 1115 } } };
  assert.throws(() => fitDealerToTable(dealer, getTableGeometry(read('tables/olive-blackjack-v1'), 'desktop'), 'desktop'), /minst två/);
});
