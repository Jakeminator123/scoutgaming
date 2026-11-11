// Real Chrome on the built shared-table page: every betting spot takes its own click on a table whose boxes sit low
// on the felt. In the production play test of 2026-11-05 (Kevin V3 at 1440x900) the bottom controls lay over the seat
// row: box 4's betting spot at [693,773,54,44] was under Alla egna, so the chip could not be placed there.
// ?plane=low (test/rooms/fixtures/shared-room-layout-page.mjs) puts the boxes where Kevin V3's landings put them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openLayoutFixture, tableSnapshot, measureLayout } from './fixtures/shared-room-layout-page.mjs';

const browserModule = process.env.CROUPIER_BROWSER_FIXTURE_MODULE, channel = process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL;
const skip = !browserModule && 'Browser bet spots NOT RUN: set CROUPIER_BROWSER_FIXTURE_MODULE to installed Playwright.';

// The topmost element at the centre of every shown betting spot must be that spot (or inside it),
// never the bottom controls. Returns readable findings, empty when every spot takes its own click.
function coveredSpots() {
  const findings = [];
  for (const node of document.querySelectorAll('#seats .seat-shared-join')) {
    if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const box = node.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
    if (box.width <= 0 || box.height <= 0) continue;
    const hit = document.elementFromPoint(x, y), label = node.getAttribute('aria-label');
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) findings.push(`${label}: utanför skärmen`);
    else if (hit !== node && !node.contains(hit))
      findings.push(`${label} [${[box.left, box.top, box.width, box.height].map(Math.round)}]: täckt av ${hit?.closest('[id]')?.id ?? hit?.tagName ?? 'inget'}${hit?.closest('#hud-bottom') ? ' i #hud-bottom' : ''}`);
  }
  return findings;
}

test('Chrome low seat row: the bottom controls cover no betting spot at 1440x900, 1366x768, 1920x1080 and 390x844', { skip, timeout: 180000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1366, height: 768 }, { width: 1920, height: 1080 }, { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 667, height: 375 }]) {
    for (const [label, snapshot] of [
      ['own box 4 chosen, no bet (the play test)', tableSnapshot({ own: [3] })],
      ['own box 4 with a bet', tableSnapshot({ own: [3], bets: { 3: { main: 25 } }, others: { 1: 'bob' } })],
      ['two own boxes', tableSnapshot({ own: [2, 3], bets: { 2: { main: 10 }, 3: { main: 25, pp: 5 } } })],
      ['no own box', tableSnapshot({ others: { 5: 'carol' } })],
    ]) {
      const { page, context, show } = await fixture.open(viewport, { plane: 'low' });
      await show(snapshot);
      const where = `${viewport.width}x${viewport.height}, ${label}`;
      const spots = await page.evaluate(() => document.querySelectorAll('#seats .seat-shared-join:not([hidden])').length);
      assert.ok(spots >= 3, `${where}: the betting spots are shown`);
      assert.deepEqual(await page.evaluate(coveredSpots), [], where);
      assert.deepEqual(await page.evaluate(measureLayout), [], `${where}: no control covers another`);
      await context.close();
    }
  }
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

