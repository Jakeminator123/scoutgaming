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
  for (const f of ['shared-table.js', 'app.js', 'win-feedback.js', 'panel-toggle.js', 'settings-dismiss.js', 'settings-rooms.js', 'demo-info-panel.js', 'game-presentation.js', 'studio-table.js', 'table-boxes.js', 'table-style.js']) {
    const used = [...pub(f).matchAll(/\btxt\(\s*['"](\w+)['"]/g)].map((m) => m[1]);
    assert.ok(used.length >= 1, `${f} asks for no texts`);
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

test('part 3: the side panel and settings buttons follow the language, and Room moves into Settings at sv too', () => {
  for (const [f, s] of [['panel-toggle.js', "'Close chat'"], ['panel-toggle.js', "'Chat & table'"], ['settings-dismiss.js', "'Close settings'"],
    ['settings-rooms.js', "'Room'"], ['demo-info-panel.js', "'Back to chat'"], ['demo-info-panel.js', "'Demo information'"]]) assert.ok(!pub(f).includes(s), `${f} still has ${s}`);
  // settings-rooms.js found the nav heading by its English text, so at sv (Rum) the heading stayed behind: it goes by its key.
  assert.match(pub('settings-rooms.js'), /querySelector\('h2\[data-t="studioRoom"\]'\)/);
  assert.match(pub('index.html'), /<h2 data-t="studioRoom">Room<\/h2>/);
  // the win toast's aria-label says the amount once (part 2 read "VINST: +$25.00 i vinst")
  assert.equal(SV.toastAria, '{title}: {amount}');
});

test('part 4 (Oleh QA 19 Nov): refill, default nickname, presentation status, Table Studio, table & felt, box labels, demo information in sv', () => {
  const no = { 'shared-table.js': ['`Guest ${'], 'game-presentation.js': ["'Published design applied'", "'Published design ready", "'BO connection unavailable"],
    'studio-table.js': ["'← Back to Table Studio'"], 'table-boxes.js': ['`Box ${label}`', '`Bet on box ${label}`', 'on box ${label}`', "'Select':'Bet on'", "'Deal to' : 'Bet on'", 'total return`'],
    'table-style.js': ["textContent='Table & felt'", '>Table & felt<', '>Rounded<', 'Same game and hand', "'Loading table…'", "'Custom felt'"] };
  for (const [f, list] of Object.entries(no)) for (const s of list) assert.ok(!pub(f).includes(s), `${f} still has ${s}`);
  assert.equal(SV.refill.replace('{amount}', '$500'), 'Fyll på $500');
  assert.equal(SV.guestName.replace('{n}', 722), 'Gäst 722');
  assert.equal(SV.betOnBox.replace('{box}', 3), 'Satsa på plats 3');
  // the demo information: a Swedish page beside the English one, the same structure, the same 15-second rule
  const en = pub('demo-information.html'), sv = pub('demo-information.sv.html');
  const shape = (h) => ['<p>', '<li>', '<h2>', '<strong>', 'href="https://stodlinjen.se/"'].map((tag) => h.split(tag).length - 1);
  assert.deepEqual(shape(sv), shape(en), 'same paragraphs, list items, headings, the break button and the help link');
  assert.match(sv, /<html lang="sv">/); assert.match(sv, /Din dealer är en AI/); assert.match(sv, /15 sekunder/); assert.match(sv, /Ta en paus/);
  assert.equal(EN.demoInfoPage, '/demo-information.html'); assert.equal(SV.demoInfoPage, '/demo-information.sv.html');
  assert.match(pub('demo-info-panel.js'), /link\.setAttribute\('href',txt\('demoInfoPage'\)\)/);
});
