// The roulette dealer's chat without tokens: a fake Gemini that echoes the first offered life entry.
// (Copied into kevin-staging as test/roulette-chat.test.mjs.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRouletteChat } from '../server/roulette-chat.mjs';

const PERSONAS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'roulette-personas');
function setup(say = 'Lovely to see you, Marco.') {
  const sent = [];
  const fetchImpl = async (url, o) => {
    const b = JSON.parse(o.body); sent.push(b);
    const id = /\[([a-z-]+)\]/.exec(b.contents[0].parts[0].text)?.[1] ?? 'none';
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ say, memory: id === 'none' ? 'none' : 'likes saunas', lore_used: id }) }] } }] }) };
  };
  const chat = createRouletteChat({ personasDir: PERSONAS, memoryFile: path.join(mkdtempSync(path.join(tmpdir(), 'rchat-')), 'mem.sqlite'), apiKey: 'x', fetchImpl, random: () => 0.9 });
  return { chat, sent };
}
const guest = 'a'.repeat(64);

test('a story from her life is offered only on topic, and never twice to the same player', async () => {
  const { chat, sent } = setup();
  assert.equal((await chat.reply({ guest, name: 'Marco', text: 'hello astrid' })).lore, null);
  assert.match(sent.at(-1).contents[0].parts[0].text, /Do not bring up your past/);
  assert.equal((await chat.reply({ guest, name: 'Marco', text: 'do you like sauna?' })).lore, 'sauna');
  assert.equal((await chat.reply({ guest, name: 'Marco', text: 'do you like sauna?' })).lore, null);
  assert.deepEqual(chat.player(guest).heard, ['sauna']);
  assert.deepEqual(chat.player(guest).notes, ['likes saunas']);
  assert.match(sent[0].systemInstruction.parts[0].text, /You are Astrid/);
  chat.close();
});

test('distress and personal data get the reviewed reply without calling the model', async () => {
  const { chat, sent } = setup();
  assert.equal((await chat.reply({ guest, name: 'Tom', text: 'I lost everything, I need to win it back' })).fixed, 'support');
  assert.equal((await chat.reply({ guest, name: 'Tom', text: 'my email is tom@example.com' })).fixed, 'privacy');
  assert.equal(sent.length, 0);
  // ordinary table talk is not distress (simulation 1 Nov: "fika breaks", "break my heart", "lost this round")
  for (const t of ['do you get fika breaks?', 'you break my heart with that wheel', 'lost this round haha', 'my bank account is crying lol']) assert.equal((await chat.reply({ guest, name: 'Lina', text: t })).fixed, null);
  chat.close();
});

test('predictions and soft invitations to play never pass the guard', async () => {
  const { chat } = setup('Seventeen is due, Marco, good luck on the next spin!');
  const r = await chat.reply({ guest, name: 'Marco', text: 'is 17 coming?' });
  assert.equal(r.fixed, 'fallback');
  chat.close();
});

test('a failing main model falls back to the fallback model', async () => {
  const models = [];
  const fetchImpl = async (url) => { models.push(/models\/([^:]+):/.exec(url)[1]);
    return models.length === 1 ? { ok: false, status: 429, json: async () => ({ error: { message: 'quota' } }) }
      : { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ say: 'Evening, Lina.', memory: 'none', lore_used: 'none' }) }] } }] }) }; };
  const chat = createRouletteChat({ personasDir: PERSONAS, memoryFile: path.join(mkdtempSync(path.join(tmpdir(), 'rchat-')), 'mem.sqlite'), apiKey: 'x', fetchImpl });
  assert.equal((await chat.reply({ guest, name: 'Lina', text: 'evening!' })).text, 'Evening, Lina.');
  assert.deepEqual(models, ['gemini-3.6-flash', 'gemini-3.5-flash-lite']);
  chat.close();
});

