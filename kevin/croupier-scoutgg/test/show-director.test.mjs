import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { INSLAG, valjInslag, paus, taltid } from '../server/show-director.mjs';

// Emil 13 Nov: "the dealer must be more like a radio host or a game-show host: only short moments where she does not
// talk, stories, comments on the action; fun, interactive, never repetitive". For the blackjack and the roulette.
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };

test('the director never picks the segment just done, and spaces the ones that wear out', () => {
  let senaste = [];
  const rnd = (() => { let s = 12345; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648; })();
  const antal = {};
  for (let k = 0; k < 600; k++) {
    const { inslag, ord } = valjInslag({ senaste, namngivna: 2, random: rnd });
    assert.notEqual(inslag, senaste[0], 'never twice in a row');
    const i = INSLAG[inslag];
    if (i.glest) assert.ok(!senaste.slice(0, i.glest).includes(inslag), `${inslag} came again within ${i.glest} lines`);
    assert.equal(ord, i.ord);
    antal[inslag] = (antal[inslag] ?? 0) + 1;
    senaste = [inslag, ...senaste].slice(0, 12);
  }
  // every segment of the show comes up, and none takes over
  for (const namn of Object.keys(INSLAG)) assert.ok(antal[namn] > 20, `${namn}: ${antal[namn]} of 600`);
  assert.ok(Math.max(...Object.values(antal)) < 600 * 0.4);
});

test('nothing that asks or hurries while a player decides, a quick line when only a short moment is free', () => {
  for (let k = 0; k < 200; k++) {
    const r = seq(k / 200);
    const beslut = valjInslag({ senaste: ['kuriosa'], namngivna: 3, beslut: true, kort: true, random: r });
    assert.ok(['kommentar', 'fundering'].includes(beslut.inslag), beslut.inslag);
    assert.ok(beslut.ord <= 11);
    const kort = valjInslag({ senaste: [], namngivna: 3, kort: true, random: r });
    assert.ok(['kommentar', 'fundering', 'kuriosa'].includes(kort.inslag) && kort.ord <= 11);
    const ingenAttFraga = valjInslag({ senaste: [], namngivna: 0, random: r });
    assert.notEqual(ingenAttFraga.inslag, 'fraga', 'a question needs a player with a name');
  }
  assert.equal(valjInslag({ senaste: ['a', 'b', 'c'], namngivna: 1, random: () => 0.999 }).inslag !== 'aterblick', true, 'nothing to look back on yet');
});

test('a breath between her lines, and a line\'s length in time', () => {
  for (const r of [0, 0.5, 0.999]) { const p = paus(() => r); assert.ok(p >= 1500 && p <= 4500, String(p)); }
  assert.ok(taltid(11) < 5500 && taltid(34) > 12000);
});

test('both games use the director: her next line a breath after the last, eight seconds after a chat message', () => {
  const srv = f => fs.readFileSync(new URL(`../server/${f}`, import.meta.url), 'utf8');
  for (const f of ['blackjack-prat.mjs', 'roulette-prat.mjs']) {
    const s = srv(f);
    assert.match(s, /const TYST_EFTER_CHATT = 8_000;/, f);
    assert.match(s, /B\.nasta = Math\.max\(now\(\), (?:ledig\(room\)|lip\.ledig\(key\))\) \+ paus\(random\);/, f);
    assert.doesNotMatch(s, /45_000 \+ random\(\) \* 35_000/, f);
    assert.match(s, /skamt, inslag, ord \}/, f);
  }
  const chat = srv('roulette-chat.mjs');
  for (const namn of Object.keys(INSLAG)) if (namn !== 'fundering') assert.ok(chat.includes(`case '${namn}':`), `the line writer knows ${namn}`);
  assert.match(chat, /YOUR OWN LATEST LINES AT THIS TABLE/);
  assert.match(chat, /t\.egna\.push\(s\); t\.egna = t\.egna\.slice\(-24\);/);
  assert.match(chat, /t\.historia = del >= 4 \? null : \{ del, trad:/);
});
