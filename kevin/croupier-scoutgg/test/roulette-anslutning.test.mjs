// eCOGRA (19 Nov): the roulette page shows a lost connection and bets that did not reach the server (public/roulette).
// bordet.mjs reports "tappad" after two missed answers in a row, "omstart" on 503 {omstart:true}, "ok" on the next
// answer; a bet POST that fails is sent again with backoff while the round is open, and when it cannot be placed (409,
// 400 or the round closed) the page goes back to the server's list for the round. ui.mjs and spel.mjs show it.
// Ian's review of !54 (SV2-902): timeouts and offline/online, only the newest list in flight, an unknown outcome is
// checked with the server, a refusal shows the server's fresh list and reason, the operator's stop, no retry on 401/429.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { skapaBordet } from '../public/roulette/js/bordet.mjs';
import { sprak, TEXTER } from '../public/roulette/js/text.mjs';

const read = (p) => readFileSync(new URL(`../public/roulette/${p}`, import.meta.url), 'utf8');
const T0 = 1_800_000_000_000;
const lage = (over = {}) => ({ nu: Date.now(), period: 35000, lead: 0, historik: [], saldo: 100,
  rundor: [{ nr: 7, stangerAt: T0 + 20_000, mina: [{ id: 'red', amount: 5 }] }], ...over });
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const settle = async (n = 8) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

function setup(t, rounds, bets) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T0 });
  const calls = { round: 0, bets: [], init: [], logg: [] };
  globalThis.fetch = async (url, init) => {
    calls.init.push(init);
    if (String(url).startsWith('/api/roulette/round')) { calls.logg.push('GET'); return rounds(calls.round++); }
    calls.bets.push(JSON.parse(init.body)); calls.logg.push('POST'); return bets(calls.bets.length - 1);
  };
  const status = [], insatser = [], stopp = [];
  const b = skapaBordet({ table: 't', vidStatus: (s) => status.push(s.anslutning), vidStopp: (x) => stopp.push(x),
    vidInsatser: (typ, mina, orsak) => insatser.push(orsak == null ? [typ, mina] : [typ, mina, orsak]) });
  return { b, calls, status, insatser, stopp };
}
const vantad = () => { let ja, nej; const p = new Promise((a, b) => { ja = a; nej = b; }); return { p, ja, nej }; };
const ids = (x) => x.insatser.map((i) => i.id).join(',');

test('two missed answers in a row: tappad; the next answer: ok (one report each)', async (t) => {
  const { b, status } = setup(t, (i) => (i === 0 || i >= 3 ? json(200, lage()) : Promise.reject(new TypeError('fetch failed'))), () => json(200, {}));
  await b.starta();
  t.mock.timers.tick(1000); await settle();     // miss 1
  assert.deepEqual(status, []);
  t.mock.timers.tick(2000); await settle();     // miss 2 (backoff 2 s)
  assert.deepEqual(status, ['tappad']);
  t.mock.timers.tick(4000); await settle();     // answer
  assert.deepEqual(status, ['tappad', 'ok']);
  b.stoppa();
});

test('a server restart (503, omstart:true) says so at once', async (t) => {
  const { b, status } = setup(t, (i) => (i === 0 ? json(200, lage()) : json(503, { error: 'restarting', omstart: true })), () => json(200, {}));
  await b.starta();
  t.mock.timers.tick(1000); await settle();
  assert.deepEqual(status, ['omstart']);
  b.stoppa();
});

test('a bet POST that fails is sent again while the round is open, then ok', async (t) => {
  const { b, calls, insatser } = setup(t, () => json(200, lage()), (i) => (i < 2 ? Promise.reject(new TypeError('fetch failed')) : json(200, { antal: 1 })));
  await b.starta(); b.stoppa();
  b.skicka([{ id: 'red', amount: 10 }], b.aktuell.stangerAt);
  t.mock.timers.tick(150); await settle();
  assert.equal(calls.bets.length, 1); assert.deepEqual(insatser.map((x) => x[0]), ['osaker', 'forsoker'], 'checked with the server before retrying');
  t.mock.timers.tick(500); await settle();
  assert.equal(calls.bets.length, 2);
  t.mock.timers.tick(1000); await settle();
  assert.equal(calls.bets.length, 3);
  assert.deepEqual(insatser.map((x) => x[0]), ['osaker', 'forsoker', 'osaker', 'forsoker', 'ok']);
});

