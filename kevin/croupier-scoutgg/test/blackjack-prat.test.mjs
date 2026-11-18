// The blackjack dealer's show (Emil 18 Nov, show-director.mjs): an author writes her next subject ahead of time, the
// whole of it, and the player says the next line a breath after the last one, also while she deals and while players
// decide. One subject at a time; the chat first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBlackjackPrat, AKTIV_MS, rundansUtfall, sticker } from '../server/blackjack-prat.mjs';

const CFG = { pratmangd: 80, repliklangd: { min: 8, max: 18 }, tillSpelare: 0.6, tradlangd: { min: 2, max: 5 },
  mix: { historia: 20, spelarna: 25, kvallen: 10, kuriosa: 10, skamt: 15, bordsfraga: 10, fundering: 10 }, fragaVar_s: 60, svarstid_s: 6, tystVidDoldaKortet: true, rundreplik: true };
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };
const G = 'g'.repeat(64);

// amnen(o, n): what the author writes for the n:th subject (default: two lines of a joke, or of a conversation)
function rig({ phase = 'bets', round = null, worker = true, amnen = null, players = [{ id: 'p', name: 'Marco' }], cfg = CFG } = {}) {
  let now = 1_000_000, fri = 0, n = 0;
  const said = [], asked = [], skrivna = [], borjade = [], sagda = [], vy = { phase, round, players, owners: [] };
  const chat = { prat: async (o) => { asked.push(o); return { text: `line ${asked.length}` }; },
    amne: async (o) => { skrivna.push(o); if (o.kvar > 1 && !o.samtal) return null; n++;
      return amnen ? amnen(o, n) : { typ: o.samtal ? 'samtal' : 'skamt', rader: [{ say: `a${n} one`, till: null }, { say: `a${n} two`, till: null }], omTyst: null, ide: 'x', ms: 10 }; },
    borjat: (o) => borjade.push(o), sagt: (o) => sagda.push(o.text) };
  const p = createBlackjackPrat({ cfg: () => cfg, now: () => now, random: () => 0.1, sleep: async (ms) => { now += ms; }, chat,
    // her voice and the mouth's lead: a line starts 3.5 s after it is ordered at the earliest, and takes 4 s to say
    speak: async (room, text, lang, o) => { if (!worker) return null; const start = Math.max(o?.notBefore ?? 0, now + 3500, fri); fri = start + 4000; said.push({ text, start }); return { id: 'x', startAt: start }; },
    worker: () => worker, ledig: () => fri, view: () => vy });
  const steg = async (ms = 0) => { now += ms; p.sedd('t', G); p.tick('t'); await settle(); };
  return { p, said, asked, skrivna, borjade, sagda, vy, steg, at: (ms) => { now += ms; }, now: () => now, B: () => p._bord.get('t') };
}

test('her show: only for active players and with a warm worker; the subject is written ahead and said a breath apart', async () => {
  let x = rig();
  x.p.sedd('t', G); await x.steg(31_000);
  assert.equal(x.skrivna.length, 0, 'a page left open is not a player: nothing is written');
  x.p.aktiv('t', G, 'Marco'); await x.steg();
  assert.equal(x.skrivna.length, 1, 'her first subject is written');
  assert.deepEqual([x.skrivna[0].kvar, x.skrivna[0].spelare[0].namn, x.skrivna[0].mellanRundor], [0, 'Marco', true]);
  await x.steg();
  assert.deepEqual(x.said.map((s) => s.text), ['a1 one']);
  await x.steg();
  assert.equal(x.said.length, 1, 'not on top of the line she is saying');
  assert.equal(x.skrivna.length, 2, 'the next subject is written while she says the last line but one');
  await x.steg(5_000);
  assert.deepEqual(x.said.map((s) => s.text), ['a1 one', 'a1 two']);
  assert.equal(x.said[1].start, x.said[0].start + 4000 + 1650, 'a breath (1.5-3 s at pratmangd 80) after the line before');
  assert.equal(x.borjade.length, 1, 'her subject has begun once');
  assert.deepEqual(x.sagda, ['a1 one', 'a1 two'], 'what she says joins the table\'s chat and her own latest lines');
  x.p.chattat('t'); await x.steg(5_000);
  assert.equal(x.said.length, 2, 'quiet within 8 s of a chat message (her answer to it comes then)');
  await x.steg(4_000);
  assert.equal(x.said.length, 3, 'then her show goes on');
  x.at(AKTIV_MS); await x.steg();
  assert.equal(x.said.length, 3, 'five minutes without a move: not active any more');

  x = rig({ worker: false }); x.p.aktiv('t', G, 'Marco'); await x.steg(31_000);
  assert.equal(x.skrivna.length, 0, 'no worker: no tokens, no text');
});

