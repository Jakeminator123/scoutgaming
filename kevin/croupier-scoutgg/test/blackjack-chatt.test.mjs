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

// Kevin 24 Nov: Skorpion Live and the Betsson girl, the local dealers built live in Klippstudio, at the shared table chat with
// characters of their own (server/blackjack-personas/skorpionlive/, betssondam/).
const { loadPersona } = await import('../server/roulette-chat.mjs');
const { readFileSync, readdirSync } = await import('node:fs');
const BJ = path.join(SERVER, 'blackjack-personas'), ROU = path.join(SERVER, 'roulette-personas');
const keyRe = (k) => new RegExp(`(?:^|[^\\p{L}\\p{N}])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'iu');   // roulette-chat.mjs keyRe

test('every blackjack persona loads with its own name, the shared rules and facts, and a life of its own', () => {
  const NAMES = { astrid2: 'Astrid', paow: 'Paow', skorpionlive: 'Skorpion', betssondam: 'Betsson-dam' };
  assert.deepEqual(readdirSync(BJ).filter((d) => d !== '_shared').sort(), Object.keys(NAMES).sort());
  for (const [dealer, name] of Object.entries(NAMES)) {
    const p = loadPersona(BJ, dealer, { game: 'blackjack', loreDir: ROU });
    assert.equal(p.name, name, dealer);
    assert.match(p.system, new RegExp(`^You are ${name}, the dealer at this blackjack table`), dealer);
    assert.match(p.system, /never say whether to hit, stand, double, split/, `${dealer}: the shared rules`);
    assert.match(p.system, /pays 3 to 2: a bet of 100 wins 150/, `${dealer}: the blackjack facts`);
  }
  // one Swedish key each (a local dealer's table is Swedish or English)
  const SV = {
    skorpionlive: { nickname: 'smeknamn', 'sunday-football': 'fotboll', keeper: 'målvakt', moustache: 'mustasch', 'why-blackjack': 'varför blackjack', home: 'var kommer du',
      'match-tips': 'vem vinner', jersey: 'tröja', 'real-player': 'ser ut som', 'now-ai': 'är du en bot',
      // Kevin 24 Nov: football history he tells as a fan (Higuita, Colombia in 1990 and 1994, the Escobar years)
      'scorpion-kick-1995': 'berätta en historia', 'el-loco': 'galen målvakt', 'italia-90': 'vm 90', 'usa-94': 'vm 94', 'andres-escobar': 'självmål',
      'escobar-guide': 'knarkkung', 'la-catedral': 'fängelse', 'higuita-1993': 'kidnappning', 'dark-1989': 'domare',
      // Kevin 24 Nov ("he rejects speaking about pablo"): more of the Escobar years to tell, each one asked for (English and Spanish)
      'escobar-hippos': 'hippos', 'escobar-forbes': 'forbes', 'escobar-burned-cash': 'burned money', 'escobar-rats': 'rats', 'escobar-plata-o-plomo': 'plata o plomo',
      'escobar-football': 'the two escobars', 'escobar-end': 'rooftop' },
    betssondam: { welcome: 'första gången', smile: 'varför ler du', regulars: 'minns du mig', calm: 'stressad', football: 'fotboll', 'why-blackjack': 'varför blackjack',
      name: 'heter du', home: 'hur gammal', jersey: 'tröja', 'now-ai': 'är du en robot',
      // Kevin 24 Nov ("she needs to be argentiniaan so she speaks about messi")
      'not-messi': 'känner du messi', 'messi-2022': 'vm 2022', 'messi-napkin': 'servett', 'messi-getafe': 'bästa mål', 'copa-america': 'brasilien',
      'inter-miami': 'inter miami', 'messi-news': 'nyheter om messi', 'maradona-1986': 'hand of god', 'three-stars': 'three stars' },
  };
  for (const dealer of ['skorpionlive', 'betssondam']) {
    const p = loadPersona(BJ, dealer, { game: 'blackjack', loreDir: ROU }), own = JSON.parse(readFileSync(path.join(BJ, dealer, 'lore.json'), 'utf8'));
    assert.ok(!p.realPerson, `${dealer}: a character, not a real person`);
    assert.doesNotMatch(p.system, /Kråkö|ferr(y|ies)|Paradise Hotel/i, `${dealer}: nothing of Astrid or Paow`);
    assert.doesNotMatch(p.jokeTopics, /archipelago/, `${dealer}: his own joke topics, not Astrid's default`);
    assert.match(p.system, /never speak for a brand, a club or a betting company/, `${dealer}: the jersey is the table's kit`);
    const ids = own.entries.map((e) => e.id);
    assert.equal(new Set(ids).size, ids.length, `${dealer}: unique ids`);
    assert.deepEqual([...ids].sort(), Object.keys(SV[dealer]).sort());
    for (const e of own.entries) assert.ok(e.text.length > 40 && e.keys.length >= 4 && e.keys.includes(SV[dealer][e.id]), `${dealer} ${e.id}: its text, and keys with the Swedish ${SV[dealer][e.id]}`);
    assert.deepEqual(own.entries.filter((e) => e.guide).map((e) => e.id).filter((id) => ['home', 'jersey'].includes(id)).sort(), ['home', 'jersey'], `${dealer}: no hometown, no brand talk`);
  }
});

