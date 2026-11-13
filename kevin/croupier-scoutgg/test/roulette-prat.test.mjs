// The dealer talks on her own (Emil 2 Nov): what stands out on the wheel, and when she says something.
// (Copied into kevin-staging as test/roulette-prat.test.mjs.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { monster, createRoulettePrat } from '../server/roulette-prat.mjs';

test('what stands out: a colour run, odd/even, a number again, zero', () => {
  assert.equal(monster([5, 3, 1, 30, 2]), 'red 4 times in a row');
  assert.equal(monster([17, 4, 17, 8]), 'black 4 times in a row; 17 again, it also came 2 rounds ago');
  assert.equal(monster([0, 32, 15]), 'zero came up');
  assert.equal(monster([10, 12, 14, 16, 3]), 'even 4 times in a row');
  assert.match(monster([7, 7, 1]), /7 twice in a row/);
  assert.equal(monster([12, 35]), null);
});

// the director is named here: a question when there is someone to ask, else a joke
const valj = (o) => { valj.sist = o; return o.namngivna ? { inslag: 'fraga', ord: 18 } : { inslag: 'skamt', ord: 24 }; };
function rig() {
  const c = { t: 1_000_000, now: () => c.t }, said = [];
  const chat = { prat: async ({ kind, facts }) => ({ text: `${kind}:${JSON.stringify(facts)}` }) };
  const lip = { ready: () => true, ledig: () => 0, tal: async (o) => { said.push(o); return o; } };
  return { c, said, p: createRoulettePrat({ chat, lip, valj, now: c.now, random: () => 0.1 }) };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('after a round that spun she says one line, timed for when the picture is back on her', async () => {
  const { c, said, p } = rig();
  const r1 = { nr: 1, kastAt: c.t - 6000, spelas: true, spelare: 2, mal: 17, vinnare: [{ namn: 'Emil', belopp: 360, netto: 350 }, { namn: 'Rickard', belopp: 500, netto: -500 }], antalVinnare: 2 };
  const s = { rundor: [r1, { nr: 2, kastAt: r1.kastAt + 35000, spelas: null, spelare: 0 }], historik: [17, 4, 17] };
  p.aktiv('demo', 'g1', 'Emil'); p.tick('demo', s); await tick(); p.tick('demo', s); await tick();
  assert.equal(said.length, 1);
  assert.equal(said[0].kind, 'resultat'); assert.equal(said[0].startAt, r1.kastAt + 21000);
  // Rickard hit but lost in all (500 back on 1000): not congratulated (Emil 3 Nov)
  assert.match(said[0].text, /"vinnare":\["Emil"\],"antalVinnare":1/); assert.match(said[0].text, /black 3 times in a row; 17 again/);
});

test('small talk only with players at the table, nobody chatting, never during a spin', async () => {
  const { c, said, p } = rig();
  const tyst = { rundor: [{ nr: 5, kastAt: c.t + 60000, spelas: null, spelare: 0 }], historik: [3, 8] };
  p.tick('demo', tyst); await tick();
  c.t += 31000; p.tick('demo', tyst); await tick();
  assert.equal(said.length, 0, 'nobody at the table');
  // a page that is only open (polls, no bet, no chat) is not a player: never small talk, however long it stays open
  for (let i = 0; i < 20; i++) { c.t += 30000; p.sedd('demo', 'g9'); p.tick('demo', tyst); await tick(); }
  assert.equal(said.length, 0, 'an open page alone');
  p.aktiv('demo', 'g1', 'Ann'); p.chattat('demo'); p.tick('demo', tyst); await tick();
  assert.equal(said.length, 0, 'someone just chatted');
  c.t += 5000; p.sedd('demo', 'g1'); p.tick('demo', tyst); await tick();
  assert.equal(said.length, 0, 'still within 8 s of the chat message');
  c.t += 4000; p.sedd('demo', 'g1'); p.tick('demo', tyst); await tick();
  assert.equal(said.length, 1); assert.equal(said[0].kind, 'smaprat'); assert.match(said[0].text, /"fraga":"Ann"/);
  // Emil 13 Nov (the show): her next line comes a breath after the last one, not 45-80 s later
  p.sedd('demo', 'g1'); p.tick('demo', tyst); await tick();
  assert.equal(said.length, 1, 'not on top of the line she just said');
  c.t += 6000; p.sedd('demo', 'g1'); p.tick('demo', tyst); await tick();
  assert.equal(said.length, 2, 'six seconds later she is talking again');
  const efter = said.length;
  c.t += 90000; p.aktiv('demo', 'g1', 'Ann');
  p.tick('demo', { rundor: [{ nr: 9, kastAt: c.t - 3000, spelas: true, mal: null, spelare: 1 }], historik: [3] }); await tick();
  assert.equal(said.length, efter, 'not during the spin');
  // 5 min after her last bet or message she is no longer active: the page stays open, she stays quiet
  for (let i = 0; i < 12; i++) { c.t += 30000; p.sedd('demo', 'g1'); p.tick('demo', tyst); await tick(); }
  const n = said.length;
  for (let i = 0; i < 20; i++) { c.t += 30000; p.sedd('demo', 'g1'); p.tick('demo', tyst); await tick(); }
  assert.equal(said.length, n, 'quiet after 5 min without activity');
});

test('every round spins (Emil 10 Nov): a spin nobody bet on gets no line, and small talk fits between the winners and the next throw', async () => {
  const { c, said, p } = rig();
  p.aktiv('demo', 'g1', 'Ann'); p.tick('demo', { rundor: [], historik: [4] }); await tick();   // the table opens (30 s before any small talk)
  c.t += 40_000;
  const K = c.t - 20_000;                                   // the round nobody bet on was thrown 20 s ago, its number is known
  const tom = { nr: 1, kastAt: K, spelas: true, spelare: 0, mal: 9, vinnare: [], antalVinnare: 0 };
  const nasta = { nr: 2, kastAt: K + 39_000, spelas: true, spelare: 0 };
  const s = { rundor: [tom, nasta], historik: [9, 4] };
  p.sedd('demo', 'g1'); p.tick('demo', s); await tick();
  assert.equal(said.length, 0, 'no line about a spin nobody bet on');
  p.sedd('demo', 'g1'); p.tick('demo', s); await tick();
  assert.equal(said.length, 1, 'her show goes on when the picture is back on her');
  assert.equal(said[0].kind, 'smaprat'); assert.equal(said[0].startAt, K + 27_000);   // 7 s ahead: after the winners (K + 23.5 s), before the next throw
  assert.ok(said[0].startAt < nasta.kastAt - 6000);
  // a line that would start while she is on the wheel is not made
  const { c: c2, said: said2, p: p2 } = rig();
  p2.aktiv('demo', 'g1', 'Ann'); c2.t += 40_000;
  const K2 = c2.t - 10_000;
  p2.sedd('demo', 'g1'); p2.tick('demo', { rundor: [{ nr: 1, kastAt: K2, spelas: true, spelare: 0, mal: 9, vinnare: [] }, { nr: 2, kastAt: K2 + 39_000, spelas: true, spelare: 0 }], historik: [9] }); await tick();
  assert.equal(said2.length, 0, 't + 7 s is still in the spin');
});

test('now and then a joke instead of a question or a musing (Emil 3 Nov)', async () => {
  const { c, said, p } = rig();
  const tyst = { rundor: [{ nr: 5, kastAt: c.t + 60000, spelas: null, spelare: 0 }], historik: [3, 8] };
  p.aktiv('demo', 'g1', null);                              // a player without a name: no question, the dice say joke
  c.t += 31000; p.sedd('demo', 'g1'); p.tick('demo', tyst); await tick();
  assert.equal(said.length, 1); assert.equal(said[0].kind, 'smaprat'); assert.match(said[0].text, /"skamt":"roulette"/);
});

test('a line that does not fit before the throw is a short one, or none (Emil 13 Nov, the show)', async () => {
  const { c, said, p } = rig();
  p.aktiv('demo', 'g1', 'Ann'); c.t += 10_000;
  // the throw is 13 s away: the line starts 7 s ahead, 5.5 s of room: a short line only
  p.sedd('demo', 'g1'); p.tick('demo', { rundor: [{ nr: 5, kastAt: c.t + 13_000, spelas: null, spelare: 0 }], historik: [3] }); await tick();
  assert.equal(valj.sist.kort, true, 'the director is told only a short moment is free');
  // (this test's director answers with a full question all the same: it does not fit, so nothing is said)
  assert.equal(said.length, 0);
});