test('a default guest name never overwrites the name the dealer remembers', async () => {
  const { chat, sent } = setup();
  await chat.reply({ guest, name: 'Anders', text: 'hi' });
  await chat.reply({ guest, name: 'Guest 342', text: 'hello again' });
  assert.match(sent.at(-1).contents[0].parts[0].text, /PLAYER: Anders\./);
  assert.equal(chat.player(guest).row.name, 'Anders');
  await chat.reply({ guest, name: 'Emil', text: 'call me Emil now' });
  assert.equal(chat.player(guest).row.name, 'Emil');
  chat.close();
});

test('forget me removes what the dealer remembers', async () => {
  const { chat } = setup();
  await chat.reply({ guest, name: 'Lina', text: 'tell me about sauna' });
  chat.forget(guest);
  assert.equal(chat.player(guest).row, undefined);
  assert.deepEqual(chat.player(guest).heard, []);
  chat.close();
});

// Emil 5 Nov: she calls the number ("32, red.") just before the round's line; the line must not say it again
test('the round line never says the number again: a call at the start goes, a count stays', async () => {
  const { utanNummer } = await import('../server/roulette-chat.mjs');
  assert.equal(utanNummer('32 red, and congratulations Emil, well played!', 32), 'Congratulations Emil, well played!');
  assert.equal(utanNummer('Thirty-two, red. Lovely one for Emil tonight.', 32), 'Lovely one for Emil tonight.');
  assert.equal(utanNummer("And it's 32 red — nice going, Rickard!", 32), 'Nice going, Rickard!');
  assert.equal(utanNummer('17 again, it also came 2 rounds ago. The wheel has a favourite!', 17), 'The wheel has a favourite!');
  assert.equal(utanNummer('Zero! The house smiles, but only a little.', 0), 'The house smiles, but only a little.');
  assert.equal(utanNummer('Red three times in a row now, how about that.', 3), 'Red three times in a row now, how about that.');
  assert.equal(utanNummer('Congratulations Emil, that one treated you well!', 1), 'Congratulations Emil, that one treated you well!');
  assert.equal(utanNummer('32 red.', 32), null);
});

test('the round line: the prompt says the number was already called, and a reply that repeats it is cleaned', async () => {
  let prompt = '';
  const fetchImpl = async (_u, o) => { prompt = JSON.parse(o.body).contents[0].parts[0].text;
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ say: '32 red! Congratulations Emil.' }) }] } }] }) }; };
  const chat = createRouletteChat({ personasDir: PERSONAS, memoryFile: path.join(mkdtempSync(path.join(tmpdir(), 'rchat-')), 'mem.sqlite'), apiKey: 'x', fetchImpl });
  const r = await chat.prat({ kind: 'resultat', facts: { nummer: 32, farg: 'red', vinnare: ['Emil'], antalVinnare: 1, monster: null } });
  assert.match(prompt, /ALREADY called the number/);
  assert.doesNotMatch(prompt, /Say the number/);
  assert.equal(r.text, 'Congratulations Emil.');
  chat.close();
});

// the shared table chat (Emil 5 Nov): a fake Gemini that answers with what each test gives it
function bord(svar) {
  const sent = [];
  const fetchImpl = async (_u, o) => { const b = JSON.parse(o.body); sent.push(b);
    const out = typeof svar === 'function' ? svar(b) : svar;
    return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(out) }] } }] }) }; };
  const chat = createRouletteChat({ personasDir: PERSONAS, memoryFile: path.join(mkdtempSync(path.join(tmpdir(), 'rchat-')), 'mem.sqlite'), apiKey: 'x', fetchImpl, random: () => 0.9 });
  return { chat, sent };
}
const promptAv = (b) => b.contents[0].parts[0].text;

