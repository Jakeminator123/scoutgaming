// Emil 6 Nov: the roulette's shared chat at the blackjack table for Astrid 2.0 (server/blackjack-bordchatt.mjs), without
// tokens: a fake Gemini. And her talk going first over a bust or a blackjack call, which is said at most 2 s late.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRouletteChat } from '../server/roulette-chat.mjs';
import { createBlackjackChatt, tableNow, CALLS_LATE, CHAT_DEALERS } from '../server/blackjack-bordchatt.mjs';
import { scheduleTalks } from '../server/rorlig-lipsync.mjs';

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server');
const view = {
  phase: 'round', players: [{ id: 'p1', name: 'Marco' }, { id: 'p2', name: 'Lina' }], owners: [null, null, 'p2', 'p1', null, null, null],
  round: { phase: 'decisions', active: 0, dealer: [{ r: 'K', s: '♠' }, {}], hands: [{ box: 3, cards: [{ r: '10', s: '♥' }, { r: '6', s: '♣' }], stake: 10 }, { box: 2, cards: [{ r: 'A', s: '♦' }, { r: '9', s: '♠' }], stake: 10 }] },
};

test('the table now names every hand, the dealer\'s up card and whose turn it is, as facts', () => {
  const s = tableNow(view);
  assert.match(s, /the players are deciding/);
  assert.match(s, /Dealer \(you\): K♠\./);
  assert.match(s, /Marco \(box 4\): 10♥ 6♣ = 16/);
  assert.match(s, /Lina \(box 5\): A♦ 9♠ = 20/);
  assert.match(s, /It is Marco's turn/);
  assert.match(tableNow({ phase: 'bets', players: [{ name: 'Marco' }] }), /between rounds, bets are open\. Seated: Marco/);
});

test('her blackjack brain: the blackjack persona and rules, her life from the roulette lore, the table now and the shared chat', async () => {
  const sent = [];
  const fetchImpl = async (_u, o) => { const b = JSON.parse(o.body); sent.push(b);
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ flag: 'ok', say: 'Sixteen against a king, Marco, everyone holds their breath.', memory: 'none', lore_used: 'none' }) }] } }] }) }; };
  const chat = createRouletteChat({ personasDir: path.join(SERVER, 'blackjack-personas'), loreDir: path.join(SERVER, 'roulette-personas'), game: 'blackjack',
    tableNow: () => tableNow(view), memoryFile: path.join(mkdtempSync(path.join(tmpdir(), 'bjchat-')), 'mem.sqlite'), apiKey: 'x', fetchImpl });
  const r = await chat.bordSvar({ tableId: 'bord-1', meddelanden: [{ guest: 'g'.repeat(64), namn: 'Marco', text: 'tell me about your grandma' }], spelare: ['Marco', 'Lina'], moderera: true });
  assert.equal(r.flagga, 'ok');
  assert.match(r.text, /Sixteen/);
  const system = sent[0].systemInstruction.parts[0].text, prompt = sent[0].contents[0].parts[0].text;
  assert.match(system, /dealer at this blackjack table/);
  assert.match(system, /never say whether to hit, stand, double, split/);
  assert.match(system, /Blackjack .* pays 3 to 2/);
  assert.doesNotMatch(system, /European roulette/);
  assert.match(prompt, /TABLE NOW: the players are deciding/);
  assert.match(prompt, /Players at the table now: Marco, Lina/);
  assert.match(prompt, /\[greta\]/, 'her life (grandma Greta) comes from the roulette lore');
  assert.match(prompt, /CHECK \(flag\)/);
  chat.close();
});

test('the roulette brain is unchanged: its own facts and its table line', async () => {
  const sent = [];
  const fetchImpl = async (_u, o) => { sent.push(JSON.parse(o.body));
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ flag: 'ok', say: 'Zero again, the rude pocket.', memory: 'none', lore_used: 'none' }) }] } }] }) }; };
  const chat = createRouletteChat({ personasDir: path.join(SERVER, 'roulette-personas'), memoryFile: path.join(mkdtempSync(path.join(tmpdir(), 'rchat-')), 'mem.sqlite'), apiKey: 'x', fetchImpl });
  await chat.bordSvar({ tableId: 't', state: { phase: 'satsa', last: [0, 32] }, meddelanden: [{ namn: 'Tom', text: 'hi' }] });
  assert.match(sent[0].systemInstruction.parts[0].text, /European roulette/);
  assert.match(sent[0].contents[0].parts[0].text, /TABLE NOW: bets are open\. Last numbers \(newest first\): 0 green, 32 red\./);
  chat.close();
});