test('finding 4: closed (409) or refused (400): no retry; a fresh GET first, then the server\'s list and reason', async (t) => {
  for (const [code, fel, typ] of [[409, 'Betting is closed', 'stangd'], [400, 'Bet above the table limit', 'fel']]) {
    // the last poll said red 5; the server's state after the refusal says red 20 (another tab changed it)
    const { b, calls, insatser } = setup(t, (i) => json(200, lage(i ? { rundor: [{ nr: 7, stangerAt: T0 + 20_000, mina: [{ id: 'red', amount: 20 }] }] } : {})), () => json(code, { error: fel }));
    await b.starta(); b.stoppa();
    b.skicka([{ id: 'black', amount: 10 }], b.aktuell.stangerAt);
    t.mock.timers.tick(150); await settle();
    t.mock.timers.tick(10_000); await settle();
    assert.equal(calls.bets.length, 1, `${code}: not sent again`);
    assert.deepEqual(calls.logg, ['GET', 'POST', 'GET'], `${code}: the server is asked after the refusal`);
    assert.deepEqual(insatser, [[typ, [{ id: 'red', amount: 20 }], fel]]);
    assert.equal(b.bekraftad, false);
    t.mock.timers.reset();
  }
});

test('finding 6: 401, 403 and 429 are not retried; the reason is passed on', async (t) => {
  for (const code of [401, 403, 429]) {
    const { b, calls, insatser } = setup(t, () => json(200, lage()), () => json(code, { error: `why ${code}` }));
    await b.starta(); b.stoppa();
    b.skicka([{ id: 'black', amount: 10 }], b.aktuell.stangerAt);
    for (let i = 0; i < 10; i++) { t.mock.timers.tick(1000); await settle(); }
    assert.equal(calls.bets.length, 1, `${code}: not sent again`);
    assert.deepEqual(insatser, [['fel', [{ id: 'red', amount: 5 }], `why ${code}`]]);
    t.mock.timers.reset();
  }
  // a refusal without a body still says something
  const { b, insatser } = setup(t, () => json(200, lage()), () => ({ ok: false, status: 429, json: async () => { throw SyntaxError('no body'); } }));
  await b.starta(); b.stoppa();
  b.skicka([{ id: 'black', amount: 10 }], b.aktuell.stangerAt);
  t.mock.timers.tick(150); await settle();
  assert.deepEqual(insatser, [['fel', [{ id: 'red', amount: 5 }], 'HTTP 429']]);
});

test('finding 1: every GET and POST has a timeout signal; a timed-out GET counts as a miss', async (t) => {
  const timeout = () => Promise.reject(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }));
  const { b, calls, status } = setup(t, (i) => (i === 0 ? json(200, lage()) : timeout()), () => json(200, {}));
  await b.starta();
  b.skicka([{ id: 'black', amount: 10 }], b.aktuell.stangerAt);
  t.mock.timers.tick(1000); await settle();
  t.mock.timers.tick(2000); await settle();
  assert.deepEqual(status, ['tappad']);
  assert.ok(calls.init.length >= 3 && calls.init.every((i) => i.signal instanceof AbortSignal), 'GET and POST carry a signal');
  b.stoppa();
});

test('finding 1: the browser going offline says tappad at once; online asks the server at once', async (t) => {
  const forr = globalThis.window; globalThis.window = new EventTarget();
  t.after(() => { globalThis.window = forr; });
  const { b, calls, status } = setup(t, () => json(200, lage()), () => json(200, {}));
  await b.starta();
  window.dispatchEvent(new Event('offline'));
  assert.deepEqual(status, ['tappad']);
  const forre = calls.round;
  window.dispatchEvent(new Event('online')); await settle();
  assert.equal(calls.round, forre + 1, 'a GET at once, not at the next poll');
  assert.deepEqual(status, ['tappad', 'ok']);
  b.stoppa();
});

