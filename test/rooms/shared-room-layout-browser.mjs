// Real Chrome on the built shared-table page (test/rooms/fixtures/shared-room-layout-page.mjs): K04 F12-F15 at the
// sizes where they were found. Every visible control must be the topmost element at its centre, no two controls
// overlap, the status line covers none, and the page never scrolls sideways; with one, two and seven own seats,
// without and with a composition plane, and through a played round with real clicks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openLayoutFixture, tableSnapshot, measureLayout } from './fixtures/shared-room-layout-page.mjs';
import { backgroundRect, sceneBand, sceneHeadroom, sceneShift, sceneTravel } from '../../packages/presentation/compositor/geometry.js';
import { backdropGeometry } from '../../packages/presentation/runtime/background-backdrop.mjs';
import { SCENE_STANDARD } from '../../packages/presentation/contracts/scene-standard.mjs';
import { defaultCompositionSettings, sceneForComposition } from '../../packages/presentation/contracts/composition-settings.mjs';

const browserModule = process.env.CROUPIER_BROWSER_FIXTURE_MODULE, channel = process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL;
const skip = !browserModule && 'Browser layout NOT RUN: set CROUPIER_BROWSER_FIXTURE_MODULE to installed Playwright.';
// Undantag (Jakob 11 november 2026): panoreringsprovet för Bakgrundens djup körs inte i CI. CI:s Chrome ritar utan grafikkort,
// cirka 1,5 bildrutor i sekunden, och provet föll där tre gånger på sin egen väntan (senast page.focus på filmens canvas, 7 s)
// medan det går igenom lokalt med grafikkort, med SwiftShader och utan WebGL. Kör det lokalt före en ändring i panoreringen.
// Följd: återskapa i en miljö som CI:s och ta bort undantaget.
const panSkipInCi = process.env.CI ? 'Panoreringsprovet körs inte i CI (ingen GPU); se kommentaren vid panSkipInCi.' : false;
// 1280x720 (G8): a wide window of modest height keeps the bottom controls below the seat row. 1280x960 and 2602x1734:
// windows taller than 16:9, where the console stays below the scene (Jakob 8 Nov 2026).
const viewports = [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }, { width: 390, height: 844 }, { width: 320, height: 568 }, { width: 1280, height: 720 },
  { width: 1280, height: 960 }, { width: 2602, height: 1734 }];
const cards = own => own.map((box, i) => ({ box, cards: [{ r: 'K', s: 'S', shoeDraw: 2 + i * 2 }, { r: '7', s: 'H', shoeDraw: 3 + i * 2 }] }));
const past = () => { const now = Date.now(); return { turnAt: now - 3000, endAt: now - 1000 }; };
const decision = (own, version = 2) => tableSnapshot({ version, own, phase: 'round', bets: Object.fromEntries(own.map(i => [i, { main: 25 }])), plan: past(),
  round: { id: 'round-a', phase: 'decisions', active: 0, holeDraw: 20, hands: cards(own), dealer: [{ r: '9', s: 'D', shoeDraw: 1 }], legalActions: ['hit', 'stand', 'double'] } });
const insurance = (own, version) => { const s = tableSnapshot({ version, own, phase: 'round', bets: Object.fromEntries(own.map(i => [i, { main: 25 }])), plan: past(),
  round: { id: 'round-a', phase: 'insurance', active: 0, holeDraw: 20, hands: cards(own), dealer: [{ r: 'A', s: 'D', shoeDraw: 1 }], legalActions: [] } });
  s.me.insuranceDue = true; return s; };
const settled = (own, version) => tableSnapshot({ version, own, phase: 'settled', bets: Object.fromEntries(own.map(i => [i, { main: 25 }])), plan: past(),
  lastSettlement: { roundId: 'round-a', returned: 50, currency: 'USD', hands: own.map(box => ({ box })) },
  round: { id: 'round-a', phase: 'settled', active: 0, holeDraw: 20, hands: cards(own), dealer: [{ r: '9', s: 'D', shoeDraw: 1 }, { r: '8', s: 'C', shoeDraw: 20 }], legalActions: [] } });

test('Chrome card projection: player and dealer stay at their screen anchors throughout table-local and legacy plane changes', { skip, timeout: 30000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  const { page } = await fixture.open({ width: 1498, height: 1092 });
  const result = await page.evaluate(async () => {
    const { createLocalCardOverlay } = await import('/local-card-overlay.mjs');
    const { calibration } = await import('/packages/presentation/contracts/calibration.mjs');
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;inset:0;width:1498px;height:1092px;pointer-events:none';
    document.body.append(host);
    const overlay = createLocalCardOverlay(host);
    host.firstElementChild.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
    const legacy = { x: 478.833, y: 65.704, scale: .5003086, adjusted: false };
    const table = { ...legacy, scale: .6194297, adjusted: true,
      positions: Object.fromEntries(Object.entries(calibration.positions).map(([seat, p]) =>
        [seat, { cx: p.cx * legacy.scale / .6194297, cy: p.cy * legacy.scale / .6194297 }])) };
    const measure = () => [...host.querySelectorAll('.playing-card')].map(card => {
      const rect = card.querySelector('.card-face > rect').getBoundingClientRect();
      return { draw: card.dataset.draw, x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    });
    try {
      overlay.setProjection(table, 1498, 1092);
      overlay.restore({ phase: 'decisions', active: 0, holeDraw: null,
        dealer: [{ r: '9', s: '♦', shoeDraw: 1 }],
        hands: [{ box: 3, cards: [{ r: 'K', s: '♠', shoeDraw: 2 }] }] });
      const initial = measure(), samples = [];
      // Both directions, every painted frame and past the former 220 ms
      // animation: no delayed transform may restore the old local position.
      for (const projection of [legacy, table]) {
        overlay.setProjection(projection, 1498, 1092);
        samples.push(measure());
        const start = performance.now();
        do {
          await new Promise(requestAnimationFrame);
          samples.push(measure());
        } while (performance.now() - start < 300);
      }
      return { initial, samples };
    } finally { overlay.close(); host.remove(); }
  });
  assert.equal(result.initial.length, 2);
  assert.ok(result.samples.length > 4, 'sample both plane changes across animation frames');
  for (const sample of result.samples) for (const expected of result.initial) {
    const actual = sample.find(card => card.draw === expected.draw);
    assert.ok(actual, `draw ${expected.draw} remains visible`);
    assert.ok(Math.abs(actual.x - expected.x) < .01 && Math.abs(actual.y - expected.y) < .01,
      `draw ${expected.draw} moved from (${expected.x}, ${expected.y}) to (${actual.x}, ${actual.y})`);
  }
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

test('Chrome shared-table layout: no control covers another at 1440, 1920, 1280x720, 390 and 320 px with one, two and seven own seats', { skip, timeout: 300000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  for (const viewport of viewports) {
    const phone = viewport.width < 860;
    for (const [label, snapshot, plane] of [
      ['one own seat with a bet', tableSnapshot({ own: [3], bets: { 3: { main: 25 } }, others: { 1: 'bob' } })],
      ['legacy wallet without currency', tableSnapshot({ own: [3], currency: null, bets: { 3: { main: 25 } } })],
      ['two own neighbouring seats', tableSnapshot({ own: [2, 3], bets: { 2: { main: 10 }, 3: { main: 25, pp: 5 } } })],
      ['seven own seats', tableSnapshot({ own: [0, 1, 2, 3, 4, 5, 6], bets: { 3: { main: 25 } } })],
      ['no own seat', tableSnapshot({ others: { 1: 'bob', 5: 'carol' } })],
      ['a decision', decision([3])],
      ['seven own seats in a round', decision([0, 1, 2, 3, 4, 5, 6])],
      ['insurance', insurance([3], 2)],
      ['a settled round', settled([3], 2)],
      ['two own seats on a composition plane', tableSnapshot({ own: [2, 3], bets: { 3: { main: 25 } } }), 'film'],
      ['a decision on a composition plane', decision([3]), 'film'],
    ]) {
      const { page, context, show } = await fixture.open(viewport, { plane });
      await show(snapshot);
      assert.deepEqual(await page.evaluate(measureLayout), [], `${viewport.width}x${viewport.height}, ${label}`);
      if(phone)await page.getByLabel('Fler bordskontroller',{exact:true}).click();
      const state = await page.evaluate(() => ({
        leave: [...document.querySelectorAll('#shared-room-controls button')].find(node => node.textContent === 'Sluta spela')?.checkVisibility() ?? false,
        windows: Boolean(document.getElementById('shared-room-window')),
        seats: [...document.querySelectorAll('.seat:not([hidden])')].length,
        decisionBars: [...document.querySelectorAll('[data-act="hit"]')].filter(node => node.checkVisibility()).length,
        nativeBar: document.getElementById('actions').checkVisibility(),
        pause: document.getElementById('pitboss').checkVisibility(),
        heading: document.getElementById('table-profile').textContent,
        chat: document.querySelector('#shared-room-controls .room-chat-toggle')?.checkVisibility() ?? false,
      }));
      // The folded chat is one of the seat controls, so measureLayout above proves it covers nothing (PR 4a fix).
      assert.equal(state.chat, true, `${viewport.width}, ${label}: Chatt sits with the seat controls`);
      // Bordsstandarden: every format shows all seven boxes and has no table view chooser; "Sluta spela" only for a seated player.
      assert.equal(state.windows, false, `${viewport.width}: no seat window chooser`);
      assert.equal(state.seats, 7, `${viewport.width}, ${label}: all seven boxes`);
      assert.equal(state.leave, snapshot.me.seats.length > 0, `${viewport.width}, ${label}: Sluta spela`);
      assert.equal(state.pause, true, `${viewport.width}, ${label}: Ta paus is reachable in every phase`);
      if(phone)await page.getByLabel('Fler bordskontroller',{exact:true}).click();
      assert.equal(state.heading, 'Privé Blackjack');
      // K04 F15: one decision panel, never the native mini bar beside it.
      assert.equal(state.nativeBar, false);
      assert.equal(state.decisionBars, label.includes('decision') || label.includes('in a round') ? 1 : 0, `${viewport.width}, ${label}: decision panels`);
      if (state.decisionBars) {
        const covered = await page.evaluate(() => {
          const panel = document.getElementById('actions-top').getBoundingClientRect();
          return [...document.querySelectorAll('#local-card-overlay .card-face > rect')].map(node => node.getBoundingClientRect())
            .filter(card => card.width > 0 && Math.min(card.right, panel.right) > Math.max(card.left, panel.left) && Math.min(card.bottom, panel.bottom) > Math.max(card.top, panel.top)).length;
        });
        assert.equal(covered, 0, `${viewport.width}, ${label}: the decision panel covers no card`);
      }
      await context.close();
    }
  }
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

test('Chrome mobile controls: one closed toolbar row, keyboard menu, view choice, pause focus and resize', { skip, timeout: 90000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });t.after(() => fixture.close());
  for(const viewport of [viewports[2],viewports[3]]){
    const {page,context,show}=await fixture.open(viewport,{plane:'table'});
    await show(tableSnapshot({own:[3],bets:{3:{main:25}}}));
    const toggle=page.getByLabel('Fler bordskontroller',{exact:true}),menu=page.locator('#shared-room-menu');
    const open=()=>menu.evaluate(node=>node.open);
    assert.equal(await open(),false);
    assert.equal(await page.locator('#pitboss').isVisible(),false);
    const row=await page.locator('#shared-room-controls').boundingBox();
    assert.ok(row.height<=46,`${viewport.width}: secondary controls cannot occupy rows over the dealer`);
    await toggle.focus();await page.keyboard.press('Enter');assert.equal(await open(),true);
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement?.classList.contains('casino-return')),true,'Tab enters the native disclosure');
    const panel=await page.locator('.shared-room-menu-panel').boundingBox();
    assert.ok(panel.x>=0&&panel.x+panel.width<=viewport.width&&panel.y+panel.height<=viewport.height,`${viewport.width}: opened menu fits the viewport`);
    await page.keyboard.press('Escape');
    assert.equal(await open(),false);
    assert.equal(await page.evaluate(()=>document.activeElement?.id),'shared-room-menu-toggle');
    assert.deepEqual(await page.locator('.seat:not([hidden])').evaluateAll(nodes=>nodes.map(node=>Number(node.dataset.seat))),[0,1,2,3,4,5,6]);
    await toggle.click();await page.getByRole('button',{name:'Ta paus i 24 timmar',exact:true}).click();
    await page.getByRole('dialog',{name:'Pausa spelet i 24 timmar?'}).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(()=>document.activeElement?.id),'pitboss','the modal returns focus to its still open menu');
    await page.keyboard.press('Escape');assert.equal(await open(),false);
    assert.equal(await page.evaluate(()=>document.activeElement?.id),'shared-room-menu-toggle');
    await toggle.click();await page.getByRole('button',{name:'25 USD',exact:true}).click();
    assert.equal(await open(),false,'a pointer press outside dismisses the menu');
    await page.setViewportSize({width:1440,height:900});
    await page.waitForFunction(()=>document.getElementById('shared-room-menu').hidden);
    assert.equal(await menu.isVisible(),false);assert.equal(await page.locator('#pitboss').isVisible(),true);
    await page.setViewportSize(viewport);await page.waitForFunction(()=>!document.getElementById('shared-room-menu').hidden);assert.equal(await open(),false);
    assert.equal(await page.locator('#pitboss').isVisible(),false);
    assert.deepEqual(await page.evaluate(measureLayout),[],`${viewport.width}: controls after resize`);
    await context.close();
  }
  assert.deepEqual(fixture.unexpected,[]);assert.deepEqual(fixture.pageErrors,[]);
});

