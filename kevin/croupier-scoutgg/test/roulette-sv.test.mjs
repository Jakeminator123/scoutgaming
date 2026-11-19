import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// SV2-885 (Oleh, 19 Nov): a Swedish roulette table (lang=sv) showed the English game UI (BALANCE, TOTAL BET, LAST, NO MORE BETS,
// 1ST 12, EVEN, ODD, the chat's placeholder): sv had only the loading screen (SV2-872). Now sv has every key of en, in the same
// shape, and the desktop chat panel (chatt.mjs) takes its words from the table too.
const shape = (v) => (Array.isArray(v) ? `array:${v.length}` : typeof v === 'function' ? `fn:${v.length}` : typeof v === 'object' && v ? `obj:${Object.keys(v).sort().join(',')}` : typeof v);

test('roulette sv: every key of en, with the same shape (array length, function arity, nested keys)', async () => {
  const { TEXTER } = await import('../public/roulette/js/text.mjs');
  const { en, sv } = TEXTER;
  assert.deepEqual(Object.keys(sv).sort(), Object.keys(en).sort(), 'the same keys');
  for (const k of Object.keys(en)) assert.equal(shape(sv[k]), shape(en[k]), `shape of ${k}`);
  const same = Object.keys(en).filter((k) => typeof en[k] === 'string' && en[k] === sv[k]);
  assert.deepEqual(same.sort(), ['column', 'high', 'low'], 'only the numeric labels read the same in both');
});

test('roulette sv: the words Oleh saw in English, in Swedish; functions format in Swedish', async () => {
  const { sprak } = await import('../public/roulette/js/text.mjs');
  const { t, fmt, betNamn } = sprak('sv');
  assert.deepEqual([t.balance, t.totalBet, t.last, t.noMoreBets, t.yourBets, t.placeBets, t.even, t.odd],
    ['Saldo', 'Total insats', 'SENASTE', 'INGA FLER INSATSER', 'DINA INSATSER', 'GÖR ERA INSATSER', 'Jämnt', 'Udda']);
  assert.deepEqual(t.dozens, ['1:a 12', '2:a 12', '3:e 12']);
  assert.equal(t.saySomething('Astrid'), 'Säg något till Astrid…');
  assert.equal(t.chatWith('Astrid'), 'Chatta med Astrid och bordet…');
  assert.equal(t.said(0), 'Noll.'); assert.equal(t.said(3), '3, rött.'); assert.equal(t.colorWord(2), 'SVART');
  assert.equal(t.props(17), 'Svart · Udda · 1–18');
  assert.equal(t.answering('Astrid', 'Emil'), 'Astrid svarar Emil');
  assert.equal(fmt(1234.5), (1234.5).toLocaleString('sv-SE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  assert.equal(betNamn('dozen-2'), '2:a 12'); assert.equal(betNamn('red'), 'Rött');
  assert.equal(sprak('en').t.placeBets, 'PLACE YOUR BETS', 'English unchanged');
  assert.equal(sprak('de').t.placeBets, 'PLACE YOUR BETS', 'an unknown language falls back to English');
});

test('desktop chat panel: no hard-coded English left, the words come from the table (lang)', () => {
  const c = readFileSync(new URL('../public/roulette/js/chatt.mjs', import.meta.url), 'utf8');
  assert.match(c, /import \{ sprak \} from ".\/text.mjs";/);
  assert.match(c, /lang = "en"/); assert.match(c, /const \{ t: T \} = sprak\(lang\);/);
  for (const en of ['placeholder="Nickname"', 'Change your nickname', 'Chat with ${dealer} and the table', 'aria-label="Send"', 'Minimise chat', '>Table chat<', '"Only you can see this message"', '"Not sent. Try again."', 'is answering ${', '"you"', '`Guest ${']) assert.ok(!c.includes(en), `still hard-coded: ${en}`);
  const s = readFileSync(new URL('../public/roulette/js/spel.mjs', import.meta.url), 'utf8');
  assert.match(s, /skapaChatt\)\(ROT, \{ dealer: BORD\.dealer\.namn, bord: Q\.get\("table"\) \?\? "", lang: BORD\.lang/, 'spel.mjs passes the table language');
});
