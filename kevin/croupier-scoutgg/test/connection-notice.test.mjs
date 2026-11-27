import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createConnectionNotice, CUT_MS, MIN_MS, CALM_MS } from '../public/connection-notice.js';

// a document just big enough for the notice: elements with a class list, children and text
const fakeDoc = () => {
  const el = () => { const cls = new Set(), kids = []; return { id: '', textContent: '', innerHTML: '', attrs: {}, kids,
    classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c) },
    setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { kids.push(...c); }, remove() {},
    querySelector(s) { return (this.q ??= {})[s] ??= el(); } }; };
  return { hidden: false, head: el(), body: el(), createElement: el, addEventListener() {} };
};

// Emil 27 Nov (4G, croupier-consult/natsim): a line gone for seconds made the table stand still and cards come without her
// dealing them; the player is told why
test('"Connection problem" shows when the table has not answered for 2.5 s, never for a short blip, and goes when it answers again', () => {
  let n = 0;
  const doc = fakeDoc(), c = createConnectionNotice({ now: () => n, doc, nav: { onLine: true }, tick: 0 });
  n = CUT_MS - 100; assert.equal(c.update(), false, 'a short blip: nothing');
  c.ok(); n += CUT_MS + 100; assert.equal(c.update(), true, 'no answer for longer: shown');
  assert.equal(c.visible, true);
  const el = doc.body.kids[0];
  assert.equal(el.attrs.role, 'status');
  assert.equal(el.querySelector('b').textContent, 'Unstable connection');
  c.ok(); n += 100; assert.equal(c.update(), true, 'it stays while the line has been back only a moment');
  n += Math.max(CALM_MS, MIN_MS) + 50; c.ok(); c.update(); n += CALM_MS + 50; c.ok();
  assert.equal(c.update(), false, 'calm for a while: gone');
});

test('a plan that comes after its first card should have started shows it too; offline shows it; behind the loading screen never', () => {
  let n = 1000, act = true, online = true;
  const c = createConnectionNotice({ now: () => n, doc: fakeDoc(), nav: { get onLine() { return online; } }, active: () => act, tick: 0 });
  c.late(400); assert.equal(c.update(), false, 'a little late: nothing');
  c.late(1500); assert.equal(c.update(), true, 'a plan 1.5 s late: shown while she catches up');
  n += 5000; c.ok(); c.update(); n += 5000; c.ok(); assert.equal(c.update(), false);
  online = false; assert.equal(c.update(), true, 'the browser says it is offline');
  act = false; assert.equal(c.update(), false, 'behind the loading screen or in a background tab: never');
});

test('the table tells the notice of each answer and of each plan that came late', () => {
  const shared = readFileSync(new URL('../public/shared-table.js', import.meta.url), 'utf8'), app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(shared, /\$\('#reconnectTable'\)\.hidden=true;connection\?\.ok\(\);\}/, 'a state answer');
  assert.match(shared, /accept\(body,sentAt\);connection\?\.ok\(\);return true;/, 'an action answer');
  assert.match(shared, /const first=next\.plan\?\.steps\?\.find\(s=>s\.clip\)\?\.startAt;if\(first&&previous\)connection\?\.late\(time\(\)-first\);/);
  assert.match(app, /const connNotice = createConnectionNotice\(\{ texts: \{ title: txt\('connProblem'\), sub: txt\('connProblemSub'\) \}, active: \(\) => \(grind\?\.oppet\(\) \?\? true\) && !document\.hidden \}\);/);
  assert.match(app, /inside: playerInside, connection: connNotice,/);
  // Emil 27 Nov: the blackjack shows it at a stutter on a weak line too, as the roulette
  assert.match(app, /if \(\(\(dt > 250 && dt <= 1500\) \|\| \(vantar && nu - vantar > 300\)\) && svagLinje\(\)\) connNotice\.stutter\(\);/);
  assert.match(app, /tableMediaReady=true;preloadKbps=measuredKbps\(\);warmIdle\(\);/);
  const sv = readFileSync(new URL('../public/texter.js', import.meta.url), 'utf8');
  assert.ok(sv.includes("connProblem: 'Ostabil anslutning'"), 'in Swedish on a Swedish table');
});

test('the notice costs nothing when hidden: no blur over the dealer, and out of the page\'s layers when off', () => {
  const src = readFileSync(new URL('../public/connection-notice.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /backdrop-filter:/, 'a blur over the WebGL canvas stalled the page (120 times on 4G), even at opacity 0');
  assert.match(src, /opacity:0;visibility:hidden;/);
  assert.equal(MIN_MS, 3000); assert.equal(CALM_MS, 3000);
});
