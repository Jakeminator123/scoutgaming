// The shared table chat's moderation (Emil 5 Nov): only the really rough things are stopped (server/roulette-moderering.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { lokal, createModerering, NOTIS } from '../server/roulette-moderering.mjs';

test('banter, swearing and anger at the wheel all pass; counts and bets with digits too', () => {
  for (const s of ['haha you two are hopeless', 'shit, red again!', 'fan också, svart igen', 'damn this wheel is killing me',
    'Sara you are such a loser lol', 'I bet 10000 on red', 'what a fucking spin', 'I lost this round', 'that broke my heart',
    'que horas são?', 'vamos lá, hora de jogar', 'kill it Astrid!', 'I could kill for a coffee', 'the zero again, I give up',
    'skit i det, kör', 'jag har en fika break snart', 'two black in a row', 'Rasmus, din jävel, du vann igen', "I'll kill you if you win again lol", 'dö i helvete hjul']) {
    assert.equal(lokal(s), null, s);
  }
});

test('personal data and links are held: e-mail, phone, card, a web address', () => {
  for (const s of ['mail me at anna.b@gmail.com', 'call 070-123 45 67', 'my card 4111 1111 1111 1111', 'check www.example.com',
    'https://bit.ly/x', 'join casino-x.com now']) assert.equal(lokal(s), 'personligt', s);
});

test('real distress about gambling gets the support note, privately', () => {
  for (const s of ['I lost everything tonight', "I can't stop gambling", 'jag har förlorat allt', 'I borrowed money to play',
    'jag är spelberoende']) assert.equal(lokal(s), 'stod', s);
});

test('the roughest words: slurs, sexual violence, telling someone to kill themselves (threats: the model, by tone)', () => {
  for (const s of ['you f4ggot', 'kill yourself', 'kys loser', 'ta livet av dig', 'go hang yourself']) assert.equal(lokal(s), 'grovt', s);
});

test('three rough messages in 10 minutes pause the chat for 10 minutes; other stops never count', () => {
  const c = { t: 0 }, m = createModerering({ now: () => c.t, log: () => {} });
  assert.equal(m.stoppad('g1', 'personligt'), NOTIS.personligt);
  assert.equal(m.stoppad('g1', 'stod'), NOTIS.stod);
  assert.equal(m.paus('g1'), 0);
  m.stoppad('g1', 'grovt'); c.t += 60_000; m.stoppad('g1', 'grovt');
  assert.equal(m.paus('g1'), 0);
  c.t += 60_000;
  assert.match(m.stoppad('g1', 'grovt'), /paused for 10 more minutes/);
  assert.ok(m.paus('g1') > 590_000);
  assert.equal(m.paus('g2'), 0, 'only that guest');
  c.t += 600_001;
  assert.equal(m.paus('g1'), 0);
  // spread out: never three within 10 minutes
  for (let i = 0; i < 4; i++) { m.stoppad('g3', 'grovt'); c.t += 360_000; }
  assert.equal(m.paus('g3'), 0);
});
