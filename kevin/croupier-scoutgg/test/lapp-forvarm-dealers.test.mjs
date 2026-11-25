import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Emil 11 Nov: Paow's "Too many" and "21" are warmed like Astrid's, and only what the game uses is made: each dealer's
// languages (Astrid English, Paow Swedish and English) at the tempos a table can have (Normal 1.5x, Fast 2x).
test('the calls of every chat dealer are warmed, in her game languages and the table tempos only', async () => {
  const server = readFileSync(new URL('../server/server.mjs', import.meta.url), 'utf8');
  assert.match(server, /for \(const d of CHAT_DEALERS\) \{/);
  assert.match(server, /langs: DEALER_LANGS\[d\] \?\? \["en"\], tempos: TABLE_TEMPOS,/);
  assert.match(server, /quiet: \(\) => CHAT_DEALERS\.every\(x => Date\.now\(\) - \(lastLive\.get\(x\) \?\? 0\) > 20_000\)/, 'they share the GPU: quiet means no chat table played');
  const { DEALER_LANGS, TEMPOS } = await import('../server/studio-tables.mjs');
  assert.deepEqual(DEALER_LANGS, { astrid2: ['en'], paow: ['sv', 'en'] });
  assert.deepEqual([...TEMPOS], [1, 1.5, 2], 'Kevin 22 Nov: Normal 1x, Fast 1.5x, Turbo 2x');
  const { CHAT_DEALERS } = await import('../server/blackjack-bordchatt.mjs');
  assert.deepEqual(CHAT_DEALERS, ['astrid2', 'paow']);
  // callPlans takes the tempos it is given
  const { callPlans } = await import('../server/lapp-forvarm.mjs');
  const ready = { frames: { 1: 60 }, variants: { bust: 1 }, land: { 1: 20, '1v': 20 }, in: 20, restEnd: [] };
  const plans = callPlans(ready, { line: (u, l) => ({ url: u, lang: l, dur: 1 }), langs: ['sv', 'en'], tempos: [1.5, 2], seats: ['1'] });
  assert.equal(plans.length, 4, 'one seat x one call x two languages x two tempos');
});