test("Skorpion's and the Betsson girl's keys find the topic in both languages and stay quiet on everyday table chat", () => {
  const hits = (dealer, text) => JSON.parse(readFileSync(path.join(BJ, dealer, 'lore.json'), 'utf8')).entries.filter((e) => e.keys.some((k) => keyRe(k).test(text))).map((e) => e.id);
  const want = {
    skorpionlive: { 'why are you called skorpion?': 'nickname', 'vad heter du?': 'nickname', 'do you play football?': 'sunday-football', 'spelar du fotboll?': 'sunday-football',
      'where are you from?': 'home', 'var kommer du ifrån?': 'home', 'who wins the derby?': 'match-tips', 'vem vinner derbyt?': 'match-tips', 'do you work for betsson?': 'jersey',
      'jobbar du för betsson?': 'jersey', 'you look like a famous keeper': 'real-player', 'nice moustache': 'moustache', 'are you real?': 'now-ai', 'är du en bot?': 'now-ai' },
    betssondam: { 'what is your name?': 'name', 'vad heter du?': 'name', 'where are you from?': 'home', 'hur gammal är du?': 'home', 'first time here, a bit nervous': 'welcome',
      'första gången här': 'welcome', 'why are you always smiling?': 'smile', 'do you remember me?': 'regulars', 'do you work for betsson?': 'jersey', 'snygg tröja!': 'jersey',
      'do you like football?': 'football', 'are you a bot?': 'now-ai', 'är du en robot?': 'now-ai' },
  };
  for (const [dealer, cases] of Object.entries(want)) for (const [t, id] of Object.entries(cases)) assert.ok(hits(dealer, t).includes(id), `${dealer}: ${t} -> ${id} (${hits(dealer, t)})`);
  for (const dealer of Object.keys(want)) for (const t of ['hej skorpion', 'hi betsson girl', 'hej betsson-dam', 'how are you', 'jag kände mig lugn', 'dealern har 17', 'nice hand',
    'grattis peter', 'winner winner', 'jag vann!', 'looks like a good hand', 'thanks, you too'])
    assert.deepEqual(hits(dealer, t), [], `${dealer}: ${t}`);
});

test('BJ_CHAT_DEALERS from the .env counts: the server replaces the list in place after reading it; without it Astrid and Paow', async () => {
  const { chatDealersFromEnv } = await import('../server/blackjack-bordchatt.mjs');
  const before = [...CHAT_DEALERS], held = CHAT_DEALERS;
  try {
    assert.equal(chatDealersFromEnv({}), held); assert.deepEqual(held, before, 'nothing set: unchanged');
    chatDealersFromEnv({ BJ_CHAT_DEALERS: 'astrid2, paow,skorpionlive ,betssondam' });
    assert.deepEqual(held, ['astrid2', 'paow', 'skorpionlive', 'betssondam'], 'replaced in place: every holder of CHAT_DEALERS sees it');
    const bj = createBlackjackChatt({ chat: {}, shared: { talkUntil: () => 0, language: () => 'en', snapshot: () => ({ players: [] }) }, dealerOf: () => 'skorpionlive', log: () => {},
      speak: async () => null, broadcast: () => {}, send: () => {} });
    assert.ok(bj.handles('skorpionlive') && bj.handles('betssondam') && bj.handles('paow'));
    assert.equal(bj.callsLate('x'), CALLS_LATE);
  } finally { CHAT_DEALERS.splice(0, CHAT_DEALERS.length, ...before); }
  // the server reads its .env (loadEnv) after this module is loaded: it applies the list right after
  assert.match(readFileSync(path.join(SERVER, 'server.mjs'), 'utf8'), /\nloadEnv\(\);\nchatDealersFromEnv\(\);/);
});
