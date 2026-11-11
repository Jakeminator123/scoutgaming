// Shared table layout rules (K04 F12-F16, K06 O1): where seats stand, which own seat carries the full bet row,
// one decision panel, the stake profile in the heading and the connection sign. The browser layout is proven
// separately in test/rooms/shared-room-layout-browser.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calibration } from '../../packages/presentation/contracts/calibration.mjs';
import { ROOM_LIMIT_PRESETS } from '../../packages/presentation/contracts/room-game-config.mjs';
import { INHERITED_FILM_BANK_ID, registeredFilmedProfileById } from '../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import { LEAVING_TEXT, PAYOUT_LAYERS, PHONE_RING_REACH, SEAT_HALF_PX, SEAT_SPOT_WIDTH, STACK_LAYERS, bettingOptions, bettingSeat, boxOutcomes, chipStack, dealerShowsText, fallbackSeatLayout, handTotalText, outcomeShown, payoutStack, phoneRingReach, primarySeat, SEAT_BOXES, seatSpotWidth, sideOutcomes, sideShown, tableProfileName } from '../../services/game/public/shared-room-layout.mjs';
import { glassTone } from '../../services/game/public/table-console-glass.mjs';
import { compositionAnchorFrames, projectAnchorRects } from '../../packages/presentation/runtime/composition-anchors.mjs';
import { projectTableGamePlane, TOUCH_ROW_PITCH_PX } from '../../packages/presentation/runtime/game-overlay-layout.mjs';
import { defaultBlackjackAutoScale, defaultBlackjackTableGeometry, defaultCompositionSettings } from '../../packages/presentation/contracts/composition-settings.mjs';
import { cardViewDepth } from '../../packages/presentation/contracts/card-view.mjs';
import { mountSharedRoomPresentation } from '../../services/game/public/shared-room-presentation.mjs';
import { nativeRoomMaterialFixture, studioCopyProfile } from '../fixtures/native-room-game-material.mjs';
import { resolveNativeRoomGameMaterial } from '../../packages/presentation/server/native-room-game-material.mjs';
import { createSharedRoomView } from '../../services/game/public/shared-room-view.mjs';
import { createSharedRoomController } from '../../services/game/public/shared-room-controller.mjs';

const roomId = 'room-a', actor = 'alice';
// The standard film bank is no dealer: a dealer (vera-v1) whose frozen studio profile copies the bank's landings stands for it.
const standardBank = registeredFilmedProfileById(INHERITED_FILM_BANK_ID), bankDealer = 'vera-v1', bankMedia = { filmedProfile: studioCopyProfile(bankDealer, 'standard') };
class Element extends EventTarget {
  constructor(tag = 'div') { super(); this.tagName = tag.toUpperCase(); this.children = []; this.dataset = {}; this.attributes = {}; this.hidden = false; this.disabled = false; this.className = ''; this._text = '';
    const styles = new Map(); this.style = { setProperty: (key, value) => styles.set(key, String(value)), getPropertyValue: key => styles.get(key) ?? '', removeProperty: key => styles.delete(key) };
    this.classes = new Set(); this.classList = { add: name => this.classes.add(name), toggle: (name, on) => on ? this.classes.add(name) : this.classes.delete(name) }; }
  set textContent(value) { this._text = String(value); this.children = []; } get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
  setAttribute(name, value) { this.attributes[name] = String(value); } getAttribute(name) { return this.attributes[name] ?? null; } removeAttribute(name) { delete this.attributes[name]; }
  append(...children) { for (const child of children) { child.parentNode?.children && (child.parentNode.children = child.parentNode.children.filter(node => node !== child)); child.parentNode = this; } this.children.push(...children); }
  prepend(...children) { for (const child of children) child.parentNode = this; this.children.unshift(...children); }
  replaceChildren(...children) { this._text = ''; this.children = children; } remove() { this.removed = true; }
  closest(selector) { for (let node = this; node; node = node.parentNode) if (selector === '#' + node.id) return node; return null; }
  click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
}
function snapshot(extra = {}) {
  return { contract: 'blackjack-table/1', roomId, version: 1, presentationVer: 0, configVersion: 'cfg-1', windowId: 'window-1', phase: 'bets', roundId: null, turnSeq: 0,
    owners: Array(7).fill(null), seatGen: Array(7).fill(0), bets: Array.from({ length: 7 }, () => ({ main: 0, pp: 0, tp: 0 })), players: [], deadline: null, actionDeadline: null,
    plan: null, round: null, serverNow: 1000,
    settings: { configVersion: 'cfg-1', language: 'sv', betMs: 20000, actionMs: 15000, limits: { min: 5, max: 2000, sideMax: 200 }, chips: [5, 10, 25, 50, 100, 500], refill: 1000 },
    me: { id: actor, seats: [], memberGen: 0, active: false, available: 1000, currency: 'USD', pausedUntil: 0, insuranceDue: false, lastSettlement: null }, ...extra };
}
const seatedAt = (seats, extra = {}) => snapshot({ owners: Array.from({ length: 7 }, (_, i) => seats.includes(i) ? actor : null),
  players: [{ id: actor, seats, ready: false, leaving: false }], me: { ...snapshot().me, seats, memberGen: 1, active: true }, ...extra });
const everything = { join: true, leave: true, bet: true, undo: true, clear: true, doubleBets: true, allSeats: true, repeat: true, ready: true, insurance: false, next: true, refill: true, pause: true, act: [] };

