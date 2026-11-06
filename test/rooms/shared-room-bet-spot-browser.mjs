// Real Chrome on the built shared-table page: every betting spot takes its own click on a table whose boxes sit low
// on the felt. In the production play test of 2026-11-05 (Kevin V3 at 1440x900) the bottom controls lay over the seat
// row: box 4's betting spot at [693,773,54,44] was under Alla egna, so the chip could not be placed there.
// ?plane=low (test/rooms/fixtures/shared-room-layout-page.mjs) puts the boxes where Kevin V3's landings put them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openLayoutFixture, tableSnapshot, measureLayout } from './fixtures/shared-room-layout-page.mjs';

const browserModule = process.env.CROUPIER_BROWSER_FIXTURE_MODULE, channel = process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL;
const skip = !browserModule && 'Browser bet spots NOT RUN: set CROUPIER_BROWSER_FIXTURE_MODULE to installed Playwright.';

// The topmost element at the centre of every shown betting spot and place marker must be that marker (or inside it),
// never the bottom controls. Returns readable findings, empty when every spot takes its own click.
function coveredSpots() {
  const findings = [];
  for (const node of document.querySelectorAll('#seats .seat-shared-join, #seats .seat-shared-place')) {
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

test('Chrome low seat row: the bottom controls cover no betting spot or place marker at 1440x900, 1366x768, 1920x1080 and 390x844', { skip, timeout: 180000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1366, height: 768 }, { width: 1920, height: 1080 }, { width: 390, height: 844 }]) {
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
  await replyVersion(2);
  await page.getByRole('button', { name: 'Satsningsruta 4, huvudinsats, 0 USD', exact: true }).click({ timeout: 3000 });
  await page.waitForFunction(() => window.fixture.sent.length === 1);
  assert.equal((await page.evaluate(() => window.fixture.sent.at(-1))).op, 'bet');
  await context.close();
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});
