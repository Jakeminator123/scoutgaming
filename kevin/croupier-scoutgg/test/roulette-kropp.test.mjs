// One Astrid for everyone at a table (Emil 5 Nov): the server's chain of clips per table (server/roulette-kropp.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kroppFranKatalog, LAS, GLID, LUGN_EFTER } from '../server/roulette-kropp.mjs';
import { createRouletteRounds } from '../server/roulette-rounds.mjs';
import { handling, LUGN } from '../public/roulette/js/kedja.mjs';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const katalog = JSON.parse(readFileSync(path.join(PUBLIC, 'roulette', 'katalog.json'), 'utf8'));
const d = katalog.dealers[katalog.standard.dealer];
const UTROP = d.utrop.klipp;
const T0 = 1_800_000_000_000;
const opt = { kast: [].concat(d.kast).length, limit: { min: 1, maxPerBet: 2000, maxTotal: 10000 } };   // as the routes: the catalogue's throws (two since 17 Nov)
const lugn = (f) => LUGN.has(handling(f));
const bet = [{ id: 'red', amount: 10 }];

function bordet() {
  const c = { t: T0 }, rounds = createRouletteRounds({ now: () => c.t }), kropp = kroppFranKatalog(katalog, PUBLIC, { now: () => c.t });
  const lage = () => rounds.lage('demo', null, opt);
  return { c, rounds, kropp, lage, poll: () => kropp.kedja('demo', lage().rundor) };
}
const gaplos = (k) => k.every((e, i) => i === 0 || e.startAt === k[i - 1].endAt);
const vid = (k, t) => k.find((e) => t >= e.startAt && t < e.endAt);

test('the chain is gapless, never the same clip twice in a row, and the same on every poll (every page sees the same)', () => {
  const b = bordet();
  const a = b.poll().kedja;
  assert.ok(gaplos(a), 'gapless');
  assert.ok(a[a.length - 1].endAt >= T0 + 20_000, 'laid ahead');
  for (let i = 1; i < a.length; i++) assert.notEqual(a[i].fil, a[i - 1].fil);
  b.c.t += 1000;
  const c = b.poll().kedja;
  for (const e of c) { const g = a.find((x) => x.startAt === e.startAt); if (g && e.startAt < T0 + 20_000) assert.deepEqual(e, g, 'nothing changes without news'); }
});

test('every round spins (Emil 10 Nov): nobody bet, still the throw at kastAt, with a calm clip (or nothing) cut at it', () => {
  const b = bordet(), U = b.lage().rundor.at(-1);
  const k = b.poll().kedja, e = vid(k, U.kastAt);
  assert.ok(e && e.kast && e.startAt === U.kastAt, `the throw at kastAt: ${e?.fil}`);
  const i = k.indexOf(e);
  assert.ok(i > 0 && lugn(k[i - 1].fil) && k[i - 1].endAt === U.kastAt, 'a calm clip cut at the throw');
  assert.ok(!k.some((x) => 'sen' in x), 'no late throws any more');
});

test('the throw at kastAt, then No more bets\'s clip, then only calm clips until the winners', () => {
  const b = bordet(), U = b.lage().rundor.at(-1);
  b.c.t = U.kastAt - 5000;
  const k = b.poll().kedja, i = k.findIndex((e) => e.kast);
  assert.ok(i > 0, 'a throw');
  assert.equal(k[i].startAt, U.kastAt);
  assert.ok(lugn(k[i - 1].fil) && k[i - 1].endAt === U.kastAt, 'a calm clip cut at the throw');
  const kast = JSON.parse(readFileSync(path.join(PUBLIC, [].concat(d.kast)[U.kast]), 'utf8'));
  assert.equal(k[i].fil, kast.klipp, 'the round\'s own throw clip');
  assert.equal(k[i + 1].fil, UTROP); assert.equal(k[i + 1].startAt, U.kastAt + kast.kontrakt.durationMs - GLID);
  for (const e of k.slice(i + 1)) if (e.startAt < U.kastAt + LUGN_EFTER) assert.ok(lugn(e.fil), `calm during the spin: ${e.fil}`);
  assert.ok(gaplos(k));
});

