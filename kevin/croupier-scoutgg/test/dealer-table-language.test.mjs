// SV2-871 (18 Nov): "Välkommen to the table!" at an English Astrid table. Every dealer line follows the table's language:
// Swedish greetings and filler are refused off Swedish tables, her own lines never drop in "fika"/"lagom", the retry asks
// for the language, and a welcome that cannot be said in it falls back on her recorded welcome text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRouletteChat, fortSprak } from '../server/roulette-chat.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PERSONAS = path.join(HERE, '..', 'server', 'roulette-personas');
function setup(says, inspeladHalsning = () => null) {
  const sent = [], queue = [...says];
  const fetchImpl = async (url, o) => {
    sent.push(JSON.parse(o.body));
    const say = queue.length > 1 ? queue.shift() : queue[0];
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ say, memory: 'none', lore_used: 'none' }) }] } }] }) };
  };
  const chat = createRouletteChat({ personasDir: PERSONAS, memoryFile: path.join(mkdtempSync(path.join(tmpdir(), 'sv2-871-')), 'mem.sqlite'), apiKey: 'x', fetchImpl,
    random: () => 0.9, fallbackModel: null, inspeladHalsning });
  return { chat, sent };
}
const prompt = (b) => b.contents[0].parts[0].text;

test('the guard: Swedish greetings and filler off Swedish tables; names with å/ä/ö and Swedish tables are fine', () => {
  for (const s of ['Välkommen to the table!', 'Hej and welcome!', 'Hej! Pull up a chair.', 'Välkommen back, Rickard!', 'Tack, lovely to see you.', 'Skål to that!', 'That was sjukt good.'])
    assert.equal(fortSprak(s, 'en'), true, s);
  for (const s of ['Welcome to the table!', 'Welcome back, Björn! Good to see you, Åsa.', 'Take a seat, and good luck.', 'Hi and welcome, how are you today?'])
    assert.equal(fortSprak(s, 'en'), false, s);
  assert.equal(fortSprak('Välkommen till bordet!', 'sv'), false, 'a Swedish table speaks Swedish');
  assert.equal(fortSprak('Almost time for a second fika.', 'en', true), true, 'her own line: no fika at an English table');
  assert.equal(fortSprak('Fika is a coffee break with cake.', 'en'), false, 'a chat reply may explain a Swedish word when asked');
});

test('a welcome in Swedish at an English table is asked again, in English', async () => {
  const { chat, sent } = setup(['Välkommen to the table!', 'Welcome to the table, pull up a chair!']);
  const r = await chat.prat({ dealer: 'astrid2', tableId: 't', kind: 'valkommen', facts: { namn: 'Guest 12' }, lang: 'en' });
  assert.equal(r.text, 'Welcome to the table, pull up a chair!');
  assert.match(prompt(sent.at(-1)), /no Swedish word at all/);
  chat.close();
});

test('a welcome that stays Swedish falls back on the recorded welcome text in the table language, never silence', async () => {
  const asked = [];
  const { chat } = setup(['Hej and welcome!'], (dealer, lang) => { asked.push([dealer, lang]); return 'Welcome to the table. Take a seat, and good luck.'; });
  const r = await chat.prat({ dealer: 'astrid2', tableId: 't', kind: 'valkommen', facts: {}, lang: 'en' });
  assert.equal(r.text, 'Welcome to the table. Take a seat, and good luck.'); assert.equal(r.inspelad, true);
  assert.deepEqual(asked, [['astrid2', 'en']]);
  chat.close();
});

test('small talk with fika at an English table is retried; at a Swedish table the line stands', async () => {
  let { chat } = setup(['Almost time for a second fika.', 'Late morning light, and the ball still shines.']);
  assert.equal((await chat.prat({ dealer: 'astrid2', tableId: 't', kind: 'smaprat', facts: {}, lang: 'en' })).text, 'Late morning light, and the ball still shines.');
  chat.close();
  ({ chat } = setup(['Hej allihop, dags för fika snart!']));
  assert.equal((await chat.prat({ dealer: 'astrid2', tableId: 't', kind: 'smaprat', facts: {}, lang: 'sv' })).text, 'Hej allihop, dags för fika snart!');
  chat.close();
});

