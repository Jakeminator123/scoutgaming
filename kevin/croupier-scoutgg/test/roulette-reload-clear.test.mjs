// Ian's second review of !64 (f53cdb25): the page as spel.mjs wires it (the real ui.mjs and bordet.mjs, the API mocked).
// A plain reload during betting must send NO bet list: the server's bets for the open round are only drawn
// (ui.aterstall), never re-sent. Only the player's own action sends: Clear after the reload sends exactly one empty list.
// Before the fix the constructor's own redraw (ui.mjs, "början") told the table [] and the server dropped the held bet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// a minimal stand-in for the DOM: every element is a callable proxy that accepts anything and holds nothing;
// listeners are recorded so the test can press the page's buttons
const lyss = [];
const falskt = new Set(['contains', 'matches', 'hasAttribute']);
function stub(namn = 'el') {
  return new Proxy(function () {}, {
    get(_, k) {
      if (k === Symbol.toPrimitive) return () => 0;
      if (k === Symbol.iterator) return function* () {};
      if (k === 'then') return undefined;
      if (k === 'length') return 0;
      if (k === 'addEventListener') return (typ, fn) => lyss.push([namn, typ, fn]);
      if (k === 'closest') return () => null;
      if (falskt.has(k)) return () => false;
      return stub(`${namn}.${String(k)}`);
    },
    set: () => true,
    apply: () => stub(`${namn}()`),
  });
}
globalThis.document = stub('document');
globalThis.window = globalThis;
globalThis.addEventListener = (typ, fn) => lyss.push(['window', typ, fn]);
globalThis.removeEventListener = () => {};
globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 16);
const { skapaUI } = await import('../public/roulette/js/ui.mjs');
const { skapaBordet } = await import('../public/roulette/js/bordet.mjs');

const vanta = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now();
const STANGER = T0 + 60_000;

// the page after a reload: the server holds red 5 for the open round; the page has sent nothing yet
async function sidan() {
  let held = [{ id: 'red', amount: 5 }];
  const posts = [];
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('/api/roulette/round')) {
      return { ok: true, status: 200, json: async () => ({ nu: Date.now(), period: 35000, lead: 0, historik: [], saldo: 95,
        rundor: [{ nr: 7, stangerAt: STANGER, mina: held }] }) };
    }
    const body = JSON.parse(init.body);
    posts.push(body.insatser);
    held = body.insatser;
    return { ok: true, status: 200, json: async () => ({ antal: held.length }) };
  };
  const bordet = skapaBordet({ table: 't' });
  const lage0 = await bordet.starta();
  bordet.stoppa();
  // spel.mjs:346-354: the UI is made first (its constructor redraws), then the server's bets are drawn
  const ui = skapaUI(stub('rot'), { saldo: 100, historik: [1, 2, 3], nar: stub(), klocka: stub(), ljud: stub(),
    pjasBild: stub(), kvalitet: () => {}, spela: () => {}, delad: true,
    vidInsatser: (lista) => bordet.skicka(lista, bordet.aktuell?.stangerAt) });
  const u0 = lage0.rundor.at(-1);
  if (u0?.mina?.length && lage0.nu < u0.stangerAt) ui.aterstall(u0.mina);
  const klick = lyss.filter(([n, t]) => n === 'rot' && t === 'click').at(-1)[2];
  const tryck = (gor) => klick({ target: { classList: { contains: () => false },
    closest: (s) => (s === '[data-gor]' ? { dataset: { gor } } : null) } });
  return { posts, tryck, held: () => held, bordet };
}

test('reload with bets held by the server: the page sends no bet list, the server keeps the bet', async () => {
  const s = await sidan();
  await vanta(400);                                                      // past the 150 ms send delay
  assert.deepEqual(s.posts, [], 'no POST on a plain reload');
  assert.deepEqual(s.held(), [{ id: 'red', amount: 5 }]);
});

test('reload, then Clear: exactly one empty list is sent and the server holds nothing', async () => {
  const s = await sidan();
  await vanta(400);
  s.tryck('rensa');
  await vanta(400);
  assert.deepEqual(s.posts, [[]], 'one empty list, from the player\'s Clear');
  assert.deepEqual(s.held(), []);
  assert.equal(s.bordet.bekraftad, true);
});

test('the redraws the player did not make are silent: start, nyRunda and the clean-up timer', () => {
  const ui = readFileSync(new URL('../public/roulette/js/ui.mjs', import.meta.url), 'utf8');
  assert.match(ui, /sag\("Lägg din insats"\); ritaTyst\(\);/, 'the constructor\'s redraw');
  assert.match(ui, /nyRunda\(\) \{ if \(S\.fas === "klar"\) \{ nyttBord\(\); ritaTyst\(\); \}/, 'a new round');
  assert.match(ui, /if \(S\.fas === "satsa" && !S\.insatser\.size\) ritaTyst\(\); \}, 380\)/, 'the clean-up timer');
});