test('the shared chat: one call checks the message and answers it, to the whole table, by name', async () => {
  const { chat, sent } = bord({ flag: 'ok', say: 'Emil, the zero has a mind of its own.', memory: 'none', lore_used: 'none' });
  const r = await chat.bordSvar({ tableId: 't', meddelanden: [{ guest, namn: 'Emil', text: 'why zero again??' }], spelare: ['Emil', 'Sara'], moderera: true });
  assert.equal(r.flagga, 'ok'); assert.equal(r.text, 'Emil, the zero has a mind of its own.');
  assert.equal(sent.length, 1, 'one call');
  const p = promptAv(sent[0]);
  assert.match(p, /THE CHAT IS SHARED/); assert.match(p, /Players at the table now: Emil, Sara/); assert.match(p, /say Emil's name/);
  assert.match(p, /CHECK \(flag\)/); assert.deepEqual(sent[0].generationConfig.responseSchema.required, ['flag', 'say', 'memory', 'lore_used']);
  // the next message sees it in the table's chat
  await chat.bordSvar({ tableId: 't', meddelanden: [{ guest: 'b'.repeat(64), namn: 'Sara', text: 'hi!' }], spelare: ['Emil', 'Sara'], moderera: true });
  assert.match(promptAv(sent[1]), /Emil: why zero again\?\?\nAstrid: Emil, the zero has a mind of its own\./);
  chat.close();
});

test('the shared chat: a rough message is flagged and gets no reply; she may stay quiet when the players talk among themselves', async () => {
  let n = 0;
  const { chat } = bord(() => (++n === 1 ? { flag: 'grovt', say: 'whatever', memory: 'none', lore_used: 'none' } : { flag: 'ok', say: '', memory: 'none', lore_used: 'none' }));
  const a = await chat.bordSvar({ tableId: 't', meddelanden: [{ guest, namn: 'X', text: 'something vile' }], moderera: true });
  assert.deepEqual([a.flagga, a.text], ['grovt', null]);
  const b = await chat.bordSvar({ tableId: 't', meddelanden: [{ guest, namn: 'Emil', text: 'Sara you owe me a beer' }], moderera: true });
  assert.deepEqual([b.flagga, b.text], ['ok', null]);
  assert.equal(n, 2, 'quiet is no reason to ask again');
  chat.close();
});

// Emil 23 Nov: what came while she was busy is read as by someone in the conversation: one reply or two to what is
// worth answering (test/blackjack-chatt.test.mjs has the whole of it)
test('the shared chat: messages that came while she was busy go to her together, numbered; one reply or two, each with what it answers', async () => {
  const { chat, sent } = bord({ replies: [{ say: 'Red it was, Emil.', answers: [1] }, { say: 'Welcome, Sara!', answers: [2] }], later: [] });
  const r = await chat.bordSvar({ tableId: 't', meddelanden: [{ guest, namn: 'Emil', text: 'was that red?' }, { guest: 'b'.repeat(64), namn: 'Sara', text: 'hello Astrid' }] });
  assert.equal(r.text, 'Red it was, Emil.');
  assert.deepEqual(r.svar, [{ text: 'Red it was, Emil.', nr: [0] }, { text: 'Welcome, Sara!', nr: [1] }]);
  assert.deepEqual(r.senare, []);
  const p = promptAv(sent[0]);
  assert.match(p, /MESSAGES THAT CAME WHILE YOU WERE BUSY \(oldest first\):\n1\. Emil: was that red\?\n2\. Sara: hello Astrid/);
  assert.match(p, /Give ONE reply, or TWO when two different things each deserve their own \(never more\)/);
  assert.doesNotMatch(p, /CHECK/, 'they were checked when they came');
  chat.close();
});

test('a message that came while she talked is checked on its own, quickly; no answer in time: null (the word lists decide)', async () => {
  const { chat, sent } = bord({ flag: 'personligt' });
  assert.equal(await chat.moderera({ text: 'my number is in my bio' }), 'personligt');
  assert.match(sent[0].systemInstruction.parts[0].text, /You check one chat message/);
  const slow = createRouletteChat({ personasDir: PERSONAS, memoryFile: path.join(mkdtempSync(path.join(tmpdir(), 'rchat-')), 'mem.sqlite'), apiKey: 'x',
    fetchImpl: (_u, o) => new Promise((_ok, no) => o.signal.addEventListener('abort', () => no(Object.assign(Error('aborted'), { name: 'AbortError' })))) });
  const t0 = Date.now();
  assert.equal(await slow.moderera({ text: 'hello', ms: 300 }), null);
  assert.ok(Date.now() - t0 < 1500, 'no second try after the time is up');
  chat.close(); slow.close();
});
