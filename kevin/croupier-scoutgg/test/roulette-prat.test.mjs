// The dealer talks on her own (Emil 2 Nov): what stands out on the wheel, the round's line, and her show (Emil 18 Nov:
// a subject written ahead of time and said in one sweep between the winners and the next "No more bets").
import test from 'node:test';
import assert from 'node:assert/strict';
import { monster, lucka, createRoulettePrat } from '../server/roulette-prat.mjs';
import { taltid, antalOrd } from '../server/show-director.mjs';
import { readFileSync } from 'node:fs';

test('what stands out: a colour run, odd/even, a number again, zero', () => {
  assert.equal(monster([5, 3, 1, 30, 2]), 'red 4 times in a row');
  assert.equal(monster([17, 4, 17, 8]), 'black 4 times in a row; 17 again, it also came 2 rounds ago');
  assert.equal(monster([0, 32, 15]), 'zero came up');
  assert.equal(monster([10, 12, 14, 16, 3]), 'even 4 times in a row');
  assert.match(monster([7, 7, 1]), /7 twice in a row/);
  assert.equal(monster([12, 35]), null);
});

const CFG = { pratmangd: 80, repliklangd: { min: 6, max: 12 }, tillSpelare: 0.4, tradlangd: { min: 2, max: 5 },
  mix: { historia: 20, spelarna: 25, kvallen: 0, kuriosa: 15, skamt: 15, bordsfraga: 10, fundering: 15 }, fragaVar_s: 90, svarstid_s: 6, perRunda: 4, svepAndning_s: 0.5, rundreplik: true };
const tick = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };
// amnen(o, n): what the author writes for the n:th subject (default: two short lines)
function rig({ cfg = CFG, amnen = null } = {}) {
  const c = { t: 1_000_000, now: () => c.t }, said = [], skrivna = [], borjade = [], sagda = [], L = { ledig: 0, bort: new Set() };
  let n = 0, id = 0;
  const chat = { prat: async ({ kind, facts }) => ({ text: `${kind}:${JSON.stringify(facts)}` }),
    amne: async (o) => { skrivna.push(o); if (o.kvar > 0 && !o.samtal) return null; n++;
      return amnen ? amnen(o, n) : { typ: o.samtal ? 'samtal' : 'skamt', rader: [{ say: `a${n} one two three`, till: null }, { say: `a${n} four five six`, till: null }], ide: 'x', ms: 10 }; },
    borjat: (o) => borjade.push(o), sagt: (o) => sagda.push(o.text) };
  // a line takes as long as its words and never starts over another; spann: where "No more bets" moves her mouth (L.spann)
  // rostFore: her voice made ahead (48 samples a ms), as long as the line's words; a round's line is made in tal
  const lip = { ready: () => true, ledig: () => L.ledig, bordTal: () => said.filter((x) => !L.bort.has(x.id)), spann: () => L.spann ?? null,
    rostFore: async (text) => { L.roster = (L.roster ?? 0) + 1; return { length: taltid(antalOrd(text)) * 48 }; },
    rost: async () => null,   // (the lip sync's own rost(id, q) is the voice for the pages: not this)
    tal: async (o) => { const startAt = Math.max(o.startAt ?? 0, c.t + 800, L.ledig + 400), talk = { ...o, id: `t${++id}`, startAt, endAt: startAt + (o.pcm ? o.pcm.length / 48 : taltid(antalOrd(o.text))) }; said.push(talk); L.ledig = talk.endAt; return talk; } };
  const p = createRoulettePrat({ chat, lip, cfg: () => cfg, now: c.now, random: () => 0.1 });
  const steg = async (s, ms = 0, g = 'g1') => { c.t += ms; p.sedd('demo', g); p.tick('demo', s); await tick(); };
  return { c, said, skrivna, borjade, sagda, L, p, steg, B: () => p._bord.get('demo') };
}

test('the gap a sweep goes in: from the winners to the next "No more bets"', () => {
  const K = 100_000;
  assert.deepEqual(lucka([K, K + 38_000], K + 5_000), { fran: K + 21_300, till: K + 40_700 }, 'while the ball spins: after the winners');
  assert.deepEqual(lucka([K, K + 38_000], K + 25_000), { fran: K + 25_000, till: K + 40_700 });
  assert.deepEqual(lucka([K, K + 38_000], K + 37_500), { fran: K + 59_300, till: K + 76_300 }, 'too near the next throw: the gap after it');
  assert.deepEqual(lucka([K + 20_000], K), { fran: K, till: K + 22_700 }, 'the table has just opened');
  // the lip sync says where "No more bets" moves her mouth (4.85 s after the throw starts): she may talk on over the throw
  const spann = [[K + 8_200, K + 12_000], [K + 38_000 + 4_850, K + 38_000 + 6_500], [K + 38_000 + 8_300, K + 38_000 + 12_000]];
  assert.deepEqual(lucka([K, K + 38_000], K + 5_000, spann), { fran: K + 21_300, till: K + 38_000 + 4_650 });
  assert.deepEqual(lucka([K, K + 38_000], K + 5_000, [[K + 38_000 + 8_300, K + 38_000 + 12_000]]), { fran: K + 21_300, till: K + 40_700 }, 'no span for "No more bets": as without');
});

