import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// SV2-872 (18 Nov): on a Swedish table (lang=sv) the loading screens of the blackjack and the roulette are in Swedish;
// English tables keep their English text, and 'Blackjack · <dealer>' stays (a name).
const read = (p) => readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');

test('blackjack: the loading screen has its Swedish strings behind lang=sv, the English ones unchanged', () => {
  const s = read('gpu-grind.js');
  assert.match(s, /const SV = new URLSearchParams\(location\.search\)\.get\("lang"\) === "sv"( && [^;]+)?;/);
  // Kevin 24 Nov ("no swedish on these dealers"): never Swedish at the live-casino dealers' tables, whatever the link says
  assert.match(s, /const SV = [^;]*!\["skorpionlive", "betssondam"\]\.includes\(new URLSearchParams\(location\.search\)\.get\("dealer"\)\);/);
  for (const sv of ['Live-blackjack · AI-dealer', 'Laddar', 'Starta om', 'Spelet stängdes på grund av inaktivitet', 'Sessionen avslutad']) assert.ok(s.includes(`"${sv}"`), sv);
  for (const en of ['Live blackjack · AI dealer', 'Loading', 'Restart', 'The game was closed due to inactivity', 'Session closed']) assert.ok(s.includes(`"${en}"`), en);
  assert.match(s, /<div class="logo">Blackjack <b>·<\/b> <span class="namn"><\/span><\/div>/, 'the dealer name line is the same in both');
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