test('finding 2: one POST at a time and only the newest list; an older retry never lands after a newer list', async (t) => {
  const forsta = vantad();
  const { b, calls } = setup(t, () => json(200, lage()), (i) => (i === 0 ? forsta.p : json(200, { antal: 1 })));
  await b.starta(); b.stoppa();
  b.skicka([{ id: 'red', amount: 10 }], b.aktuell.stangerAt);            // A: on its way, no answer yet
  t.mock.timers.tick(150); await settle();
  b.skicka([{ id: 'black', amount: 10 }], b.aktuell.stangerAt);          // B: waits for A
  t.mock.timers.tick(150); await settle();
  assert.equal(calls.bets.length, 1, 'B is not sent while A is in flight');
  forsta.nej(new TypeError('fetch failed')); await settle();             // A fails: it is stale, B goes
  for (let i = 0; i < 8; i++) { t.mock.timers.tick(1000); await settle(); }
  assert.deepEqual(calls.bets.map(ids), ['red', 'black'], 'A is never sent again after B');
});

test('finding 3: no answer (timeout/network) is "osaker"; when the server has the list it is ok, with no resend', async (t) => {
  const lista = [{ id: 'black', amount: 10 }];
  // the POST got through but the answer was lost: the server's state shows the list
  const { b, calls, insatser } = setup(t, (i) => json(200, lage(i ? { rundor: [{ nr: 7, stangerAt: T0 + 20_000, mina: lista }] } : {})), () => Promise.reject(new TypeError('fetch failed')));
  await b.starta(); b.stoppa();
  b.skicka(lista, b.aktuell.stangerAt);
  t.mock.timers.tick(150); await settle();
  for (let i = 0; i < 6; i++) { t.mock.timers.tick(1000); await settle(); }
  assert.equal(calls.bets.length, 1, 'not sent again');
  assert.deepEqual(insatser.map((x) => x[0]), ['osaker', 'ok']);
  assert.deepEqual(insatser.at(-1)[1], lista);
  assert.equal(b.bekraftad, true);
});

test('finding 3: no answer and the server does not have the list: retried (never shown as "not placed" first)', async (t) => {
  const { b, calls, insatser } = setup(t, () => json(200, lage()), (i) => (i === 0 ? Promise.reject(new TypeError('fetch failed')) : json(200, { antal: 1 })));
  await b.starta(); b.stoppa();
  b.skicka([{ id: 'black', amount: 10 }], b.aktuell.stangerAt);
  t.mock.timers.tick(150); await settle();
  assert.equal(b.bekraftad, false, 'unknown: at the close the server\'s list is used');
  t.mock.timers.tick(500); await settle();
  assert.equal(calls.bets.length, 2);
  assert.deepEqual(insatser.map((x) => x[0]), ['osaker', 'forsoker', 'ok']);
  assert.equal(b.bekraftad, true);
});

test('finding 5: the operator\'s stop in GET /round is reported once, and again when lifted', async (t) => {
  const steg = [null, 'Game suspended by operator', 'Game suspended by operator', null];
  const { b, stopp } = setup(t, (i) => json(200, lage({ stopp: steg[Math.min(i, 3)] })), () => json(200, {}));
  await b.starta();
  for (let i = 0; i < 3; i++) { t.mock.timers.tick(1000); await settle(); }
  assert.deepEqual(stopp, ['Game suspended by operator', null]);
  b.stoppa();
});

test('finding 5: a bet refused by the operator\'s stop (409) is "fel" with the reason, not "betting had closed"', async (t) => {
  const { b, insatser, stopp } = setup(t, (i) => json(200, lage(i ? { stopp: 'Player suspended' } : {})), () => json(409, { error: 'Player suspended' }));
  await b.starta(); b.stoppa();
  b.skicka([{ id: 'black', amount: 10 }], b.aktuell.stangerAt);
  t.mock.timers.tick(150); await settle();
  assert.deepEqual(insatser, [['fel', [{ id: 'red', amount: 5 }], 'Player suspended']]);
  assert.deepEqual(stopp, ['Player suspended'], 'the fresh GET also shows the stop');
});