test('a player\'s message: the sender sees it at once, the table once it is checked; a stopped one only the sender, with a note', async () => {
  const out = [], said = [];
  const room = { session: 'bord-1', name: 'Marco', guest: 'g'.repeat(64) };
  const chat = { moderera: async ({ text }) => (/idiot-ord/.test(text) ? 'grovt' : 'ok'),
    bordSvar: async ({ meddelanden }) => ({ flagga: /idiot-ord/.test(meddelanden[0].text) ? 'grovt' : 'ok', text: 'Hello Marco.' }) };
  const shared = { talkUntil: () => 0, language: () => 'en', snapshot: () => ({ players: [{ name: 'Marco' }] }) };
  const bj = createBlackjackChatt({ chat, shared, dealerOf: () => 'astrid2', log: () => {},
    speak: async (key, dealer, text) => { said.push({ key, dealer, text }); return { id: 't1', startAt: Date.now() }; },
    broadcast: (m, session, except) => out.push({ to: 'table', m, except: except === room }), send: (ws, m) => out.push({ to: 'sender', m }) });
  assert.equal((await bj.say(room, 'hi astrid')).status, 'ok');
  assert.deepEqual(out.map((o) => [o.to, o.m.t, o.except ?? null]), [['sender', 'said', null], ['table', 'said', true]]);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(said, [{ key: 'bord-1', dealer: 'astrid2', text: 'Hello Marco.' }], 'her reply is said to the table');
  out.length = 0;
  assert.equal((await bj.say(room, 'you idiot-ord')).status, 'stoppad');
  assert.deepEqual(out.map((o) => [o.to, o.m.t]), [['sender', 'said'], ['sender', 'notice']], 'never shown to the table');
  assert.ok(bj.handles('astrid2') && CHAT_DEALERS.includes('astrid2'));
  assert.equal(bj.callsLate('x'), CALLS_LATE);
});

test('her talk goes first: a bust or blackjack call more than 2 s after its card is not said; other lines wait as before', () => {
  const steps = [{ clip: {}, startAt: 0, endAt: 1000 }];   // the card lands at 620 ms
  const line = (event) => ({ after: 1, event, dur: 1 });
  const at = (free, event) => scheduleTalks([line(event)], steps, { free, late: CALLS_LATE });
  assert.equal(at(2000, 'bust')[0].startAt, 2000, '1.4 s late: said');
  assert.deepEqual(at(3000, 'bust'), [], '2.4 s late: dropped');
  assert.deepEqual(at(3000, 'blackjack'), []);
  assert.deepEqual(at(3000, 'goodluck'), [], 'Emil 6 Nov: "No more bets, here come the cards" more than 2 s into the round: skipped');
  assert.equal(at(2000, 'goodluck')[0].startAt, 2000, 'within 2 s it is still said');
  assert.equal(at(3000, 'placebets')[0].startAt, 3000, 'not a call: waits as before');
  assert.equal(scheduleTalks([line('bust')], steps, { free: 3000 })[0].startAt, 3000, 'no late rule (other dealers): waits as before');
});

// Emil 23 Nov: several messages at once are read as by someone in the conversation: one reply or two, never three,
// each with the messages it answers, and the real questions left over named for later.
test('her brain with several messages: numbered, read as one conversation; two replies at most, the rest named for later', async () => {
  const sent = [];
  const out = { replies: [{ say: 'Three years as a dealer, Anna.', answers: [1, 3] }, { say: 'Lisbon, Lisa, every time.', answers: [4] }, { say: 'A third one.', answers: [6] }], later: [6, 4, 99] };
  const fetchImpl = async (_u, o) => { sent.push(JSON.parse(o.body)); return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }) }; };
  const chat = createRouletteChat({ personasDir: path.join(SERVER, 'blackjack-personas'), loreDir: path.join(SERVER, 'roulette-personas'), game: 'blackjack',
    tableNow: () => tableNow(view), memoryFile: path.join(mkdtempSync(path.join(tmpdir(), 'bjchat-')), 'mem.sqlite'), apiKey: 'x', fetchImpl });
  const r = await chat.bordSvar({ tableId: 'bunt', meddelanden: [{ namn: 'Anna', text: 'How long have you worked here?' }, { namn: 'Erik', text: 'haha' }, { namn: 'Anna', text: 'I mean as a dealer' },
    { namn: 'Lisa', text: 'Which is your favourite city?' }, { namn: 'Erik', text: 'here we go' }, { namn: 'Jonas', text: 'What is your last name?', senare: true }] });
  assert.deepEqual(r.svar, [{ text: 'Three years as a dealer, Anna.', nr: [0, 2] }, { text: 'Lisbon, Lisa, every time.', nr: [3] }]);
  assert.deepEqual(r.senare, [5], 'only what got no reply, and only numbers of this bundle');
  assert.equal(r.text, 'Three years as a dealer, Anna.'); assert.equal(r.more, false);
  const prompt = JSON.stringify(sent[0]);
  assert.match(prompt, /1\. Anna: How long have you worked here\?/);
  assert.match(prompt, /6\. Jonas \(asked a while ago, still unanswered\): What is your last name\?/);
  assert.match(prompt, /Messages in a row from the same player are ONE message/);
  assert.match(prompt, /never a list of names/);
  // one message alone is answered as before
  out.replies = undefined; Object.assign(out, { flag: 'ok', say: 'Hello Anna.', memory: 'none', lore_used: 'none' });
  const en = await chat.bordSvar({ tableId: 'bunt', meddelanden: [{ namn: 'Anna', text: 'hello' }] });
  assert.equal(en.text, 'Hello Anna.'); assert.equal(en.svar, undefined);
});
