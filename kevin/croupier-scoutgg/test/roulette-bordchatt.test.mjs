// The shared table chat (Emil 5 Nov): everyone sees every message, rough ones never, her replies to the whole table, and
// what comes while she talks gets one reply (server/roulette-bordchatt.mjs). A fake brain, a fake lip sync, a fake clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBordchatt, MOD_MS, FORE_MS } from '../server/roulette-bordchatt.mjs';
import { createModerering } from '../server/roulette-moderering.mjs';

function setup({ svar = () => ({ flagga: 'ok', text: 'Emil, lovely to see you.' }), flagga = () => 'ok', ledig = 0 } = {}) {
  const c = { t: 1_000_000 }, q = [], anrop = [], mod = [], tal = [];
  const timer = (f, ms) => { const x = { f, at: c.t + ms }; q.push(x); return x; };
  const tick = async (ms) => {
    const slut = c.t + ms;
    for (;;) {
      q.sort((a, b) => a.at - b.at);
      const x = q[0];
      if (!x || x.at > slut) break;
      q.shift(); c.t = Math.max(c.t, x.at); x.f(); await new Promise((r) => setImmediate(r));
    }
    c.t = slut; await new Promise((r) => setImmediate(r));
  };
  const chat = {
    bordSvar: async (a) => { anrop.push(a); return svar(a); },
    moderera: async (a) => { mod.push(a); return flagga(a); },
  };
  const lip = { led: ledig, ledig() { return this.led; }, tid: () => ({ maxMs: null }),
    tal: async (a) => { const t = { id: `tal${tal.length + 1}`, startAt: c.t + 3000, endAt: c.t + 6000, lapp: true, ...a }; tal.push(t); lip.led = t.endAt; return t; } };
  const b = createBordchatt({ chat, lip, moderering: createModerering({ now: () => c.t, log: () => {} }), now: () => c.t, timer, log: () => {},
    info: () => ({ dealer: 'astrid2', lang: 'en', namn: 'Astrid' }), spelare: () => ['Emil', 'Sara'] });
  return { c, b, anrop, mod, tal, lip, tick };
}
const vanta = () => new Promise((r) => setImmediate(r));

test('she is free: her reply is asked at once with the quick check beside it; everyone sees the message, her line once her voice starts', async () => {
  const s = setup();
  const r = await s.b.skicka({ key: 'demo', guest: 'gEmil', namn: 'Emil', text: 'hi Astrid!' });
  assert.equal(r.status, 'ok');
  assert.equal(s.anrop.length, 1); assert.equal(s.anrop[0].moderera, true); assert.equal(s.mod.length, 1, 'the quick check beside it');
  assert.deepEqual(s.anrop[0].spelare, ['Emil', 'Sara']);
  await vanta();
  const sara = s.b.lage('demo', 'gSara'), emil = s.b.lage('demo', 'gEmil');
  assert.deepEqual(sara.rader.map((x) => [x.namn, x.text, x.din]), [['Emil', 'hi Astrid!', undefined]]);
  assert.equal(emil.rader[0].din, true, 'the sender knows it is theirs');
  assert.ok(!JSON.stringify(sara).includes('gEmil'), 'never a guest token');
  assert.equal(s.tal.length, 1); assert.equal(s.tal[0].kind, 'answer'); assert.equal(s.tal[0].text, 'Emil, lovely to see you.');
  assert.deepEqual(sara.svarar, ['Emil'], 'everyone sees whom she is answering'); assert.ok(sara.snart, 'the pages poll fast');
  await s.tick(3000);
  const efter = s.b.lage('demo', 'gSara');
  assert.deepEqual(efter.rader.map((x) => [x.namn, x.dealer ?? false, x.tal ?? null]), [['Emil', false, null], ['Astrid', true, 'tal1']]);
  assert.deepEqual(efter.svarar, []); assert.equal(efter.snart, false);
});

test('a rough message is shown to nobody and gets no reply: the word lists at once, the model for the rest', async () => {
  const s = setup({ svar: () => ({ flagga: 'grovt', text: null }), flagga: (a) => (/vile/.test(a.text) ? 'grovt' : 'ok') });
  const a = await s.b.skicka({ key: 'demo', guest: 'g1', namn: 'X', text: 'kys loser' });
  assert.equal(a.status, 'stoppad'); assert.equal(a.orsak, 'grovt'); assert.match(a.notis, /Not shared/);
  assert.equal(s.anrop.length, 0, 'the word list: no model call');
  const b = await s.b.skicka({ key: 'demo', guest: 'g1', namn: 'X', text: 'something vile in other words' });
  assert.equal(b.status, 'stoppad'); assert.equal(s.anrop.length, 1);
  const c = await s.b.skicka({ key: 'demo', guest: 'g2', namn: 'Y', text: 'mail me at a@b.se' });
  assert.equal(c.orsak, 'personligt');
  const d = await s.b.skicka({ key: 'demo', guest: 'g3', namn: 'Z', text: 'I lost everything tonight' });
  assert.equal(d.orsak, 'stod'); assert.match(d.notis, /responsible gaming/);
  await vanta();
  assert.deepEqual(s.b.lage('demo', 'g9').rader, []); assert.equal(s.tal.length, 0);
  // three rough ones: a pause
  await s.b.skicka({ key: 'demo', guest: 'g1', namn: 'X', text: 'kys' });
  const e = await s.b.skicka({ key: 'demo', guest: 'g1', namn: 'X', text: 'hello again' });
  assert.equal(e.orsak, 'paus'); assert.match(e.notis, /paused/);
});