test('every format shows all seven boxes; the primary own seat is the chosen one, else the first own seat on screen', () => {
  assert.deepEqual(SEAT_BOXES, [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(primarySeat(seatedAt([1, 5]), 5), 5);
  assert.equal(primarySeat(seatedAt([1, 5]), 3, [2, 3, 4, 5]), 5, 'the first own seat on screen when the chosen seat is not own');
  assert.equal(primarySeat(snapshot(), 2), null);
});

// K04 F16: seats follow the room dealer's filmed landings; a dealer without a profile keeps the calibrated row.
test('without a composition plane the seats stand below the filmed landings of the room dealer, else on the calibrated row', () => {
  const moved = { ...standardBank, positions: Object.fromEntries(Object.entries(standardBank.positions).map(([id, p]) => [id, { cx: p.cx * .8 + 108, cy: p.cy }])) };
  const width = 1440, height = 900, scale = height / 1920, x = (width - 1080 * scale) / 2;
  const filmed = fallbackSeatLayout({ width, height, boxes: [0, 1, 2, 3, 4, 5, 6], filmedProfile: moved });
  const row = fallbackSeatLayout({ width, height, boxes: [0, 1, 2, 3, 4, 5, 6] });
  assert.equal(filmed.source, 'filmed-profile'); assert.equal(row.source, 'calibration');
  for (const seat of filmed.seats) {
    const landing = moved.positions[String(seat.box + 1)];
    assert.ok(Math.abs(seat.x - (x + landing.cx * scale)) < 1e-9, 'x is the filmed landing');
    assert.ok(seat.y > landing.cy * scale + calibration.height / 2 * scale, 'the circle sits below the landed card');
  }
  for (const seat of row.seats) assert.ok(Math.abs(seat.x - (x + calibration.positions[String(seat.box + 1)].cx * scale)) < 1e-9);
  assert.deepEqual(filmed.positions, moved.positions, 'the cards land where the seats stand');
  // A phone spreads its seven boxes over the width, each with at least a 44 px touch target, and moves their cards with them.
  const phone = fallbackSeatLayout({ width: 360, height: 640, boxes: [...SEAT_BOXES], filmedProfile: standardBank, compact: true });
  for (let i = 1; i < phone.seats.length; i++) assert.ok(phone.seats[i].x - phone.seats[i - 1].x >= 44 - 1e-9);
  assert.ok(phone.seats[0].x - 22 >= 12 - 1e-9 && phone.seats[6].x + 22 <= 360 - 12 + 1e-9);
  assert.deepEqual(Object.keys(phone.offsets), ['1', '2', '3', '4', '5', '6', '7']); assert.equal(phone.adjusted, true);
});

function presentationDocument({ width = 1440, height = 900 } = {}) {
  const nodes = new Map(['scene', 'table2d'].map(id => [id, new Element()]));
  for (const node of nodes.values()) node.getBoundingClientRect = () => ({ left: 0, top: 0, width, height, right: width, bottom: height });
  const document = { documentElement: new Element('html'), getElementById: id => nodes.get(id), createElement: tag => new Element(tag), querySelector: () => null };
  const window = new EventTarget(); window.matchMedia = () => ({ matches: width <= 860 });
  return { document, window, nodes };
}
async function mountLayout(dealer, composition = null, size, media = {}) {
  const { document, window } = presentationDocument(size);
  let projection, overlay;
  const cards = { restore() {}, sync() {}, clear() {}, show() {}, reveal() {}, close() {}, setProjection: value => { projection = value; } };
  const selection = { presentation: 'local', dealer, localDealer: dealer, operator: 'north', roomId, packageRevision: 1, registeredDealers: [{ id: dealer, label: dealer }] };
  const port = await mountSharedRoomPresentation({ document, window, selection, onReady() {}, onError() {}, createComposition: () => composition,
    loadAdapters: async () => [{ PerformancePlayer: class { dispose() {} } }, { createLocalPresentation: async () => ({ state() {}, start() {}, close() {}, ...media }) },
      { createLocalCardOverlay: (_host, options) => { overlay = options; return cards; } }] });
  const seats = Array.from({ length: 7 }, () => new Element());
  port.layout({ snapshot: seatedAt([3]), focusSeat: null, seats });
  return { port, seats, projection: () => projection, overlay: () => overlay };
}
const mountBank = (composition = null, size) => mountLayout(bankDealer, composition, size, bankMedia);
// The phone row as saved before Bordsstandarden: three seats (boxes 2-4), shown as seven derived from the computer's.
const tableGeometry = auto => ({ tableId: 'table-a', mobile: { cardWidth: .045, dealer: { x: .5, y: .2 }, seats: Array.from({ length: 3 }, (_, i) => ({ card: { x: .3 + .2 * i, y: .3 }, bet: { x: .3 + .2 * i, y: .45 } })), ...auto },
  desktop: { cardWidth: .045, dealer: { x: .5, y: .2 }, seats: Array.from({ length: 7 }, (_, i) => ({ card: { x: .22 + .093 * i, y: .3 }, bet: { x: .22 + .093 * i, y: .45 } })), ...auto } });
const plane = auto => ({ referencePlane: () => ({ tableGeometry: tableGeometry(auto), rect: { x: 0, y: 450, width: 1440, height: 450 }, dealerPlane: { x: 420, y: -40, scale: .55 } }),
  onGeometryChange: () => () => {}, setBackground() {}, setTable() {}, close() {} });

test('desktop seats stand on the filmed landings of an automatic table, on Admin\'s drawn boxes of a manual one, else the profile or row', async () => {
  // Automatic landing and chips: the dealer plane carries the film's landing to each seat.
  const automatic = await mountBank(plane({ autoScale: { landing: true, cardSize: true, chips: true } }));
  for (const [box, node] of automatic.seats.entries())
    assert.equal(Number.parseFloat(node.style.left), 420 + standardBank.positions[String(box + 1)].cx * .55, `seat ${box + 1} on its filmed landing`);
  automatic.port.close();
  // Manual geometry: Admin placed the bets on the table art's drawn boxes.
  const manual = await mountBank(plane({}));
  for (const [box, node] of manual.seats.entries()) assert.ok(Math.abs(Number.parseFloat(node.style.left) - (.22 + .093 * box) * 1440) < 1e-6, `seat ${box + 1} on its drawn box`);
  manual.port.close();
  // No plane: the dealer's frozen or registered profile, else the calibrated row.
  const filmed = await mountBank(), coded = await mountLayout('dragan'), row = await mountLayout('astrid');
  assert.equal(filmed.projection().source, 'filmed-profile'); assert.equal(coded.projection().source, 'filmed-profile'); assert.equal(row.projection().source, 'calibration');
  assert.equal(filmed.seats.filter(node => node.hidden).length, 0, 'a wide screen shows all seven seats');
  filmed.port.close(); coded.port.close(); row.port.close();
  const phone = await mountBank(null, { width: 390, height: 844 });
  assert.deepEqual(phone.seats.map(node => node.hidden), Array(7).fill(false), 'a phone shows all seven boxes');
  phone.port.close();
});

// G7 (Jakob 6 Nov 2026): one marker per box, on the overlay layout's seat point, as wide as the row leaves.
test('seat markers: the betting spot stands on the bet point and takes the width the row leaves, on desktop and phone', async () => {
  // Manual geometry: the card box at y .3 and the bet box at y .45 of the 450 px table rectangle that starts at y 450.
  for (const size of [undefined, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
    const manual = await mountBank(plane({}), size), shown = manual.seats.filter(node => !node.hidden);
    assert.equal(shown.length, 7);
    for (const node of shown) {
      assert.ok(Math.abs(Number.parseFloat(node.style.top) - (450 + .45 * 450)) < 1e-6, 'the betting spot stands on the bet point');
      const width = Number.parseFloat(node.style.getPropertyValue('--seat-spot-w'));
      assert.ok(width >= SEAT_SPOT_WIDTH.min && width <= SEAT_SPOT_WIDTH.max, 'the marker keeps a touch target and lies flat');
    }
    manual.port.close();
  }
  // A table drawn across the lying phone's scene: its boxes are 78 px apart, so they stand where the computer has them.
  const roomy = { referencePlane: () => ({ tableGeometry: tableGeometry(undefined), rect: { x: 0, y: 60, width: 844, height: 260 } }),
    onGeometryChange: () => () => {}, setBackground() {}, setTable() {}, close() {} };
  const desktop = await mountBank(roomy, { width: 1440, height: 900 });
  const landscape = await mountBank(roomy, { width: 844, height: 390 });
  for (const [box, node] of landscape.seats.entries())
    assert.equal(node.style.left, desktop.seats[box].style.left, `landscape phone box ${box + 1} stays on the table, not a spread phone row`);
  desktop.port.close(); landscape.port.close();
  // Review of #1255 (finding 2): a small 16:9 table on a lying phone draws its boxes 12–25 px apart. The markers then
  // stand TOUCH_ROW_PITCH_PX apart around the same middle, each a 44 px finger wide; a computer keeps the drawn boxes.
  const crowded = { referencePlane: () => ({ tableGeometry: tableGeometry(undefined), rect: { x: 322, y: 60, width: 200, height: 150 } }),
    onGeometryChange: () => () => {}, setBackground() {}, setTable() {}, close() {} };
  const lying = await mountBank(crowded, { width: 844, height: 390 }), computer = await mountBank(crowded, { width: 1440, height: 900 });
  const lefts = seats => seats.map(node => Number.parseFloat(node.style.left));
  const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
  const phoneLefts = lefts(lying.seats), deskLefts = lefts(computer.seats);
  for (const [box, left] of deskLefts.entries()) assert.ok(Math.abs(left - (322 + (.22 + .093 * box) * 200)) < 1e-6, `computer box ${box + 1} on its drawn box`);
  phoneLefts.slice(1).forEach((left, i) => assert.ok(left - phoneLefts[i] >= TOUCH_ROW_PITCH_PX - 1e-6, `lying phone boxes ${i + 1}/${i + 2} a finger apart`));
  assert.ok(Math.abs(mean(phoneLefts) - mean(deskLefts)) < 1e-6, 'the touch row keeps the table\'s middle');
  for (const node of lying.seats) assert.equal(Number.parseFloat(node.style.getPropertyValue('--seat-spot-w')), SEAT_SPOT_WIDTH.min, 'each marker is a 44 px finger wide');
  for (const node of computer.seats) assert.ok(Number.parseFloat(node.style.getPropertyValue('--seat-spot-w')) < 20, 'the computer\'s markers stay inside the drawn gaps');
  lying.port.close(); computer.port.close();
  // Automatic landing: the spot stands in its landing's column, below it.
  const automatic = await mountBank(plane({ autoScale: { landing: true, cardSize: true, chips: true } }));
  for (const [box, node] of automatic.seats.entries()) {
    const landing = standardBank.positions[String(box + 1)];
    assert.ok(Math.abs(Number.parseFloat(node.style.left) - (420 + landing.cx * .55)) < 1e-6, `box ${box + 1} x`);
    assert.ok(Number.parseFloat(node.style.top) - (-40 + landing.cy * .55) > SEAT_HALF_PX, 'the betting spot lies below its landing');
  }
  automatic.port.close();
});

test('a marker takes the width the row leaves: two never touch, a crowded row shrinks instead of overlapping, a lone box lies flat', () => {
  const row = gap => ({ seats: [0, 1, 2].map(i => ({ x: 100 + i * gap })) });
  assert.equal(seatSpotWidth(row(60)), 60 - SEAT_SPOT_WIDTH.gap);
  assert.equal(seatSpotWidth(row(20)), 20, 'closer than 44 px: the marker stays inside the pitch so clicks hit the intended box');
  assert.equal(seatSpotWidth(row(44)), SEAT_SPOT_WIDTH.min, 'the 320 px phone\'s 44 px pitch keeps a full finger: two markers touch, none overlaps');
  assert.equal(seatSpotWidth(row(52)), SEAT_SPOT_WIDTH.min);
  assert.equal(seatSpotWidth(row(300)), SEAT_SPOT_WIDTH.max);
  assert.equal(seatSpotWidth({ seats: [{ x: 10 }] }), SEAT_SPOT_WIDTH.max);
});

test('a stake is a stack of the rack: the largest chip at the bottom, only the top layers, and always one chip', () => {
  const rack = [5, 10, 25, 50, 100, 500];
  assert.deepEqual(chipStack(35, rack), [25, 10]);
  assert.deepEqual(chipStack(600, rack), [500, 100]);
  assert.deepEqual(chipStack(1250, rack), [500, 500, 100, 100, 50]);
  assert.equal(chipStack(99995, rack).length, STACK_LAYERS, 'a large stake stays inside its marker');
  assert.deepEqual(chipStack(99995, rack).slice(-2), [10, 10], 'the top layers are the smallest chips');
  assert.deepEqual(chipStack(2, rack), [5], 'a stake below the smallest chip is still a chip');
  assert.deepEqual(chipStack(1.5, [.5, 1]), [1, .5]);
  assert.deepEqual(chipStack(0, rack), []);
});

test('seat markers in the view: one marker takes a free place, chooses a box and takes the chip; an empty box leaves the felt during a round', () => {
  const { document, nodes } = viewDocument(), calls = [];
  const view = createSharedRoomView({ document }); view.bind({ dispatch: (...args) => calls.push(args), selectBetSeat: seat => calls.push(['select', seat]) });
  const seat = i => nodes.get('seats').children[i], spot = i => seat(i).children[0].children[0];
  const viewer = snapshot({ owners: [null, null, null, null, null, 'bob', null], bets: snapshot().bets.map((bet, i) => i === 5 ? { ...bet, main: 25 } : bet) });
  view.render({ snapshot: viewer, can: everything, notice: '', connected: true });
  assert.equal(seat(2).children.length, 1, 'one marker per box');
  assert.deepEqual([spot(2).disabled, spot(2).getAttribute('aria-label'), spot(2).title], [false, 'Ta plats vid satsningsruta 3', 'Ta plats vid bordet']);
  assert.deepEqual([spot(5).disabled, spot(5).getAttribute('aria-label')], [true, 'Satsningsruta 6 upptagen']);
  spot(2).click(); assert.deepEqual(calls, [['join', { seat: 2 }]], 'a viewer takes the place');
  view.render({ snapshot: seatedAt([3]), betSeat: 3, chip: 5, can: everything, notice: '', connected: true });
  assert.deepEqual([spot(3).getAttribute('aria-pressed'), spot(3).textContent, spot(4).textContent], ['true', '4Vald', '5Ledig']);
  assert.equal(spot(3).getAttribute('aria-label'), 'Satsningsruta 4, huvudinsats, 0 USD'); assert.equal(spot(4).getAttribute('aria-label'), 'Välj satsningsruta 5');
  spot(3).click(); assert.deepEqual(calls.at(-1), ['bet', { seat: 3, field: 'main' }], 'the chosen spot takes the chip');
  view.render({ snapshot: seatedAt([3], { phase: 'round', roundId: 'r1' }), can: { ...everything, bet: false, join: false }, notice: '', connected: true });
  assert.ok([0, 1, 2, 4, 5, 6].every(i => seat(i).classes.has('seat-shared-closed')), 'an empty box leaves the felt during a round');
  view.close();
});

test('a leaving player sees why no decision is offered: his hands stand and he leaves after the round', () => {
  const { document, nodes } = viewDocument();
  const view = createSharedRoomView({ document });
  const round = { phase: 'round', roundId: 'r1', plan: { turnAt: 900, endAt: 900 }, actionDeadline: 5000,
    round: { phase: 'decisions', active: 0, hands: [{ box: 3, cards: [] }], dealer: [], legalActions: ['hit', 'stand'] } };
  view.render({ snapshot: seatedAt([3], round), can: { ...everything, act: ['hit', 'stand'] }, notice: '', connected: true, serverNow: 1000 });
  assert.equal(nodes.get('actions-top').hidden, false); assert.notEqual(nodes.get('banner').textContent, LEAVING_TEXT);
  view.render({ snapshot: seatedAt([3], { ...round, players: [{ id: actor, seats: [3], ready: false, leaving: true }] }), can: { ...everything, act: [] }, notice: '', connected: true, serverNow: 1000 });
  assert.equal(nodes.get('banner').textContent, 'Dina händer står; du lämnar efter rundan.');
  assert.equal(nodes.get('actions-top').hidden, true); assert.equal(nodes.get('insurance').hidden, true);
  view.close();
});

// Landningar 2/4: a new dealer (jakob-2) whose Admin copied the standard bank's landings gets them through the room's
// locked configuration (its frozen material, or the package row's profile), so cards and the phone's three boxes stand
// on the standard bank's landings instead of the calibrated reserve row.
test('Landningar: a dealer with copied standard bank landings lays out on the standard bank\'s landings on desktop and phone, from its frozen configuration', async () => {
  const f = nativeRoomMaterialFixture({ dealerId: 'jakob-2', copyOf: 'standard' }), row = f.presentation.registeredDealers[0];
  const material = resolveNativeRoomGameMaterial(f.input, { version: 2 });
  for (const size of [undefined, { width: 390, height: 844 }]) {
    const reference = await mountBank(null, size);
    const bank = reference.overlay().filmedProfile;
    assert.deepEqual([bank.positions, bank.card, bank.plane], [standardBank.positions, standardBank.card, standardBank.plane], 'the reference stands on the standard bank');
    for (const media of [{ filmedMaterial: material }, { filmedProfile: row.filmedProfile }]) {
      const own = await mountLayout('jakob-2', null, size, media);
      assert.equal(own.projection().source, 'filmed-profile', 'not the reserve row');
      assert.deepEqual(own.projection(), reference.projection(), 'the same cards and seats as the standard bank');
      assert.deepEqual(own.seats.map(node => [node.hidden, node.style.left, node.style.top]), reference.seats.map(node => [node.hidden, node.style.left, node.style.top]));
      assert.equal(own.overlay().filmedProfile.id, row.filmedProfile.id, 'the cards fly on its own frozen profile');
      own.port.close();
    }
    reference.port.close();
    const none = await mountLayout('jakob-2', null, size);
    assert.equal(none.projection().source, 'calibration', 'without frozen landings: the reserve row, as before');
    none.port.close();
  }
});

// Platsbrickorna (2026-10-29): the seat circle, hand total and bets stand on the same box as the cards, from the
// published table geometry of each format, at every window shape. The composed canvas is contain-fitted, so a box
// keeps its place on the table; the circle is a fixed 44 px and stays just below the hand total instead of drifting
// into it on a small window. A phone's seven touch targets move apart evenly around their boxes.
test('platsbrickor: seat circles stand centred under the cards\' boxes at 16:9, 16:10, 21:9 and on a phone (all 7)', async () => {
  const settings = defaultCompositionSettings();
  settings.desktop.table = { width: .5, x: 0, y: .35 }; settings.mobile.table = { width: 1.58, x: 0, y: .35 };
  const board = defaultBlackjackTableGeometry('00000000-0000-4000-8000-0000000000aa');
  for (const format of ['mobile', 'desktop']) board[format].autoScale = defaultBlackjackAutoScale();
  const asset = { width: 1920, height: 1404 };
  const composition = (layout, viewport) => ({ onGeometryChange: () => () => {}, setBackground() {}, setTable() {}, close() {},
    referencePlane: () => { const frames = compositionAnchorFrames(settings, layout, asset), t = frames.table;
      return { ...projectTableGamePlane([frames.scene.width, frames.scene.height], [t.x, t.y, t.width, t.height], viewport, board, layout),
        ...projectAnchorRects(board[layout], frames, viewport), tableId: board.tableId }; } });
  const relative = [];
  for (const [label, width, height] of [['16:9', 1600, 900], ['16:10', 1280, 800], ['21:9', 2560, 1080]]) {
    const viewport = { width, height }, mounted = await mountBank(composition('desktop', viewport), viewport);
    const p = mounted.projection(), plane = composition('desktop', viewport).referencePlane().dealerPlane;
    for (const [box, node] of mounted.seats.entries()) {
      const landing = standardBank.positions[String(box + 1)], x = plane.x + landing.cx * plane.scale, y = plane.y + landing.cy * plane.scale;
      const left = Number.parseFloat(node.style.left), top = Number.parseFloat(node.style.top);
      assert.ok(Math.abs(left - x) < 1e-6, `${label}: seat ${box + 1} centred on its box`);
      assert.ok(Math.abs(p.x + p.positions[String(box + 1)].cx * p.scale - x) < 1e-6, `${label}: the cards land in the same box`);
      // The hand total hangs under the cards (game-cards.js); the circle's top is 0-6 px below it.
      const total = y + (calibration.height / 2 * cardViewDepth(p.cardView) + 40) * p.scale, gap = top - SEAT_HALF_PX - total;
      assert.ok(gap >= 0 && gap <= 6, `${label}: seat ${box + 1} circle ${gap.toFixed(2)} px below the hand total`);
      if (box === 3) relative.push((left - plane.x) / plane.scale);
    }
    mounted.port.close();
  }
  for (const value of relative) assert.ok(Math.abs(value - standardBank.positions['4'].cx) < 1e-6, 'every window shape keeps box 4 at the same place on the film');
  // Phone: all seven boxes; the middle circle stays on box 4 and the others spread evenly, at least 44 px apart.
  const viewport = { width: 390, height: 844 }, phone = await mountBank(composition('mobile', viewport), viewport);
  assert.deepEqual(phone.seats.map(node => node.hidden), Array(7).fill(false));
  const plane = composition('mobile', viewport).referencePlane().dealerPlane, at = box => plane.x + standardBank.positions[String(box + 1)].cx * plane.scale;
  const left = box => Number.parseFloat(phone.seats[box].style.left);
  assert.ok(Math.abs(left(3) - at(3)) < 1e-6, 'phone: the middle circle on its box');
  for (const [a, b] of [[2, 4], [1, 5], [0, 6]]) assert.ok(Math.abs((left(a) - at(a)) + (left(b) - at(b))) < 1e-6, 'phone: the outer circles move apart evenly');
  for (let box = 1; box < 7; box++) assert.ok(left(box) - left(box - 1) >= 44 - 1e-6, 'phone: touch targets keep their spacing');
  phone.port.close();
});

function viewDocument() {
  const ids = ['scene', 'seats', 'chips', 'balance', 'total-bet', 'last-win', 'banner', 'deal-now', 'insurance', 'ins-yes', 'ins-no', 'actions', 'actions-top', 'hud-bottom', 'top-right', 'table-profile', 'limits', 'sound-btn', 'pitboss'];
  const nodes = new Map(ids.map(id => { const node = new Element(); node.id = id; return [id, node]; }));
  const act = parent => ['hit', 'stand', 'double', 'split'].map(action => { const node = new Element('button'); node.dataset.act = action; parent.append(node); return node; });
  const top = act(nodes.get('actions-top')), mini = act(nodes.get('actions'));
  const document = { getElementById: id => nodes.get(id), createElement: tag => new Element(tag), querySelector: () => null, querySelectorAll: selector => selector === '[data-act]' ? [...top, ...mini] : [] };
  return { document, nodes, top, mini };
}

// K04 F15: the native mini bar (#actions), placed by app.mjs on the native table only, showed beside the main panel.
test('a shared table has one decision panel: the native mini bar stays hidden, inert and without listeners', () => {
  const { document, nodes, top, mini } = viewDocument(), calls = [];
  const view = createSharedRoomView({ document }); view.bind({ dispatch: (...args) => calls.push(args) });
  const s = seatedAt([3], { phase: 'round', roundId: 'r1', round: { phase: 'decisions', active: 0, hands: [{ box: 3, cards: [] }], dealer: [] } });
  view.render({ snapshot: s, can: { ...everything, act: ['hit', 'stand'] }, notice: '', connected: true });
  const native = nodes.get('actions');
  assert.equal(native.hidden, true); assert.equal(native.inert, true); assert.equal(native.style.display, 'none');
  assert.equal(nodes.get('actions-top').hidden, false);
  for (const node of mini) { node.disabled = false; node.click(); }
  assert.deepEqual(calls, [], 'the mini bar dispatches nothing');
  top[0].click(); assert.deepEqual(calls, [['act', { action: 'hit' }]]);
  assert.equal(top[2].disabled, true, 'double is not legal here');
  // The panel, the status line and Redo sit in one action zone of the bottom controls.
  const zone = nodes.get('hud-bottom').children.find(node => node.id === 'shared-room-actions');
  assert.ok(zone); for (const id of ['banner', 'deal-now', 'insurance', 'actions-top']) assert.equal(nodes.get(id).parentNode, zone, id);
  view.close();
});

test('the seat controls are labelled for a phone, Sluta spela shows only when seated, and the heading names the stake profile', () => {
  const { document, nodes } = viewDocument(), calls = [];
  const view = createSharedRoomView({ document }); view.bind({ dispatch: (...args) => calls.push(args), focusSeat: seat => calls.push(['focus', seat]), selectBetSeat: seat => calls.push(['select', seat]) });
  const controls = nodes.get('top-right').children.find(node => node.id === 'shared-room-controls');
  const selects = controls.children.filter(node => node.tagName === 'SELECT');
  const leave = controls.children.find(node => node.textContent === 'Sluta spela');
  assert.equal(selects.length, 0, 'no menu repeats the boxes: a place is chosen on the table (Jakob 7 Nov 2026)');
  assert.equal(nodes.get('table-profile').textContent, 'Blackjack', 'no stake profile is named before the first snapshot');
  view.render({ snapshot: snapshot(), can: everything, notice: '', connected: true });
  assert.equal(leave.hidden, true, 'nothing to leave');
  view.render({ snapshot: seatedAt([6], { settings: { ...snapshot().settings, ...ROOM_LIMIT_PRESETS.casual, limits: { min: 1, max: 500, sideMax: 50 }, chips: [...ROOM_LIMIT_PRESETS.casual.chips] } }),
    can: everything, notice: '', connected: true });
  assert.equal(leave.hidden, false);
  assert.equal(nodes.get('table-profile').textContent, 'Casual Blackjack');
  nodes.get('seats').children[2].children[0].children[0].click(); assert.deepEqual(calls.at(-1), ['select', 2], 'choosing a betting box sends no join or bet');
  assert.equal(controls.children.includes(nodes.get('sound-btn')), true, 'the sound button wraps with the seat controls');
  view.close();
  assert.equal(tableProfileName(snapshot().settings), 'Privé Blackjack');
  assert.equal(tableProfileName({ limits: { ...ROOM_LIMIT_PRESETS.high }, chips: [...ROOM_LIMIT_PRESETS.high.chips], refill: ROOM_LIMIT_PRESETS.high.refill }), 'High Blackjack');
  assert.equal(tableProfileName({ ...snapshot().settings, refill: 7 }), 'Blackjack', 'an unknown profile is not named');
  assert.equal(tableProfileName({ ...snapshot().settings, limitPreset: 'casual' }), 'Casual Blackjack', 'a named preset wins over the values');
  assert.equal(tableProfileName({ ...snapshot().settings, limitPreset: 'constructor' }), 'Privé Blackjack', 'an unknown name falls back to the values');
});

test('several own seats: the chosen one shows its side bets and Lämna, another own circle chooses without a server write', () => {
  const { document, nodes } = viewDocument(), calls = [];
  const view = createSharedRoomView({ document }); view.bind({ dispatch: (...args) => calls.push(args), selectBetSeat: seat => calls.push(['select', seat]) });
  view.render({ snapshot: seatedAt([2, 3]), focusSeat: null, can: everything, notice: '', connected: true });
  const [two, three] = [2, 3].map(i => nodes.get('seats').children[i].children[0].children[0]);
  // G7: the chosen box's betting spot takes the chip; another own spot chooses without a server write.
  assert.deepEqual([two.disabled, two.attributes['aria-disabled'], two.attributes['aria-pressed']], [false, 'false', 'true'], 'the first own seat is the chosen one');
  assert.equal(two.getAttribute('aria-label'), 'Satsningsruta 3, huvudinsats, 0 USD');
  assert.deepEqual([three.disabled, three.attributes['aria-disabled'], three.getAttribute('aria-label')], [false, 'false', 'Välj satsningsruta 4, din ruta']);
  three.click(); assert.deepEqual(calls, [['select', 3]]);
  view.render({ snapshot: seatedAt([2, 3], { phase: 'round', roundId: 'r1' }), focusSeat: 3, can: { ...everything, bet: false, join: false }, notice: '', connected: true });
  const own = nodes.get('seats').children[3].children[0], [pp, tp] = own.children[1].children, main = own.children[0];
  assert.deepEqual([pp.hidden, main.hidden, tp.hidden, own.children[2].hidden], [true, false, true, true], 'a round keeps the main stake only');
  view.close();
});

test('selecting a free betting box opens the dock without ownership, money or a camera change', () => {
  const { document, nodes } = viewDocument(), calls = [];
  const view = createSharedRoomView({ document });
  view.bind({ dispatch: (...args) => calls.push(args), selectBetSeat: seat => calls.push(['select', seat]) });
  const s = seatedAt([3]); s.bets[3].main = 25;
  view.render({ snapshot: s, focusSeat: 3, betSeat: 3, chip: 5, can: everything, notice: '', connected: true });
  assert.equal(bettingSeat(s, 4), 4);
  const free = nodes.get('seats').children[4].children[0].children[0];
  free.click(); assert.deepEqual(calls, [['select', 4]], 'selection alone sends no bet');
  view.render({ snapshot: s, focusSeat: 3, betSeat: 4, chip: 5, can: everything, notice: '', connected: true });
  const dock = nodes.get('hud-bottom').children.find(node => node.id === 'shared-room-dock');
  const [pp, tp] = dock.children.find(node => node.className === 'seat-shared-bets').children, main = free;
  assert.deepEqual([pp.disabled, main.disabled, tp.disabled], [true, false, true]);
  assert.equal(main.getAttribute('aria-label'), 'Satsningsruta 5, huvudinsats, 0 USD', 'the chosen free box takes the chip on its betting spot');
  const hint = dock.children.find(node => node.className === 'shared-room-dock-hint');
  assert.equal(hint.hidden, false, 'the dock of a free box says where the chip goes'); assert.match(hint.textContent, /valda rutan på bordet/);
  assert.equal(dock.children.find(node => node.className === 'seat-shared-bets').hidden, true, 'no side bets before the box is claimed');
  assert.equal(dock.children.find(node => node.className === 'seat-shared-leave').hidden, true, 'a free box is not claimed locally');
  main.click(); assert.deepEqual(calls.at(-1), ['bet', { seat: 4, field: 'main' }]);
  assert.deepEqual(s.me.seats, [3]); assert.equal(s.bets[4].main, 0);
  const own = nodes.get('seats').children[3].children[0].children[0];
  assert.equal(own.children[0].textContent, '25'); assert.match(own.getAttribute('aria-label'), /satsningsruta 4/);
  s.owners[4] = 'bob'; s.bets[4].main = 5;
  view.render({ snapshot: s, focusSeat: 3, betSeat: 4, chip: 5, can: everything, notice: '', connected: true });
  assert.equal(bettingSeat(s, 4), 3, 'an authoritative competing owner removes the selected free box');
  assert.equal(free.disabled, true);
  view.close();
});

test('a lost socket shows a reconnecting sign until the next state; a spent budget shows Återanslut', async t => {
  const renders = [], view = { bind() {}, render: value => renders.push(value), close() {} };
  const controller = createSharedRoomController({ roomId, view, commands: { state: 'idle', stop() {} },
    presentation: { restoreSnapshot() {}, present() {}, close() {} }, reconnect: () => {} });
  t.after(() => controller.stop());
  const first = new AbortController();
  await controller.restoreSnapshot(seatedAt([0]), { signal: first.signal });
  assert.equal(renders.at(-1).reconnecting, false);
  first.abort(); assert.equal(renders.at(-1).reconnecting, true); assert.equal(renders.at(-1).offline, false);
  controller.offline(); assert.deepEqual([renders.at(-1).offline, renders.at(-1).reconnecting], [true, false]);
  controller.reconnect(); await controller.restoreSnapshot(seatedAt([0], { version: 2 }), { signal: new AbortController().signal });
  assert.deepEqual([renders.at(-1).offline, renders.at(-1).reconnecting], [false, false]);
  const { document, nodes } = viewDocument(), real = createSharedRoomView({ document });
  const sign = nodes.get('scene').children.find(node => node.id === 'shared-room-connection');
  real.render({ snapshot: seatedAt([0]), can: everything, notice: '', connected: false, reconnecting: true });
  assert.equal(sign.hidden, false); assert.equal(sign.dataset.state, 'reconnecting'); assert.equal(sign.attributes.role, 'alert');
  real.render({ snapshot: seatedAt([0]), can: everything, notice: '', connected: false, offline: true });
  assert.equal(sign.dataset.state, 'offline'); assert.match(sign.textContent, /bröts.*Återanslut/);
  real.render({ snapshot: seatedAt([0]), can: everything, notice: '', connected: true });
  assert.equal(sign.hidden, true); real.close();
});

// Review of #536 (3): on a composition plane without table geometry the seats are fitted above the bottom controls,
// whose height changes with the phase. The plane keeps the tallest seen at the screen size, so cards never move.
test('a composition plane keeps its seat and card layout when the bottom controls shrink, and measures again on resize', async () => {
  const { document, window, nodes } = presentationDocument({ width: 390, height: 844 });
  const hud = new Element();let hudTop = 560;hud.getBoundingClientRect = () => ({ top: hudTop, height: 844 - hudTop, left: 0, width: 390 });nodes.set('hud-bottom', hud);
  const projections = [];
  const cards = { restore() {}, sync() {}, clear() {}, show() {}, reveal() {}, close() {}, setProjection: value => projections.push(structuredClone({ x: value.x, y: value.y, scale: value.scale, seats: value.seats })) };
  const plane = { referencePlane: () => ({ x: -45, y: 0, scale: 844 / 1920, sourceAligned: true }), onGeometryChange: () => () => {}, setBackground() {}, setTable() {}, close() {} };
  const selection = { presentation: 'local', dealer: 'paow', localDealer: 'paow', operator: 'north', roomId, packageRevision: 1, registeredDealers: [{ id: 'paow', label: 'paow' }] };
  const port = await mountSharedRoomPresentation({ document, window, selection, onReady() {}, onError() {}, createComposition: () => plane,
    loadAdapters: async () => [{ PerformancePlayer: class { dispose() {} } }, { createLocalPresentation: async () => ({ state() {}, start() {}, close() {} }) }, { createLocalCardOverlay: () => cards }] });
  const seats = Array.from({ length: 7 }, () => new Element()), value = { snapshot: seatedAt([3]), focusSeat: null, seats };
  port.layout(value);const tall = projections.at(-1);
  assert.ok(Math.max(...tall.seats.map(seat => seat.y)) <= 560 - 28 + 16, 'the seats sit above the tallest bottom controls');
  hudTop = 700;port.layout(value);
  assert.deepEqual(projections.at(-1), tall, 'a shorter bottom row (a round on a phone) moves no card or seat');
  // Seven boxes fit low on a phone, so only a much taller row (a phone's betting dock) reaches them.
  hudTop = 300;port.layout(value);
  assert.ok(projections.at(-1).y < tall.y || projections.at(-1).scale < tall.scale, 'a taller one is kept from then on');
  const kept = projections.at(-1);hudTop = 700;port.layout(value);assert.deepEqual(projections.at(-1), kept);
  for (const node of [nodes.get('scene'), nodes.get('table2d')]) node.getBoundingClientRect = () => ({ left: 0, top: 0, width: 390, height: 700, right: 390, bottom: 700 });
  port.layout(value);assert.notDeepEqual(projections.at(-1), kept, 'a resize measures the bottom controls anew');
  port.close();
});

// Review of #536: the 24-hour pause asks first and is not called Spelpaus (the national self-exclusion register).
test('the 24-hour pause is named Ta paus and dispatches only after Ja, pausa in its confirmation', () => {
  const { document, nodes } = viewDocument(), calls = [];
  const view = createSharedRoomView({ document }); view.bind({ dispatch: (...args) => calls.push(args) });
  view.render({ snapshot: seatedAt([3], { phase: 'round', roundId: 'r1' }), can: { ...everything, bet: false }, notice: '', connected: true });
  const pause = nodes.get('pitboss'), ask = nodes.get('scene').children.find(node => node.id === 'shared-room-pause');
  assert.equal(pause.attributes['aria-label'], 'Ta paus i 24 timmar'); assert.match(pause.textContent, /^Ta paus/); assert.doesNotMatch(pause.textContent, /Spelpaus/);
  assert.equal(ask.tagName, 'DIALOG'); assert.equal(ask.hidden, true); assert.equal(ask.attributes['aria-labelledby'], 'shared-room-pause-title');
  assert.ok(ask.textContent.startsWith('Pausa spelet i 24 timmar?Du kan inte spela vid bordet förrän pausen gått ut.'), ask.textContent);
  const [cancel, accept] = ask.children.at(-1).children;
  pause.click(); assert.equal(ask.hidden, false); assert.deepEqual(calls, [], 'opening the question sends nothing');
  cancel.click(); assert.equal(ask.hidden, true); assert.deepEqual(calls, []);
  pause.click(); accept.click(); assert.deepEqual(calls, [['pause']]); assert.equal(ask.hidden, true);
  pause.disabled = true; pause.dispatchEvent(new Event('click')); assert.equal(ask.hidden, true, 'a running pause asks nothing');
  assert.equal(nodes.get('banner').title, nodes.get('banner').textContent, 'the clamped status line keeps its full text');
  view.close();
});

test('money labels use the account unit and historical winnings retain their settlement unit', () => {
  const { document, nodes } = viewDocument(), calls = [];
  const view = createSharedRoomView({ document }); view.bind({ selectChip: amount => calls.push(amount) });
  const compact = text => text.replace(/\s+/g, ' ');
  for (const currency of ['USD', 'EUR', 'SEK']) {
    const s = seatedAt([3]); s.me.currency = currency; s.me.available = 17.5;
    s.bets[3] = { main: 5, pp: 1, tp: 0 };
    s.me.lastSettlement = { returned: 25.5, currency: 'EUR' };
    view.render({ snapshot: s, can: everything, notice: '', connected: true });
    assert.equal(compact(nodes.get('balance').textContent), `17,5 ${currency} demo`);
    assert.equal(compact(nodes.get('limits').textContent), `5 – 2 000 ${currency} · demo`);
    assert.equal(nodes.get('total-bet').textContent, `6 ${currency}`);
    assert.equal(nodes.get('last-win').textContent, '25,5 EUR');
    const chip = nodes.get('chips').children[0];
    assert.equal(chip.getAttribute('aria-label'), `5 ${currency}`); chip.click();
    const spot = nodes.get('seats').children[3].children[0].children[0];
    assert.equal(spot.getAttribute('aria-label'), `Satsningsruta 4, huvudinsats, 5 ${currency}`);
  }
  assert.deepEqual(calls, [5, 5, 5], 'labelling changes no chip amount');
  const legacy = snapshot(); delete legacy.me.currency;
  legacy.me.lastSettlement = { returned: 25.5 };
  view.render({ snapshot: legacy, can: everything, notice: '', connected: true });
  assert.match(nodes.get('balance').textContent, /valuta saknas/);
  assert.equal(nodes.get('last-win').textContent, '25,5 · valuta saknas');
  view.close();
});

test('settled own stakes keep their receipt currency after a wallet change and reset for the next round', () => {
  const { document, nodes } = viewDocument();
  const view = createSharedRoomView({ document });
  const s = seatedAt([3], { phase: 'round', roundId: 'r1' });
  s.bets[3] = { main: 20, pp: 2, tp: 3 };
  s.me.lastSettlement = { roundId: 'r0', returned: 10, currency: 'EUR' };
  const render = () => view.render({ snapshot: s, can: everything, notice: '', connected: true });
  const stakes = currency => {
    assert.equal(nodes.get('total-bet').textContent, `25 ${currency}`);
    const fields = (nodes.get('hud-bottom').children.find(node => node.id === 'shared-room-dock').children.find(node => node.className === 'seat-shared-bets') ?? nodes.get('seats').children[3].children[0].children[1]).children;
    assert.deepEqual(fields.map(node => node.getAttribute('aria-label')), [`Satsningsruta 4, par, 2 ${currency}`, `Satsningsruta 4, 21 plus 3, 3 ${currency}`]);
    assert.match(nodes.get('seats').children[3].children[0].children[0].getAttribute('aria-description'), new RegExp(`huvudinsats 20 ${currency}$`));
  };
  render(); stakes('USD');
  s.phase = 'settled'; s.me.lastSettlement = { roundId: 'r1', returned: 50, currency: 'USD' };
  render(); stakes('USD');
  s.me.currency = 'EUR'; s.me.available = 17.5;
  render(); stakes('USD');
  assert.equal(nodes.get('last-win').textContent, '50 USD');
  assert.equal(nodes.get('balance').textContent, '17,5 EUR demo');
  assert.equal(nodes.get('limits').textContent.replace(/\s+/g, ' '), '5 – 2 000 EUR · demo');
  assert.equal(nodes.get('chips').children[0].getAttribute('aria-label'), '5 EUR');
  assert.equal(nodes.get('chips').children[0].title, '5 EUR');
  s.phase = 'bets'; s.roundId = null;
  render(); stakes('EUR');
  assert.equal(nodes.get('last-win').textContent, '50 USD');
  view.close();
});

test('settled stakes with an old receipt without currency never borrow the current wallet currency', () => {
  const { document, nodes } = viewDocument();
  const view = createSharedRoomView({ document });
  const s = seatedAt([3], { phase: 'settled', roundId: 'legacy-round' });
  s.me.currency = 'EUR'; s.me.lastSettlement = { roundId: 'legacy-round', returned: 50 };
  s.bets[3] = { main: 25, pp: 0, tp: 0 };
  view.render({ snapshot: s, can: everything, notice: '', connected: true });
  assert.equal(nodes.get('total-bet').textContent, '25 · valuta saknas');
  assert.equal(nodes.get('last-win').textContent, '50 · valuta saknas');
  const main = nodes.get('seats').children[3].children[0].children[0];
  assert.match(main.getAttribute('aria-description'), /huvudinsats 25 · valuta saknas$/);
  assert.equal(nodes.get('balance').textContent.replace(/\s+/g, ' '), '1 000 EUR demo');
  view.close();
});


test('the decision panel shows server time and remains present while commands are gated', () => {
  const { document, nodes } = viewDocument();
  const view = createSharedRoomView({ document });
  const s = seatedAt([4], { phase: 'round', actionDeadline: 17000, plan: { turnAt: 2000 },
    round: { phase: 'decisions', active: 0, hands: [{ box: 4, cards: [] }] } });
  const render = serverNow => view.render({ snapshot: s, can: everything, notice: '', connected: true, serverNow });
  const zone = nodes.get('hud-bottom').children.find(node => node.id === 'shared-room-actions');
  const timer = zone.children.find(node => node.id === 'shared-room-timer');
  // The decision's head: the box's number in the ring, then the turn and what is left of the time in words.
  const [badge, words] = timer.children, [title] = words.children, [name, left] = title.children;
  render(1000);assert.deepEqual([badge.textContent, name.textContent, left.textContent], ['Ruta 5', 'Ruta 5', 'Beslut om 1 s']);
  assert.equal(nodes.get('actions-top').hidden, false, 'a future decision is visible but disabled');
  render(2500);assert.deepEqual([name.textContent, left.textContent], ['Din tur', '15 s kvar']);
  assert.ok(nodes.get('actions-top').children.filter(node => node.dataset.act).every(node => node.disabled), 'only can.act may enable a decision');
  // Spelkonsolen: the head's badge names the deciding box, and its ring runs down with the server's time.
  assert.equal(badge.className, 'tc-box');
  assert.equal(badge.style.getPropertyValue('--tc-ring'), '0.967', '14.5 of the 15 s left'); assert.equal(badge.classes.has('tc-urgent'), false);
  render(17000);assert.equal(left.textContent, 'Tiden är slut');
  assert.equal(badge.style.getPropertyValue('--tc-ring'), '0.000'); assert.equal(badge.classes.has('tc-urgent'), true, 'the last seconds turn the ring warm');
  s.round.active = 1;s.round.hands.push({ box: 2, cards: [] });
  render(18000);assert.equal(timer.hidden, true);assert.equal(nodes.get('actions-top').hidden, true, 'another player owns the next decision');
  view.close();
});


test('the badge ring without a plan runs over the decision window instead of standing empty', () => {
  const { document, nodes } = viewDocument();
  const view = createSharedRoomView({ document });
  const deadline = 1_800_000_017_000;
  const s = seatedAt([4], { phase: 'round', actionDeadline: deadline, plan: null,
    round: { phase: 'decisions', active: 0, hands: [{ box: 4, cards: [] }] } });
  view.render({ snapshot: s, can: everything, notice: '', connected: true, serverNow: deadline - 14500 });
  const timer = nodes.get('hud-bottom').children.find(node => node.id === 'shared-room-actions').children.find(node => node.id === 'shared-room-timer');
  const [badge, words] = timer.children;
  assert.equal(words.children[0].textContent, 'Din tur15 s kvar');
  assert.equal(badge.style.getPropertyValue('--tc-ring'), '0.967', '14.5 of the 15 s left');
  view.close();
});

// Jakob 11 Nov 2026: a button of the betting window shows only when it would do something. What it would do is read
// from the snapshot alone, so a button never blinks while a command is on its way (`can` then closes it for a moment).
test('the betting window shows a button only when it does something: Ångra, Dubbla and Rensa need a stake, Alla egna a second box, Upprepa a previous round', () => {
  const none = { undo: false, clear: false, doubleBets: false, allSeats: false, repeat: false, ready: false };
  assert.deepEqual(bettingOptions(null), none); assert.deepEqual(bettingOptions(snapshot()), none, 'a viewer has no betting buttons');
  assert.deepEqual(bettingOptions(seatedAt([3])), none, 'one own box without a stake and without a previous round');
  const staked = seatedAt([3]); staked.bets[3].main = 25;
  assert.deepEqual(bettingOptions(staked), { ...none, undo: true, clear: true, doubleBets: true, ready: true });
  const side = seatedAt([3]); side.bets[3].pp = 5;
  assert.deepEqual(bettingOptions(side), { ...none, undo: true, clear: true, doubleBets: true }, 'Redo waits for a main bet');
  assert.equal(bettingOptions(seatedAt([2, 3])).allSeats, true); assert.equal(bettingOptions(seatedAt([3])).allSeats, false);
  const before = seatedAt([3]); before.me.lastSettlement = { roundId: 'r0', returned: 0, hands: [{ box: 3 }] };
  assert.equal(bettingOptions(before).repeat, true, 'a previous round on a box still owned');
  assert.equal(bettingOptions({ ...before, me: { ...before.me, lastSettlement: { roundId: 'r0', returned: 0, hands: [{ box: 5 }] } } }).repeat, false, 'a box since left has nothing to repeat');
  const again = structuredClone(before); again.bets[3].main = 5;
  assert.equal(bettingOptions(again).repeat, false, 'Upprepa belongs to the empty window');
  // A ready player keeps only Rensa (it withdraws ready on the server); a leaving or paused one and a round keep none.
  const ready = structuredClone(staked); ready.players[0].ready = true;
  assert.deepEqual(bettingOptions(ready), { ...none, clear: true });
  const leaving = structuredClone(staked); leaving.players[0].leaving = true; assert.deepEqual(bettingOptions(leaving), none);
  const paused = structuredClone(staked); paused.me.pausedUntil = 5000;
  assert.deepEqual(bettingOptions(paused, 1000), { ...none, clear: true }); assert.equal(bettingOptions(paused, 6000).ready, true, 'the pause has run out');
  assert.deepEqual(bettingOptions({ ...staked, phase: 'round' }), none);
});

test('the console hides what has nothing to do and keeps a shown button in place while a command is on its way', () => {
  const { document, nodes, top } = viewDocument();
  for (const id of ['undo-btn', 'double-btn', 'max-btn', 'all-sides', 'clear-btn']) { const node = new Element('button'); node.id = id; nodes.set(id, node); }
  const view = createSharedRoomView({ document }); view.bind({ dispatch() {}, selectBetSeat() {} });
  const hidden = () => Object.fromEntries(['undo-btn', 'double-btn', 'max-btn', 'all-sides', 'clear-btn', 'deal-now'].map(id => [id, nodes.get(id).hidden]));
  view.render({ snapshot: seatedAt([3]), can: everything, notice: '', connected: true });
  assert.deepEqual(hidden(), { 'undo-btn': true, 'double-btn': true, 'max-btn': true, 'all-sides': true, 'clear-btn': true, 'deal-now': true }, 'nothing laid, nothing to undo');
  assert.equal(nodes.get('banner').textContent, 'Tryck på en ruta, lägg marker'); assert.equal(nodes.get('banner').dataset.kind, 'hint');
  const staked = seatedAt([2, 3]); staked.bets[3].main = 25;
  view.render({ snapshot: staked, betSeat: 3, can: everything, notice: '', connected: true });
  assert.deepEqual(hidden(), { 'undo-btn': false, 'double-btn': false, 'max-btn': true, 'all-sides': false, 'clear-btn': false, 'deal-now': false });
  assert.equal(nodes.get('banner').textContent, 'Ruta 4 är din. Fler rutor: tryck på bordet.');
  // A pending command closes every control for a moment; the buttons stay where they are.
  view.render({ snapshot: staked, betSeat: 3, can: { ...everything, undo: false, clear: false, doubleBets: false, allSeats: false, ready: false, bet: false }, busy: true, notice: 'Skickar…', connected: true });
  assert.deepEqual(hidden(), { 'undo-btn': false, 'double-btn': false, 'max-btn': true, 'all-sides': false, 'clear-btn': false, 'deal-now': false });
  assert.equal(nodes.get('undo-btn').disabled, true); assert.equal(nodes.get('banner').dataset.kind, 'notice');
  // The decision shows the actions the server allows for the hand, Ta kort among them; the others are not there.
  const round = { phase: 'decisions', active: 0, legalActions: ['hit', 'stand'], dealer: [{ r: 'K', s: '♠' }], hands: [{ box: 3, stake: 25, cards: [{ r: 'A', s: '♥' }, { r: '6', s: '♣' }] }] };
  const deciding = seatedAt([3], { phase: 'round', roundId: 'r1', round, plan: { turnAt: 500 }, actionDeadline: 16000, bets: staked.bets });
  view.render({ snapshot: deciding, can: { ...everything, act: ['hit', 'stand'] }, notice: '', connected: true, serverNow: 1000 });
  assert.deepEqual(top.map(node => [node.dataset.act, node.hidden, node.disabled]), [['hit', false, false], ['stand', false, false], ['double', true, true], ['split', true, true]]);
  const timer = nodes.get('hud-bottom').children.find(node => node.id === 'shared-room-actions').children.find(node => node.id === 'shared-room-timer');
  assert.equal(timer.children[1].textContent, 'Din tur · 7/1715 s kvarmot dealerns 10 · insats 25 USD', 'the hand against the dealer s card');
  // Before the decision opens the film has not dealt every card: the head names the box only.
  view.render({ snapshot: { ...deciding, plan: { turnAt: 5000 } }, can: { ...everything, act: [] }, notice: '', connected: true, serverNow: 1000 });
  assert.equal(timer.children[1].textContent, 'Ruta 4Beslut om 4 sinsats 25 USD');
  assert.deepEqual(top.map(node => [node.hidden, node.disabled]), [[false, true], [false, true], [true, true], [true, true]], 'the allowed actions wait, closed');
  view.close();
});

test('the decision s head reads a hand as the table does: soft totals as 7/17, a ten or a face card as 10, an ace as ess', () => {
  const cards = (...ranks) => ranks.map(r => ({ r, s: '♠' }));
  assert.equal(handTotalText(cards('9', '5')), '14'); assert.equal(handTotalText(cards('A', '6')), '7/17'); assert.equal(handTotalText(cards('A', 'K')), '21');
  assert.equal(handTotalText(cards('A', '6', '9')), '16', 'the ace counts one once eleven would break the hand');
  assert.equal(handTotalText(cards('A', 'A', '9')), '21'); assert.equal(handTotalText(cards('K', 'Q', '5')), '25');
  assert.equal(handTotalText([]), ''); assert.equal(handTotalText(null), ''); assert.equal(handTotalText([{ r: '?' }]), '', 'an unknown card gives no total');
  assert.equal(dealerShowsText(cards('10', '4')), '10'); assert.equal(dealerShowsText(cards('J')), '10'); assert.equal(dealerShowsText(cards('A')), 'ess');
  assert.equal(dealerShowsText(cards('7')), '7'); assert.equal(dealerShowsText([]), ''); assert.equal(dealerShowsText(undefined), '');
});

// Jakob 11 Nov 2026: on a standing phone the betting spots lie nearer the player, behind the cards.
test('a standing phone moves its betting spots towards the player in proportion to its width, never past the console s room', () => {
  assert.equal(phoneRingReach(390, 400), 80); assert.equal(phoneRingReach(360, 400), 74); assert.equal(phoneRingReach(320, 400), 66);
  assert.equal(phoneRingReach(390, 51.9), 51, 'the room above the console decides'); assert.equal(phoneRingReach(390, -20), 0, 'no room, no move');
  assert.ok(Math.abs(PHONE_RING_REACH * 390 - 80) < 1e-9);
});

// The console s glass: the tone over the blurred still follows the still s brightest parts, so text keeps its contrast.
test('the glass is darker over a light floor than over a dark room, and a still that shows nothing gives no glass', () => {
  const still = (r, g, b, a = 255, n = 64) => Uint8ClampedArray.from({ length: n * 4 }, (_, i) => [r, g, b, a][i % 4]);
  const dark = glassTone(still(40, 34, 30)), light = glassTone(still(235, 225, 210));
  assert.ok(dark >= .3 && dark < .4, `a dark room keeps the lightest tone (${dark})`); assert.ok(light > dark + .15 && light <= .82, `a light floor is toned down (${light})`);
  // What the text stands on, after the console s tint (25 %) and the tone: never brighter than a third of white.
  for (const level of [30, 90, 150, 210, 255]) { const tone = glassTone(still(level, level, level));
    assert.ok(level / 255 * (1 - .25) * (1 - tone) <= .345, `level ${level}: backdrop ${(level / 255 * .75 * (1 - tone)).toFixed(3)}`); }
  assert.equal(glassTone(still(0, 0, 0)), null, 'the black of a cleared drawing buffer');
  assert.equal(glassTone(still(200, 200, 200, 0)), null, 'a transparent still');
  const mixed = Uint8ClampedArray.from([...still(20, 20, 20, 255, 60), ...still(250, 250, 250, 255, 4)]);
  assert.ok(glassTone(mixed) < light, 'a few bright pixels (a lamp) do not darken the whole console');
});

test('the countdown redraws against server time without extending the decision deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let now=1000;const renders=[];
  const controller=createSharedRoomController({roomId,now:()=>now,commands:{state:'idle',stop(){}},
    view:{bind(){},render:value=>renders.push(value),close(){}},presentation:{restoreSnapshot(){},present(){},close(){}}});
  t.after(()=>controller.stop());
  const s=seatedAt([3],{actionDeadline:4000,phase:'round',plan:{turnAt:1000},
    round:{phase:'decisions',active:0,hands:[{box:3,cards:[]}],legalActions:['hit','stand']}});
  await controller.restoreSnapshot(s,{signal:new AbortController().signal,receivedAt:1000});
  now=2000;t.mock.timers.tick(1000);
  assert.equal(renders.at(-1).serverNow,2000);assert.deepEqual(renders.at(-1).can.act,['hit','stand']);
  now=4000;t.mock.timers.tick(2000);
  assert.equal(renders.at(-1).serverNow,4000);assert.deepEqual(renders.at(-1).can.act,[]);
  assert.equal(renders.at(-1).snapshot.actionDeadline,4000,'the server deadline is unchanged');
});

test('the side bets show once the box has a main bet, with what they are and what they pay', () => {
  const { document, nodes } = viewDocument();
  const view = createSharedRoomView({ document }); view.bind({ dispatch: () => {}, selectBetSeat: () => {} });
  const dock = () => nodes.get('hud-bottom').children.find(node => node.id === 'shared-room-dock').children.find(node => node.className === 'seat-shared-bets');
  view.render({ snapshot: seatedAt([3]), betSeat: 3, chip: 5, can: everything, notice: '', connected: true });
  assert.deepEqual(dock().children.map(node => node.hidden), [true, true], 'nothing to choose before the main bet');
  const staked = seatedAt([3]); staked.bets[3].main = 25;
  view.render({ snapshot: staked, betSeat: 3, chip: 5, can: everything, notice: '', connected: true });
  const [pairs, three] = dock().children;
  assert.deepEqual([pairs.hidden, pairs.textContent, three.textContent], [false, 'Perfekta parupp till 25:1', '21+3upp till 100:1']);
  assert.match(pairs.title, /två första kort blir ett par/);
  staked.bets[3].pp = 5;
  view.render({ snapshot: staked, betSeat: 3, chip: 5, can: everything, notice: '', connected: true });
  assert.equal(dock().children[0].textContent, 'Perfekta par5', 'a stake takes the place of the odds');
  view.close();
});

// Kevin's outcome on the felt, written for the rack (Jakob 7 Nov 2026): the server's `returned` decides; nothing is computed.
const rack = [5, 10, 25, 50, 100, 500];
const settledRound = (hands, dealer = [{ r: '10', shoeDraw: 2 }, { r: '9', shoeDraw: 4 }]) => ({ phase: 'settled', active: 0, dealer, hands });
const hand = (box, extra = {}) => ({ box, splitFrom: null, stake: 25, pp: 0, tp: 0, insured: 0, result: 0, sideReturn: 0, cards: [], ...extra });
test('a win is paid as its own stack in the stake s chips; a box keeps one verdict for its split hands; insurance stays out', () => {
  assert.deepEqual(payoutStack(25, 50, rack), { profit: 25, unit: 25, chips: [25] });
  assert.deepEqual(payoutStack(50, 125, rack), { profit: 75, unit: 50, chips: [50, 25] }, 'a 3:2 blackjack on one 50 pays a 50 and the half from the rack below');
  assert.deepEqual(payoutStack(75, 187.5, rack).chips, [25, 25, 25, 25, 10], 'a stake of 50+25 pays in its smallest chip, 25s');
  assert.deepEqual(payoutStack(10, 25, rack), { profit: 15, unit: 10, chips: [10, 5] }, 'the half that fills no 10 comes from the rack below');
  assert.equal(payoutStack(25, 25, rack), null); assert.equal(payoutStack(25, 0, rack), null);
  assert.equal(payoutStack(5, 5 + 5 * 40, rack).chips.length, PAYOUT_LAYERS);
  const round = settledRound([hand(1, { result: 50 }), hand(3, { result: 25 }), hand(5, { result: 0 }),
    hand(6, { stake: 25, result: 50 }), hand(6, { splitFrom: 0, stake: 25, result: 0 })]);
  assert.deepEqual(boxOutcomes(round).map(({ box, outcome, stake, returned }) => [box, outcome, stake, returned]),
    [[1, 'win', 25, 50], [3, 'push', 25, 25], [5, 'lose', 25, 0], [6, 'push', 50, 50]]);
  // Dealer blackjack: an insured hand's result is three times the insurance; the main bet itself is lost.
  const insured = settledRound([hand(2, { insured: 12.5, result: 37.5 })], [{ r: 'A', shoeDraw: 2 }, { r: 'K', shoeDraw: 4 }]);
  assert.deepEqual(boxOutcomes(insured).map(row => [row.outcome, row.returned]), [['lose', 0]]);
});

test('a result shows on the server clock: the main bet after the last plan, a side bet once its cards show', () => {
  const sides = { pp: { stake: 5, returned: 35, profit: 30, label: 'Mixed pair', draws: [1, 3] }, tp: { stake: 5, returned: 0, profit: -5, label: '21+3 lost', draws: [1, 3, 2] } };
  const round = settledRound([hand(4, { pp: 5, tp: 5, sideResults: sides, result: 50 })]);
  assert.deepEqual(sideOutcomes(round).map(row => [row.box, row.field, row.outcome]), [[4, 'pp', 'win'], [4, 'tp', 'lose']]);
  const s = seatedAt([4], { phase: 'settled', roundId: 'r1', round, plan: { id: 'p', startAt: 0, endAt: 5000, turnAt: 5000 } });
  assert.equal(outcomeShown(s, 4999), false, 'the dealer s cards are still being dealt'); assert.equal(outcomeShown(s, 5000), true);
  assert.equal(outcomeShown({ ...s, phase: 'round' }, 9000), false);
  const dealing = { ...s, phase: 'round', round: { ...round, phase: 'decisions' }, plan: { id: 'p', startAt: 0, endAt: 3000, turnAt: 3000 } };
  assert.equal(sideShown(dealing, 2999)(sideOutcomes(round)[0]), false); assert.equal(sideShown(dealing, 3000)(sideOutcomes(round)[0]), true);
  const shown = sideShown(dealing, 0, new Set([1, 3]));
  assert.deepEqual(sideOutcomes(round).map(shown), [true, false], 'with the card cursor: every draw the result was read from is on the felt');
});

test('the felt shows the outcome per box: the profit s own stack, a lost stake leaving, side stacks and a word', () => {
  const { document, nodes } = viewDocument();
  const view = createSharedRoomView({ document }); view.bind({ dispatch() {} });
  const sides = { pp: { stake: 5, returned: 35, profit: 30, label: 'Mixed pair', draws: [1, 3] }, tp: { stake: 5, returned: 0, profit: -5, label: '21+3 lost', draws: [1, 3, 2] } };
  const round = settledRound([hand(1, { result: 50, pp: 5, tp: 5, sideResults: sides }), hand(2, { result: 0 }), hand(5, { result: 25 })]);
  const bets = Array.from({ length: 7 }, (_, i) => ({ main: [1, 2, 5].includes(i) ? 25 : 0, pp: i === 1 ? 5 : 0, tp: i === 1 ? 5 : 0 }));
  const s = seatedAt([1, 2, 5], { phase: 'settled', roundId: 'r1', round, bets, plan: { id: 'p', startAt: 0, endAt: 5000, turnAt: 5000 } });
  const seat = i => nodes.get('seats').children[i], join = i => seat(i).children[0].children[0];
  const payout = i => join(i).children[1], side = (i, field) => join(i).children[field === 'pp' ? 2 : 3];
  view.render({ snapshot: s, serverNow: 4000, can: everything, chip: 5, notice: '', connected: true });
  assert.equal(payout(1).children.length, 0, 'no result before the dealer s last card'); assert.equal(seat(2).classes.has('seat-shared-lost'), false);
  assert.equal(side(1, 'pp').dataset.outcome, 'win', 'a side bet shows once its cards do, before the main bet');
  view.render({ snapshot: s, serverNow: 5200, can: everything, chip: 5, notice: '', connected: true });
  assert.deepEqual(payout(1).children.map(node => node.className), ['seat-chip c25'], 'the win s profit stacks beside the stake in its chips');
  assert.equal(payout(1).children[0].textContent, '+25'); assert.equal(payout(1).children[0].classes?.has?.('seat-chip-drop') ?? true, true);
  assert.equal(seat(1).dataset.outcome, 'win'); assert.equal(join(1).children[5].textContent, 'Vinst');
  assert.equal(seat(2).classes.has('seat-shared-lost'), true, 'a lost stake is collected towards the dealer'); assert.equal(join(2).children[5].textContent, 'Förlust');
  assert.equal(seat(5).dataset.outcome, 'push'); assert.equal(payout(5).children.length, 0, 'a push stays as it is');
  assert.equal(side(1, 'pp').dataset.outcome, 'win'); assert.equal(side(1, 'pp').children.at(-1).textContent, '+30');
  assert.equal(side(1, 'tp').dataset.outcome, 'lose');
  assert.match(join(1).getAttribute('aria-description'), /^Vinst · huvudinsats 25 .*· tillbaka 50 .*· Perfekta par tillbaka 35 .*· 21\+3 förlorad$/);
  // A new round clears the felt's results.
  view.render({ snapshot: seatedAt([1, 2, 5], { phase: 'bets', roundId: null, round: null }), serverNow: 9000, can: everything, chip: 5, notice: '', connected: true });
  assert.equal(payout(1).children.length, 0); assert.equal(seat(2).classes.has('seat-shared-lost'), false); assert.equal(side(1, 'pp').hidden, true);
  view.close();
});

test('an own bet flies from the chosen chip to its box, and Ångra sends it back; other players chips do not fly', () => {
  const { document, nodes } = viewDocument(), flown = [];
  const make = document.createElement;
  document.createElement = tag => { const node = make(tag); node.getBoundingClientRect = () => ({ left: 10, top: 10, width: 40, height: 40 });
    node.animate = (frames, options) => { flown.push({ node, frames, options }); return {}; }; return node; };
  document.body = new Element('body');
  const view = createSharedRoomView({ document }); view.bind({ dispatch() {} });
  const bets = main => Array.from({ length: 7 }, (_, i) => ({ main: i === 0 ? main : i === 4 ? main : 0, pp: 0, tp: 0 }));
  const at = main => seatedAt([0], { bets: bets(main), owners: [actor, null, null, null, 'bob', null, null] });
  view.render({ snapshot: at(0), can: everything, chip: 10, notice: '', connected: true });
  assert.equal(flown.length, 0, 'the first drawing moves nothing');
  view.render({ snapshot: at(10), can: everything, chip: 10, notice: '', connected: true });
  assert.equal(flown.length, 1, 'one chip, to the own box only'); assert.equal(flown[0].node.className, 'seat-chip-fly c10');
  assert.match(flown[0].frames.at(-1).transform, /translate\(calc\(-50% \+ 0px\),calc\(-50% \+ 0px\)\)/);
  assert.equal(nodes.get('seats').children[0].children[0].children[0].children[0].children.at(-1).classes.has('seat-chip-landing'), true, 'the top chip waits for it');
  view.render({ snapshot: at(0), can: everything, chip: 10, notice: '', connected: true });
  assert.equal(flown.length, 2, 'Ångra sends it back'); assert.equal(flown[1].node.className, 'seat-chip-fly c10'); assert.equal(document.body.children.filter(node => node.className.startsWith('seat-chip-fly')).length, 2);
  view.close();
});