test('a POST that never gets through before the round closes: not placed', async (t) => {
  const { b, insatser } = setup(t, () => json(200, lage({ rundor: [{ nr: 7, stangerAt: Date.now() + 1200, mina: [] }] })), () => Promise.reject(new TypeError('fetch failed')));
  await b.starta(); b.stoppa();
  b.skicka([{ id: 'red', amount: 10 }], b.aktuell.stangerAt);
  for (let i = 0; i < 6; i++) { t.mock.timers.tick(1000); await settle(); }
  assert.equal(insatser.at(-1)[0], 'stangd');
});

// Ian's second review of !54 (dd4e397): N1-N4 and the wording of (4)/(5)
const tidut = () => Promise.reject(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }));
test('N1: Clear while an uncertain POST is being checked: the empty list is sent, the removed bet is never sent again', async (t) => {
  const kollen = vantad();
  const { b, calls } = setup(t, (i) => (i === 1 ? kollen.p : json(200, lage())), (i) => (i === 0 ? tidut() : json(200, { antal: 0 })));
  await b.starta(); b.stoppa();
  b.skicka([{ id: 'black', amount: 10 }], b.aktuell.stangerAt);          // A: times out
  t.mock.timers.tick(150); await settle();                               // "Checking your bets": the GET is pending
  b.skicka([], b.aktuell.stangerAt);                                     // the player presses Clear
  kollen.ja(json(200, lage())); await settle();
  for (let i = 0; i < 8; i++) { t.mock.timers.tick(1000); await settle(); }
  assert.deepEqual(calls.bets.map(ids), ['black', ''], 'A once, then the empty list; A never again');
  assert.equal(b.bekraftad, true);
});

test('N1: Clear with nothing ever sent to the round and nothing held by the server: nothing is sent', async (t) => {
  const tom = lage({ rundor: [{ nr: 7, stangerAt: T0 + 20_000, mina: [] }] });
  const { b, calls } = setup(t, () => json(200, tom), () => json(200, {}));
  await b.starta(); b.stoppa();
  b.skicka([{ id: 'black', amount: 10 }], b.aktuell.stangerAt);
  b.skicka([], b.aktuell.stangerAt);                                     // within the 150 ms: A was never sent
  for (let i = 0; i < 3; i++) { t.mock.timers.tick(1000); await settle(); }
  assert.equal(calls.bets.length, 0);
});

// Ian's review of !54 in main (f92b570): X1, a reload followed by Clear
test('X1: reload with bets held by the server, then Clear: the empty list is sent and the server holds nothing', async (t) => {
  // a fresh page (the reload): nothing sent from this page, the server's poll holds red 5 for the round
  let held = [{ id: 'red', amount: 5 }];
  const { b, calls, insatser } = setup(t, () => json(200, lage({ rundor: [{ nr: 7, stangerAt: T0 + 20_000, mina: held }] })),
    (i) => { held = calls.bets[i].insatser; return json(200, { antal: held.length }); });
  await b.starta(); b.stoppa();
  b.skicka([], b.aktuell.stangerAt);                                     // the player presses Clear
  for (let i = 0; i < 3; i++) { t.mock.timers.tick(1000); await settle(); }
  assert.deepEqual(calls.bets.map(ids), [''], 'the empty list is sent once');
  assert.deepEqual(held, [], 'the server no longer holds the bet');
  assert.equal(b.bekraftad, true);
  assert.ok(!insatser.some(([typ]) => typ === 'fel' || typ === 'stangd'));
});

