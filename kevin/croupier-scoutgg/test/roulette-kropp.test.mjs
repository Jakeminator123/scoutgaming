// One Astrid for everyone at a table (Emil 5 Nov): the server's chain of clips per table (server/roulette-kropp.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kroppFranKatalog, kastPlan, LAS, GLID, LUGN_EFTER } from '../server/roulette-kropp.mjs';
import { createRouletteRounds, SEN_KAST } from '../server/roulette-rounds.mjs';
import { handling, langd, LUGN } from '../public/roulette/js/kedja.mjs';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const katalog = JSON.parse(readFileSync(path.join(PUBLIC, 'roulette', 'katalog.json'), 'utf8'));
const d = katalog.dealers[katalog.standard.dealer];
const UTROP = d.utrop.klipp;
const T0 = 1_800_000_000_000;
const opt = { kast: 3, limit: { min: 1, maxPerBet: 2000, maxTotal: 10000 } };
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

test('no gesture spans a moment she may throw: the throw before the close and the late one just after it', () => {
  const b = bordet(), U = b.lage().rundor.at(-1);
  const k = b.poll().kedja;
  for (const t of [U.kastAt, U.stangerAt + SEN_KAST]) {
    const e = vid(k, t);
    assert.ok(e && (lugn(e.fil) || e.endAt <= t), `${t - T0}: ${e?.fil}`);
  }
  assert.ok(!k.some((e) => e.kast), 'nobody bet: no throw in the chain');
});

test('bets before the decision: the throw at kastAt, then No more bets\'s clip, then only calm clips until the winners', () => {
  const b = bordet(), U = b.lage().rundor.at(-1);
  b.rounds.satsa('demo', 'g1', { namn: 'Ann', insatser: bet }, opt);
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

test('a late bet: the throw just after the close, No more bets said in it (no calm clip of it after)', () => {
  const b = bordet(), U = b.lage().rundor.at(-1);
  b.c.t = U.beslutAt + 500;
  b.poll();
  b.rounds.satsa('demo', 'g1', { namn: 'Ann', insatser: bet }, opt);       // after the decision point: late
  let k = b.poll().kedja;
  const i = k.findIndex((e) => e.kast);
  assert.equal(k[i].startAt, U.stangerAt + SEN_KAST, 'assumed at once, at the late moment');
  assert.ok(k[i].sen); assert.notEqual(k[i + 1].fil, UTROP);
  b.c.t = U.stangerAt + 50;                                                // closed: decided
  k = b.poll().kedja;
  assert.equal(k.find((e) => e.kast).startAt, U.stangerAt + SEN_KAST);
});

test('a bet taken back before the decision: the throw leaves the chain, the change is reported, what was fixed stays', () => {
  const b = bordet(), U = b.lage().rundor.at(-1);
  b.rounds.satsa('demo', 'g1', { namn: 'Ann', insatser: bet }, opt);
  b.c.t = U.kastAt - 6000;
  const fore = b.poll().kedja;
  assert.ok(fore.some((e) => e.kast));
  b.c.t = U.kastAt - 3000;
  b.rounds.satsa('demo', 'g1', { namn: 'Ann', insatser: [] }, opt);
  b.c.t = U.beslutAt + 60;
  const r = b.poll();
  assert.ok(!r.kedja.some((e) => e.kast && e.startAt === U.kastAt), 'no throw at kastAt');
  assert.ok(r.andrad !== null && r.andrad <= U.kastAt + 1, `changed at ${r.andrad - U.kastAt}`);
  for (const e of fore) if (e.endAt < U.kastAt) assert.deepEqual(r.kedja.find((x) => x.startAt === e.startAt), e, 'before the throw: unchanged');
  // the calm clip that was cut for the throw plays to its end instead
  const skuren = fore.find((e) => e.endAt === U.kastAt && !e.kast), nu = r.kedja.find((x) => x.startAt === skuren.startAt);
  assert.equal(nu.fil, skuren.fil); assert.equal(nu.endAt, skuren.startAt + langd(skuren.fil));
});

test('what lies within LAS never changes, over many rounds with bets coming and going (every page can trust its next clip)', () => {
  const b = bordet();
  let forra = b.poll().kedja, fast = T0 + LAS, forraOsaker = [];
  const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  for (let n = 0; n < 900; n++) {                                          // 900 polls 200 ms apart: 3 min, several rounds
    b.c.t += 200;
    if (rnd() < 0.03) b.rounds.satsa('demo', `g${n % 3}`, { namn: 'X', insatser: rnd() < 0.7 ? bet : [] }, opt);
    const U = b.lage().rundor.at(-1), plan = kastPlan(b.lage().rundor, b.c.t);
    const ny = b.poll().kedja;
    assert.ok(gaplos(ny), `gapless at ${n}`);
    // fixed: started before the last poll's LAS, and before any moment not decided then
    for (const e of forra) {
      if (e.startAt >= fast || e.endAt <= b.c.t) continue;
      const m = ny.find((x) => x.startAt === e.startAt);
      if (e.kast || plan.osaker.some((o) => o >= e.startAt && o <= e.endAt + 1) || forraOsaker.some((o) => o >= e.startAt && o <= e.endAt + 1)) continue;   // a throw still undecided may cut or free it
      assert.deepEqual(m && { fil: m.fil, startAt: m.startAt }, { fil: e.fil, startAt: e.startAt }, `poll ${n}: ${e.fil}@${e.startAt - T0} changed (round ${U.nr})`);
    }
    // a throw that happens is in the chain at its moment, with a calm clip (or nothing) before it
    for (const r of b.lage().rundor) if (r.spelas === true && r.kastAt > b.c.t && r.kastAt < b.c.t + 20_000) {
      const i = ny.findIndex((e) => e.kast && e.startAt === r.kastAt);
      assert.ok(i > 0, `throw of round ${r.nr} in the chain`);
      assert.ok(lugn(ny[i - 1].fil) || ny[i - 1].endAt === r.kastAt);
    }
    forra = ny; fast = b.c.t + LAS; forraOsaker = plan.osaker;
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
