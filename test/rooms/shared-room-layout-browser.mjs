// Real Chrome on the built shared-table page (test/rooms/fixtures/shared-room-layout-page.mjs): K04 F12-F15 at the
// sizes where they were found. Every visible control must be the topmost element at its centre, no two controls
// overlap, the status line covers none, and the page never scrolls sideways; with one, two and seven own seats,
// without and with a composition plane, and through a played round with real clicks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openLayoutFixture, tableSnapshot, measureLayout } from './fixtures/shared-room-layout-page.mjs';

const browserModule = process.env.CROUPIER_BROWSER_FIXTURE_MODULE, channel = process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL;
const skip = !browserModule && 'Browser layout NOT RUN: set CROUPIER_BROWSER_FIXTURE_MODULE to installed Playwright.';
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
// the cards land, just below the hand total, in a 16:9, 16:10 and 21:9 window and on a phone (box 4 in the middle of 3-5).
test('Chrome shared-table seat circles: centred under the cards\' box at 16:9, 16:10, 21:9 and on a phone', { skip, timeout: 180000 }, async t => {
  const fixture = await openLayoutFixture(browserModule, { channel });
  t.after(() => fixture.close());
  for (const viewport of [{ width: 1600, height: 900 }, { width: 1280, height: 800 }, { width: 2560, height: 1080 }, { width: 390, height: 844 }]) {
    const { page, context, show } = await fixture.open(viewport, { plane: 'table' });
    await show(decision([3]));
    const where = `${viewport.width}x${viewport.height}`;
    const m = await page.evaluate(() => {
      const box = rect => ({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, x: rect.left + rect.width / 2 });
      const scene = document.getElementById('scene').getBoundingClientRect(), stage = window.fixture.stage();
      return { circle: box(document.querySelector('.seat[data-seat="3"] .seat-shared-join').getBoundingClientRect()),
        total: box(document.querySelector('#local-card-overlay .card-totals [data-seat="4"]').getBoundingClientRect()),
        landing: scene.left + stage.x + 540 * stage.scale };
    });
    assert.ok(Math.abs(m.circle.x - m.landing) <= 1, `${where}: the circle is centred on box 4 (${m.circle.x} vs ${m.landing})`);
    assert.ok(Math.abs(m.total.x - m.landing) <= 1, `${where}: the hand total is centred on box 4`);
    const gap = m.circle.top - m.total.bottom;
    assert.ok(gap >= 6 && gap <= 12, `${where}: the circle is ${gap.toFixed(1)} px below the hand total`);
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

// Spelkonsolen ovanpå scenen (Jakob 8 Nov 2026): on a computer the scene reaches in under the console as far as a 16:9
// picture needs, so the dealer is never smaller than with the console below the scene and larger where the height limits
// the picture. The console's plate, its chips and buttons never cover a betting spot, its side bets' chips, a state word,
// a card or a total: they end 16 px above it, else the scene gives way (placement v2 and a low row). A phone keeps its
// sheet, which never covers the deciding or chosen box's spot.
test('Chrome console over the scene: placement v2 and a low row at five window sizes, nothing under the console, the dealer never smaller', { skip, timeout: 600000 }, async t => {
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
          continue;
        }
        // Today's scene ended at the console's top: the dealer is at least as large as then.
        if (m.scene < viewport.height - m.hudHeight - .5) findings.push(`${where}: scenen ${m.scene} px är lägre än fönstret minus konsolen`);
        if (m.mode === 'over' && (m.gap < 16 - .5 || m.plate)) findings.push(`${where}: konsolen ligger ${Math.round(m.gap)} px från raden och täcker ${m.plate}`);
        if (plane === 'v2') grown[`${viewport.width}x${viewport.height}`] = Math.min(grown[`${viewport.width}x${viewport.height}`] ?? Infinity, m.scene - (viewport.height - m.hudHeight));
      }
      await context.close();
    }
  }
  assert.deepEqual(findings, []);
  // Placement v2 gains where the height limits the picture (16:9 and 16:10) and changes nothing where the width does.
  assert.ok(grown['1920x1080'] > 120 && grown['1440x900'] > 60, `scenen växer: ${JSON.stringify(grown)}`);
  assert.ok(Math.abs(grown['1280x960']) < 1 && Math.abs(grown['2602x1734']) < 1, `scenen orörd: ${JSON.stringify(grown)}`);
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});

// Review of #1225 (findings 1 and 3): on a phone whose boxes reach into the sheet during a round, the deciding box's spot
// rises above the sheet and stays visible; the other covered spots step aside, and the stake stays on screen (the
// wallet, or the decision line when the sheet left its wallet row).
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
      const timer = document.getElementById('shared-room-timer'), after = getComputedStyle(timer, '::after').content;
      return { shown: Boolean(join?.checkVisibility({ visibilityProperty: true })), bottom: r?.bottom, top: hud.top,
        wallet: document.getElementById('wallet').checkVisibility() || (timer.checkVisibility() && after.includes('Insats') && Boolean(timer.dataset.stake)),
        reached: others.some(o => o.bottom > hud.top) || r?.bottom > hud.top - 6.5 };
    });
    if (!m.shown || !(m.bottom <= m.top + .5)) findings.push(`ruta ${[1, 3, 5][active] + 1}: ${JSON.stringify(m)}`);
    if (!m.wallet) findings.push(`ruta ${[1, 3, 5][active] + 1}: insatsen syns varken i saldoraden eller i beslutsraden`);
    if (!m.reached) findings.push(`ruta ${[1, 3, 5][active] + 1}: raden når inte arket, provet prövar inget`);
  }
  await context.close();
  assert.deepEqual(findings, []);
  assert.deepEqual(fixture.unexpected, []); assert.deepEqual(fixture.pageErrors, []);
});