test('while she talks: each message is checked and shown at once, and all of them get ONE reply when she is nearly done', async () => {
  const s = setup({ svar: (a) => ({ flagga: 'ok', text: a.meddelanden.length > 1 ? 'Emil, yes red; Sara, welcome!' : 'x' }), ledig: 1_000_000 + 20_000 });
  const a = await s.b.skicka({ key: 'demo', guest: 'gE', namn: 'Emil', text: 'was that red?' });
  const b = await s.b.skicka({ key: 'demo', guest: 'gS', namn: 'Sara', text: 'hello Astrid' });
  assert.deepEqual([a.status, b.status], ['ok', 'ok']);
  assert.equal(s.mod.length, 2, 'checked on their own'); assert.equal(s.anrop.length, 0, 'not answered yet');
  const l = s.b.lage('demo', 'gX');
  assert.deepEqual(l.rader.map((x) => x.text), ['was that red?', 'hello Astrid']); assert.deepEqual(l.svarar, ['Emil', 'Sara']);
  await s.tick(20_000 - FORE_MS - 100);
  assert.equal(s.anrop.length, 0, 'not before she is nearly done');
  await s.tick(200);
  assert.equal(s.anrop.length, 1, 'one reply');
  assert.deepEqual(s.anrop[0].meddelanden.map((m) => m.namn), ['Emil', 'Sara']);
  assert.ok(!s.anrop[0].moderera, 'already checked');
  assert.equal(s.tal.length, 1); assert.equal(s.tal[0].text, 'Emil, yes red; Sara, welcome!');
});

test('a slow check: the message is shown after MOD_MS; flagged later, it simply gets no reply', async () => {
  let släpp;
  const s = setup({ svar: () => new Promise((ok) => { släpp = () => ok({ flagga: 'grovt', text: null }); }), flagga: () => new Promise(() => {}) });
  let r = null;
  s.b.skicka({ key: 'demo', guest: 'g1', namn: 'Emil', text: 'hmm' }).then((x) => { r = x; });
  await vanta();
  assert.equal(r, null, 'waits for the check');
  await s.tick(MOD_MS);
  assert.equal(r.status, 'ok'); assert.equal(s.b.lage('demo').rader.length, 1);
  släpp(); await vanta(); await vanta();
  assert.equal(s.tal.length, 0);
  assert.equal(s.b.lage('demo').snart, false);
});

test('the players talk among themselves: she stays quiet; without a brain the messages are still shared', async () => {
  const s = setup({ svar: () => ({ flagga: 'ok', text: null }) });
  await s.b.skicka({ key: 'demo', guest: 'gE', namn: 'Emil', text: 'Sara you owe me a beer' });
  await vanta();
  assert.equal(s.tal.length, 0); assert.deepEqual(s.b.lage('demo').svarar, []); assert.equal(s.b.lage('demo').snart, false);
  const utan = createBordchatt({ log: () => {} });
  assert.equal((await utan.skicka({ key: 'k', guest: 'g', namn: 'A', text: 'hej' })).status, 'ok');
  assert.equal(utan.lage('k', 'g2').rader[0].text, 'hej');
});

test('the table sees the messages in the order they were sent, though the first one is checked more slowly', async () => {
  let släpp;
  // Emil's quick check is slow too (as can happen); Sara's is quick
  const s = setup({ svar: () => new Promise((ok) => { släpp = () => ok({ flagga: 'ok', text: null }); }), flagga: (x) => (/zero/.test(x.text) ? new Promise(() => {}) : 'ok') });
  const a = s.b.skicka({ key: 'demo', guest: 'gE', namn: 'Emil', text: 'Sara, did you see that zero?' });
  await vanta();
  const b = await s.b.skicka({ key: 'demo', guest: 'gS', namn: 'Sara', text: 'yes!' });   // while she answers: the quick check
  assert.equal(b.status, 'ok');
  await vanta();
  assert.deepEqual(s.b.lage('demo').rader.map((r) => r.text), [], "Sara's waits for Emil's");
  släpp(); await a; await vanta(); await vanta();
  assert.deepEqual(s.b.lage('demo').rader.map((r) => r.text), ['Sara, did you see that zero?', 'yes!']);
});