test('Chrome saved board: phone rotation keeps real composition anchors and compact controls for all seven boxes', { skip, timeout: 180000 }, async t => {
  const fixture=await openLayoutFixture(browserModule,{channel});t.after(()=>fixture.close());
  for(const portrait of [{width:390,height:844},{width:412,height:915},{width:414,height:736},{width:375,height:812}]){
    const {page,context,show}=await fixture.open(portrait,{plane:'composed'});
    let version=2;
    for(const viewport of [portrait,{width:portrait.height,height:portrait.width},portrait]){
      await page.setViewportSize(viewport);
      const compact=viewport.width<viewport.height&&viewport.width<=860,where=`${viewport.width}x${viewport.height}`;
      for(const focus of compact?[0,3,6]:[3]){
        const snapshot=decision([0,1,2,3,4,5,6],++version);snapshot.round.active=focus;await show(snapshot);
        const result=await page.evaluate(async focus=>{
          window.fixture.app.controller.focusSeat(focus);
          await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
          const {layoutGameOverlay,isStandingPhone,isLyingPhone}=await import('/packages/presentation/runtime/game-overlay-layout.mjs');
          const {frozenFilmedProfile}=await import('/dealer-filmed-profiles.mjs');
          const scene=document.getElementById('scene').getBoundingClientRect(),plane=window.fixture.referencePlane();
          const boxes=[...document.querySelectorAll('.seat:not([hidden])')].map(node=>Number(node.dataset.seat));
          const compact=isStandingPhone(scene.width,scene.height),touchRow=isLyingPhone(scene.width,scene.height);
          const expected=layoutGameOverlay(plane,boxes,{left:12,right:scene.width-12,top:80,bottom:scene.height-12},
            {compact,touchRow,filmedProfile:frozenFilmedProfile('paow'),seatHalf:22});
          const centre=node=>{const r=node.getBoundingClientRect();return r.left+r.width/2;};
          return {layout:plane.tableLayout,boxes,anchors:boxes.map((box,index)=>({box,
            card:centre(document.querySelector('#local-card-overlay .card-totals [data-seat="'+(box+1)+'"]')),
            expectedCard:scene.left+expected.x+expected.positions[String(box+1)].cx*expected.scale,
            bet:centre(document.querySelector('.seat[data-seat="'+box+'"] .seat-shared-join')),
            expectedBet:scene.left+expected.seats[index].x}))};
        },focus);
        assert.equal(result.layout,viewport.width<viewport.height?'mobile':'desktop',where);
        assert.deepEqual(result.boxes,[0,1,2,3,4,5,6]);
        for(const anchor of result.anchors){
          assert.ok(Math.abs(anchor.card-anchor.expectedCard)<1,`${where} box ${anchor.box}: card anchor`);
          assert.ok(Math.abs(anchor.bet-anchor.expectedBet)<1,`${where} box ${anchor.box}: bet anchor`);
        }
        // The lying phone keeps the desktop row, its targets a finger apart (touchRow); both rotations must keep every
        // control visible, clickable and 44 px in both directions.
        assert.deepEqual(await page.evaluate(measureLayout),[],`${where} focus ${focus}: controls after rotation`);
      }
    }
    await context.close();
  }
  assert.deepEqual(fixture.unexpected,[]);assert.deepEqual(fixture.pageErrors,[]);
});

