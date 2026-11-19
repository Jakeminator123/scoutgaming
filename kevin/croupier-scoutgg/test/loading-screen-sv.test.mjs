import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// SV2-872 (18 Nov): on a Swedish table (lang=sv) the loading screens of the blackjack and the roulette are in Swedish;
// English tables keep their English text, and 'Blackjack · <dealer>' stays (a name).
const read = (p) => readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');

test('blackjack: the loading screen has its Swedish strings behind lang=sv, the English ones unchanged', () => {
  const s = read('gpu-grind.js');
  // review 18 Nov: the visitor's interface language first (scout-demo-lang), then the table's lang=sv, else English
  assert.match(s, /const T = TEXTS\[ui\] \?\? TEXTS\[new URLSearchParams\(location\.search\)\.get\("lang"\)\] \?\? TEXTS\.en;/);
  assert.match(s, /ui = localStorage\.getItem\("scout-demo-lang"\)/);
  for (const k of ['es', 'pt']) assert.match(s, new RegExp(`\\b${k}: \\{ over: `), k);
  // Kevin's GPU note (18 Nov) stays until he decides; a server with GPU_NOTE=0 switches it off (lip/gpu note:false)
  assert.match(s, /gpuVantar\(!g\.redo && lage === "laddar" && g\.note !== false\);/);
  for (const t of ['Test mode: We\\u2019re warming up our GPUs. This may take a little longer.', 'Testläge: Vi värmer upp våra GPU:er. Det kan ta lite längre tid.']) assert.ok(s.includes(t), t);
  assert.match(read('../server/server.mjs'), /process\.env\.GPU_NOTE === "0" \? \{ note: false \} : \{\}/);
  for (const sv of ['Live-blackjack · AI-dealer', 'Laddar', 'Starta om', 'Spelet stängdes på grund av inaktivitet', 'Sessionen avslutad']) assert.ok(s.includes(`"${sv}"`), sv);
  for (const en of ['Live blackjack · AI dealer', 'Loading', 'Restart', 'The game was closed due to inactivity', 'Session closed']) assert.ok(s.includes(`"${en}"`), en);
  assert.match(s, /<span class="spel">Blackjack<\/span> · <span class="namn"><\/span> · <span class="sprak"><\/span>/, 'the kicker (game · dealer · language) is the same in both');
  // John G.'s spec (18 Nov): the title and the three steps in both languages
  for (const sv of ['Vi gör i ordning ditt bord', 'Dealern tar plats', 'Vi dukar bordet', 'Rösten laddas']) assert.ok(s.includes(`"${sv}"`), sv);
  for (const en of ['Setting up your table', 'Seating the dealer', 'Dressing the table', 'Loading the voice']) assert.ok(s.includes(`"${en}"`), en);
  assert.ok(!/textContent = "(Loading|Session closed|The game was closed due to inactivity|Live blackjack · AI dealer)"/.test(s), 'no hard-coded English left on the screen');
});

test('roulette: the loading screen, its list and its steps come from text.mjs, Swedish behind lang=sv', async () => {
  const { sprak } = await import('../public/roulette/js/text.mjs');
  const en = sprak('en').t.ladd, sv = sprak('sv').t.ladd;
  assert.deepEqual(Object.keys(sv).sort(), Object.keys(en).sort(), 'every loading word in both languages');
  assert.equal(en.over, 'Live roulette · AI dealer'); assert.equal(en.laddar, 'Loading'); assert.equal(en.oppnar, 'Opening the studio');
  assert.equal(sv.over, 'Live-roulette · AI-dealer'); assert.equal(sv.laddar, 'Laddar'); assert.equal(sv.oppnar, 'Öppnar studion');
  assert.deepEqual([sv.rum, sv.klipp, sv.hjul, sv.omstart], ['Rum', 'Klipp', 'Hjul', 'Starta om']);
  assert.equal(sprak('sv').t.placeBets, 'GÖR ERA INSATSER', 'SV2-885: the rest of the game is Swedish too (test/roulette-sv.test.mjs)');
  const g = read('roulette/js/grind.mjs'), s = read('roulette/js/spel.mjs');
  assert.match(g, /const L = sprak\(new URLSearchParams\(location\.search\)\.get\("lang"\) \?\? "en"\)\.t\.ladd;/);
  assert.match(s, /const LADD = sprak\(Q\.get\("lang"\) \?\? "en"\)\.t\.ladd;/);
  assert.ok(!/textContent = "(Loading|The game was closed due to inactivity|Session closed|Physics|Table|Studio|Welcome)"/.test(g + s), 'no hard-coded English left');
  assert.ok(![...s.matchAll(/steg\("[a-z]+", [\d.]+, ([^)]+)\)/g)].some((m) => m[1].startsWith('"')), 'every step text comes from LADD');
});