test('the quick check beside her reply: the others see the question at once; a stop from it means no reply even if the reply came', async () => {
  let släpp;
  const s = setup({ svar: () => new Promise((ok) => { släpp = () => ok({ flagga: 'ok', text: 'Sara, hi!' }); }), flagga: (a) => (/vile/.test(a.text) ? 'grovt' : 'ok') });
  const r = await s.b.skicka({ key: 'demo', guest: 'gS', namn: 'Sara', text: 'hi Astrid' });
  assert.equal(r.status, 'ok', 'decided by the quick check, before her reply');
  await vanta();
  assert.deepEqual(s.b.lage('demo').rader.map((x) => x.text), ['hi Astrid']);
  släpp(); await vanta(); await vanta();
  assert.equal(s.tal.length, 1);
  const r2 = await s.b.skicka({ key: 'demo', guest: 'gS', namn: 'Sara', text: 'something vile' });
  assert.equal(r2.status, 'stoppad');
  släpp(); await vanta(); await vanta();
  assert.equal(s.tal.length, 1, 'no reply to it');
});

// Emil 23 Nov: "like a person who is in the conversation and gets the context, not answering every question one by one
// when 25 messages come in a short time": what came while she was busy goes to her together; one reply or two, to what
// is worth answering; a real question she had no room for is kept a short while and taken up when the chat is quiet.
const SEX = [['gA', 'Anna', 'How long have you worked here?'], ['gE', 'Erik', 'haha'], ['gA', 'Anna', 'I mean as a dealer'], ['gL', 'Lisa', 'Which is your favourite city?'], ['gE', 'Erik', 'here we go'], ['gJ', 'Jonas', 'What is your last name?']];
test('many messages while she is busy: one reply or two to what is worth it, and a question left over is taken up once the chat is quiet', async () => {
  const s = setup({ ledig: 1_000_000 + 20_000, svar: (a) => (a.meddelanden.length === 6
    ? { flagga: 'ok', text: 'Three years as a dealer, Anna.', svar: [{ text: 'Three years as a dealer, Anna.', nr: [0, 2] }, { text: 'Lisbon, Lisa, every time.', nr: [3] }], senare: [5] }
    : { flagga: 'ok', text: 'Jonas, that one stays my secret.', svar: [{ text: 'Jonas, that one stays my secret.', nr: [0] }], senare: [0] }) });
  for (const [guest, namn, text] of SEX) await s.b.skicka({ key: 'demo', guest, namn, text });
  await s.tick(20_000 - FORE_MS + 100);
  assert.equal(s.anrop.length, 1, 'all six to her at once');
  assert.deepEqual(s.tal.map((t) => t.text), ['Three years as a dealer, Anna.', 'Lisbon, Lisa, every time.'], 'two replies, one after the other');
  await s.tick(30_000);
  assert.equal(s.anrop.length, 2, 'the chat quiet: the question kept is taken up');
  assert.deepEqual(s.anrop[1].meddelanden.map((m) => [m.namn, m.senare]), [['Jonas', true]]);
  assert.equal(s.tal.at(-1).text, 'Jonas, that one stays my secret.');
  await s.tick(120_000);
  assert.equal(s.anrop.length, 2, 'a question is kept once: named again, it is let go');
});

test('the questions kept for later: at most SENARE_MAX, and one older than SENARE_MS is let go', async () => {
  const { SENARE_MAX, SENARE_MS } = await import('../server/roulette-bordchatt.mjs');
  const s = setup({ ledig: 1_000_000 + 20_000, svar: (a) => (a.meddelanden.length === 6 ? { flagga: 'ok', text: null, svar: [], senare: [0, 1, 2, 3, 5] } : { flagga: 'ok', text: null, svar: [], senare: [] }) });
  for (const [guest, namn, text] of SEX) await s.b.skicka({ key: 'demo', guest, namn, text });
  await s.tick(20_000 - FORE_MS + 100);
  assert.equal(s.b._bord.get('demo').senare.length, SENARE_MAX);
  assert.deepEqual(s.b._bord.get('demo').senare.map((m) => m.text), ['I mean as a dealer', 'Which is your favourite city?', 'What is your last name?'], 'the oldest dropped');
  // she is kept busy (a line of her own) past SENARE_MS: nothing is asked for them any more
  s.lip.led = s.c.t + SENARE_MS + 30_000;
  await s.tick(SENARE_MS + 40_000);
  assert.equal(s.anrop.length, 1); assert.equal(s.b._bord.get('demo').senare.length, 0);
});