test('a chat reply in mixed language is asked again', async () => {
  const { chat } = setup(['Hej Marco! Lovely question.', 'Lovely question, Marco.']);
  assert.equal((await chat.reply({ guest: 'b'.repeat(64), name: 'Marco', text: 'how are you?', lang: 'en' })).text, 'Lovely question, Marco.');
  chat.close();
});

test('Astrid\'s personas no longer invite a Swedish word "when it fits"; the server hands both chats her recorded welcome', () => {
  for (const g of ['blackjack-personas', 'roulette-personas']) {
    const core = readFileSync(path.join(HERE, '..', 'server', g, 'astrid2', 'core.md'), 'utf8');
    assert.doesNotMatch(core, /odd Swedish word when it fits/); assert.match(core, /never "Hej", "Välkommen", "Tack", "Skål"/);
  }
  const src = readFileSync(path.join(HERE, '..', 'server', 'server.mjs'), 'utf8');
  assert.equal((src.match(/createRouletteChat\(\{ inspeladHalsning,/g) ?? []).length, 2);
  for (const d of ['astrid2', 'paow'])
    assert.ok(JSON.parse(readFileSync(path.join(HERE, '..', 'public', 'media', 'dealers', d, 'repliker', 'en', 'texter.json'), 'utf8')).greet_guest);
});

// 368e (18 Nov): Paow said "Hej and welcome!" at table 164 (en). Her welcome goes blackjack-prat.mjs -> chat.prat with
// the blackjack personas, the same guard: tested through that whole path, with her persona and her recorded welcome.
test('Paow at an English blackjack table: "Hej and welcome!" is asked again through blackjack-prat, or her recorded welcome is said', async () => {
  const { createBlackjackPrat } = await import('../server/blackjack-prat.mjs');
  const BJ = path.join(HERE, '..', 'server', 'blackjack-personas');
  const paowWelcome = JSON.parse(readFileSync(path.join(HERE, '..', 'public', 'media', 'dealers', 'paow', 'repliker', 'en', 'texter.json'), 'utf8')).greet_guest;
  for (const [says, want] of [[['Hej and welcome!', 'Hi and welcome, lovely to see you here!'], 'Hi and welcome, lovely to see you here!'], [['Hej and welcome!'], paowWelcome]]) {
    const sent = [], queue = [...says];
    const fetchImpl = async (url, o) => { sent.push(JSON.parse(o.body)); const say = queue.length > 1 ? queue.shift() : queue[0];
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ say }) }] } }] }) }; };
    const chat = createRouletteChat({ personasDir: BJ, loreDir: PERSONAS, game: 'blackjack', memoryFile: path.join(mkdtempSync(path.join(tmpdir(), 'sv2-871-bj-')), 'mem.sqlite'),
      apiKey: 'x', fetchImpl, random: () => 0.9, fallbackModel: null, inspeladHalsning: (d, l) => (d === 'paow' && l === 'en' ? paowWelcome : null) });
    const spoken = [];
    const prat = createBlackjackPrat({ chat, dealer: () => 'paow', lang: () => 'en', worker: () => true, ledig: () => 0, view: () => null,
      speak: async (room, text, lang) => { spoken.push([room, text, lang]); return { id: 't' }; }, sleep: async () => {}, log: () => {} });
    await prat.valkommen('prive-blackjack-164', 'c'.repeat(64), 'Guest 7');
    assert.deepEqual(spoken, [['prive-blackjack-164', want, 'en']]);
    assert.match(sent[0].systemInstruction.parts[0].text, /Paow/);
    assert.match(sent[0].contents[0].parts[0].text, /^Language: English\./);
    chat.close();
  }
});