test('she talks while she deals and while a player decides; not while insurance is offered or her own hand is played', async () => {
  for (const [fas, talar] of [['deal', true], ['decisions', true], ['insurance', false], ['dealer', false], ['settled', true]]) {
    const x = rig({ phase: 'round', round: { phase: fas, hands: [], dealer: [] } });
    x.p.aktiv('t', G, 'Marco'); await x.steg(31_000); await x.steg(); await x.steg();
    assert.equal(x.said.length, talar ? 1 : 0, fas);
    assert.equal(x.skrivna[0].mellanRundor, fas === 'settled', 'a comment on the game so far is written between two rounds only');
  }
});

test('the chat first: a message with something to build on becomes her subject, and the story it cut off is picked up again', async () => {
  const x = rig({ amnen: (o, n) => o.samtal ? { typ: 'samtal', rader: [{ say: 's one', till: 'Marco' }, { say: 's two', till: 'Marco' }], ide: 'i', ms: 5 }
    : o.parkerad ? { typ: 'historia', upptar: true, rader: [{ say: 'Back to it: h three', till: null }], lore: 'storm', ide: 'i', ms: 5 }
      : n === 1 ? { typ: 'historia', rader: ['h one', 'h two', 'h three', 'h four'].map((say) => ({ say, till: null })), lore: 'storm', ide: 'i', ms: 5 }
        : { typ: 'skamt', rader: [{ say: 'j one', till: null }, { say: 'j two', till: null }], ide: 'i', ms: 5 } });
  x.p.aktiv('t', G, 'Marco'); await x.steg(31_000); await x.steg(); await x.steg(6_000);
  assert.deepEqual(x.said.map((s) => s.text), ['h one', 'h two']);
  // a laugh gets its answer only: she goes on where she was
  x.p.chattat('t'); x.p.svarat('t', { namn: 'Marco', text: 'haha no way', svar: 'It is true!', more: true });
  assert.equal(x.B().ko.length, 2, 'under five words is a reaction, never a subject');
  // something to build on: the story waits, the conversation is written at once
  x.p.chattat('t'); x.p.svarat('t', { namn: 'Marco', text: 'i sail every summer out of Gothenburg', svar: 'Lovely waters, Marco.', more: true });
  assert.equal(x.B().ko.length, 0, 'what was written is dropped');
  assert.deepEqual(x.B().parkerad.trad.sagda, ['h one', 'h two'], 'the story she was in the middle of waits');
  await x.steg(9_000);
  assert.deepEqual([x.skrivna.at(-1).samtal.vem, x.skrivna.at(-1).samtal.text], ['Marco', 'i sail every summer out of Gothenburg']);
  await x.steg(); await x.steg(6_000); await x.steg(6_000); await x.steg(6_000);
  assert.deepEqual(x.said.map((s) => s.text).slice(0, 5), ['h one', 'h two', 's one', 's two', 'Back to it: h three']);
  assert.deepEqual(x.skrivna.find((o) => o.parkerad && !o.samtal).parkerad.sagda, ['h one', 'h two'], 'the author gets what she had told');
  assert.equal(x.borjade.filter((o) => o.amne.typ === 'historia').length, 1, 'the story began once');
  // the chat's brain found nothing to stay on: nothing changes
  x.p.svarat('t', { namn: 'Marco', text: 'what does blackjack pay here again please', svar: 'Three to two, Marco.', more: false });
  assert.equal(x.B().samtal, null);
});