test('after a round that spun she says one line when someone came out ahead, timed for when the picture is back on her', async () => {
  const { c, said, p } = rig();
  const r1 = { nr: 1, kastAt: c.t - 6000, spelas: true, spelare: 2, mal: 17, vinnare: [{ namn: 'Emil', belopp: 360, netto: 350 }, { namn: 'Rickard', belopp: 500, netto: -500 }], antalVinnare: 2 };
  const s = { rundor: [r1, { nr: 2, kastAt: r1.kastAt + 35000, spelas: null, spelare: 0 }], historik: [17, 4, 17] };
  p.aktiv('demo', 'g1', 'Emil'); p.tick('demo', s); await tick();
  assert.equal(said.length, 1);
  assert.equal(said[0].kind, 'resultat'); assert.equal(said[0].startAt, r1.kastAt + 21000);
  // Rickard hit but lost in all (500 back on 1000): not congratulated (Emil 3 Nov)
  assert.match(said[0].text, /"vinnare":\["Emil"\],"antalVinnare":1/); assert.match(said[0].text, /black 3 times in a row; 17 again/);
});

test('a round nobody won gets no line unless the zero or a number twice stands out (Emil 18 Nov); "alltid" gives one every round', async () => {
  const runda = (c, mal, historik) => ({ rundor: [{ nr: 1, kastAt: c.t - 6000, spelas: true, spelare: 1, mal, vinnare: [{ namn: 'Ann', belopp: 0, netto: -100 }] }, { nr: 2, kastAt: c.t + 32_000, spelas: null, spelare: 0 }], historik });
  let x = rig(); x.p.aktiv('demo', 'g1', 'Ann'); await x.steg(runda(x.c, 12, [12, 35, 4]));
  assert.equal(x.said.filter((t) => t.kind === 'resultat').length, 0, 'nobody won, nothing stands out');
  x = rig(); x.p.aktiv('demo', 'g1', 'Ann'); await x.steg(runda(x.c, 0, [0, 35, 4]));
  assert.equal(x.said[0]?.kind, 'resultat', 'the zero');
  x = rig(); x.p.aktiv('demo', 'g1', 'Ann'); await x.steg(runda(x.c, 7, [7, 7, 4]));
  assert.equal(x.said[0]?.kind, 'resultat', 'the same number twice');
  x = rig({ cfg: { ...CFG, rundreplik: 'alltid' } }); x.p.aktiv('demo', 'g1', 'Ann'); await x.steg(runda(x.c, 12, [12, 35, 4]));
  assert.equal(x.said[0]?.kind, 'resultat');
  x = rig({ cfg: { ...CFG, rundreplik: false } }); x.p.aktiv('demo', 'g1', 'Ann'); await x.steg(runda(x.c, 0, [0, 35, 4]));
  assert.equal(x.said.filter((t) => t.kind === 'resultat').length, 0, 'the knob is off');
});

test('her show: the subject is written when the ball is thrown and said in one sweep that ends just before "No more bets": she talks while she throws', async () => {
  const x = rig(), K = x.c.t - 2000;
  x.L.spann = [[K + 38_000 + 4_850, K + 38_000 + 6_500]];
  // a round someone bet on and nobody won was thrown 2 s ago; the next throw is 38 s after it
  const s = { rundor: [{ nr: 1, kastAt: K, spelas: true, spelare: 1, mal: 12, vinnare: [] }, { nr: 2, kastAt: K + 38_000, spelas: null, spelare: 0 }], historik: [12, 35] };
  x.p.aktiv('demo', 'g1', 'Ann'); await x.steg(s);
  assert.equal(x.skrivna.length, 1, 'written while the ball spins');
  assert.deepEqual([x.skrivna[0].perRunda, x.skrivna[0].ordMax], [4, 40], 'no line about the round comes first: four lines of 40 words in all fit the gap');
  assert.deepEqual([x.skrivna[0].spelare[0].namn, x.skrivna[0].kvar], ['Ann', 0]);
  await x.steg(s);
  assert.equal(x.L.roster, 2, 'her voice for the whole sweep is made first: only the voice says how long a line is');
  assert.equal(x.said.length, 0, 'not ordered more than 24 s ahead');
  await x.steg(s, 12_000);
  assert.equal(x.said.length, 1, 'the first line is ordered ahead');
  // two lines of 1 939 ms and half a second between them, laid to end 0.8 s before "No more bets"
  assert.deepEqual([x.said[0].kind, x.said[0].text, x.said[0].startAt], ['smaprat', 'a1 one two three', K + 38_000 + 4_650 - 800 - 1_939 - 500 - 1_939]);
  assert.ok(x.said[0].pcm, 'the line is ordered with the voice that was made');
  await x.steg(s);
  assert.equal(x.said.length, 1, 'the lip sync takes no line more than 20 s ahead');
  await x.steg(s, 9_000);
  assert.equal(x.said.length, 2);
  assert.equal(x.said[1].startAt, x.said[0].endAt + 500, 'half a second after the line before (svepAndning_s)');
  assert.equal(x.said[1].endAt, K + 38_000 + 4_650 - 800, 'she talks while she throws, and is done 0.8 s before "No more bets"');
  assert.equal(x.borjade.length, 0, 'not said yet');
  await x.steg(s, 15_000);
  assert.equal(x.borjade.length, 1, 'her subject has begun'); assert.deepEqual(x.sagda, ['a1 one two three']);
});