test('bets placed, taken back or placed in the last second never change the chain (nothing waits on a decision)', () => {
  const b = bordet(), U = b.lage().rundor.at(-1);
  b.c.t = U.kastAt - 6000;
  const fore = b.poll().kedja;
  b.rounds.satsa('demo', 'g1', { namn: 'Ann', insatser: bet }, opt);
  b.c.t = U.kastAt - 3000;
  b.rounds.satsa('demo', 'g1', { namn: 'Ann', insatser: [] }, opt);
  b.c.t = U.stangerAt - 500;
  b.rounds.satsa('demo', 'g2', { namn: 'Bo', insatser: bet }, opt);
  const r = b.poll();
  assert.equal(r.andrad, null);
  for (const e of fore) if (e.endAt > b.c.t && e.startAt < U.stangerAt + 5000) assert.deepEqual(r.kedja.find((x) => x.startAt === e.startAt), e, `unchanged: ${e.fil}`);
});

test('what lies within LAS never changes, over many rounds with bets coming and going (every page can trust its next clip)', () => {
  const b = bordet();
  let forra = b.poll().kedja, fast = T0 + LAS;
  const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  for (let n = 0; n < 900; n++) {                                          // 900 polls 200 ms apart: 3 min, several rounds
    b.c.t += 200;
    if (rnd() < 0.03) b.rounds.satsa('demo', `g${n % 3}`, { namn: 'X', insatser: rnd() < 0.7 ? bet : [] }, opt);
    const U = b.lage().rundor.at(-1);
    const ny = b.poll().kedja;
    assert.ok(gaplos(ny), `gapless at ${n}`);
    // fixed: started before the last poll's LAS (throws included: every round spins, nothing is undecided)
    for (const e of forra) {
      if (e.startAt >= fast || e.endAt <= b.c.t) continue;
      const m = ny.find((x) => x.startAt === e.startAt);
      assert.deepEqual(m && { fil: m.fil, startAt: m.startAt }, { fil: e.fil, startAt: e.startAt }, `poll ${n}: ${e.fil}@${e.startAt - T0} changed (round ${U.nr})`);
    }
    // every round's throw is in the chain at its moment, with a calm clip (or nothing) before it
    for (const r of b.lage().rundor) if (r.kastAt > b.c.t && r.kastAt < b.c.t + 20_000) {
      const i = ny.findIndex((e) => e.kast && e.startAt === r.kastAt);
      assert.ok(i > 0, `throw of round ${r.nr} in the chain`);
      assert.ok(lugn(ny[i - 1].fil) || ny[i - 1].endAt === r.kastAt);
    }
    forra = ny; fast = b.c.t + LAS;
  }
});

test('while she talks: calm clips where the chain is still free, and her span locked', () => {
  const b = bordet();
  b.poll();
  const fran = T0 + 9000, till = T0 + 16_000;
  const k = b.kropp.prata('demo', fran, till, b.lage().rundor);
  assert.ok(k[0].startAt <= fran - 1000 && k[k.length - 1].endAt >= till);
  for (const e of k) if (e.startAt >= T0 + LAS) assert.ok(lugn(e.fil), `calm while she talks: ${e.fil}`);
  b.c.t += 3000;
  const k2 = b.kropp.over('demo', fran - 1000, till);
  assert.deepEqual(k2, k, 'locked');
});

test('a table nobody looked at for a while starts over from a calm clip now', () => {
  const b = bordet();
  b.poll();
  b.c.t += 120_000;
  const k = b.poll().kedja;
  assert.ok(lugn(k[0].fil) && k[0].startAt === b.c.t);
  assert.ok(gaplos(k));
});