test('a question: she waits for the answer, says the line written for a silent table, and asks less often when nobody answers', async () => {
  const x = rig({ amnen: (o, n) => n === 1 ? { typ: 'bordsfraga', rader: [{ say: 'I say tea.', till: null }, { say: 'Tea or coffee?', till: null }], omTyst: 'Tea it is, then.', ide: 'i', ms: 5 }
    : { typ: 'skamt', rader: [{ say: `j${n} one`, till: null }, { say: `j${n} two`, till: null }], ide: 'i', ms: 5 } });
  x.p.aktiv('t', G, 'Marco'); await x.steg(31_000); await x.steg(); await x.steg(6_000);
  assert.equal(x.said.at(-1).text, 'Tea or coffee?');
  assert.equal(x.skrivna[0].fragaOk, true);
  await x.steg(3_000);
  assert.equal(x.said.length, 2, 'she waits for an answer');
  await x.steg(7_000);
  assert.equal(x.said.at(-1).text, 'Tea it is, then.', 'nobody answered: the line written for that');
  assert.ok(x.said.at(-1).start >= x.said.at(-2).start + 4000 + 6000, 'after the time to answer (svarstid_s)');
  assert.equal(x.B().obesvarade, 1);
  assert.equal(x.skrivna.at(-1).fragaOk, false, 'no new question within fragaVar_s');
  // someone answers: the line for a silent table is not needed
  const y = rig({ amnen: () => ({ typ: 'spelarna', rader: [{ say: 'You look rested.', till: 'Marco' }, { say: 'Early bird or night owl?', till: 'Marco' }], omTyst: 'A night owl, I think.', ide: 'i', ms: 5 }) });
  y.p.aktiv('t', G, 'Marco'); await y.steg(31_000); await y.steg(); await y.steg(6_000);
  assert.ok(y.B().ko.some((r) => r.omTystRad));
  y.p.chattat('t');
  assert.ok(!y.B().ko.some((r) => r.omTystRad));
  // her own answer ends on a question: she waits for the reply
  y.p.svarat('t', { namn: 'Marco', text: 'night owl', svar: 'Me too. What keeps you up?', more: false });
  assert.ok(y.B().vanta >= y.now() + 6000);
});

test('a line to a player who has left: the name is taken out where it only called for attention; a moment with them is dropped', async () => {
  const x = rig({ amnen: (o, n) => n === 1 ? { typ: 'historia', rader: [{ say: 'It was a stormy night.', till: null }, { say: 'The ball jumped, Marco.', till: 'Marco' }, { say: 'Nobody spilled a drop.', till: null }], ide: 'i', ms: 5 }
    : { typ: 'spelarna', vem: 'Marco', rader: [{ say: 'You sail, I hear.', till: 'Marco' }, { say: 'Wet ropes mostly.', till: 'Marco' }], ide: 'i', ms: 5 } });
  const G2 = 'h'.repeat(64);
  x.p.aktiv('t', G, 'Marco'); x.p.aktiv('t', G2, 'Lina'); await x.steg(31_000); await x.steg();
  await x.steg();                                      // (the moment with Marco is written behind the story)
  x.at(20_000); x.p.aktiv('t', G2, 'Lina'); x.p.tick('t'); await settle();   // Marco's page is gone, Lina plays on
  for (let i = 0; i < 4; i++) { x.at(7_000); x.p.aktiv('t', G2, 'Lina'); x.p.tick('t'); await settle(); }
  const sagt = x.said.map((r) => r.text);
  assert.ok(sagt.includes('The ball jumped.'), sagt.join(' | '));
  assert.ok(sagt.includes('Nobody spilled a drop.'), 'the story is told to its end');
  assert.ok(!sagt.includes('You sail, I hear.'), 'the moment with a player who has left is never said');
});

test('the round\'s line: her own words about the round with the winners\' names, or nothing in time and the fixed line is said', async () => {
  const settled = { phase: 'settled', hands: [{ box: 0, cards: [{ r: 'K', s: 's' }, { r: '9', s: 'h' }], stake: 10, result: 20 }], dealer: [{ r: 'K', s: 'd' }, { r: '6', s: 'c' }, { r: '8', s: 'h' }] };
  const x = rig({ phase: 'round', round: settled });
  assert.equal(await x.p.rundtext('t', ['Marco'], 'en'), 'line 1');
  assert.deepEqual([x.asked[0].kind, x.asked[0].facts.vinnare], ['runda', ['Marco']]);
  assert.match(x.asked[0].facts.bord, /the round was just settled/);
  const y = rig({ phase: 'round', round: { ...settled, phase: 'dealer' } });
  assert.equal(await y.p.rundtext('t', ['Marco'], 'en'), null, 'not settled: the fixed line');
});