test('with the round\'s line first two lines fit; a sweep that does not fit before "No more bets" waits for the next gap', async () => {
  const x = rig(), K = x.c.t - 2000;
  const s = { rundor: [{ nr: 1, kastAt: K, spelas: true, spelare: 1, mal: 12, vinnare: [{ namn: 'Ann', belopp: 100, netto: 50 }] }, { nr: 2, kastAt: K + 38_000, spelas: null, spelare: 0 }], historik: [12, 35] };
  x.p.aktiv('demo', 'g1', 'Ann'); await x.steg(s);
  assert.equal(x.said[0].kind, 'resultat');
  await x.steg(s);
  assert.equal(x.skrivna[0].perRunda, 3, 'her line about the round takes its part of the gap (four lines without it)');
  // twelve words a line: two of them are 10.9 s (12.6 s with the margins), and what is left of the gap is shorter
  const y = rig({ amnen: () => ({ typ: 'kuriosa', rader: [{ say: 'one two three four five six seven eight nine ten eleven twelve', till: null }, { say: 'one two three four five six seven eight nine ten eleven twelve', till: null }], ide: 'x', ms: 5 }) });
  const K2 = y.c.t - 2000, s2 = { rundor: [{ nr: 1, kastAt: K2, spelas: true, spelare: 1, mal: 12, vinnare: [] }, { nr: 2, kastAt: K2 + 38_000, spelas: null, spelare: 0 }], historik: [12, 35] };
  y.p.aktiv('demo', 'g1', 'Ann'); await y.steg(s2);
  y.L.ledig = K2 + 31_000;                                   // (she is busy until 31 s after the throw: a long answer in the chat)
  await y.steg(s2, 12_000); await y.steg(s2, 1_000);
  assert.equal(y.said.length, 0, 'it would run into "No more bets": not said in this gap');
  assert.equal(y.B().ko.length, 2, 'it waits');
});

test('her show only with players at the table, never within 8 s of a chat message, and a line a chat answer took off the track is said after it', async () => {
  const x = rig(), K = x.c.t - 2000;
  const s = { rundor: [{ nr: 1, kastAt: K, spelas: true, spelare: 0, mal: 12, vinnare: [] }, { nr: 2, kastAt: K + 38_000, spelas: null, spelare: 0 }], historik: [12, 35] };
  await x.steg(s); await x.steg(s, 3_000);
  assert.equal(x.skrivna.length, 0, 'a page that is only open is not a player');
  x.p.aktiv('demo', 'g1', 'Ann'); x.p.chattat('demo'); await x.steg(s); await x.steg(s, 5_000);
  assert.equal(x.said.length, 0, 'within 8 s of a chat message (her answer to it comes then)');
  await x.steg(s, 4_000); await x.steg(s, 5_000); await x.steg(s);
  assert.equal(x.said.length, 2, 'then her show goes on');
  // a chat answer goes before her own lines that have not begun: the lip sync takes them off the table's track
  x.p.chattat('demo'); x.L.bort.add(x.said[1].id);
  await x.steg(s);
  assert.deepEqual(x.B().ko.map((r) => r.say), ['a1 four five six'], 'back in the queue, said in a later gap');
  assert.equal(x.B().planerade.length, 1);
});