test('Chrome low seat row: a real click on box 4\'s betting spot places the chip, and Alla egna still bets every own box', { skip, timeout: 90000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1366, height: 768 }]) {
    const { page, context, show, replyVersion } = await fixture.open(viewport, { plane: 'low' });
    await show(tableSnapshot({ own: [3] }));
    const where = `${viewport.width}x${viewport.height}`;
    await page.getByRole('button', { name: '25 USD', exact: true }).click();
    await replyVersion(2);
    // Playwright's click waits until the spot itself receives the pointer: the play test's failure was this click,
    // intercepted by <button id="all-sides"> in footer#hud-bottom.
    await page.getByRole('button', { name: 'Satsningsruta 4, huvudinsats, 0 USD', exact: true }).click({ timeout: 3000 });
    await page.waitForFunction(() => window.fixture.sent.length === 1);
    assert.deepEqual(await page.evaluate(() => window.fixture.sent.at(-1)), { op: 'bet', windowId: 'window-a', seat: 3, field: 'main', chip: 25 }, where);
    await show(tableSnapshot({ version: 2, own: [2, 3], bets: { 3: { main: 25 } } }));
    await replyVersion(3);
    await page.getByRole('button', { name: 'Alla egna insatsrutor', exact: true }).click({ timeout: 3000 });
    await page.waitForFunction(() => window.fixture.sent.length === 2);
    assert.deepEqual(await page.evaluate(() => window.fixture.sent.at(-1)), { op: 'allSeats', windowId: 'window-a', chip: 25 }, where);
    await context.close();
  }
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// Panorering is one camera: a press on the bare felt starts a drag, and the seats and cards above the film go with the
// painted table and keep their clicks.
test('Chrome panning: the seats and cards follow the table, and a betting spot still takes its click', { skip, timeout: 60000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  const { page, context, show, replyVersion } = await fixture.open({ width: 1440, height: 900 }, { plane: 'table' });
  await show(tableSnapshot({ own: [3] }));
  const left = () => page.evaluate(() => ['#seats .seat[data-seat="3"] button.spot', '#local-card-overlay'].map(selector => document.querySelector(selector).getBoundingClientRect().left));
  const felt = await page.evaluate(async () => { const { PAN_CONTROLS } = await import('/packages/presentation/runtime/background-pan.mjs');
    const hit = document.elementFromPoint(innerWidth * .3, innerHeight * .62); return { id: hit?.id, control: Boolean(hit?.closest(PAN_CONTROLS)) }; });
  assert.equal(felt.control, false, `a press on the felt (#${felt.id}) drags the scene`);
  const before = await left();
  await page.evaluate(() => { const scene = document.getElementById('scene'); scene.dataset.backgroundPan = 'on'; scene.style.setProperty('--scene-pan-x', '-40px'); });
  for (const [i, value] of (await left()).entries()) assert.ok(Math.abs(value - before[i] + 40) < .5, `layer ${i} follows the table`);
  // Review of #1255 (finding 1): the single player's seats (no data-shared-room) still move as the #seats layer, with
  // the same variable; the shared table moves each marker itself and leaves #seats where it is.
  const layers = () => page.evaluate(() => ['#seats', '#seats .seat[data-seat="3"]'].map(selector => getComputedStyle(document.querySelector(selector)).transform));
  const shared = await layers();
  assert.equal(shared[0], 'none', 'the shared table does not move the #seats layer');
  assert.match(shared[1], /matrix/, 'the shared marker carries the pan itself');
  await page.evaluate(() => document.documentElement.removeAttribute('data-shared-room'));
  const solo = await layers();
  assert.match(solo[0], /matrix\(1, 0, 0, 1, -40, 0\)|matrix3d\(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -40, 0, 0, 1\)/, `the single player's #seats layer follows the pan (${solo[0]})`);
  await page.evaluate(() => { document.documentElement.dataset.sharedRoom = '1'; });
  assert.deepEqual(await layers(), shared);
  await replyVersion(2);
  await page.getByRole('button', { name: 'Satsningsruta 4, huvudinsats, 0 USD', exact: true }).click({ timeout: 3000 });
  await page.waitForFunction(() => window.fixture.sent.length === 1);
  assert.equal((await page.evaluate(() => window.fixture.sent.at(-1))).op, 'bet');
  await context.close();
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// Review of #1255 (finding 2): a short landscape iPhone shows the 16:9 table small, so the seven desktop boxes stand
// 12–25 px apart. Each betting spot must still be a finger (44 × 44 px) that takes a press at its centre and at its
// edges, no two may overlap, the row stays inside the 16:9 picture and at least 16 px above the console, which lies
// over the scene's lower edge as on a computer (Jakob 11 Nov 2026); a round is played with real taps: box, chip, box,
// deal, stand, settled.
test('Chrome lying phone: 44 px betting spots on the small 16:9 table, inside the picture, above the console, through a round', { skip, timeout: 180000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  const pastPlan = () => { const now = Date.now(); return { turnAt: now - 3000, endAt: now - 1000 }; };
  const hands = [{ box: 3, cards: [{ r: 'K', s: 'S', shoeDraw: 2 }, { r: '7', s: 'H', shoeDraw: 3 }] }];
  const dealt = version => tableSnapshot({ version, own: [3], phase: 'round', bets: { 3: { main: 25 } }, plan: pastPlan(),
    round: { id: 'round-a', phase: 'decisions', active: 0, holeDraw: 20, hands, dealer: [{ r: '9', s: 'D', shoeDraw: 1 }], legalActions: ['hit', 'stand', 'double'] } });
  const settled = version => tableSnapshot({ version, own: [3], phase: 'settled', bets: { 3: { main: 25 } }, plan: pastPlan(),
    lastSettlement: { roundId: 'round-a', returned: 50, currency: 'USD', hands: [{ box: 3 }] },
    round: { id: 'round-a', phase: 'settled', active: 0, holeDraw: 20, hands, dealer: [{ r: '9', s: 'D', shoeDraw: 1 }, { r: '8', s: 'C', shoeDraw: 20 }], legalActions: [] } });
  for (const plane of ['composed', 'v2']) for (const viewport of [{ width: 667, height: 375 }, { width: 812, height: 375 }, { width: 844, height: 390 }]) {
    const { page, context, show, replyVersion } = await fixture.open(viewport, { plane });
    const where = `${plane} ${viewport.width}x${viewport.height}`;
    await show(tableSnapshot({ version: 1 }));
    const geometry = await page.evaluate(async () => {
      const { TOUCH_ROW_PITCH_PX, MIN_TOUCH_PX } = await import('/packages/presentation/runtime/game-overlay-layout.mjs');
      const scene = document.getElementById('scene').getBoundingClientRect(), hud = document.getElementById('hud-bottom').getBoundingClientRect();
      const fit = Math.min(scene.width / 1920, scene.height / 1080), picture = { left: scene.left + (scene.width - 1920 * fit) / 2, right: scene.left + (scene.width + 1920 * fit) / 2 };
      const spots = [...document.querySelectorAll('#seats .seat-shared-join')].filter(node => node.checkVisibility()).map(node => {
        const r = node.getBoundingClientRect(), own = (x, y) => { const hit = document.elementFromPoint(x, y); return hit === node || node.contains(hit); };
        return { label: node.getAttribute('aria-label'), width: r.width, height: r.height, left: r.left, right: r.right, bottom: r.bottom, centre: r.left + r.width / 2,
          hits: [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 2, r.top + r.height / 2], [r.right - 2, r.top + r.height / 2], [r.left + r.width / 2, r.top + 2], [r.left + r.width / 2, r.bottom - 2]].map(([x, y]) => own(x, y)) };
      }).sort((a, b) => a.left - b.left);
      return { TOUCH_ROW_PITCH_PX, MIN_TOUCH_PX, scene: { top: scene.top, bottom: scene.bottom, width: scene.width, height: scene.height }, hud: { top: hud.top }, picture, spots };
    });
    assert.equal(geometry.spots.length, 7, where);
    for (const spot of geometry.spots) {
      assert.ok(spot.width >= geometry.MIN_TOUCH_PX - .5 && spot.height >= geometry.MIN_TOUCH_PX - .5, `${where} ${spot.label}: ${spot.width}x${spot.height} px, a finger in both directions`);
      assert.deepEqual(spot.hits, [true, true, true, true, true], `${where} ${spot.label}: takes the press at its centre and at its four edges (the round button has no corners)`);
      assert.ok(spot.left >= geometry.picture.left - .5 && spot.right <= geometry.picture.right + .5, `${where} ${spot.label}: inside the 16:9 picture [${Math.round(geometry.picture.left)}, ${Math.round(geometry.picture.right)}], not over the letterbox`);
    }
    geometry.spots.slice(1).forEach((spot, i) => {
      assert.ok(spot.centre - geometry.spots[i].centre >= geometry.TOUCH_ROW_PITCH_PX - .5, `${where}: ${geometry.spots[i].label} and ${spot.label} a finger apart`);
      assert.ok(spot.left >= geometry.spots[i].right - .5, `${where}: ${geometry.spots[i].label} and ${spot.label} do not overlap`);
    });
    for (const spot of geometry.spots) assert.ok(spot.bottom <= geometry.hud.top - 16 + .5, `${where} ${spot.label}: ends ${Math.round(geometry.hud.top - spot.bottom)} px above the console`);
    assert.ok(geometry.scene.bottom >= geometry.hud.top - .5, `${where}: the scene (bottom ${Math.round(geometry.scene.bottom)}) never ends above the console's top (${Math.round(geometry.hud.top)})`);
    assert.ok(geometry.scene.height >= 200, `${where}: the scene keeps ${Math.round(geometry.scene.height)} px for the table`);
    assert.deepEqual(await page.evaluate(measureLayout), [], `${where}: no control covers another, every table control a finger`);
    // The round, with taps where a finger lands: the box, a chip, the box again, Redo, Stanna.
    await replyVersion(2);
    await page.getByRole('button', { name: 'Ta plats vid satsningsruta 4', exact: true }).tap({ timeout: 3000 });
    await page.waitForFunction(() => window.fixture.sent.at(-1)?.op === 'join');
    await show(tableSnapshot({ version: 2, own: [3] }));
    await page.getByRole('button', { name: '25 USD', exact: true }).tap({ timeout: 3000 });
    await replyVersion(3);
    await page.getByRole('button', { name: 'Satsningsruta 4, huvudinsats, 0 USD', exact: true }).tap({ timeout: 3000 });
    await page.waitForFunction(() => window.fixture.sent.at(-1)?.op === 'bet');
    assert.deepEqual(await page.evaluate(() => window.fixture.sent.at(-1)), { op: 'bet', windowId: 'window-a', seat: 3, field: 'main', chip: 25 }, where);
    await show(tableSnapshot({ version: 3, own: [3], bets: { 3: { main: 25 } } }));
    assert.deepEqual(await page.evaluate(coveredSpots), [], `${where}: the staked box still takes its press`);
    await replyVersion(4);
    await page.getByRole('button', { name: /^Redo/ }).tap({ timeout: 3000 });
    await page.waitForFunction(() => window.fixture.sent.at(-1)?.op === 'ready');
    await show(dealt(4));
    await replyVersion(5);
    await page.getByRole('button', { name: 'Stanna', exact: true }).tap({ timeout: 3000 });
    await page.waitForFunction(() => window.fixture.sent.at(-1)?.op === 'act');
    assert.equal((await page.evaluate(() => window.fixture.sent.at(-1))).action, 'stand', where);
    await show(settled(5));
    assert.match(await page.locator('#banner').textContent(), /avslutad/i, `${where}: the round is settled`);
    await context.close();
  }
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});