test('N2: the checking GET fails too: still uncertain, never "ok" from the stale poll; the POST is retried', async (t) => {
  const lista = [{ id: 'red', amount: 5 }];                              // the same list as the last poll's mina
  const { b, calls, insatser } = setup(t, (i) => (i === 1 ? Promise.reject(new TypeError('fetch failed')) : json(200, lage())), (i) => (i === 0 ? tidut() : json(200, { antal: 1 })));
  await b.starta(); b.stoppa();
  b.skicka(lista, b.aktuell.stangerAt);
  t.mock.timers.tick(150); await settle();
  assert.deepEqual(insatser.map((x) => x[0]), ['osaker', 'forsoker'], 'no "ok" without the server\'s answer');
  assert.equal(b.bekraftad, false);
  t.mock.timers.tick(500); await settle();
  assert.equal(calls.bets.length, 2, 'sent again');
  assert.equal(insatser.at(-1)[0], 'ok'); assert.equal(b.bekraftad, true);
});

test('N2: the round closes with the outcome still unknown: reported uncertain with no list, never the stale poll', async (t) => {
  const { b, insatser } = setup(t, (i) => (i === 0 ? json(200, lage({ rundor: [{ nr: 7, stangerAt: T0 + 1200, mina: [{ id: 'red', amount: 5 }] }] })) : Promise.reject(new TypeError('fetch failed'))), () => tidut());
  await b.starta(); b.stoppa();
  b.skicka([{ id: 'red', amount: 5 }], b.aktuell.stangerAt);
  for (let i = 0; i < 6; i++) { t.mock.timers.tick(1000); await settle(); }
  assert.deepEqual(insatser.at(-1), ['osaker', null]);
  assert.ok(!insatser.some(([typ]) => typ === 'ok' || typ === 'stangd'), 'nothing certain is said');
  assert.equal(b.bekraftad, false, 'at the close the server\'s list is used');
});

test('(4): a refusal whose fresh GET fails: the reason is shown, but no list is presented as the server\'s', async (t) => {
  const { b, insatser } = setup(t, (i) => (i === 0 ? json(200, lage()) : Promise.reject(new TypeError('fetch failed'))), () => json(400, { error: 'Max 2000 per bet' }));
  await b.starta(); b.stoppa();
  b.skicka([{ id: 'black', amount: 3000 }], b.aktuell.stangerAt);
  t.mock.timers.tick(150); await settle();
  assert.deepEqual(insatser, [['fel', null, 'Max 2000 per bet']]);
  assert.equal(b.bekraftad, false);
});

test('N3: a 400 for list A while the player has changed to B: A\'s refusal does not revert the page, B is sent', async (t) => {
  const kollen = vantad();
  const { b, calls, insatser } = setup(t, (i) => (i === 1 ? kollen.p : json(200, lage())), (i) => (i === 0 ? json(400, { error: 'Invalid bet' }) : json(200, { antal: 1 })));
  await b.starta(); b.stoppa();
  b.skicka([{ id: 'black', amount: 10 }], b.aktuell.stangerAt);          // A: refused, its fresh GET pending
  t.mock.timers.tick(150); await settle();
  b.skicka([{ id: 'red', amount: 10 }], b.aktuell.stangerAt);            // B
  kollen.ja(json(200, lage())); await settle();
  t.mock.timers.tick(150); await settle();
  assert.deepEqual(insatser.filter(([typ]) => typ === 'fel' || typ === 'stangd'), [], 'A\'s refusal is not reported');
  assert.deepEqual(calls.bets.map(ids), ['black', 'red']);
  assert.equal(b.bekraftad, true);
});

test('(5): "closed by the operator" is a refusal with its reason, only "Betting is closed" is "betting had closed"', async (t) => {
  for (const [fel, typ] of [['Roulette is closed by the operator for maintenance', 'fel'], ['Betting is closed', 'stangd']]) {
    const { b, insatser } = setup(t, () => json(200, lage()), () => json(409, { error: fel }));
    await b.starta(); b.stoppa();
    b.skicka([{ id: 'black', amount: 10 }], b.aktuell.stangerAt);
    t.mock.timers.tick(150); await settle();
    assert.equal(insatser[0][0], typ, fel);
    t.mock.timers.reset();
  }
});