test('the chat first: a message with something to build on becomes her subject; a few words do not', async () => {
  const x = rig(), K = x.c.t - 2000;
  const s = { rundor: [{ nr: 1, kastAt: K, spelas: true, spelare: 1, mal: 12, vinnare: [] }, { nr: 2, kastAt: K + 38_000, spelas: null, spelare: 0 }], historik: [12, 35] };
  x.p.aktiv('demo', 'g1', 'Ann'); await x.steg(s);
  assert.equal(x.B().ko.length, 2);
  x.p.svarat('demo', { namn: 'Ann', text: 'haha no way', svar: 'It is true!', more: true });
  assert.equal(x.B().ko.length, 2, 'a reaction: she goes on where she was');
  x.p.svarat('demo', { namn: 'Ann', text: 'i just came home from a week in Lisbon', svar: 'Lisbon! Lovely.', more: true });
  assert.equal(x.B().ko.length, 0);
  await x.steg(s, 9_000);
  assert.equal(x.skrivna.at(-1).samtal.text, 'i just came home from a week in Lisbon');
  x.p.svarat('demo', { namn: 'Ann', text: 'what does a split pay', svar: 'Seventeen to one. Do you play splits often?', more: false });
  assert.ok(x.B().vanta >= x.c.t + 6000, 'her answer ended on a question: she waits for the reply');
});

// Emil 18 Nov: more of a pause between her subjects. In the roulette a spin already lies between two sweeps; with a
// longer pause (amnespaus_s) not every round gets a subject.
test('with a pause between her subjects (amnespaus_s) a round goes by without one', async () => {
  const x = rig({ cfg: { ...CFG, amnespaus_s: { min: 40, max: 50 } } }), K = x.c.t - 2000;
  const r = (nr, kastAt, kastad) => ({ nr, kastAt, spelas: kastad ? true : null, spelare: kastad ? 1 : 0, mal: kastad ? 12 : undefined, vinnare: [] });
  const s1 = { rundor: [r(1, K, true), r(2, K + 38_000, false)], historik: [12, 35] };
  x.p.aktiv('demo', 'g1', 'Ann'); await x.steg(s1); await x.steg(s1, 10_000); await x.steg(s1, 7_000); await x.steg(s1);
  assert.equal(x.said.length, 2, 'her first subject, in the gap after the first round');
  // the second round is thrown: its gap comes before the pause is over
  const s2 = { rundor: [r(2, K + 38_000, true), r(3, K + 76_000, false)], historik: [12, 12, 35] };
  x.p.aktiv('demo', 'g1', 'Ann'); await x.steg(s2, 33_000); await x.steg(s2, 10_000); await x.steg(s2, 10_000);
  assert.equal(x.said.filter((t) => t.kind === 'smaprat').length, 2, 'no subject in the gap after the second round');
  assert.equal(x.skrivna.length, 1, 'and none is written for it');
  // the third round: now the pause is over
  const s3 = { rundor: [r(3, K + 76_000, true), r(4, K + 114_000, false)], historik: [12, 12, 12, 35] };
  x.p.aktiv('demo', 'g1', 'Ann'); await x.steg(s3, 20_000); await x.steg(s3); await x.steg(s3, 6_000); await x.steg(s3);
  assert.equal(x.skrivna.length, 2);
  assert.ok(x.said.filter((t) => t.kind === 'smaprat').length >= 3, 'her next subject comes in the gap after the third round');
  assert.ok(x.said.filter((t) => t.kind === 'smaprat')[2].startAt >= x.said[1].endAt + 40_000, 'at least the pause after the last thing she said');
});

// 18 Nov: the voice made ahead was first named rost, a name the lip sync already had (the voice for the pages): the
// later key won, the show got nothing, and every sweep was laid from counted lengths.
test('the lip sync gives the show what it asks for: the voice ahead and the free spans, each under a name of its own', () => {
  const lip = readFileSync(new URL('../server/roulette-lipsync.mjs', import.meta.url), 'utf8'), prat = readFileSync(new URL('../server/roulette-prat.mjs', import.meta.url), 'utf8');
  const metoder = [...lip.slice(lip.indexOf('    setRundor(fn)')).matchAll(/^    (?:async )?([A-Za-z_]+)\(/gm)].map((m) => m[1]);
  assert.deepEqual(metoder.filter((n, i) => metoder.indexOf(n) !== i), [], 'no method name twice in the object the lip sync returns');
  assert.ok(metoder.includes('rostFore') && metoder.includes('rost') && metoder.includes('tal'));
  assert.match(lip, /async rostFore\(text, lang = "en"\) \{\r?\n      if \(!on\(\) \|\| !rorlig\.ready\(AVATAR\)\) return null;/);
  assert.match(lip, /spann: \(key, round = null\) => spann\(key, round\),/);
  assert.match(lip, /if \(rorlig\.ready\(AVATAR\) && fardig\) pcm = fardig;/, 'a line ordered with its voice is not voiced again');
  assert.match(prat, /lip\.rostFore\(x\.say, opt\.lang \?\? "en"\)/); assert.match(prat, /lip\.spann\?\.\(key, cur \?\? null\)/);
});