test('Chrome seat badges: join and chips wait for the server; selection and competing ownership stay distinct', { skip, timeout: 90000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  for (const viewport of [viewports[0], viewports[2], viewports[3]]) {
    const { page, context, show, replyVersion } = await fixture.open(viewport, { plane: 'table' });
    await show(tableSnapshot());
    const seat = index => page.locator(`.seat[data-seat="${index}"] .seat-shared-join`);
    const commandCount = () => page.evaluate(() => window.fixture.sent.length);
    const membership = () => page.evaluate(() => window.fixture.app.controller.state.snapshot.me.active);
    await replyVersion(2);
    await seat(3).click();
    await page.waitForFunction(() => window.fixture.sent.length === 1);
    assert.equal(await membership(), false, 'a successful join reply alone cannot invent membership');
    assert.equal(await seat(3).getAttribute('aria-busy'), 'true');
    assert.equal(await seat(3).getAttribute('aria-pressed'), 'false');
    assert.match(await seat(3).textContent(), /Väntar/);
    assert.equal(await page.locator('#shared-room-dock').isVisible(), false);
    assert.equal(await page.locator('#total-bet').textContent(), '0 USD');
    assert.deepEqual(await page.evaluate(measureLayout), [], `${viewport.width}: waiting for join confirmation`);

    await show(tableSnapshot({ version: 2, own: [3] }));
    assert.equal(await membership(), true);
    assert.equal(await seat(3).getAttribute('aria-busy'), 'false');
    assert.match(await seat(3).textContent(), /Vald/);
    assert.equal(await page.locator('#shared-room-dock').getAttribute('aria-label'), 'Insatser för satsningsruta 4');
    await page.getByRole('button', { name: '25 USD', exact: true }).click();
    await replyVersion(3);
    await page.getByRole('button', { name: 'Satsningsruta 4, huvudinsats, 0 USD', exact: true }).click();
    await page.waitForFunction(() => window.fixture.sent.length === 2);
    assert.deepEqual(await page.evaluate(() => window.fixture.sent.at(-1)), { op: 'bet', windowId: 'window-a', seat: 3, field: 'main', chip: 25 });
    assert.equal(await seat(3).locator('.seat-shared-amount').textContent(), '', 'pending chips are never shown as a confirmed stake');
    assert.equal(await page.locator('#total-bet').textContent(), '0 USD');
    const accepted = tableSnapshot({ version: 3, own: [3], bets: { 3: { main: 25 } } });
    accepted.me.available = 975;
    await show(accepted);
    assert.equal(await seat(3).locator('.seat-shared-amount').textContent(), '25');
    assert.equal(await page.locator('#total-bet').textContent(), '25 USD');
    assert.match(await page.locator('#balance').textContent(), /975 USD/);

    await seat(4).click();
    assert.equal(await commandCount(), 2, 'choosing a free box sends no command');
    assert.match(await seat(4).textContent(), /Vald/);
    assert.match(await seat(3).textContent(), /Din/);
    assert.equal(await page.locator('#shared-room-dock').getAttribute('aria-label'), 'Insatser för satsningsruta 5');
    await show(tableSnapshot({ version: 4, own: [3], others: { 4: 'bob' }, bets: { 3: { main: 25 }, 4: { main: 50 } } }));
    assert.match(await seat(4).textContent(), /Upptagen/);
    assert.equal(await seat(4).isDisabled(), true);
    assert.match(await seat(3).textContent(), /Vald/);
    assert.equal(await commandCount(), 2);
    assert.deepEqual(await page.evaluate(measureLayout), [], `${viewport.width}: confirmed amounts and competing owner`);
    await show(tableSnapshot({ version: 5, own: [3], bets: { 3: { main: 25000 } }, settings: {
      limitPreset: 'high', limits: { min: 100, max: 25000, sideMax: 1000 }, chips: [100, 500, 1000, 5000, 10000, 25000], refill: 50000,
    } }));
    const clipped = await page.locator('#chips .chip, .seat-chip').evaluateAll(nodes => nodes.flatMap(node => {
      const range = document.createRange(); range.selectNodeContents(node);
      const text = range.getBoundingClientRect(), box = node.getBoundingClientRect(), style = getComputedStyle(node);
      return text.left < box.left + parseFloat(style.borderLeftWidth) - .5 || text.right > box.right - parseFloat(style.borderRightWidth) + .5 ? [node.textContent] : [];
    }));
    assert.deepEqual(clipped, [], `${viewport.width}: every digit of large server stakes and denominations remains visible`);
    assert.deepEqual(await page.evaluate(measureLayout), [], `${viewport.width}: high-limit chips`);
    await context.close();
  }
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// Review of #536: sit, bet, get ready, decide, insure and settle through real clicks (Playwright refuses a click that
// lands on another element), the 24-hour pause in every phase, and cards that stay put between phases on a plane.
test('Chrome shared-table play path: every phase\'s controls take a real click and the confirmed 24-hour pause works mid-round', { skip, timeout: 300000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
    for (const plane of [null, 'film']) {
      const { page, context, show } = await fixture.open(viewport, { plane });
      const last = () => page.evaluate(() => window.fixture.sent.at(-1));
      const button = name => page.getByRole('button', { name, exact: true });
      // The 24-hour pause asks first: Avbryt and Escape send nothing and give focus back, Ja, pausa sends it.
      const pauses = async phase => {
        const before = await page.evaluate(() => window.fixture.sent.length), dialog = page.getByRole('dialog', { name: 'Pausa spelet i 24 timmar?' });
        if(viewport.width<860)await page.getByLabel('Fler bordskontroller',{exact:true}).click();
        await button('Ta paus i 24 timmar').click(); await dialog.waitFor();
        assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Avbryt', `${viewport.width} ${phase}: focus starts on Avbryt`);
        assert.match(await dialog.textContent(), /Du kan inte spela vid bordet förrän pausen gått ut./);
        await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' });
        await button('Ta paus i 24 timmar').click(); await button('Avbryt').click(); await dialog.waitFor({ state: 'hidden' });
        assert.equal(await page.evaluate(() => window.fixture.sent.length), before, `${viewport.width} ${phase}: cancel sends nothing`);
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'pitboss', `${viewport.width} ${phase}: focus returns to the pause`);
        await button('Ta paus i 24 timmar').click(); await button('Ja, pausa').click();
        assert.equal((await last()).op, 'pause', `${viewport.width} ${phase}: pause`);
        if(viewport.width<860)await page.getByLabel('Fler bordskontroller',{exact:true}).click();
      };
      const where = `${viewport.width}${plane ? ' plane' : ''}`;
      await show(tableSnapshot({ version: 1, others: { 1: 'bob' } }));
      // The opened chat is an overlay with its own close; Escape closes it too, and focus returns to Chatt.
      await page.getByRole('button', { name: /^Chatt/ }).click();
      await page.getByRole('textbox', { name: 'Meddelande till dealern' }).waitFor();
      await button('Stäng chatten').click(); await page.locator('#shared-room-chat-body').waitFor({ state: 'hidden' });
      await page.getByRole('button', { name: /^Chatt/ }).click(); await page.keyboard.press('Escape');
      await page.locator('#shared-room-chat-body').waitFor({ state: 'hidden' });
      assert.equal(await page.evaluate(() => document.activeElement?.className), 'room-chat-toggle', `${where}: focus returns to Chatt`);
      await button('Ta plats vid satsningsruta 4').click(); assert.deepEqual((await last()).seats, [3], `${where}: join`);
      await show(tableSnapshot({ version: 2, own: [3] }));
      await button('Satsningsruta 4, huvudinsats, 0 USD').click(); assert.deepEqual(await last(), { op: 'bet', windowId: 'window-a', seat: 3, field: 'main', chip: 5 });
      await pauses('betting');
      await show(tableSnapshot({ version: 3, own: [3], bets: { 3: { main: 5 } } }));
      await button('Satsningsruta 4, par, 0 USD').click(); assert.equal((await last()).field, 'pp');
      await button('Redo').click(); assert.equal((await last()).op, 'ready', `${where}: ready`);
      const transform = () => page.evaluate(() => document.getElementById('local-card-plane').getAttribute('transform'));
      await show(decision([3], 4));
      const dealt = await transform();
      await page.locator('#actions-top [data-act="hit"]').click(); assert.equal((await last()).action, 'hit', `${where}: hit`);
      await pauses('decision');
      await show(insurance([3], 5));
      await button('Ja').click(); assert.deepEqual([(await last()).op, (await last()).take], ['insurance', true], `${where}: insurance`);
      await show(settled([3], 6));
      await button('Nästa runda').click(); assert.equal((await last()).op, 'next', `${where}: next round`);
      await pauses('settlement');
      // K04 review (3): the cards' plane is the same in every phase of the round.
      assert.equal(await transform(), dealt, `${where}: the cards stay put between phases`);
      assert.deepEqual(await page.evaluate(measureLayout), [], `${where}: settled`);
      await context.close();
    }
  }
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// Review of #536 (4): choosing another own seat keeps focus on its circle; a phone's dock hands focus on when it empties.
test('Chrome shared-table focus: choosing another own seat and a round that empties the dock never drop focus to the page', { skip, timeout: 120000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const { page, context, show } = await fixture.open(viewport);
    await show(tableSnapshot({ version: 1, own: [2, 3], bets: { 2: { main: 10 } } }));
    const other = page.locator('.seat[data-seat="3"] .seat-shared-join');
    assert.equal(await other.getAttribute('aria-label'), 'Välj satsningsruta 4, din ruta');
    await other.focus(); await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.seat[data-seat="3"]').classList.contains('primary'));
    // G7: the chosen box's betting spot keeps the focus and now takes the chip.
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Satsningsruta 4, huvudinsats, 0 USD', `${viewport.width}: circle keeps focus`);
    assert.equal(await other.getAttribute('aria-pressed'), 'true');
    if (viewport.width < 860) {
      await page.getByRole('button', { name: 'Satsningsruta 4, huvudinsats, 0 USD', exact: true }).focus();
      await show(decision([2, 3], 2));
      assert.notEqual(await page.evaluate(() => document.activeElement?.tagName), 'BODY', 'the emptied dock hands focus on');
    }
    await context.close();
  }
});

test('Chrome betting boxes: selection shows the box without betting; the dock bets on every available box and respects a competing owner', { skip, timeout: 120000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
    const { page, context, show } = await fixture.open(viewport, { plane: 'table' });
    let version = 1; const own = [3], bets = {};
    await show(tableSnapshot({ version, own, bets }));
    // A place is chosen on the table itself (Jakob 7 Nov 2026); a tap on the box already chosen would bet, so it is left.
    const box = seat => page.locator(`.seat[data-seat="${seat}"] .seat-shared-join`);
    const choose = async seat => { if ((await state()).selected !== seat) await box(seat).click(); };
    const state = () => page.evaluate(() => ({
      sent: window.fixture.sent.length, focus: window.fixture.app.controller.state.focusSeat,
      selected: window.fixture.app.controller.state.betSeat,
      own: window.fixture.app.controller.state.snapshot.me.seats,
      bets: window.fixture.app.controller.state.snapshot.bets,
      balance: window.fixture.app.controller.state.snapshot.me.available,
      visible: [...document.querySelectorAll('.seat:not([hidden])')].map(node => Number(node.dataset.seat)),
    }));
    for (const seat of [3, 0, 1, 2, 4, 5, 6]) {
      const before = await state();
      await choose(seat);
      const selected = await state();
      assert.deepEqual(selected, { ...before, selected: seat, focus: seat, visible: selected.visible }, `${viewport.width}: selection changes only the target and view`);
      assert.ok(selected.visible.includes(seat), `${viewport.width}: chosen box ${seat + 1} is on screen`);
      assert.equal(await page.locator(`.seat[data-seat="${seat}"] .seat-shared-join`).isVisible(), true, `${viewport.width}: chosen circle ${seat + 1} is visible`);
      assert.deepEqual(await page.evaluate(measureLayout), [], `${viewport.width}: free or owned box ${seat + 1} dock`);
      await page.getByRole('button', { name: `Satsningsruta ${seat + 1}, huvudinsats, 0 USD`, exact: true }).click();
      assert.deepEqual(await page.evaluate(() => window.fixture.sent.at(-1)), { op: 'bet', windowId: 'window-a', seat, field: 'main', chip: 5 });
      assert.deepEqual((await state()).own, before.own, 'the command reply cannot claim a box locally');
      if (!own.includes(seat)) own.push(seat); own.sort((a, b) => a - b); bets[seat] = { main: 5 };
      await show(tableSnapshot({ version: ++version, own, bets }));
      const after = await state();
      assert.deepEqual(after.visible, selected.visible); assert.equal(after.focus, seat);
      assert.equal(after.selected, seat, 'the dock stays on the chosen box after authoritative ownership');
    }
    assert.deepEqual((await state()).own, [0, 1, 2, 3, 4, 5, 6], 'one player can bet all seven boxes');
    // Bordsstandarden: every format shows all seven boxes, so there is no table view to browse.
    assert.deepEqual((await state()).visible, [0, 1, 2, 3, 4, 5, 6], 'all seven boxes stay on screen');
    // A freshly free selection can be taken by another player before a bet.
    await show(tableSnapshot({ version: ++version, own: [3], bets: { 3: { main: 5 }, 6: { main: 5 } }, others: { 6: 'bob' } }));
    await choose(5);
    const beforeRace = await state();
    await show(tableSnapshot({ version: ++version, own: [3], bets: { 3: { main: 5 }, 5: { main: 10 }, 6: { main: 5 } }, others: { 5: 'carol', 6: 'bob' } }));
    assert.equal((await state()).selected, 3, 'a competing authoritative owner closes the selected free dock');
    assert.equal(await box(5).isDisabled(), true, 'a box of another player cannot be chosen');
    assert.equal(await box(6).isDisabled(), true);
    await page.evaluate(() => window.fixture.app.controller.dispatch('bet', { seat: 5, field: 'main' }));
    assert.equal((await state()).sent, beforeRace.sent, 'no command can target another player');
    assert.deepEqual(await page.evaluate(measureLayout), [], `${viewport.width}: ownership changed`);
    // Losing the last unbet choice leaves membership intact; an explicit choice still focuses its box.
    await show(tableSnapshot({ version: ++version, own: [], active: true, bets: { 3: { main: 5 } }, others: { 3: 'bob', 5: 'carol' } }));
    await choose(5);
    assert.equal((await state()).sent, beforeRace.sent, 'choosing another member\'s empty box sends nothing');
    assert.equal((await state()).focus, 5);
    await page.getByRole('button', { name: 'Satsningsruta 6, huvudinsats, 0 USD', exact: true }).click();
    assert.deepEqual(await page.evaluate(() => window.fixture.sent.at(-1)), { op: 'bet', windowId: 'window-a', seat: 5, field: 'main', chip: 5 });
    assert.deepEqual((await state()).own, [], 'the lost last box does not require another join');
    if(viewport.width<860)await page.getByLabel('Fler bordskontroller',{exact:true}).click();
    assert.equal(await page.getByRole('button', { name: 'Sluta spela', exact: true }).isEnabled(), true);
    if(viewport.width<860)await page.getByLabel('Fler bordskontroller',{exact:true}).click();
    assert.deepEqual(await page.evaluate(measureLayout), [], `${viewport.width}: active member without boxes`);
    await context.close();
  }
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// Platsbrickorna (2026-10-29): on a table with published geometry the seat circle stands centred under the box where
// the cards land, just below the hand total, in a 16:9, 16:10 and 21:9 window. On a standing phone it stands nearer
// the player (Jakob 11 Nov 2026): the cards stay on the film's landing and the circle moves down by the phone's reach
// (80 px at 390 px width), so the cards lie between the dealer and the circles.
test('Chrome shared-table seat circles: centred under the cards\' box at 16:9, 16:10 and 21:9, and nearer the player on a phone', { skip, timeout: 180000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  for (const viewport of [{ width: 1600, height: 900 }, { width: 1280, height: 800 }, { width: 2560, height: 1080 }, { width: 390, height: 844 }]) {
    const { page, context, show } = await fixture.open(viewport, { plane: 'table' });
    const where = `${viewport.width}x${viewport.height}`, phone = viewport.width < viewport.height;
    await show(decision([3]));
    const m = await page.evaluate(() => {
      const box = rect => ({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, x: rect.left + rect.width / 2 });
      const scene = document.getElementById('scene').getBoundingClientRect(), stage = window.fixture.stage();
      return { circle: box(document.querySelector('.seat[data-seat="3"] .seat-shared-join').getBoundingClientRect()),
        total: box(document.querySelector('#local-card-overlay .card-totals [data-seat="4"]').getBoundingClientRect()),
        reach: parseFloat(document.getElementById('seats').style.getPropertyValue('--seat-reach')) || 0,
        landing: scene.left + stage.x + 540 * stage.scale };
    });
    assert.ok(Math.abs(m.circle.x - m.landing) <= 1, `${where}: the circle is centred on box 4 (${m.circle.x} vs ${m.landing})`);
    assert.ok(Math.abs(m.total.x - m.landing) <= 1, `${where}: the hand total is centred on box 4`);
    const gap = m.circle.top - m.total.bottom;
    if (phone) {
      assert.equal(m.reach, 80, `${where}: the row moves the phone's whole reach towards the player`);
      assert.ok(gap >= 80 && gap <= 92, `${where}: the circle is ${gap.toFixed(1)} px below the hand total, the cards between the dealer and the circles`);
    } else { assert.equal(m.reach, 0, `${where}: no reach on a computer`); assert.ok(gap >= 6 && gap <= 12, `${where}: the circle is ${gap.toFixed(1)} px below the hand total`); }
    if (phone) {
      // The betting window's taller sheet decides how far the row may move (16 px clear of the sheet, and room for what a
      // spot shows below itself); once it is known the row stands still from phase to phase.
      const spot = () => page.evaluate(() => { const r = document.querySelector('.seat[data-seat="3"] .seat-shared-join').getBoundingClientRect(), hud = document.getElementById('hud-bottom').getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, sheet: hud.top, reach: parseFloat(document.getElementById('seats').style.getPropertyValue('--seat-reach')) || 0 }; });
      await show(tableSnapshot({ version: 3, own: [3], bets: { 3: { main: 25 } } }));
      const betting = await spot();
      assert.ok(betting.reach >= 60 && betting.reach <= 80, `${where}: the row moves ${betting.reach} px towards the player`);
      assert.ok(betting.reach === 80 || Math.abs(betting.sheet - 32 - betting.bottom) <= 1, `${where}: a shorter move ends at the sheet's clearance (${betting.bottom} vs sheet ${betting.sheet})`);
      assert.ok(betting.bottom <= betting.sheet - 16 + .5, `${where}: the circle ends ${Math.round(betting.sheet - betting.bottom)} px above the sheet`);
      await show(decision([3], 4));
      const round = await spot();
      assert.equal(round.reach, betting.reach, `${where}: the next round keeps the betting window's move`);
      assert.ok(round.top >= betting.top - .5, `${where}: the circle never moves back up into its cards (${betting.top.toFixed(1)} px, then ${round.top.toFixed(1)} px)`);
    }
    assert.deepEqual(await page.evaluate(measureLayout), [], `${where}: no control covers another`);
    await context.close();
  }
});

// The tall live window used to strand the controls far below the cards. The dock
// also stays clickable on a small phone; pending commands preserve the decision row.
test('Chrome shared-table dock: labelled bets, split clearance and stable pending decisions', { skip, timeout: 180000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  for (const viewport of [{ width: 1690, height: 1348 }, { width: 2288, height: 1493 }, { width: 320, height: 568 }, { width: 844, height: 390 }]) {
    const { page, context, show, delay } = await fixture.open(viewport, { plane: 'table' });
    await show(tableSnapshot({ own: [3, 4], bets: { 3: { main: 5 }, 4: { main: 10 } } }));
    assert.deepEqual(await page.evaluate(measureLayout), [], `${viewport.width}: betting controls`);
    assert.equal(await page.locator('#shared-room-dock').getAttribute('aria-label'), 'Insatser för satsningsruta 4');
    await page.getByRole('button', { name: 'Välj satsningsruta 5, din ruta', exact: true }).click();
    assert.equal(await page.locator('#shared-room-dock').getAttribute('aria-label'), 'Insatser för satsningsruta 5');
    await context.close();
    // Restore an authoritative mid-round snapshot, including a split at box 4.
    const game = await fixture.open(viewport, { plane: 'table' });
    const snapshot = decision([3, 4]);
    snapshot.round.hands.splice(1, 0, { box: 3, cards: [{ r: '8', s: 'D', shoeDraw: 10 }, { r: '3', s: 'S', shoeDraw: 11 }] });
    await game.show(snapshot);
    assert.deepEqual(await game.page.evaluate(measureLayout), [], `${viewport.width}: split controls`);
    const geometry = await game.page.evaluate(() => {
      const rect = node => node.getBoundingClientRect();
      const circles = [...document.querySelectorAll('.seat:not([hidden]) .seat-shared-join')].map(rect);
      const ink = [...document.querySelectorAll('#local-card-overlay .card-totals [data-seat]')].map(rect);
      return { overlaps: circles.some(a => ink.some(b => Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 && Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)),
        gap: rect(document.getElementById('actions-top')).top-Math.max(...circles.map(r=>r.bottom)), cards: ink.length };
    });
    assert.ok(geometry.cards > 0, 'the clearance test measures actual restored cards');
    assert.equal(geometry.overlaps, false, `${viewport.width}: markers clear split hands and totals`);
    if(viewport.width>860)assert.ok(geometry.gap>=8, `${viewport.width}: the decisions stand clear of the markers (${geometry.gap})`);
    await game.delay(1200);
    await game.page.locator('#actions-top [data-act="hit"]').click();
    assert.equal(await game.page.locator('#actions-top').isVisible(), true, 'sending never removes the decision row');
    assert.equal(await game.page.locator('#actions-top [data-act="hit"]').isDisabled(), true, 'pending decisions remain server-gated');
    await game.context.close();
  }
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// G7 (Jakob 6 Nov 2026): one marker per box, on the layout's seat point; a free box shows nothing but its marker, and
// no control covers another.
test('Chrome seat markers: one marker per box stands on the seat point, and a free box shows no label', { skip, timeout: 120000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  for (const viewport of [viewports[0], viewports[1], viewports[2], viewports[3], { width: 667, height: 375 }, { width: 844, height: 390 }]) {
    const { page, context, show } = await fixture.open(viewport, { plane: 'composed' });
    const where = `${viewport.width}x${viewport.height}`;
    await show(tableSnapshot({ version: 2, own: [3], others: { 5: 'bob' }, bets: { 3: { main: 25 }, 5: { main: 25 } } }));
    const rows = await page.evaluate(async () => {
      const { layoutGameOverlay, isStandingPhone, isLyingPhone } = await import('/packages/presentation/runtime/game-overlay-layout.mjs');
      const { frozenFilmedProfile } = await import('/dealer-filmed-profiles.mjs');
      const { rowMargin } = await import('/shared-room-layout.mjs');
      const scene = document.getElementById('scene').getBoundingClientRect(), plane = window.fixture.referencePlane();
      const boxes = [...document.querySelectorAll('.seat:not([hidden])')].map(node => Number(node.dataset.seat));
      // A standing phone's margin gives way to seven 44 px touch targets (shared-room-layout.mjs rowMargin); a lying
      // phone keeps the desktop row with its targets a finger apart (touchRow).
      const compact = isStandingPhone(scene.width, scene.height), touchRow = isLyingPhone(scene.width, scene.height), edge = compact ? rowMargin(scene.width, boxes.length) : 12;
      const expected = layoutGameOverlay(plane, boxes, { left: edge, right: scene.width - edge, top: 80, bottom: scene.height - 12 },
        { compact, touchRow, filmedProfile: frozenFilmedProfile('paow'), seatHalf: 22 });
      const centre = node => { const r = node.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
      return boxes.map((box, index) => ({ box, spot: centre(document.querySelector(`.seat[data-seat="${box}"] .seat-shared-join`)),
          seat: { x: scene.left + expected.seats[index].x, y: scene.top + expected.seats[index].y } }));
    });
    for (const row of rows) {
      assert.ok(Math.abs(row.spot.x - row.seat.x) < 1, `${where} box ${row.box}: the betting spot on the seat point`);
    }
    assert.equal(await page.locator('.seat-shared-state:visible').count(), 1, `${where}: only the chosen box has a word`);
    assert.match(await page.locator('.seat-shared-state:visible').textContent(), /Vald/);
    assert.deepEqual(await page.evaluate(measureLayout), [], `${where}: one marker per box`);
    await show(decision([3], 3));
    assert.equal(await page.locator('.seat-shared-state:visible').count(), 0, `${where}: no word beside the cards`);
    await context.close();
  }
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// The scene the shared table's composition draws in a #scene of [width, height] client px over a 1920 × 1440 background,
// as presentation-composition.mjs builds it (the published settings' fit, the window's headroom, the backdrop when on):
// its size in scene units and the film px (of a film `filmWidth` px wide) and client px per scene unit.
const FRAMED = { width: 1920, height: 1440 };
function sharedScene([width, height], filmWidth, backdrop) {
  const layout = width < height ? 'mobile' : 'desktop', headroom = sceneHeadroom(layout, { width, height }, FRAMED);
  const scene = { ...sceneForComposition(defaultCompositionSettings(), layout, {}, {}, {}), headroom, ...(backdrop ? { backdrop: backdropGeometry() } : {}) };
  const [bw, bh] = sceneBand(layout), dims = [bw, bh + headroom];
  return { scene, dims, film: filmWidth / dims[0], client: Math.min(width / dims[0], height / dims[1]) };
}

// Bakgrundens djup (Jakob 11 Nov 2026; scene-standard.mjs backdrop): the shared table draws the background enlarged 1.3
// times about the row three quarters down, so most of the ceiling is outside the picture, softened and a little darker.
// Nothing else may move. The app's own composition and the real compositor draw a synthetic room (its upper third the
// ceiling), table and dealer (?plane=room), with the backdrop as the app asks for it and without it, on a computer and on
// a standing phone: the boxes, the cards, the console and the film stand on the same rectangles, the reference plane is
// the same, and in the drawn picture the table's felt and the dealer stand on the same pixels in the same colour (her
// grade is read from the picture itself, not from the darker copy: Fynd 2 of the review), while the film shows the window
// of the picture the geometry gives (only a strip of the ceiling) and the wall is softer and darker. Once more on the
// computer without the canvas filter (Safari, every iPhone), where no copy is made (Jakob 11 Nov 2026: "Svaga telefoner
// kan få en vanlig bakgrund"): the picture is drawn on the same enlarged rect, sharp and not darkened, and everything else
// is as with the copy.
test('Chrome Bakgrundens djup: the background is enlarged, softened and darker with most of the ceiling outside; the table, the dealer and her colour, the boxes and the cards stay as they were', { skip, timeout: 240000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  for (const [viewport, canvasFilter] of [[{ width: 1440, height: 900 }, true], [{ width: 390, height: 844 }, true], [{ width: 1440, height: 900 }, false]]) {
    const { page, context, show } = await fixture.open(viewport, { plane: 'room', canvasFilter });
    const where = `${viewport.width}x${viewport.height}${canvasFilter ? '' : ' without the canvas filter'}`;
    assert.equal(await page.evaluate(() => 'filter' in document.createElement('canvas').getContext('2d')), canvasFilter, where);
    await show(tableSnapshot({ version: 2, own: [3], others: { 5: 'bob' }, bets: { 3: { main: 25 }, 5: { main: 25 } } }));
    const turn = decision([3], 3);
    await show(turn); await page.evaluate(round => window.fixture.cards(round), turn.round);
    await page.evaluate(() => window.fixture.film());
    // The pictures have loaded and the film is drawn when the table's felt, the dealer's block and the room's ceiling are in
    // it. Asked a few times a second, not on every frame: probe() repaints and reads the whole film, which without a GPU
    // (CI's Chrome, SwiftShader) takes 1–2 s.
    await page.waitForFunction(() => { const { film, front } = window.fixture.probe(); return film.felt?.count > 500 && film.ceiling?.count > 1000 && (film.dealer?.count > 500 || front.dealer?.count > 500) && document.querySelector('.playing-card'); },
      null, { polling: 250, timeout: 30000 });
    const measure = async on => {
      await page.evaluate(value => window.fixture.backdrop(value), on);
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      return page.evaluate(() => {
        const rect = node => { const r = node.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; };
        const rects = selector => [...document.querySelectorAll(selector)].map(rect);
        return { picture: window.fixture.probe(), plane: JSON.stringify(window.fixture.referencePlane()),
          places: { scene: rects('#scene'), film: rects('canvas.presentation-composed-film'), front: rects('canvas.presentation-dealer-front'), console: rects('#hud-bottom'),
            seats: rects('#seats .seat:not([hidden])'), spots: rects('#seats .seat:not([hidden]) .seat-shared-join'), cards: rects('.playing-card') } };
      });
    };
    const deep = await measure(true), plain = await measure(false), again = await measure(true);
    // The same rectangles, to the last decimal: boxes, betting spots, cards, console, film.
    assert.equal(deep.places.seats.length, 7, `${where}: seven boxes`); assert.ok(deep.places.cards.length >= 3, `${where}: the round's cards lie on the table`);
    assert.deepEqual(deep.places, plain.places, `${where}: every box, card and the console on the same rectangle`);
    assert.equal(deep.plane, plain.plane, `${where}: the reference plane`); assert.deepEqual(again.places, deep.places); assert.equal(again.plane, deep.plane);
    // The same pixels in the drawn picture (a px of slack, and a few px in a hundred of its area: the edge of a layer
    // blends with what is behind it). Without WebGL the compositor's CPU fallback draws the dealer on the film itself.
    assert.deepEqual(deep.picture.size, plain.picture.size, `${where}: the film has the same size`);
    for (const [name, layer, kind] of [['the table on the film', 'film', 'felt'], ['the dealer on the film', 'film', 'dealer'], ['the dealer in front of the cards', 'front', 'dealer']]) {
      const a = deep.picture[layer][kind], b = plain.picture[layer][kind];
      if (!a?.count && !b?.count) continue;
      for (const edge of ['x0', 'y0', 'x1', 'y1']) assert.ok(Math.abs(a[edge] - b[edge]) <= 1, `${where}: ${name}, ${edge} ${a[edge]} against ${b[edge]}`);
      assert.ok(Math.abs(a.count - b.count) <= .04 * b.count, `${where}: ${name} covers as much (${a.count} against ${b.count} px)`);
    }
    assert.ok(deep.picture.film.felt.count > 500, `${where}: the table is drawn`);
    assert.ok((deep.picture.film.dealer.count || 0) + (deep.picture.front.dealer?.count || 0) > 500, `${where}: the dealer is drawn`);
    // The dealer in the same colour, to about a level (the film grain moves): read from the darker copy her green went
    // from 90 to 80 here and her black point moved.
    const colours = ['film', 'front'].flatMap(layer => deep.picture[layer].dealer?.colour && plain.picture[layer].dealer?.colour ? [[layer, deep.picture[layer].dealer.colour, plain.picture[layer].dealer.colour]] : []);
    assert.ok(colours.length > 0, `${where}: her colour is read`);
    for (const [layer, a, b] of colours) assert.ok(a.every((v, k) => Math.abs(v - b[k]) <= 1.5), `${where}: the dealer on the ${layer} has her colour (${a.map(v => v.toFixed(1))} against ${b.map(v => v.toFixed(1))})`);
    // Only the background differs. The ceiling (the picture's upper third) is a strip at the top of the film that ends where
    // the geometry puts the picture's row 480, or where a table as wide as the film begins (the phone's, 21 % down): with
    // the backdrop 5 % down the film at 1440 × 900 and 13 % on the phone, without it 20 % and 27 % (a few px of slack:
    // the blur softens the edge the probe reads).
    const ends = {};
    for (const [name, on, picture] of [['without the backdrop', false, plain.picture], ['with it', true, deep.picture]]) {
      const { scene, dims } = sharedScene([plain.places.scene[0][2], plain.places.scene[0][3]], picture.size[0], on);
      const rect = backgroundRect(scene, FRAMED, dims, null), expected = (rect[1] + rect[3] / 3) / dims[1] * picture.size[1], ceiling = picture.film.ceiling, felt = picture.film.felt;
      const shown = felt.x0 <= 0 && felt.x1 >= picture.size[0] - 1 ? Math.min(expected, felt.y0) : expected;
      assert.ok(ceiling.count > 1000 && ceiling.y0 === 0, `${where}: ${name} the ceiling shows at the top (${ceiling.count} px)`);
      assert.ok(Math.abs(ceiling.y1 + 1 - shown) <= 5, `${where}: ${name} it ends ${ceiling.y1 + 1} px down the film, the geometry says ${shown.toFixed(1)}`);
      ends[on] = expected / picture.size[1];
    }
    assert.ok(ends.true <= .14 && ends.false - ends.true >= .1, `${where}: only a strip of the ceiling with the backdrop (${ends.true.toFixed(3)} of the film against ${ends.false.toFixed(3)})`);
    // The wall: sharp, its step between neighbouring columns 67–80 here; soft, 6–9 with WebGL and 14–16 on the
    // compositor's CPU path (a third of the px). Without the canvas filter it stays sharp and as light as without the backdrop.
    assert.ok(plain.picture.wall.step > 35, `${where}: the wall's stripes are sharp without it (${plain.picture.wall.step})`);
    if (canvasFilter) {
      assert.ok(deep.picture.wall.step < plain.picture.wall.step / 2.5, `${where}: and soft with it (${deep.picture.wall.step} against ${plain.picture.wall.step})`);
      assert.ok(deep.picture.wall.dark < plain.picture.wall.dark - 4, `${where}: the wall is a little darker (${deep.picture.wall.dark} against ${plain.picture.wall.dark})`);
    } else {
      assert.ok(deep.picture.wall.step > 35, `${where}: the enlarged wall is sharp (${deep.picture.wall.step} against ${plain.picture.wall.step})`);
      assert.ok(Math.abs(deep.picture.wall.dark - plain.picture.wall.dark) <= 2, `${where}: and not darker (${deep.picture.wall.dark} against ${plain.picture.wall.dark})`);
    }
    assert.deepEqual(await page.evaluate(measureLayout), [], `${where}: the layout holds`);
    await context.close();
  }
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// Panorering with Bakgrundens djup (the lead, 11 Nov 2026: the pan was only unit tested with the backdrop). The app's own
// composition and the real compositor draw the ramp picture (?plane=pan: the scene standard's pan, saved on a version 3
// profile as Admin saves it), with the backdrop as the app asks for it and without it. How far the picture has moved is
// read from its colour in the film (fixtures PAN_RAMP), the table plane from the boxes (DOM) and the table's felt (film),
// and an empty strip as px of the compositor's clear colour on the film's edges. The geometry (geometry.js) says where
// each should be.
// When the picture stands still is read from the pan itself (the fixture's pan(): presentation-composition.mjs panView),
// not from frames: an eased look is set exactly to its aim when it arrives and a spring exactly home, and then the pan
// stops. The film is read once it has, and the pan is read again right after the film in the same task, so the film shows
// that look standing still. Without a GPU (CI's Chrome draws with SwiftShader) the scene draws one or two frames a
// second, too few for a count of equal frames within a few seconds (the review, 11 Nov 2026: "Home settles" failed with
// the look at rest), and every real key press and mouse move waits for a frame of its own. So the frames go where they
// prove something: the geometry at each look is read under prefers-reduced-motion, where a key moves the look at once;
// a real key press eases to the same place and Home back; a drag springs home, which takes 25–40 frames (the spring
// takes at most 64 ms of its time a frame); and two opposite corners are reached under prefers-reduced-motion too.
const panState = page => page.evaluate(() => {
  const { size, film, ramps, edges } = window.fixture.probe(), scene = document.getElementById('scene'), style = getComputedStyle(scene);
  return { size, scene: [scene.clientWidth, scene.clientHeight], felt: film.felt, ramps, edges,
    shift: ['--scene-pan-x', '--scene-pan-y'].map(name => Number.parseFloat(style.getPropertyValue(name)) || 0),
    seats: [...document.querySelectorAll('#seats .seat:not([hidden])')].map(node => { const r = node.getBoundingClientRect(); return [r.left, r.top]; }),
    view: window.fixture.pan() };
});
// The pan's own state and the table plane's shift, without reading the film.
const panShift = page => page.evaluate(() => { const style = getComputedStyle(document.getElementById('scene'));
  return { view: window.fixture.pan(), shift: ['--scene-pan-x', '--scene-pan-y'].map(name => Number.parseFloat(style.getPropertyValue(name)) || 0) }; });
// Waits until the pan's own look is exactly [lookX, lookY] and nothing moves it by itself any more. The time is a guard
// against a hang (a spring without a GPU takes up to some 40 s), never the measure of stillness.
async function panAt(page, [lookX, lookY], message, timeout = 30000) {
  try {
    await page.waitForFunction(([x, y]) => { const view = window.fixture.pan(); return Boolean(view) && !view.moving && view.lookX === x && view.lookY === y; },
      [lookX, lookY], { polling: 100, timeout });
  } catch (error) { assert.fail(`${message}: the pan stands at ${JSON.stringify(await page.evaluate(() => window.fixture.pan()))} (${error.message.split('\n')[0]})`); }
}
const SPRING_MS = 120000;
// The film was read with the pan standing still exactly at the look.
const still = (state, [lookX, lookY], message) => assert.deepEqual(state.view, { lookX, lookY, moving: false }, message);
// The backdrop on or off. The experience paints its picture at most 30 times a second (background-experience.mjs), so the
// film shows the switched picture from the first paint 34 ms after the switch: probe() paints once more after 50 ms.
const backdrop = (page, on) => page.evaluate(value => { window.fixture.backdrop(value); return new Promise(done => setTimeout(done, 50)); }, on);
// The arrow keys and Home `times` over, on the film the pan listens to, in one task (a real key press waits for a frame).
const keys = (page, name, times = 1) => page.evaluate(([key, count]) => { const film = document.querySelector('canvas.presentation-composed-film');
  for (let i = 0; i < count; i++) film.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); }, [name, times]);
// Film px the picture has moved to the right since `rest`: where the red that stood in the film's middle column now
// stands (read at the middle, where the fitted line is surest).
const moved = (rest, state) => { const middle = (rest.size[0] - 1) / 2, { red } = state.ramps, value = rest.ramps.red.a + rest.ramps.red.b * middle;
  return (value - red.a) / red.b - middle; };
// A point on the scene where a press pans (no control under it) with room to drag 260 px up and down.
const pressPoint = page => page.evaluate(async () => {
  const { PAN_CONTROLS } = await import('/packages/presentation/runtime/background-pan.mjs'), scene = document.getElementById('scene'), box = scene.getBoundingClientRect();
  for (const fy of [.45, .4, .5, .35, .55]) for (const fx of [.1, .9, .15, .85, .2, .8]) {
    const x = box.left + box.width * fx, y = box.top + box.height * fy, hit = document.elementFromPoint(x, y);
    if (hit && scene.contains(hit) && !hit.closest(PAN_CONTROLS) && y > 270 && y < innerHeight - 270) return { x, y };
  }
  return null;
});
// The pan's film is drawn when the table's felt and the ramp are in it (probe() takes 1–2 s without a GPU: asked a few
// times a second).
const panReady = page => page.waitForFunction(() => { const { film, ramps } = window.fixture.probe(); return film.felt?.count > 500 && ramps?.red.b > .02; },
  null, { polling: 250, timeout: 30000 });

test('Chrome Panorering with Bakgrundens djup: keys, a drag and its spring home move the enlarged background over its added width, the table plane as far per look as without it, and never show the picture\'s edge', { skip: skip || panSkipInCi, timeout: 360000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  const pan = SCENE_STANDARD.pan, close = (a, b, slack, message) => assert.ok(Math.abs(a - b) <= slack, `${message}: ${a} against ${b}`);
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    // The pan recentres 30 s after a key here (the longest Admin allows), so that a slow machine's frames never meet the
    // recentring (the standard's 6 s); a released picture springs home as with the standard.
    const { page, context, show } = await fixture.open(viewport, { plane: 'pan', params: { recenter: 30000 } });
    const where = `${viewport.width}x${viewport.height}`;
    await show(tableSnapshot({ version: 2, own: [3], others: { 5: 'bob' }, bets: { 3: { main: 25 }, 5: { main: 25 } } }));
    await page.evaluate(() => window.fixture.film());
    await panReady(page);
    assert.equal(await page.evaluate(() => document.getElementById('scene').dataset.backgroundPan), 'on', `${where}: the pan is on`);
    // The arrow keys step the look by 0.3 and stop at the edge. At each look the picture, the boxes and the felt stand
    // where the geometry puts them, with the backdrop and without it (prefers-reduced-motion: at once).
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const step = async (name, times, look) => { await keys(page, name, times); const state = await panState(page);
      still(state, [look, 0], `${where}: ${name} × ${times} stands at look ${look}`); return state; };
    const looks = {};
    for (const on of [true, false]) {
      await backdrop(page, on);
      const rest = await step('Home', 1, 0), geometry = sharedScene(rest.scene, rest.size[0], on), name = `${where} ${on ? 'with' : 'without'} the backdrop`;
      assert.deepEqual(rest.shift, [0, 0], `${name}: at rest the table plane is home`);
      const travel = sceneTravel(geometry.scene, FRAMED, geometry.dims, pan);
      looks[on] = { rest, travel, geometry, states: [] };
      for (const [press, times, look] of [['ArrowRight', 1, .3], ['ArrowRight', 3, 1], ['ArrowLeft', 7, -1]]) {
        const state = await step(press, times, look), view = { pan, lookX: look, lookY: 0 };
        const picture = (backgroundRect(geometry.scene, FRAMED, geometry.dims, view)[0] - backgroundRect(geometry.scene, FRAMED, geometry.dims, { ...view, lookX: 0 })[0]) * geometry.film;
        const [shiftX] = sceneShift(geometry.scene, FRAMED, geometry.dims, view).map(value => value * geometry.client);
        close(moved(rest, state), picture, Math.max(2, Math.abs(picture) * .01), `${name}: at look ${look} the picture moves (film px)`);
        close(state.shift[0], shiftX, .01, `${name}: at look ${look} the table plane moves (client px)`);
        state.seats.forEach(([left], i) => close(left - rest.seats[i][0], shiftX, .05, `${name}: box ${i + 1} at look ${look}`));
        // The felt's leading edge (on a phone the table is as wide as the film, so its other edge stays at the film's side).
        const edge = shiftX < 0 ? 'x1' : 'x0';
        close(state.felt[edge] - rest.felt[edge], shiftX * rest.size[0] / rest.scene[0], 1.5, `${name}: the felt at look ${look} (film px)`);
        assert.deepEqual(state.edges, { left: 0, right: 0, top: 0, bottom: 0 }, `${name}: no empty strip at look ${look}`);
        looks[on].states.push({ look, picture: moved(rest, state), state });
      }
    }
    // Per look the table plane moves exactly as without the backdrop; the picture moves its longer travel: on a computer
    // three times as far (518.4 against 172.8 scene units at a full look), on a phone 1.8 times (1392 against 777.6).
    close(looks[true].travel.lookAround, looks[false].travel.lookAround, 1e-9, `${where}: the same look-around`);
    close(looks[true].travel.x / looks[false].travel.x, viewport.width < viewport.height ? 1392 / 777.6 : 3, 1e-6, `${where}: the longer travel`);
    looks[true].states.forEach(({ look, picture, state }, i) => {
      const plain = looks[false].states[i];
      assert.deepEqual(state.shift, plain.state.shift, `${where}: the table plane at look ${look} with and without the backdrop`);
      assert.deepEqual(state.seats, plain.state.seats, `${where}: the boxes at look ${look}`);
      // A px of slack: the felt's edge blends with the picture behind it.
      for (const edge of ['x0', 'x1', 'y0', 'y1']) close(state.felt[edge], plain.state.felt[edge], 1, `${where}: the felt's ${edge} at look ${look}`);
      if (look) assert.ok(Math.abs(picture) > Math.abs(plain.picture) * 1.7, `${where}: the enlarged picture moves further at look ${look} (${picture} against ${plain.picture})`);
    });
    // With the backdrop (the table's default) and motion as it is: a real key press on the focused film eases the look to
    // the same place as above and it stands still there; Home eases it back.
    await keys(page, 'Home'); still(await panShift(page), [0, 0], `${where}: home before the eased keys`);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await backdrop(page, true);
    const { rest, geometry, states: [stepped] } = looks[true];
    await page.focus('canvas.presentation-composed-film'); await page.keyboard.press('ArrowRight');
    await panAt(page, [.3, 0], `${where}: ArrowRight eases to look 0.3`);
    const eased = await panState(page);
    still(eased, [.3, 0], `${where}: the film is read at look 0.3, standing still`);
    assert.deepEqual(eased.shift, stepped.state.shift, `${where}: eased, the table plane stands where the key put it at once`);
    assert.deepEqual(eased.seats, stepped.state.seats, `${where}: and the boxes`); close(moved(rest, eased), stepped.picture, 1, `${where}: and the picture`);
    await page.keyboard.press('Home');
    await panAt(page, [0, 0], `${where}: Home eases home`);
    assert.deepEqual((await panShift(page)).shift, [0, 0], `${where}: the table plane home`);
    // A drag moves the picture with the finger and the table plane by the same look; a release springs home.
    const at = await pressPoint(page);
    assert.ok(at, `${where}: a free point on the scene to press`);
    await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.move(at.x - 60, at.y, { steps: 2 });
    const dragged = await panState(page), look = 60 / (looks[true].travel.x * geometry.client);
    assert.equal(await page.evaluate(() => document.getElementById('scene').dataset.backgroundPanning), 'true', `${where}: panning`);
    // Under the finger the look is the drag's and nothing else moves it.
    close(dragged.view.lookX, look, 1e-3, `${where}: the drag's look`); assert.equal(dragged.view.lookY, 0); assert.equal(dragged.view.moving, false, `${where}: held under the finger`);
    close(moved(rest, dragged), -60 * rest.size[0] / rest.scene[0], 2, `${where}: the picture goes with the finger (film px)`);
    close(dragged.shift[0], sceneShift(geometry.scene, FRAMED, geometry.dims, { pan, lookX: look, lookY: 0 })[0] * geometry.client, .05, `${where}: the table plane by the drag's look ${look.toFixed(3)}`);
    await page.mouse.up();
    const released = await page.evaluate(() => window.fixture.pan());
    assert.ok(released.moving && released.lookX > 0, `${where}: just released it springs home (${JSON.stringify(released)})`);
    await panAt(page, [0, 0], `${where}: the spring is home`, SPRING_MS);
    const home = await panState(page);
    still(home, [0, 0], `${where}: the film is read with the spring home, standing still`);
    assert.deepEqual(home.shift, [0, 0], `${where}: the table plane springs home`);
    close(moved(rest, home), 0, 1, `${where}: and the picture`);
    // Two opposite corners: the keys to a side, then a drag 260 px down or up (the look's height goes to its end long
    // before). Each axis reaches its end in one of them, so between them every edge of the picture is as near the film's
    // as it gets, and none shows. Under prefers-reduced-motion, so the keys move the look at once and Home brings it back.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const [press, side, dy] of [['ArrowRight', 1, 260], ['ArrowLeft', -1, -260]]) {
      const named = `the corner ${side}, ${-Math.sign(dy)}`;
      await keys(page, press, 4);
      await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.move(at.x, at.y + dy, { steps: 2 });
      const corner = await panState(page), [shiftX, shiftY] = sceneShift(geometry.scene, FRAMED, geometry.dims, { pan, lookX: side, lookY: -Math.sign(dy) }).map(value => value * geometry.client);
      assert.equal(corner.view.moving, false, `${where}: ${named} held under the finger`);
      close(corner.shift[0], shiftX, .05, `${where}: ${named} sideways`); close(corner.shift[1], shiftY, .05, `${where}: and in height`);
      assert.deepEqual(corner.edges, { left: 0, right: 0, top: 0, bottom: 0 }, `${where}: no empty strip in ${named}`);
      await page.mouse.up(); await keys(page, 'Home');
      const back = await panShift(page);
      still(back, [0, 0], `${where}: Home from ${named}`); assert.deepEqual(back.shift, [0, 0], `${where}: the table plane home from ${named}`);
    }
    await context.close();
  }
  // prefers-reduced-motion, as before: nothing moves by itself (no easing, no spring, no recentring), dragging and the
  // keys still work, at once. The pan recentres after 1 s here, so waiting 1.6 s shows it does not.
  const { page, context, show } = await fixture.open({ width: 1440, height: 900 }, { plane: 'pan', params: { recenter: 1000 }, reducedMotion: 'reduce' });
  await show(tableSnapshot({ version: 2, own: [3], bets: { 3: { main: 25 } } }));
  await page.evaluate(() => window.fixture.film());
  await panReady(page);
  assert.equal(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
  const rest = await panState(page), geometry = sharedScene(rest.scene, rest.size[0], true), at = await pressPoint(page);
  still(rest, [0, 0], 'reduced motion: at rest');
  const travel = sceneTravel(geometry.scene, FRAMED, geometry.dims, pan), lookAt = look => sceneShift(geometry.scene, FRAMED, geometry.dims, { pan, lookX: look, lookY: 0 })[0] * geometry.client;
  await page.mouse.move(at.x, at.y); await page.mouse.down(); await page.mouse.move(at.x - 60, at.y, { steps: 2 }); await page.mouse.up();
  const left = await panState(page), look = 60 / (travel.x * geometry.client);
  assert.equal(left.view.moving, false, 'reduced motion: a released picture does not spring'); close(left.view.lookX, look, 1e-3, 'reduced motion: it stays at the drag\'s look');
  close(moved(rest, left), -60 * rest.size[0] / rest.scene[0], 2, 'reduced motion: the drag moves the picture with the finger');
  close(left.shift[0], lookAt(look), .05, 'reduced motion: and the table plane');
  // Nothing moves it afterwards: the pan's own look and the table plane stay (the film follows the look, as above).
  await page.waitForTimeout(1600);
  const later = await panShift(page);
  assert.deepEqual(later.view, left.view, 'reduced motion: nothing moves it after 1.6 s');
  assert.deepEqual(later.shift, left.shift, 'reduced motion: a released picture stays where it was left');
  await page.focus('canvas.presentation-composed-film'); await page.keyboard.press('ArrowRight');
  const stepped = await panShift(page);
  assert.equal(stepped.view.moving, false, 'reduced motion: an arrow key does not ease'); close(stepped.view.lookX, left.view.lookX + .3, 1e-12, 'reduced motion: it steps at once');
  close(stepped.shift[0], lookAt(look + .3), .05, 'reduced motion: the table plane at once');
  await page.waitForTimeout(1600);
  const after = await panShift(page);
  assert.deepEqual(after.view, stepped.view, 'reduced motion: and nothing recentres it'); assert.deepEqual(after.shift, stepped.shift);
  await page.keyboard.press('Home');
  const centred = await panState(page);
  still(centred, [0, 0], 'reduced motion: Home centres at once');
  assert.deepEqual(centred.shift, [0, 0], 'reduced motion: the table plane home'); close(moved(rest, centred), 0, 1, 'reduced motion: the picture too');
  assert.deepEqual(await page.evaluate(measureLayout), [], 'reduced motion: the layout holds');
  await context.close();
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// Production 6 Nov 2026 (Vera · Nordisk, placement J1h, 1920x1080): a viewer's status line and Nästa runda stood on
// box 4's chips after the round. The bottom controls must keep clear of every visible part of a box (spot, number,
// cards, totals) in every phase, for a seated player and a viewer, at two placements (J1h and the larger
// dealer J3, with lower, wider boxes) and when the placement changes under an open table without a new snapshot.
test('Chrome bottom controls clear of the boxes: placements J1h and J3, every phase, seated and viewing', { skip, timeout: 600000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  const viewing = (phase, version) => { const s = tableSnapshot({ version, active: false, others: { 3: 'bob' }, phase, bets: { 3: { main: 25 } }, plan: past(),
    round: { id: 'round-a', phase: phase === 'round' ? 'decisions' : 'settled', active: 0, holeDraw: 20, hands: cards([3]),
      dealer: phase === 'round' ? [{ r: '9', s: 'D', shoeDraw: 1 }] : [{ r: '9', s: 'D', shoeDraw: 1 }, { r: '8', s: 'C', shoeDraw: 20 }], legalActions: [] } });
    return s; };
  const phases = [['väntar', v => tableSnapshot({ version: v, active: false })], ['insats', v => tableSnapshot({ version: v, own: [3], bets: { 3: { main: 25 } } })],
    ['hand', v => decision([3, 4], v)], ['hand, åskådare', v => viewing('round', v)], ['avslutad', v => settled([3, 4], v)], ['avslutad, åskådare', v => viewing('settled', v)]];
  // Only what covers a box counts here. At 1366x768 the J1h row itself is tighter than two 44 px spots (59 px apart at
  // 1920 px wide, about 42 px at 1366): that is the placement's to solve, not the bottom controls'.
  const covering = list => list.filter(finding => / täcker /.test(finding));
  const findings = [];
  for (const viewport of [{ width: 1920, height: 1080 }, { width: 1536, height: 864 }, { width: 1366, height: 768 }, { width: 390, height: 844 }]) {
    for (const plane of ['j1h', 'j3']) {
      // One page per viewport and placement; the phases follow as the server's successive snapshots.
      const { page, context, show } = await fixture.open(viewport, { plane });
      for (const [index, [label, snapshot]] of phases.entries()) {
        await show(snapshot(index + 2));
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
        for (const finding of covering(await page.evaluate(measureLayout))) findings.push(`${viewport.width}x${viewport.height} ${plane} ${label}: ${finding}`);
        // On a wide screen the bottom controls give way to the boxes, so J3's row fits without the layout's "Kort eller
        // insatsplatser ryms inte" (the presentation once bounded it by the controls' height, beside the row too).
        const warning = await page.evaluate(() => window.fixture.projection?.geometryWarning ?? null);
        if (plane === 'j3' && viewport.width > 860 && warning) findings.push(`${viewport.width}x${viewport.height} j3 ${label}: ${warning}`);
      }
      await context.close();
    }
    // The placement changes under an open table after the round (a late table or dealer plane): the seats move and the
    // bottom controls follow them without a new snapshot.
    const { page, context, show } = await fixture.open(viewport, { plane: 'j1h' });
    await show(viewing('settled', 2));
    await page.evaluate(() => window.fixture.placement('j3'));
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    for (const finding of covering(await page.evaluate(measureLayout))) findings.push(`${viewport.width}x${viewport.height} j1h→j3 avslutad, åskådare: ${finding}`);
    await context.close();
  }
  assert.deepEqual(findings, []);
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// Review of #1046 (finding 1): on a wide screen the bottom controls give way to the boxes instead of reserving their
// height. A row too low to stand above them and too wide to step aside from must then not be covered in silence: the
// layout reserves the controls' height after all and says the row does not fit ("Kort eller insatsplatser ryms inte").
test('Chrome low, wide seat row: the bottom controls cover no box, or the layout says the row does not fit', { skip, timeout: 120000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  const findings = [];
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }]) {
    const { page, context, show } = await fixture.open(viewport, { plane: 'wide' });
    for (const [label, snapshot] of [['insats', tableSnapshot({ version: 2, own: [3], bets: { 3: { main: 25 } } })], ['hand', decision([3, 4], 3)]]) {
      await show(snapshot);
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      // Squeezed beside the row, the controls once left the screen (Redo among them); none may, warning or not.
      const layout = await page.evaluate(measureLayout), where = `${viewport.width}x${viewport.height} ${label}`;
      const warning = await page.evaluate(() => window.fixture.projection?.geometryWarning ?? '');
      // The betting window has no cards, so its row steps above the controls and nothing is covered there either.
      for (const finding of layout.filter(finding => /utanför skärmen/.test(finding) || label === 'insats')) findings.push(`${where}: ${finding}`);
      if (layout.length && !/ryms inte/.test(warning)) findings.push(`${where}: ${layout.join('; ')} utan varning`);
    }
    await context.close();
  }
  assert.deepEqual(findings, []);
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// Spelkonsolen som glas över scenen (Jakob 11 Nov 2026): on a computer the scene fills the window's whole height and the
// console lies over its lower edge, so the dealer is never smaller than with the console below the scene. The console's
// plate, its chips and buttons never cover a betting spot, its side bets' chips, a state word, a card or a total: they
// end 16 px above it, else the scene gives way (placement v2 and a low row). A phone keeps its sheet, which never
// covers a betting spot either, and the console is one row of about 90 px on a computer.
test('Chrome console over the scene: placement v2 and a low row at six window sizes, nothing under the console, the scene fills the window', { skip, timeout: 600000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  const own = [0, 3, 6], stakes = { 0: { main: 25 }, 3: { main: 50, pp: 5 }, 6: { main: 25 } };
  const phases = [['insats', v => tableSnapshot({ version: v, own, bets: stakes })],
    ['hand', v => { const s = decision(own, v); s.bets = s.bets.map((bet, i) => ({ ...bet, ...stakes[i] })); s.round.active = 1; return s; }],
    ['avslutad', v => settled(own, v)]];
  const covering = list => list.filter(finding => / täcker /.test(finding));
  const findings = [], grown = {};
  for (const viewport of [{ width: 1920, height: 1080 }, { width: 1440, height: 900 }, { width: 1280, height: 960 }, { width: 2602, height: 1734 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
    const phone = viewport.width < 861;
    for (const plane of ['v2', 'low']) {
      const { page, context, show } = await fixture.open(viewport, { plane });
      for (const [index, [label, snapshot]] of phases.entries()) {
        await show(snapshot(index + 2));
        // The scene may give way once or twice (a resize each); the layout settles within a few frames.
        for (let i = 0; i < 6; i++) await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
        const where = `${viewport.width}x${viewport.height} ${plane} ${label}`;
        for (const finding of covering(await page.evaluate(measureLayout))) findings.push(`${where}: ${finding}`);
        // Review of #1225 (finding 2): the settled scene stands still; it never creeps a few pixels per frame.
        const heights = await page.evaluate(async () => { const out = []; for (let i = 0; i < 10; i++) { await new Promise(done => requestAnimationFrame(done)); out.push(document.getElementById('scene').getBoundingClientRect().height); } return out; });
        if (new Set(heights).size > 1) findings.push(`${where}: scenen rör sig ${heights.join(',')}`);
        const m = await page.evaluate(() => {
          const visible = node => node && node.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && node.getBoundingClientRect().width > 0;
          const box = node => { const r = node.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
          const row = [...document.querySelectorAll('#seats .seat:not([hidden]) :is(.seat-shared-join, .seat-shared-state, .seat-chip), #local-card-overlay .playing-card, #local-card-overlay .card-totals [data-seat]')]
            .filter(visible).map(box);
          const hud = box(document.getElementById('hud-bottom')), scene = box(document.getElementById('scene'));
          const primary = document.querySelector('#seats .seat.primary .seat-shared-join');
          const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
          return { mode: document.documentElement.dataset.sharedConsole ?? null, scene: scene.bottom - scene.top, hudTop: hud.top, hudHeight: hud.bottom - hud.top,
            gap: Math.min(...row.map(r => hud.top - r.bottom)), plate: row.filter(r => overlap(r, hud)).length,
            primary: primary ? { shown: visible(primary), covered: overlap(box(primary), hud) } : null };
        });
        if (phone) {
          if (m.primary && (!m.primary.shown || m.primary.covered)) findings.push(`${where}: arket täcker den aktiva ringen`);
          if (m.plate) findings.push(`${where}: arket täcker ${m.plate} delar av raden`);
          continue;
        }
        // One row on a computer (G10): saldo, chips, the possible actions, the side bets, Redo and the settings.
        if (viewport.width >= 1440 && m.hudHeight > 96) findings.push(`${where}: konsolen är ${m.hudHeight} px hög, inte en rad`);
        // Today's scene ended at the console's top: the dealer is at least as large as then.
        if (m.scene < viewport.height - m.hudHeight - .5) findings.push(`${where}: scenen ${m.scene} px är lägre än fönstret minus konsolen`);
        // Under the scene (the scene gave way to the console's top) the row's distance is the placement's; covering it never is.
        if ((m.mode === 'over' && m.gap < 16 - .5) || m.plate) findings.push(`${where}: konsolen ligger ${Math.round(m.gap)} px från raden och täcker ${m.plate}`);
        if (plane === 'v2') grown[`${viewport.width}x${viewport.height}`] = Math.min(grown[`${viewport.width}x${viewport.height}`] ?? Infinity, m.scene - (viewport.height - m.hudHeight));
      }
      await context.close();
    }
  }
  assert.deepEqual(findings, []);
  // Placement v2 leaves room below its row at every size: the scene fills the window, the console's whole height in under it.
  for (const [size, gain] of Object.entries(grown)) assert.ok(gain >= 89.5, `${size}: scenen når ${gain} px in under konsolen, inte hela vägen`);
  assert.deepEqual(Object.keys(grown).sort(), ['1280x960', '1440x900', '1920x1080', '2602x1734']);
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// G8: the scene stands still between the phases. Production preview of the console (11 Nov 2026, 1440x900): a full
// betting row and a command's notice ("Väntar på bordets bekräftelse…") broke the console into two lines, 90 → 135 px;
// the view keeps the tallest console per window size, so the decision kept 135 px and the dealer and the table moved
// about 35 px up. Here a full row (two own boxes, Alla egna, the side bets, Redo with its countdown, six chips, a long
// balance) presses Redo and waits for the table's confirmation, then the deal, the decision and the outcome follow with
// their cards on the table. The scene, the dealer plane, the console (and a phone's ring reach) stay where they were.
test('Chrome scene stands still: the bets, a command on its way, the deal, the decision and the outcome at 1440, 1920, 1366 and 390 px', { skip, timeout: 240000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  const own = [2, 3], stakes = { 2: { main: 1 }, 3: { main: 1 } }, settings = { chips: [1, 5, 10, 25, 50, 100], limits: { min: 1, max: 500, sideMax: 100 } };
  const hands = own.map((box, i) => ({ box, stake: 1, cards: [{ r: '10', s: 'S', shoeDraw: 2 + i }, { r: '6', s: 'H', shoeDraw: 5 + i }] })), dealer = [{ r: '10', s: 'D', shoeDraw: 4 }];
  const round = (phase, extra = {}) => ({ id: 'round-a', phase, active: 1, holeDraw: 20, hands, dealer, legalActions: phase === 'decisions' ? ['hit', 'stand', 'double'] : [], ...extra });
  const snapshot = (version, values) => { const s = tableSnapshot({ version, own, bets: stakes, settings, ...values }); s.me.available = 985.5; return s; };
  const findings = [];
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }, { width: 1366, height: 768 }, { width: 390, height: 844 }]) {
    const { page, context, show, delay, replyVersion } = await fixture.open(viewport, { plane: 'v2' });
    const where = `${viewport.width}x${viewport.height}`, phone = viewport.width < 861;
    // The scene may give way (a resize each); it settles within a few frames.
    const settle = () => page.evaluate(async () => { for (let i = 0; i < 6; i++) await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); });
    const place = () => page.evaluate(() => {
      const r = node => { const b = document.querySelector(node).getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map(value => Math.round(value * 2) / 2); };
      const plane = window.fixture.referencePlane(), dealer = plane.dealerPlane;
      return { scene: r('#scene'), dealer: [dealer.x, dealer.y, dealer.scale * 1000].map(value => Math.round(value * 2) / 2), console: r('#hud-bottom'),
        reach: parseFloat(document.getElementById('seats').style.getPropertyValue('--seat-reach')) || 0 };
    });
    const seen = [];
    const record = async (label, cards) => { if (cards !== undefined) await page.evaluate(value => window.fixture.cards(value), cards); await settle(); seen.push([label, await place()]); };
    const s = snapshot(2, {}); s.deadline = Date.now() + 20000; await show(s); await record('insats');
    // Redo is sent and confirmed; the table's snapshot has not come yet, so the notice stands in the console.
    await replyVersion(3); await delay(0);
    await page.locator('#deal-now').click();
    await page.waitForFunction(() => /bekräftelse/.test(document.getElementById('shared-room-status').textContent));
    await record('kommando på väg');
    await show(snapshot(3, { phase: 'round', plan: { turnAt: Date.now() + 60000, endAt: Date.now() + 60000 }, round: round('dealing') }));
    await record('given', round('dealing'));
    const turn = snapshot(4, { phase: 'round', plan: { turnAt: Date.now() - 1000, endAt: Date.now() - 500 }, round: round('decisions') }); turn.actionDeadline = Date.now() + 18000;
    await show(turn); await record('beslut', turn.round);
    assert.equal(await page.locator('#actions-top [data-act="hit"]').isVisible(), true, `${where}: the decision is on screen`);
    const outcome = snapshot(5, { phase: 'settled', plan: { turnAt: Date.now() - 3000, endAt: Date.now() - 1000 },
      lastSettlement: { roundId: 'round-a', returned: 2, currency: 'USD', hands: own.map(box => ({ box })) }, round: round('settled', { dealer: [...dealer, { r: '7', s: 'C', shoeDraw: 20 }] }) });
    await show(outcome); await record('utfall', outcome.round);
    assert.ok(await page.locator('#local-card-overlay .playing-card').count() >= 5, `${where}: the cards lie on the table`);
    const [[, first]] = seen;
    for (const [label, at] of seen.slice(1)) {
      for (const key of ['scene', 'dealer', 'reach']) if (JSON.stringify(at[key]) !== JSON.stringify(first[key])) findings.push(`${where} ${label}: ${key} ${JSON.stringify(first[key])} → ${JSON.stringify(at[key])}`);
      // A computer's console keeps one height in every phase; a phone's sheet is shorter in a round and never taller.
      if (phone ? at.console[3] > first.console[3] : at.console[3] !== first.console[3]) findings.push(`${where} ${label}: konsolen ${first.console[3]} → ${at.console[3]} px`);
    }
    if (!phone && first.console[3] > 96) findings.push(`${where}: konsolen är ${first.console[3]} px, inte en rad`);
    await context.close();
  }
  assert.deepEqual(findings, []);
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// Utseende and Musik open as panels over the felt above the console. A panel left open when the betting window ends
// would cover the round's cards, spots and totals of the boxes on its side: the round closes it, and focus inside it
// goes to its own button.
test('Chrome console panels: an open Musik panel closes when the betting window ends, so it covers no card, also in a phone\'s Mer', { skip, timeout: 120000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  // A phone's panel opens in Mer, down over the table.
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }, { width: 390, height: 844 }]) {
    const { page, context, show } = await fixture.open(viewport, { plane: 'v2' });
    const where = `${viewport.width}x${viewport.height}`, own = [5, 6], bets = { 5: { main: 25 }, 6: { main: 25 } };
    await show(tableSnapshot({ version: 2, own, bets }));
    if (viewport.width < 861) await page.getByLabel('Fler bordskontroller', { exact: true }).click();
    await page.locator('#table-music > summary').click();
    await page.locator('#table-music .tc-music-tracks button').nth(2).focus();
    assert.equal(await page.evaluate(() => document.getElementById('table-music').open), true, `${where}: Musik is open in the betting window`);
    const turn = decision(own, 3); turn.round.active = 1; turn.actionDeadline = Date.now() + 15000;
    await show(turn); await page.evaluate(round => window.fixture.cards(round), turn.round);
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert.deepEqual(await page.evaluate(() => [document.getElementById('table-music').open, document.activeElement === document.querySelector('#table-music > summary')]), [false, true], `${where}: the round closes the panel and focus stays on Musik`);
    assert.deepEqual((await page.evaluate(measureLayout)).filter(finding => / täcker /.test(finding)), [], `${where}: nothing covers the cards`);
    await context.close();
  }
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// Review of #1225 (findings 1 and 3): on a phone whose boxes reach into the sheet during a round, the deciding box's spot
// rises above the sheet, 16 px clear of it, and stays visible; the other covered spots step aside, and the stake stays
// on screen in the decision's head.
test('Chrome phone sheet: the deciding box stays visible above the sheet when the boxes reach into it', { skip, timeout: 120000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  const { page, context, show } = await fixture.open({ width: 390, height: 844 }, { plane: 'phonelow' });
  const findings = [];
  for (const active of [0, 1, 2]) {
    const s = decision([1, 3, 5], 2 + active); s.round.active = active; await show(s);
    for (let i = 0; i < 4; i++) await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    const m = await page.evaluate(() => {
      const hud = document.getElementById('hud-bottom').getBoundingClientRect(), join = document.querySelector('#seats .seat.primary .seat-shared-join');
      const r = join?.getBoundingClientRect(), others = [...document.querySelectorAll('#seats .seat:not(.primary) .seat-shared-join')].map(node => node.getBoundingClientRect());
      const timer = document.getElementById('shared-room-timer');
      return { shown: Boolean(join?.checkVisibility({ visibilityProperty: true })), bottom: r?.bottom, top: hud.top,
        stake: timer.checkVisibility() && /insats 25 USD/.test(timer.textContent),
        reached: others.some(o => o.bottom > hud.top) || r?.bottom > hud.top - 6.5 };
    });
    if (!m.shown || !(m.bottom <= m.top - 16 + .5)) findings.push(`ruta ${[1, 3, 5][active] + 1}: ${JSON.stringify(m)}`);
    if (!m.stake) findings.push(`ruta ${[1, 3, 5][active] + 1}: insatsen syns inte i beslutets huvud`);
    if (!m.reached) findings.push(`ruta ${[1, 3, 5][active] + 1}: raden når inte arket, provet prövar inget`);
  }
  await context.close();
  assert.deepEqual(findings, []);
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// Spelkonsolen (Jakob 11 Nov 2026): a button is there only when it does something, a computer's console is one row of
// about 90 px in each of the five themes, a standing phone's is three rows, and its top bar is one row also at 360 px.
// A button that leaves hands keyboard focus on instead of dropping it to the page.
test('Chrome console: only the buttons that do something, one row on a computer in all five themes, three rows and one top row on a phone', { skip, timeout: 240000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  const frames = page => page.evaluate(async () => { for (let i = 0; i < 4; i++) await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); });
  // The words of the console's shown buttons, left to right, top to bottom; a chip counts once as "marker".
  const shownButtons = page => page.evaluate(() => { const seen = new Set();
    return [...document.querySelectorAll('#hud-bottom button, #hud-bottom summary')].filter(node => node.checkVisibility({ visibilityProperty: true }))
      .map(node => ({ r: node.getBoundingClientRect(), name: node.classList.contains('chip') ? 'marker' : node.getAttribute('aria-label') ?? node.textContent.trim() }))
      .sort((a, b) => Math.abs(a.r.top + a.r.height / 2 - b.r.top - b.r.height / 2) > 12 ? a.r.top - b.r.top : a.r.left - b.r.left)
      .map(item => item.name.replace(/^Musik: .*/, 'Musik')).filter(name => !seen.has(name) && seen.add(name)); });
  // The console's rows: its controls' centres, counted in bands of 34 px from its top (a row is 44 to 60 px high).
  const rows = page => page.evaluate(() => { const top = document.getElementById('hud-bottom').getBoundingClientRect().top;
    const bands = [...document.querySelectorAll('#hud-bottom button, #hud-bottom summary')]
      .filter(node => node.checkVisibility({ visibilityProperty: true })).map(node => { const r = node.getBoundingClientRect(); return Math.floor((r.top + r.height / 2 - top) / 34); });
    return new Set(bands).size; });
  const hud = page => page.evaluate(() => Math.round(document.getElementById('hud-bottom').getBoundingClientRect().height));
  const empty = tableSnapshot({ version: 2, own: [3] });
  const staked = (version, own = [3]) => tableSnapshot({ version, own, bets: { 3: { main: 25 } } });
  const again = tableSnapshot({ version: 5, own: [3] }); again.me.lastSettlement = { roundId: 'r0', returned: 0, currency: 'USD', hands: [{ box: 3 }] };

  for (const viewport of [{ width: 1440, height: 900 }, { width: 1920, height: 1080 }]) {
    const { page, context, show } = await fixture.open(viewport, { plane: 'v2' });
    const where = `${viewport.width}x${viewport.height}`;
    await show(tableSnapshot({ version: 1 }));
    assert.deepEqual(await shownButtons(page), ['Fyll på demosaldo', 'marker', 'Musik'], `${where}: a viewer has the chips to look at and nothing to press but the top-up and Musik`);
    await show(empty);
    assert.deepEqual(await shownButtons(page), ['Fyll på demosaldo', 'marker', 'Släpp satsningsruta 4', 'Musik'], `${where}: nothing laid, so no Ångra, Dubbla, Rensa or Redo`);
    assert.match(await page.locator('#banner').textContent(), /lägg marker/);
    await show(staked(3));
    assert.deepEqual(await shownButtons(page), ['Fyll på demosaldo', 'Ångra', 'marker', 'Dubbla', 'Rensa', 'Satsningsruta 4, par, 0 USD', 'Satsningsruta 4, 21 plus 3, 0 USD', 'Släpp satsningsruta 4', 'Redo', 'Musik'], `${where}: a stake brings its buttons, in the row's order`);
    assert.ok(await hud(page) <= 96, `${where}: one row (${await hud(page)} px)`); assert.equal(await rows(page), 1, `${where}: every control on one line`);
    // The settings are the row's last items; Redo is the only filled control (R1).
    assert.equal(await page.evaluate(() => { const fill = node => getComputedStyle(node).backgroundImage !== 'none' && !/rgba\(255, 255, 255/.test(getComputedStyle(node).backgroundImage);
      return [...document.querySelectorAll('#hud-bottom button:not(.chip)')].filter(node => node.checkVisibility() && fill(node)).map(node => node.id).join(); }), 'deal-now', `${where}: one primary button`);
    // Rensa leaves with the last chip: focus goes to the chosen chip, never to the page, and no key there moves money.
    await page.locator('#clear-btn').focus();
    await show(tableSnapshot({ version: 4, own: [3] }));
    assert.equal(await page.evaluate(() => document.activeElement?.classList.contains('chip') && document.activeElement.classList.contains('sel')), true, `${where}: focus moves to the chosen chip when Rensa leaves`);
    await show(again);
    assert.deepEqual(await shownButtons(page), ['Fyll på demosaldo', 'marker', 'Upprepa', 'Släpp satsningsruta 4', 'Musik'], `${where}: a previous round and an empty window bring Upprepa`);
    await show(staked(6, [2, 3]));
    assert.ok((await shownButtons(page)).includes('Alla egna insatsrutor'), `${where}: a second own box brings Alla egna`);
    assert.ok(await hud(page) <= 96, `${where}: still one row with Alla egna (${await hud(page)} px)`);
    // The five themes: the same row, nothing covered, and the theme's own accent on Redo.
    const accents = new Set();
    for (const theme of ['scout', 'noir', 'smaragd', 'bordeaux', 'midnatt']) {
      await page.evaluate(value => { document.documentElement.dataset.consoleTheme = value; }, theme); await frames(page);
      assert.ok(await hud(page) <= 96, `${where} ${theme}: one row`);
      assert.deepEqual(await page.evaluate(measureLayout), [], `${where} ${theme}: no control covers another`);
      accents.add(await page.evaluate(() => getComputedStyle(document.getElementById('deal-now')).backgroundImage));
    }
    assert.equal(accents.size, 5, `${where}: each theme paints Redo in its own accent`);
    for (const skin of ['klassisk', 'kasino', 'lyx', 'modern', 'neon']) {
      await page.evaluate(value => { document.documentElement.dataset.chipSkin = value; }, skin); await frames(page);
      assert.deepEqual(await page.evaluate(measureLayout), [], `${where} ${skin}: the chips fit their tray`);
    }
    // The decision: the ring, the hand against the dealer's card and the actions the server allows, Ta kort the primary one.
    const turn = decision([3], 7); turn.round.hands[0].stake = 25; turn.actionDeadline = Date.now() + 12000; await show(turn);
    assert.deepEqual(await shownButtons(page), ['Fyll på demosaldo', 'Stanna', 'Dubbla', 'Ta kort', 'Musik'], `${where}: the allowed actions, Ta kort last`);
    assert.match(await page.locator('#shared-room-timer').textContent(), /^Ruta 4Din tur · 17\d+ s kvarmot dealerns 9 · insats 25 USD$/);
    assert.ok(await hud(page) <= 96, `${where}: the decision keeps the row's height`);
    // A paused player may only stand (G6): the other actions are not there, also not as closed buttons.
    const paused = decision([3], 8); paused.round.hands[0].stake = 25; paused.actionDeadline = Date.now() + 12000; paused.me.pausedUntil = Date.now() + 86400000; await show(paused);
    assert.deepEqual(await shownButtons(page), ['Fyll på demosaldo', 'Stanna', 'Musik'], `${where}: a paused player has Stanna only`);
    await context.close();
  }

  for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 800 }]) {
    const { page, context, show } = await fixture.open(viewport, { plane: 'v2' });
    const where = `${viewport.width}x${viewport.height}`;
    await show(staked(2));
    assert.deepEqual(await shownButtons(page), ['Satsningsruta 4, par, 0 USD', 'Satsningsruta 4, 21 plus 3, 0 USD', 'Släpp satsningsruta 4', 'marker', 'Ångra', 'Dubbla', 'Rensa', 'Redo'], `${where}: three rows, in order`);
    assert.equal(await rows(page), 3, `${where}: the wallet and side bets, the chips, the buttons and Redo`);
    assert.ok(await hud(page) <= 190, `${where}: the sheet is ${await hud(page)} px`);
    assert.match(await page.locator('#wallet').innerText(), /SALDO\s+1\s000 USD demo\s+RUTA 4\s+25 USD/i, `${where}: the balance and the chosen box's stake`);
    // The top bar: one row, four round buttons, nothing outside the screen.
    const top = await page.evaluate(() => { const box = node => node.getBoundingClientRect();
      const buttons = ['#sound-btn', '#table-music-toggle', '.room-chat-toggle', '#shared-room-menu-toggle'].map(selector => box(document.querySelector(selector)));
      const title = box(document.getElementById('table-profile')), badge = box(document.querySelector('#game-title .ai-badge')), limits = box(document.getElementById('limits'));
      return { height: box(document.getElementById('hud-top')).height, centres: buttons.map(r => Math.round(r.top + r.height / 2)), sizes: buttons.map(r => [Math.round(r.width), Math.round(r.height)]),
        right: Math.max(...buttons.map(r => r.right)), left: Math.min(...buttons.map(r => r.left)), title: [title.width > 40, title.right <= Math.min(...buttons.map(r => r.left))],
        badge: badge.width > 30 && badge.bottom <= box(document.getElementById('hud-top')).bottom, limits: limits.width > 20, scroll: document.documentElement.scrollWidth - innerWidth }; });
    assert.ok(top.height <= 64, `${where}: the top bar is one row (${top.height} px)`);
    assert.equal(new Set(top.centres).size, 1, `${where}: the four buttons share one line`);
    for (const [width, height] of top.sizes) assert.ok(width >= 40 && height >= 44, `${where}: a top button is ${width} x ${height} px`);
    assert.deepEqual([top.title, top.badge, top.limits, top.right <= viewport.width, top.scroll <= 0], [[true, true], true, true, true, true], `${where}: the name, the badge and the limits stand left of the buttons`);
    assert.deepEqual(await page.evaluate(measureLayout), [], `${where}: no control covers another`);
    // Utseende and Musik, the pause, the lobby and the top-up live in Mer.
    await page.getByLabel('Fler bordskontroller', { exact: true }).click();
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.shared-room-menu-panel > *')].filter(node => node.checkVisibility()).map(node => node.id || node.className.split(' ').at(-1))),
      ['shared-room-lobby', 'shared-room-button', 'pitboss', 'add-funds', 'tc-settings'], `${where}: Mer`);
    await page.locator('#table-music > summary').click();
    assert.equal(await page.locator('#table-music .tc-music-tracks button').first().isVisible(), true, `${where}: Musik opens in place`);
    await page.locator('#table-music .tc-music-tracks button').nth(1).click();
    assert.equal(await page.locator('#shared-room-menu').evaluate(node => node.open), true, `${where}: a choice in Musik keeps Mer open`);
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    // The decision: the ring and the hand, then at most four large buttons in one row.
    const turn = decision([3], 3); turn.round.legalActions = ['hit', 'stand', 'double', 'split']; turn.round.hands[0].stake = 25; await show(turn);
    assert.deepEqual(await shownButtons(page), ['Stanna', 'Dubbla', 'Dela', 'Ta kort'], `${where}: the allowed actions`);
    assert.equal(await rows(page), 1, `${where}: one row of actions`);
    assert.ok(await page.evaluate(() => document.getElementById('shared-room-timer').getBoundingClientRect().bottom <= document.getElementById('actions-top').getBoundingClientRect().top), `${where}: the head stands above the actions`);
    assert.match(await page.locator('#shared-room-timer').textContent(), /^Ruta 4Din tur · 17.*mot dealerns 9 · insats 25 USD$/, `${where}: the hand against the dealer's card`);
    const sizes = await page.locator('#actions-top button:visible').evaluateAll(nodes => nodes.map(node => { const r = node.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
    for (const [width, height] of sizes) assert.ok(width >= 64 && height >= 52, `${where}: a decision button is ${width} x ${height} px`);
    assert.deepEqual(await page.evaluate(measureLayout), [], `${where}: the decision covers nothing`);
    await context.close();
  }
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// Jakob 11 Nov 2026: the console is frosted glass over the scene. The glass is a blurred still of the scene behind the
// console, taken once and again only when the scene or the window changes; it is never a backdrop filter over the film,
// which would be painted again in every frame.
test('Chrome console glass: a still of the scene behind the console, taken once and renewed on a resize, never a backdrop filter', { skip, timeout: 120000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const { page, context, show } = await fixture.open(viewport, { plane: 'v2' });
    const where = `${viewport.width}x${viewport.height}`;
    const glass = () => page.evaluate(() => { const hud = document.getElementById('hud-bottom'), canvas = hud.querySelector('.tc-glass canvas'), style = getComputedStyle(hud);
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data; let sum = 0; for (let i = 0; i < data.length; i += 97) sum = (sum * 31 + data[i]) >>> 0;
      return { on: hud.dataset.glass ?? null, tone: Number(hud.style.getPropertyValue('--tc-glass-tone')), width: canvas.width, height: canvas.height, sum,
        backdrop: [style.backdropFilter, style.webkitBackdropFilter].filter(value => value && value !== 'none'), shown: getComputedStyle(hud.querySelector('.tc-glass')).visibility }; });
    await show(tableSnapshot({ version: 1, own: [3], bets: { 3: { main: 25 } } }));
    await page.waitForTimeout(600);
    // The fixture draws no scene: without a picture to read, the console keeps its plain tone and shows no glass.
    assert.deepEqual([(await glass()).on, (await glass()).shown, (await glass()).backdrop], [null, 'hidden', []], `${where}: no scene, no glass, no backdrop filter`);
    // A scene appears (the composed film's canvas, here a drawn room with a light floor at its lower edge).
    const paint = floor => page.evaluate(floor => { const scene = document.getElementById('scene'); document.querySelector('.presentation-composed-film')?.remove();
      const canvas = document.createElement('canvas'); canvas.className = 'presentation-composed-film'; const box = scene.getBoundingClientRect(); canvas.width = Math.round(box.width); canvas.height = Math.round(box.height);
      const ctx = canvas.getContext('2d'), g = ctx.createLinearGradient(0, 0, 0, canvas.height); g.addColorStop(0, '#1b2430'); g.addColorStop(.7, '#2c4a35'); g.addColorStop(1, floor); ctx.fillStyle = g; ctx.fillRect(0, 0, canvas.width, canvas.height);
      scene.prepend(canvas); }, floor);
    await paint('#3a2f28');
    await page.waitForFunction(() => document.getElementById('hud-bottom').dataset.glass === 'on');
    const dark = await glass();
    assert.deepEqual([dark.on, dark.shown, dark.backdrop], ['on', 'visible', []], `${where}: the glass shows, without a backdrop filter`);
    assert.ok(dark.width <= viewport.width / 4 && dark.height <= 60, `${where}: a small still (${dark.width} x ${dark.height} px)`);
    // Nothing is drawn again while the table stands still.
    await page.waitForTimeout(4200);
    const still = await glass(); assert.equal(still.sum, dark.sum, `${where}: the still is not redrawn frame by frame`);
    // A lighter floor (another background) is read again and toned down further, so the text keeps its contrast.
    await paint('#efe6d6');
    await page.waitForFunction(sum => { const canvas = document.querySelector('#hud-bottom .tc-glass canvas'), data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let next = 0; for (let i = 0; i < data.length; i += 97) next = (next * 31 + data[i]) >>> 0; return next !== sum; }, dark.sum);
    const light = await glass();
    assert.ok(light.tone > dark.tone, `${where}: a light floor is toned down more (${light.tone} vs ${dark.tone})`);
    // A new window size takes a new still at the console's new size.
    await page.setViewportSize({ width: viewport.width + 120, height: viewport.height });
    await page.waitForFunction(width => document.querySelector('#hud-bottom .tc-glass canvas').width !== width, light.width);
    assert.equal((await glass()).on, 'on', `${where}: the glass follows the resize`);
    // The real film is drawn with WebGL at its own pace, and its picture is gone once a frame is shown: the still is
    // taken inside a frame in which the film drew (here a green film that draws every third frame).
    const webgl = await page.evaluate(() => { const scene = document.getElementById('scene'); document.querySelector('.presentation-composed-film')?.remove();
      const canvas = document.createElement('canvas'); canvas.className = 'presentation-composed-film'; const box = scene.getBoundingClientRect(); canvas.width = Math.round(box.width); canvas.height = Math.round(box.height);
      const gl = canvas.getContext('webgl', { alpha: false, antialias: false, premultipliedAlpha: true }); if (!gl) return false;
      let frame = 0; const draw = () => { if (!canvas.isConnected) return; if (frame++ % 3 === 0) { gl.clearColor(.1, .7, .2, 1); gl.clear(gl.COLOR_BUFFER_BIT); } requestAnimationFrame(draw); };
      requestAnimationFrame(draw); scene.prepend(canvas); return true; });
    if (webgl) {
      await page.waitForFunction(() => { const canvas = document.querySelector('#hud-bottom .tc-glass canvas'), [r, g, b] = canvas.getContext('2d').getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data;
        return g > 120 && g > r * 2 && g > b * 2; });
      assert.equal((await glass()).on, 'on', `${where}: the glass reads a film drawn with WebGL`);
    }
    await context.close();
  }
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// Review of the console (11 Nov 2026): a button that came or left moved the others, so a fast second tap pressed something
// else. Ångra stood before the chips and moved the rack about 56 px when the first chip was laid or the last one taken
// back, so a second tap chose another chip; after Upprepa, Dubbla stood partly where Upprepa had been, so a second tap
// after the table's confirmation doubled the stakes. In the betting window the chips now stand still and each action
// (Ångra, Dubbla, Upprepa, Alla egna, Rensa, Redo, and the chosen box's side bets and Släpp ruta) keeps a place that no
// other one takes, at every size, and the console keeps its height (one row of 90 px on a computer).
test('Chrome console places: the chips stand still and no action comes to another\'s place, from no stake through Dubbla, Ångra, Upprepa and Redo, at six sizes', { skip, timeout: 300000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  const ACTIONS = { 'Ångra': '#undo-btn', Dubbla: '#double-btn', Upprepa: '#max-btn', 'Alla egna': '#all-sides', Rensa: '#clear-btn', Redo: '#deal-now',
    Par: '#shared-room-dock .seat-shared-bet-pp', '21+3': '#shared-room-dock .seat-shared-bet-tp', 'Släpp': '#shared-room-dock .seat-shared-leave' };
  const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const findings = [], heights = {};
  for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 800 }, { width: 844, height: 390 }, { width: 1280, height: 720 }, { width: 1440, height: 900 }, { width: 1920, height: 1080 }]) {
    for (const own of [[3], [2, 3]]) {
      const { page, context, show } = await fixture.open(viewport, { plane: 'v2' });
      const where = `${viewport.width}x${viewport.height} ${own.length === 1 ? 'en ruta' : 'två rutor'}`;
      // The balance and the stakes move together, as the server's reservations do (available = balance - open stakes).
      const lastSettlement = { roundId: 'r0', returned: 0, currency: 'USD', hands: own.map(box => ({ box })) };
      const step = (version, main, ready = false) => { const s = tableSnapshot({ version, own, bets: Object.fromEntries(own.map(i => [i, { main }])), lastSettlement });
        s.me.available = 1000 - main * own.length; if (main > 0) s.deadline = Date.now() + 20000; if (ready) s.players[0].ready = true; return s; };
      const steps = [['tittare', tableSnapshot({ version: 1 })], ['ingen insats', step(2, 0)], ['första marken', step(3, 5)], ['Dubbla', step(4, 10)],
        ['Ångra till noll', step(5, 0)], ['Upprepa', step(6, 5)], ['Redo', step(7, 5, true)]];
      const seen = [];
      for (const [label, snapshot] of steps) {
        await show(snapshot);
        seen.push([label, await page.evaluate(actions => {
          const box = node => { const r = node.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
          const shown = Object.fromEntries(Object.entries(actions).flatMap(([name, selector]) => { const node = document.querySelector(selector);
            return node?.checkVisibility({ visibilityProperty: true }) ? [[name, box(node)]] : []; }));
          return { chips: [...document.querySelectorAll('#chips .chip')].map(box), shown, console: Math.round(document.getElementById('hud-bottom').getBoundingClientRect().height) };
        }, ACTIONS)]);
      }
      // The steps press what the review pressed: each one shows the actions it is about.
      const names = label => Object.keys(seen.find(([name]) => name === label)[1].shown).filter(name => !['Par', '21+3', 'Släpp'].includes(name));
      const two = own.length > 1 ? ['Alla egna'] : [];
      assert.deepEqual(names('ingen insats'), ['Upprepa', ...two], `${where}: nothing laid, a previous round`);
      assert.deepEqual(names('första marken'), ['Ångra', 'Dubbla', ...two, 'Rensa', 'Redo'], `${where}: a stake`);
      assert.deepEqual(names('Ångra till noll'), ['Upprepa', ...two], `${where}: back to nothing`);
      assert.deepEqual(names('Redo'), ['Rensa'], `${where}: a ready player keeps Rensa`);
      const [, first] = seen[0];
      for (const [index, [label, at]] of seen.entries()) {
        if (JSON.stringify(at.chips) !== JSON.stringify(first.chips)) findings.push(`${where} ${label}: markerna flyttade (${Math.round(first.chips[0].left)},${Math.round(first.chips[0].top)} → ${Math.round(at.chips[0].left)},${Math.round(at.chips[0].top)})`);
        if (at.console !== first.console) findings.push(`${where} ${label}: konsolen ${first.console} → ${at.console} px`);
        if (!index) continue;
        const [before, was] = seen[index - 1];
        for (const [name, r] of Object.entries(at.shown)) for (const [other, o] of Object.entries(was.shown))
          if (name !== other && overlap(r, o)) findings.push(`${where} ${before} → ${label}: ${name} står där ${other} stod`);
          else if (name === other && JSON.stringify(r) !== JSON.stringify(o)) findings.push(`${where} ${before} → ${label}: ${name} flyttade`);
      }
      heights[`${viewport.width}x${viewport.height}`] = first.console;
      if (viewport.width >= 1440 && first.console > 96) findings.push(`${where}: konsolen är ${first.console} px, inte en rad`);
      await context.close();
    }
  }
  assert.deepEqual(findings, []);
  t.diagnostic(`konsolens höjd: ${JSON.stringify(heights)}`);
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// Where the console still changes as a whole, a button that comes to a place where another stood takes no press for its
// first 400 ms: the decision's Ta kort, where the betting window's chips and actions stood, never takes a tap meant for
// them. A screen reader hears the console's new actions, and the console's muted text keeps 4.5:1 over a white scene
// before the glass's still is there (R5).
test('Chrome console changes: a button in another\'s place waits 400 ms, a screen reader hears the actions, the muted text keeps its contrast without the glass', { skip, timeout: 120000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const { page, context, show } = await fixture.open(viewport, { plane: 'v2' });
    const where = `${viewport.width}x${viewport.height}`, own = [3];
    await show(tableSnapshot({ version: 2, own }));
    // The console's polite line names the actions it shows now.
    await show(tableSnapshot({ version: 3, own, bets: { 3: { main: 5 } } }));
    assert.equal(await page.locator('#shared-room-console-said').textContent(), 'I konsolen: Ångra, Dubbla, Rensa och Redo.', `${where}: the screen reader hears the new actions`);
    assert.equal(await page.locator('#shared-room-console-said').getAttribute('aria-live'), 'polite');
    const stood = await page.evaluate(() => [...document.querySelectorAll('#hud-bottom :is(button, summary)')].filter(node => node.checkVisibility({ visibilityProperty: true }))
      .map(node => { const r = node.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; }));
    // The decision, pushed without waiting for the console to settle, as a player's second tap would come.
    await page.evaluate(value => window.fixture.push(value), decision(own, 4));
    await page.waitForFunction(() => window.fixture.app.controller.state.snapshot?.version === 4);
    await page.evaluate(() => new Promise(done => requestAnimationFrame(done)));
    const hit = await page.locator('#actions-top [data-act="hit"]').boundingBox(), centre = [hit.x + hit.width / 2, hit.y + hit.height / 2];
    assert.ok(stood.some(r => Math.min(r.right, hit.x + hit.width) - Math.max(r.left, hit.x) > 1 && Math.min(r.bottom, hit.y + hit.height) - Math.max(r.top, hit.y) > 1),
      `${where}: Ta kort comes where a betting button stood, so the test proves something`);
    const sent = () => page.evaluate(() => window.fixture.sent.length), before = await sent();
    await page.mouse.click(...centre);
    await page.evaluate(() => new Promise(done => setTimeout(done, 50)));
    assert.equal(await sent(), before, `${where}: a tap in the first 400 ms presses nothing`);
    await page.waitForFunction(() => !document.querySelector('#hud-bottom [data-settling]'), null, { timeout: 1000 });
    await page.mouse.click(...centre);
    await page.waitForFunction(count => window.fixture.sent.length > count, before);
    assert.equal(await page.evaluate(() => window.fixture.sent.at(-1).action), 'hit', `${where}: then Ta kort takes the tap`);
    assert.equal(await page.locator('#shared-room-console-said').textContent(), 'I konsolen: Stanna, Dubbla och Ta kort.', `${where}: the decision's actions`);
    // R5 before the glass's still: the fixture draws no scene, so the console has its plain tone; over a white scene the
    // muted text of every theme keeps 4.5:1 against it.
    const contrast = await page.evaluate(async () => {
      const lin = c => { c /= 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; };
      const lum = ([r, g, b]) => .2126 * lin(r) + .7152 * lin(g) + .0722 * lin(b);
      const out = {};
      for (const theme of ['scout', 'noir', 'smaragd', 'bordeaux', 'midnatt']) {
        document.documentElement.dataset.consoleTheme = theme; await new Promise(done => requestAnimationFrame(done));
        const hud = document.getElementById('hud-bottom'), tone = [...getComputedStyle(hud).backgroundImage.matchAll(/rgba\(10, 11, 13, ([\d.]+)\)/g)].map(m => Number(m[1]));
        const muted = getComputedStyle(document.querySelector('#wallet label')).color.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number);
        const alpha = Math.min(...tone), ground = [10, 11, 13].map(c => alpha * c + (1 - alpha) * 255);
        out[theme] = { glass: hud.dataset.glass ?? null, tones: tone.length, ratio: Math.round((lum(muted) + .05) / (lum(ground) + .05) * 100) / 100 };
      }
      return { mode: document.documentElement.dataset.sharedConsole ?? null, themes: out };
    });
    if (viewport.width > 860) assert.equal(contrast.mode, 'over', `${where}: the console lies over the scene`);
    for (const [theme, { glass, tones, ratio }] of Object.entries(contrast.themes)) {
      assert.deepEqual([glass, tones > 0], [null, true], `${where} ${theme}: the plain tone, no still`);
      assert.ok(ratio >= 4.5, `${where} ${theme}: the muted text keeps ${ratio}:1 over a white scene`);
    }
    await context.close();
  }
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});