test('N4: A, B, then A again while A is in flight; A fails: A is sent again; when A got through, nothing is resent and it is confirmed', async (t) => {
  for (const forstaGarFram of [false, true]) {
    const forsta = vantad();
    const { b, calls } = setup(t, () => json(200, lage()), (i) => (i === 0 ? forsta.p : json(200, { antal: 1 })));
    await b.starta(); b.stoppa();
    const A = [{ id: 'black', amount: 10 }], B = [{ id: 'red', amount: 10 }];
    b.skicka(A, b.aktuell.stangerAt); t.mock.timers.tick(150); await settle();   // A in flight
    b.skicka(B, b.aktuell.stangerAt); t.mock.timers.tick(150); await settle();
    b.skicka(A, b.aktuell.stangerAt); t.mock.timers.tick(150); await settle();   // back to A
    if (forstaGarFram) forsta.ja(json(200, { antal: 1 })); else forsta.nej(new TypeError('fetch failed'));
    await settle();
    for (let i = 0; i < 4; i++) { t.mock.timers.tick(1000); await settle(); }
    assert.deepEqual(calls.bets.map(ids), forstaGarFram ? ['black'] : ['black', 'black'], `A got through: ${forstaGarFram}`);
    assert.equal(b.bekraftad, true);
    t.mock.timers.reset();
  }
});

test('texts in English and Swedish (blackjack\'s wording), the UI and the page wired', () => {
  assert.equal(sprak('en').t.connectionLost, 'Connection lost. Reconnecting to your table.');
  assert.equal(sprak('sv').t.connectionLost, 'Anslutningen bröts. Ansluter till ditt bord igen.');
  for (const k of ['restarting', 'betsRetrying', 'betsNotPlaced', 'betsRefused', 'betsRefusedWhy', 'betsChecking', 'operatorStop', 'interrupted', 'dismiss']) { assert.ok(TEXTER.en[k], `en ${k}`); assert.ok(TEXTER.sv[k], `sv ${k}`); }
  assert.equal(sprak('sv').t.balance, 'Saldo', 'the whole game in Swedish on a Swedish table (kevin-staging SV2-885, 19 Nov)');
  const ui = read('js/ui.mjs'), spel = read('js/spel.mjs');
  assert.match(ui, /<div class="abs anslutning glas dold" role="status" aria-live="polite"><\/div>/);
  assert.equal(sprak('en').t.betsRefusedWhy('x'), 'Your bets could not be placed: x');
  assert.match(ui, /if \(S\.tappad\) \{ tips\(stoppText \?\? T\.connectionLost\); return; \}/, 'chips locked while the connection is lost or the operator stopped');
  assert.match(ui, /const b = \$\("\.anslutning"\), las = anslutningLage !== "ok" \|\| !!stoppText;/, 'the operator\'s stop locks the chips too');
  assert.match(ui, /T\.betsRefusedWhy\(orsak\)/, 'the server\'s reason is shown');
  assert.match(ui, /if \(S\.fas === "satsa" && mina\) \{/, 'an unknown server list (null) does not redraw the chips');
  assert.match(spel, /vidStopp: \(t\) => \{ stoppNu = t; ui\?\.stopp\?\.\(t\); \}/, 'the operator\'s stop wired (optional: the mobile UI has no stop banner)');
  assert.match(spel, /ui\.las\(bordet\.bekraftad \? null : \(r\?\.mina \?\? \[\]\)\)/, 'unconfirmed bets: the server\'s list at the close');
  assert.match(ui, /if \(delad && S\.fas === "satsa" && !S\.tyst\) vidInsatser/, 'the server\'s list is drawn without sending it back');
  assert.match(spel, /if \(U0\?\.mina\?\.length && LAGE0\.nu < U0\.stangerAt\) ui\.aterstall\(U0\.mina\);/, 'own bets drawn at the first state');
  assert.match(spel, /sessionStorage\.getItem\(AVBRUTNA\)/, 'the interrupted-round receipt is shown once per round');
});