test('the game so far: a settled round as the show remembers it, and what stands out', () => {
  const v = (dealer, res) => ({ roundId: 'r', players: [{ id: 'a', name: 'Marco' }, { id: 'b', name: 'Guest 12' }], owners: ['a', 'b'],
    round: { dealer: dealer.map((r) => ({ r })), hands: [{ box: 0, cards: [], stake: 10, result: res }, { box: 1, cards: [], stake: 10, result: 0 }] } });
  assert.deepEqual(rundansUtfall(v(['K', '6', '8'], 25)), { id: 'r', dSprack: true, hander: [{ namn: 'Marco', utfall: 'blackjack' }] });
  assert.equal(rundansUtfall(v(['K', '9'], 0)).hander[0].utfall, 'lost');
  const r = (dSprack, utfall) => ({ dSprack, hander: [{ namn: 'Marco', utfall }] });
  assert.deepEqual(sticker([r(true, 'won'), r(false, 'lost')], ['Marco']), [], 'too early to say anything');
  assert.deepEqual(sticker([r(true, 'won'), r(true, 'won'), r(false, 'won')], ['Marco']).map((s) => s.nyckel), ['dealer', 'spelare:Marco']);
  assert.match(sticker([r(false, 'lost'), r(false, 'blackjack'), r(false, 'blackjack')], ['Marco'])[0].text, /Marco has had 2 blackjacks/);
  assert.ok(!sticker([r(false, 'lost'), r(false, 'lost'), r(false, 'bust')], ['Marco']).some((s) => /Marco/.test(s.text)), 'never a player\'s losses');
});

// Emil 18 Nov, after an evening at the table: "she talks my ear off. I like the pace once she has started a story or a
// subject, but there must be much more of a pause between subjects, questions and jokes."
test('between two subjects the table breathes (amnespaus_s): the pace inside a subject is kept, a new subject waits', async () => {
  const x = rig({ cfg: { ...CFG, amnespaus_s: { min: 10, max: 18 } } });
  x.p.aktiv('t', G, 'Marco'); await x.steg(31_000); await x.steg(); await x.steg(5_000);
  assert.deepEqual(x.said.map((s) => s.text), ['a1 one', 'a1 two']);
  assert.equal(x.said[1].start, x.said[0].start + 4000 + 1650, 'inside a subject: a breath after the line before');
  await x.steg(1_000);
  assert.equal(x.skrivna.length, 1, 'the next subject is not written while the table breathes: it is written when its start is near');
  await x.steg(9_000); await x.steg(); await x.steg(5_000);
  assert.equal(x.skrivna.length, 2);
  assert.equal(x.said[2].text, 'a2 one');
  assert.equal(x.said[2].start, x.said[1].start + 4000 + 10_800, 'a new subject: 10-18 s after the last thing she said');
  await x.steg(6_000);
  assert.equal(x.said[3].start, x.said[2].start + 4000 + 1650, 'and inside it the pace is the same again');
  // after an answer of hers in the chat a new subject waits too, but a conversation goes on at once
  const y = rig({ cfg: { ...CFG, amnespaus_s: { min: 10, max: 18 } }, amnen: (o) => ({ typ: o.samtal ? 'samtal' : 'skamt', rader: [{ say: o.samtal ? 's one' : 'j one', till: null }], ide: 'i', ms: 5 }) });
  y.p.aktiv('t', G, 'Marco'); await y.steg(31_000); await y.steg();
  assert.deepEqual(y.said.map((s) => s.text), ['j one']);
  y.p.chattat('t'); y.p.svarat('t', { namn: 'Marco', text: 'i sail every summer out of Gothenburg', svar: 'Lovely waters, Marco.', more: true });
  await y.steg(9_000); await y.steg();
  assert.equal(y.said[1].text, 's one', 'the conversation hangs on her answer: no pause before it');
  assert.ok(y.said[1].start < y.said[0].start + 4000 + 10_000);
});
