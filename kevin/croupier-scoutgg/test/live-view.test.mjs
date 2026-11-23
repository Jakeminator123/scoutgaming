import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

// Kevin 23 Nov ("more like a live casino ... this would fall under new view label"): the Live view, a third view on trial,
// switched on by ?view=live and by nothing else. These tests hold the two things that must not slip: without the parameter
// nothing of it runs or loads, and what it prints lies on the same table plane as the cards.
const read = f => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const flag = read('live-view-flag.js'), html = read('index.html'), css = read('live-view.css');

function page(search, innerWidth = 1440, stored = null) {
  const classes = new Set(), added = [];
  const document = { documentElement: { classList: { add: c => classes.add(c), contains: c => classes.has(c) }, dataset: {} },
    head: { appendChild: e => added.push(e) }, createElement: tag => ({ tag }) };
  // stored: what this browser keeps from the table settings (view-switch.js); null = a browser with no storage at all
  const sandbox = { document, location: { search }, URLSearchParams, innerWidth, ...(stored ? { localStorage: { getItem: k => stored[k] ?? null } } : {}) };
  vm.runInNewContext(flag, sandbox);
  return { classes: [...classes], dataset: document.documentElement.dataset, added, LIVE_VIEW: sandbox.LIVE_VIEW };
}

test('without ?view=live the switch does nothing: no class, no stylesheet, no module, no LIVE_VIEW', () => {
  for (const search of ['', '?dealer=paow&session=paow&table=paow', '?view=desk', '?view=', '?layout=desk&felt=blue', '?VIEW=live']) {
    const p = page(search);
    assert.deepEqual(p.classes, [], search); assert.deepEqual(p.added, [], search); assert.deepEqual(p.dataset, {}, search); assert.equal(p.LIVE_VIEW, undefined, search);
  }
});

test('?view=live sets html.live, the felt, the card size, and fetches the view\'s own stylesheet and module', () => {
  const p = page('?dealer=paow&view=live');
  assert.deepEqual(p.classes, ['live']); assert.equal(p.dataset.liveFelt, 'green');
  assert.deepEqual({ ...p.LIVE_VIEW }, { felt: 'green', cardScale: 1.3 }, 'the wide table: 1.3 (today 1.2)');
  assert.deepEqual(p.added.map(e => [e.tag, e.rel ?? e.type, e.href ?? e.src]), [['link', 'stylesheet', '/live-view.css'], ['script', 'module', '/live-view.js']]);
  assert.equal(page('?view=live', 390).LIVE_VIEW.cardScale, 1.25, 'the phone: 1.25, its frame is cut a little at both sides');
  assert.equal(page('?view=live&felt=Blue').LIVE_VIEW.felt, 'blue');
  assert.equal(page('?view=live&felt=%231C7A55').LIVE_VIEW.felt, '1c7a55', 'six hex digits, with or without #');
  assert.equal(page('?view=live&cards=1.4').LIVE_VIEW.cardScale, 1.4, 'the trial knob');
  assert.equal(page('?view=live&cards=3').LIVE_VIEW.cardScale, 1.3, 'out of range: the default');
});

