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
  for (const f of ['shared-table.js', 'app.js']) {
    const used = [...pub(f).matchAll(/\btxt\(\s*['"](\w+)['"]/g)].map((m) => m[1]);
    assert.ok(used.length > 5, `${f} asks for no texts`);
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

// SV2-885 part 3 (4292's list, 23 Nov): the remaining English on lang=sv.
const PART3 = ['demo-info-panel.js', 'shared-table.js', 'game-presentation.js', 'settings-dismiss.js', 'table-style.js', 'table-boxes.js', 'studio-table.js', 'panel-toggle.js', 'settings-rooms.js'];

test('part 3: the listed scripts ask texter.js for their words, and every key exists', () => {
  for (const f of PART3) {
    const src = pub(f);
    assert.match(src, /import \{ t as txt(, LANG)? \} from '\.\/texter\.js';/, `${f} does not import texter.js`);
    for (const [, k] of src.matchAll(/\btxt\(\s*['"](\w+)['"]/g)) assert.ok(k in EN, `${f} uses ${k}, which is not in texter.js`);
  }
  for (const [f, s] of [['demo-info-panel.js', "'Back to chat'"], ['demo-info-panel.js', "'Demo information'"], ['shared-table.js', '`Guest '],
    ['game-presentation.js', "'Published design applied'"], ['settings-dismiss.js', "'Close settings'"], ['studio-table.js', "'← Back to Table Studio'"],
    ['table-style.js', "'Table & felt'"], ['table-style.js', 'Custom felt<'], ['table-style.js', "'Loading table…'"],
    ['table-boxes.js', '`Bet on box'], ['table-boxes.js', "'Select':'Bet on'"], ['table-boxes.js', ' profit; $']]) {
    assert.ok(!pub(f).includes(s), `${f} still writes ${s}`);
  }
  assert.equal(SV.guestName.replace('{n}', '123'), 'Gäst 123');
  assert.equal(SV.backToChat, 'Tillbaka till chatten');
  assert.equal(SV.closeSettings, 'Stäng inställningar');
});

test('part 3: a Swedish demo information page with the same structure as the English one', () => {
  const en = pub('demo-information.html'), sv = pub('demo-information.sv.html');
  assert.match(sv, /^<!doctype html><html lang="sv">/);
  const shape = (h) => ['<h2>', '<p>', '<li>', '<strong>', 'href="https://stodlinjen.se/"', 'href="/"'].map((tag) => h.split(tag).length - 1);
  assert.deepEqual(shape(sv), shape(en));
  for (const s of ['Din dealer är en AI', 'inte en människa', 'enbart virtuella pengar', 'Stödlinjen', 'Ta en paus', '312 kort']) assert.ok(sv.includes(s), `sv page lacks ${s}`);
  assert.match(pub('demo-info-panel.js'), /if\(LANG==='sv'\)link\.setAttribute\('href','\/demo-information\.sv\.html'\);/);
});

test('part 3: roulette sets <html lang> from the table language', () => {
  for (const f of ['roulette/js/ui.mjs', 'roulette/js/ui-mobil.mjs']) {
    assert.match(pub(f), /if \(TEXTER\[bordVal\.lang\]\) document\.documentElement\.lang = bordVal\.lang;/, f);
    assert.match(pub(f), /import \{ sprak, TEXTER \} from "\.\/text\.mjs";/, f);
  }
});

test('part 3 review (4292): the panel buttons and the Settings room heading follow the language', () => {
  const pt = pub('panel-toggle.js'), sr = pub('settings-rooms.js');
  for (const s of ["'Close chat'", "'Chat & table'"]) assert.ok(!pt.includes(s), `panel-toggle.js still writes ${s}`);
  assert.equal(SV.closeChat, 'Stäng chatten'); assert.equal(SV.chatAndTable, 'Chatt och bord');
  // The nav heading is found by its key, so it is removed on sv too (its text is Rum there), and the new heading is t().
  assert.ok(!sr.includes("==='Room'") && !sr.includes("textContent='Room'"), 'settings-rooms.js still matches or writes Room');
  assert.match(sr, /querySelector\('h2\[data-t="studioRoom"\]'\)/);
  assert.match(pub('index.html'), /<h2 data-t="studioRoom">Room<\/h2>/);
  assert.equal(SV.studioRoom, 'Rum');
});

test('SV2-885 on kevin-staging: the Swedish demo page follows the English one (no provider names, same decision time)', () => {
  const en = pub('demo-information.html'), sv = pub('demo-information.sv.html');
  for (const p of [/gemini/i, /cartesia/i, /runpod/i]) { assert.doesNotMatch(en, p); assert.doesNotMatch(sv, p); }
  const secs = (h, re) => Number(re.exec(h)?.[1]);
  assert.equal(secs(sv, /Beslut har (\d+) sekunder/), secs(en, /Decisions have (\d+) seconds/));
  for (const s of ['filter för ansvarsfullt spelande', 'AI-genererade', 'Dealern minns återkommande besökare']) assert.ok(sv.includes(s), `sv page lacks ${s}`);
});
