// SV2-885 (Oleh): the blackjack UI follows ?lang= (sv or en, en as fallback), like the loading texts (SV2-872).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EN, SV, t } from '../public/texter.js';

const pub = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
const slots = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('every blackjack text exists in sv and en, with the same {slots}', () => {
  assert.deepEqual(Object.keys(SV).sort(), Object.keys(EN).sort());
  for (const k of Object.keys(EN)) {
    assert.ok(EN[k] && SV[k], `${k} is empty`);
    assert.equal(slots(SV[k]), slots(EN[k]), `${k}: sv and en fill different values`);
  }
});

test('index.html only uses keys in the table, and its English matches en', () => {
  const html = pub('index.html');
  const keys = [...html.matchAll(/data-t(?:-aria|-title|-ph)?="(\w+)"/g)].map((m) => m[1]);
  assert.ok(keys.length > 60, `only ${keys.length} marked texts`);
  for (const k of keys) assert.ok(k in EN, `index.html uses ${k}, which is not in texter.js`);
  // The static English is what a page without scripts (or before them) shows: it must be the en text.
  for (const [, k, text] of html.matchAll(/data-t="(\w+)">([^<]*)</g)) assert.equal(text.replace('&amp;', '&'), EN[k], `index.html ${k}`);
});

test('every key the scripts ask for exists', () => {
  for (const f of ['shared-table.js', 'app.js', 'win-feedback.js']) {
    const used = [...pub(f).matchAll(/\btxt\(\s*['"](\w+)['"]/g)].map((m) => m[1]);
    assert.ok(used.length > 2, `${f} asks for no texts`);
    for (const k of used) assert.ok(k in EN, `${f} uses ${k}, which is not in texter.js`);
  }
});

test('the game\'s buttons are Swedish in sv, and t() fills values and falls back to en', () => {
  assert.equal(SV.hit, 'Ta kort'); assert.equal(SV.stand, 'Stanna'); assert.equal(SV.play, 'Spela');
  assert.equal(SV.takePlace, 'Ta plats'); assert.equal(SV.leaveTable, 'Lämna bordet');
  // No location in node: the page language is en.
  assert.equal(t('playAs', { name: 'Kevin' }), 'Play as Kevin');
  assert.equal(t('yourTurn', { box: 3, total: 17 }), 'Your turn · box 3 · 17');
  assert.equal(t('noSuchKey'), 'noSuchKey');
});

test('the scripts no longer write the English UI strings themselves', () => {
  const st = pub('shared-table.js');
  for (const s of ["'Take a break'", "'Leave table'", "'Join table'", "'Choose a chip and place your bets'", "'Round complete'"]) assert.ok(!st.includes(s), `shared-table.js still has ${s}`);
  assert.ok(!pub('app.js').includes("'Sound on'"));
  // app.js imports the texts first, so the dealer-name swap runs on the translated copy.
  assert.match(pub('app.js'), /^import \{ t as txt \} from "\.\/texter\.js";/);
});

test('part 2: the rows under Hands & results, the refill notice, chat errors and the win toast follow the language too', () => {
  const st = pub('shared-table.js'), app = pub('app.js'), win = pub('win-feedback.js');
  for (const s of ['main/insurance returned', '(paid at round end)', "||'lost'", "||'Player'", 'in demo funds']) assert.ok(!st.includes(s), `shared-table.js still has ${s}`);
  for (const s of ['"Unable to play the clip"', '"Video loading failed', '"The voice connection is unavailable', '"Change dealer between rounds."', 'is filmed in her own room.`', 'at the blackjack table`']) assert.ok(!app.includes(s), `app.js still has ${s}`);
  assert.ok(!win.includes("'HAND WIN'") && !win.includes('· BOX ${'), 'win-feedback.js still writes HAND WIN / BOX');
  assert.equal(t('handSidePending', { side: '$5.00' }), ' · side return $5.00 (paid at round end)');
  assert.equal(SV.handWin, 'VINST'); assert.equal(SV.toastBox, 'PLATS {box}');
});