test('the page has one hook: the switch script in the stage, before the first paint; nothing of the view is linked statically', () => {
  assert.equal(html.split('<script src="/live-view-flag.js"></script>').length - 1, 1);
  assert.match(html, /<script src="\/layout-flag\.js"><\/script>\s*<script src="\/live-view-flag\.js"><\/script>\s*<script src="\/desk-mode\.js"><\/script>/);
  assert.doesNotMatch(html, /live-view\.css|live-view\.js"/, 'the stylesheet and the module come only through the switch');
});

test('every rule of the view\'s stylesheet is under html.live (or styles the view\'s own layer)', () => {
  // each chunk before a "}" is: [an @media line {] a selector list { declarations
  const chunks = css.replace(/\/\*[\s\S]*?\*\//g, '').split('}').map(c => c.split('{').slice(0, -1).map(x => x.trim()).filter(Boolean));
  const lists = chunks.flat().filter(sel => !sel.startsWith('@media'));
  assert.ok(lists.length > 12, `${lists.length} selector lists`);
  for (const list of lists) {
    const flat = list.replace(/\([^()]*\)/g, '()');   // commas inside :is(...) are not a list
    for (const one of flat.split(',')) assert.match(one.trim(), /^html(\.[a-z-]+)*\.live\b|^\.live-felt\b|^#stage\.pending > \.live-felt$/, `not scoped: ${one.trim()}`);
  }
});

test('card-table-layout: the card size is the dealer\'s own unless the Live view is on, and only a dealer who has a size gets the view\'s', async () => {
  const { cardScale } = await import('../public/card-table-layout.js'), { dealer } = await import('../public/dealers.js');
  const own = dealer.cardScale ?? 1;
  delete globalThis.LIVE_VIEW; assert.equal(cardScale(), own);
  globalThis.LIVE_VIEW = { cardScale: 1.3 };
  try { assert.equal(cardScale(), dealer.cardScale ? 1.3 : 1); globalThis.LIVE_VIEW = {}; assert.equal(cardScale(), own, 'no size in LIVE_VIEW: the dealer\'s own'); }
  finally { delete globalThis.LIVE_VIEW; }
  assert.equal(cardScale(), own);
});

test('the table plane: a card-sized step lies as the cards lie on the reference row, the rows converge mildly, and the map inverts', async () => {
  const { toFrame, toPlane } = await import('../public/live-view.js');
  const [x0, y0] = toFrame(0, 0);
  assert.equal(y0, 1090); assert.ok(Math.abs(x0 - 538.6) < 1e-9);
  const [x1] = toFrame(1, 0), [, y1] = toFrame(0, 1);
  assert.ok(Math.abs(x1 - x0 - 1) < 1e-9, 'one frame px across');
  assert.ok(Math.abs(y1 - y0 - .535) < .001, 'and .535 px toward the player, the cards\' own depth (card-table-layout.js feltDepth)');
  for (const [x, y] of [[108.6, 1024.6], [538.6, 894.3], [968.5, 1132.5], [300, 1500], [-600, 800]]) {
    const [U, W] = toPlane(x, y), [bx, by] = toFrame(U, W);
    assert.ok(Math.abs(bx - x) < 1e-6 && Math.abs(by - y) < 1e-6);
  }
  // her cards' row (y 894) against the players' (y 1114): a step across is 0.85-0.95 times as long there
  const across = y => { const [U, W] = toPlane(538.6, y); return toFrame(U + 100, W)[0] - toFrame(U, W)[0]; };
  const ratio = across(894.3) / across(1114.5);
  assert.ok(ratio > .85 && ratio < .95, `mild convergence: ${ratio.toFixed(3)}`);
});

test('the printing: the three rule lines letter by letter, seven spots with two wings each, the wordmark on the deep table only', async () => {
  const { drawPrint } = await import('../public/live-view.js');
  const fake = () => { const said = [], paths = []; let open = 0;
    return { said, paths, save() {}, restore() {}, transform() {}, setTransform() {}, beginPath() { open++; }, moveTo() {}, lineTo() {}, closePath() { paths.push(open); }, fill() {}, stroke() {},
      fillText(t) { said.push(t); }, measureText: t => ({ width: 10 * [...t].length }) }; };
  const rings = [[108.6, 1132.6], [252.5, 1182.5], [394.6, 1212.5], [538.6, 1222.5], [682.6, 1212.5], [826.6, 1182.5], [968.5, 1132.5]];
  const g = fake(); drawPrint(g, rings, { deep: false, cards: 1.3 });
  const letters = g.said.join('');
  for (const line of ['BLACKJACKPAYS3TO2', 'DEALERSTANDSONALL17s', 'INSURANCEPAYS2TO1']) assert.ok(letters.includes(line), line);
  assert.equal(g.said.filter(t => t === 'PP').length, 7); assert.equal(g.said.filter(t => t === '21+3').length, 7);
  assert.equal(g.paths.length, 7 * 4, 'per spot: two rings and two wings are closed shapes');
  assert.ok(!letters.includes('scout/gaming'));
  const deep = fake(); drawPrint(deep, rings, { deep: true });
  assert.ok(deep.said.join('').includes('scout/gaming'), 'the phone\'s deep table carries the wordmark');
});

// Kevin 23 Nov ("apply"): Klippstudio's game pane builds its own address, so ?view=live cannot be typed there. The view can
// also be chosen in the table settings of a local game (view-switch.js); the choice is kept in the browser.
test('the choice from the table settings turns the view on without the parameter; ?view= in the address wins over it', () => {
  const live = { 'sg-view': 'live', 'sg-felt': 'blue' };
  const p = page('?dealer=paow&session=ks-paow', 1440, live);
  assert.deepEqual(p.classes, ['live']); assert.equal(p.LIVE_VIEW.felt, 'blue', 'with the felt chosen there');
  assert.equal(page('', 390, { 'sg-view': 'live' }).LIVE_VIEW.felt, 'green', 'no felt kept: green');
  for (const search of ['?view=standard', '?view=', '?view=desk']) assert.deepEqual(page(search, 1440, live).classes, [], `${search} turns it off whatever was chosen`);
  assert.equal(page('?view=live', 1440, live).LIVE_VIEW.felt, 'green', 'asked for in the address: the address decides the felt too');
  assert.equal(page('?felt=red', 1440, live).LIVE_VIEW.felt, 'red', 'a felt in the address over the kept one');
  for (const kept of [{}, { 'sg-view': 'standard' }, { 'sg-felt': 'blue' }]) assert.deepEqual(page('', 1440, kept).classes, [], 'nothing chosen: nothing runs');
});

test('the switch is a row in the table settings of a local game only, and stores the view with its felt', async () => {
  const { viewChoices, storeChoice } = await import('../public/view-switch.js');
  const root = (on, felt) => ({ classList: { contains: c => on && c === 'live' }, dataset: felt ? { liveFelt: felt } : {} });
  assert.deepEqual(viewChoices(root(false)).options.map(o => o[0]), ['', 'green', 'blue', 'red']);
  assert.equal(viewChoices(root(false)).value, '', 'the standard views');
  assert.equal(viewChoices(root(true, 'blue')).value, 'blue'); assert.equal(viewChoices(root(true, '1c7a55')).value, 'green', 'a felt from the address that is not one of the three: shown as green');
  const kept = new Map(), store = { setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k) };
  storeChoice(store, 'red'); assert.deepEqual([...kept], [['sg-view', 'live'], ['sg-felt', 'red']]);
  storeChoice(store, ''); assert.equal(kept.has('sg-view'), false, 'Standard: the view is forgotten');
  const src = read('view-switch.js');
  assert.match(src, /if \(globalThis\.SESSION_LOG && pop && !document\.querySelector\('#viewPick'\)\)/, 'no row on staging or production');
  assert.equal(html.split('<script type="module" src="/view-switch.js"></script>').length - 1, 1, 'loaded once, as a module');
});
