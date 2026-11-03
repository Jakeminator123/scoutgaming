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

function rig() {
  const c = { t: 1_000_000, now: () => c.t }, said = [];
  const chat = { prat: async ({ kind, facts }) => ({ text: `${kind}:${JSON.stringify(facts)}` }) };
  const lip = { ready: () => true, ledig: () => 0, tal: async (o) => { said.push(o); return o; } };
  return { c, said, p: createRoulettePrat({ chat, lip, now: c.now, random: () => 0.1 }) };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test('after a round that spun she says one line, timed for when the picture is back on her', async () => {
  const { c, said, p } = rig();
  const r1 = { nr: 1, kastAt: c.t - 6000, spelas: true, mal: 17, vinnare: [{ namn: 'Emil', belopp: 360, netto: 350 }, { namn: 'Rickard', belopp: 500, netto: -500 }], antalVinnare: 2 };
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
  c.t += 26000; p.sedd('demo', 'g1'); p.tick('demo', tyst); await tick();
  assert.equal(said.length, 1); assert.equal(said[0].kind, 'smaprat'); assert.match(said[0].text, /"fraga":"Ann"/);
  c.t += 90000; p.aktiv('demo', 'g1', 'Ann');
  p.tick('demo', { rundor: [{ nr: 9, kastAt: c.t - 3000, spelas: true, mal: null, spelare: 1 }], historik: [3] }); await tick();
  assert.equal(said.length, 1, 'not during the spin');
  // 5 min after her last bet or message she is no longer active: the page stays open, she stays quiet
  for (let i = 0; i < 12; i++) { c.t += 30000; p.sedd('demo', 'g1'); p.tick('demo', tyst); await tick(); }
  const n = said.length;
  for (let i = 0; i < 20; i++) { c.t += 30000; p.sedd('demo', 'g1'); p.tick('demo', tyst); await tick(); }
  assert.equal(said.length, n, 'quiet after 5 min without activity');
});

test('now and then a joke instead of a question or a musing (Emil 3 Nov)', async () => {
  const { c, said, p } = rig();
  const tyst = { rundor: [{ nr: 5, kastAt: c.t + 60000, spelas: null, spelare: 0 }], historik: [3, 8] };
  p.aktiv('demo', 'g1', null);                              // a player without a name: no question, the dice say joke
  c.t += 31000; p.sedd('demo', 'g1'); p.tick('demo', tyst); await tick();
  assert.equal(said.length, 1); assert.equal(said[0].kind, 'smaprat'); assert.match(said[0].text, /"skamt":"roulette"/);
});
