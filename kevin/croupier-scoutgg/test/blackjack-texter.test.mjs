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

// SV2-885 part 6 (Testaren 12:10Z, Birger 31 Dec): the redesign chrome, the aria labels, the default names, the banner,
// the top-up text and the menu's Demo information. One test per finding; each was red on 4205e609.
// the code only: the comments quote the design's English
const rd = () => pub('redesign.js').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
const literalIn = (src, s) => src.includes(`'${s}'`) || src.includes(`"${s}"`) || src.includes(`>${s}<`) || src.includes(`>${s}\``) || new RegExp(`[>'"\`]${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[<'"\`]`).test(src);

test('part 6 (1): the table menu and the wide-table pills come from t()', () => {
  const src = rd();
  assert.match(src, /^import \{[^}]*\bt as txt\b[^}]*\} from '\.\/texter\.js';/m);
  for (const s of ['Boxes', 'Sound', 'Settings', 'Invite a friend', 'Game rules', 'Demo information', 'Take a break', 'Leave table', 'Pause play', 'On', 'Off'])
    assert.ok(!literalIn(src, s), `redesign.js still writes '${s}' itself`);
  assert.ok(!/of 7`/.test(src), 'the "N of 7" boxes count is still English');
  assert.ok(!src.includes('Need to talk about gambling'), 'the help line under the menu is still English');
  assert.equal(SV.boxes, 'Platser'); assert.equal(SV.pausePlay, 'Pausa spelet'); assert.equal(SV.seatsOf, '{n} av 7');
});

test('part 6 (2): Playing as, Change and the default names follow the language', async () => {
  const src = rd();
  for (const s of ['Playing as', 'Change', 'Guest']) assert.ok(!literalIn(src, s) && !src.includes(`edit') + '${s}'`), `redesign.js still writes '${s}'`);
  const { shownName } = await import('../public/texter.js');
  // node has no ?lang=: en; the names are mapped through the table, a chosen name is left alone
  assert.equal(shownName('Friend 3'), 'Friend 3'); assert.equal(shownName('Kevin'), 'Kevin');
  assert.equal(SV.nameFriend.replace('{n}', 3), 'Vän 3'); assert.equal(SV.nameNewcomer.replace('{n}', 1), 'Nykomling 1');
  assert.equal(SV.nameVisitor.replace('{n}', 2), 'Besökare 2');
  // every name the server hands out has a key
  const server = readFileSync(new URL('../server/server.mjs', import.meta.url), 'utf8');
  const names = JSON.parse(server.match(/const NAMES = (\[[^\]]+\])/)[1]);
  for (const n of names) assert.ok(EN['name' + n] && SV['name' + n], `no text for the server's default name ${n}`);
  assert.match(pub('app.js'), /shownName\(/, 'app.js shows the server name as sent');
  assert.match(pub('shared-table.js'), /shownName\(/, 'shared-table.js shows the server name as sent');
});

test('part 6 (3): the header, chat and message aria labels come from t()', () => {
  const src = rd();
  for (const s of ['Open chat', 'Close chat', 'Mute audio', 'Unmute audio', 'Settings', 'Game rules', 'Fullscreen', 'Table menu'])
    assert.ok(!new RegExp(`'aria-label', '${s}'|deskBtn\\('\\w+', '${s}'`).test(src) && !src.includes(`? '${s}'`) && !src.includes(`: '${s}'`), `aria '${s}' is still English`);
  assert.ok(!/aria-label="(Message|Send)"/.test(src), 'the floating chat field is still labelled in English');
  for (const k of ['openChat', 'closeChat', 'muteAudio', 'unmuteAudio', 'settings', 'gameRules', 'fullscreen', 'tableMenu', 'message', 'send'])
    assert.ok(SV[k] && SV[k] !== EN[k], `${k} has no Swedish`);
});

test('part 6 (4): the default maintenance banner is Swedish on sv', async () => {
  const { DEFAULT_TEXT } = await import('../server/runpod-notice.mjs');
  assert.equal(EN.maintenanceDefault, DEFAULT_TEXT, 'the en key must be the server text it replaces');
  assert.ok(SV.maintenanceDefault && SV.maintenanceDefault !== DEFAULT_TEXT);
  const mn = pub('maintenance-notice.js');
  assert.match(mn, /sggTexts/, 'maintenance-notice.js does not read the texts');
  assert.match(mn, /maintenanceDefault/);
  assert.match(mn, /sgg:texts/, 'the banner shown before the texts load is not redrawn');
});

test('part 6 (5): the blackjack top-up says Fyll på on sv', () => {
  assert.equal(SV.refill, 'Fyll på {amount}');
  assert.ok(SV.outOfChips.includes('Fyll på'), 'the out-of-chips line points at a button that is not there');
  assert.equal(EN.refill, '+ {amount} demo');
});

test('part 6 (6): Demo information and Game rules open the page in the table language, the menu opens the panel', () => {
  const src = rd();
  assert.ok(!/window\.open\('\/demo-information\.html/.test(src), 'redesign.js hard-codes the English page');
  assert.match(src, /demo-information\.sv\.html/);
  assert.match(src, /LANG/);
  // the menu row goes through demo-info-panel.js (the side panel), not a new tab
  assert.match(src, /a\[href\^="\/demo-information"\]/, 'the menu does not use the panel link');
  assert.ok(pub('demo-information.sv.html').includes('id="rules"'), 'the Swedish page has no #rules for Game rules');
});

test('part 6: the dock heading, result and chat sheet in redesign.js come from t()', () => {
  const src = rd();
  for (const s of ['Place your bets', 'Make your decision', 'Bets placed', 'Dealing when the timer ends', 'YOU WON', 'THIS ROUND', 'PUSH', 'Rebet', 'Rebet 2×', 'Table chat', 'AI dealer', 'Dealer'])
    assert.ok(!literalIn(src, s), `redesign.js still writes '${s}' itself`);
  assert.ok(!src.includes('at the table`') && !src.includes('Say something to'), 'chat sheet count or field placeholder still English');
  // every key redesign.js asks for exists
  for (const [, k] of src.matchAll(/\btxt\(\s*'(\w+)'/g)) assert.ok(k in EN, `redesign.js uses ${k}, which is not in texter.js`);
});

test('part 6 sweep of public/: the other blackjack scripts no longer write English themselves', () => {
  const gone = {
    'app.js': ['"Unable to play the clip"', '"Video loading failed', '"thinking..."', '"The voice connection is unavailable', '"Finish the round before previewing clips."', '"Unable to load the clip library"', '"Change dealer between rounds."', 'sits at a table of his own', 'is filmed in her own room', "'Face down'"],
    'shared-table.js': ['in demo funds`', "confirm('Start a 24-hour", 'main/insurance returned', "||'lost'", "||'Player'"],
    'win-feedback.js': ["'HAND WIN'", '· BOX ${', ' profit`'],
    'game-cards.js': ["'Black Scout card back'"],
  };
  for (const [f, list] of Object.entries(gone)) for (const s of list) assert.ok(!pub(f).includes(s), `${f} still has ${s}`);
  for (const f of ['app.js', 'shared-table.js', 'win-feedback.js', 'game-cards.js'])
    for (const [, k] of pub(f).matchAll(/\btxt\(\s*['"](\w+)['"]/g)) assert.ok(k in EN, `${f} uses ${k}, which is not in texter.js`);
  // the classic scripts that run before texter.js carry their own Swedish
  assert.match(pub('module-retry.js'), /Försök igen/);
  assert.match(pub('gpu-grind.js'), /stang: "Stäng"/);
  assert.ok(!pub('gpu-grind.js').includes('aria-label="Close"'));
  assert.match(pub('net-probe.js'), /export function lineNotice\(text, closeLabel = 'Close'\)/);
});

test('part 6 sweep: the roulette screens that bypassed text.mjs', () => {
  const rt = (f) => pub(`roulette/js/${f}`);
  assert.ok(!rt('spel.mjs').includes('"The table is not available. Trying again…"'));
  assert.ok(!rt('spel.mjs').includes('"No more bets" : null'));
  assert.ok(!rt('chatt-mobil.mjs').includes('`Guest ${'));
  assert.ok(!/\} and \$\{/.test(rt('chatt-mobil.mjs')), 'the mobile chat still joins names with English "and"');
});

test('part 6 (6b, Testaren 12:27Z): Demo information shows in the menu-opened sheet, under its own heading', () => {
  const css = pub('redesign.css');
  const hide = [...css.matchAll(/html\.rd \.side\.chat-open > :not\([^{]+\{ display: none !important; \}/g)].map((m) => m[0]);
  assert.ok(hide.length >= 2, 'the sheet rules (phone and wide) are where they were');
  for (const r of hide) assert.ok(r.includes(':not(.demo-info)'), `the sheet still hides the panel: ${r.slice(0, 90)}`);
  assert.equal((css.match(/html\.rd \.side\.chat-open > \.demo-info:not\(\[hidden\]\) \{ display: block; flex: 1 1 auto; min-height: 0;/g) ?? []).length, hide.length, 'the open panel takes the sheet in both layouts');
  const src = rd();
  assert.match(src, /addEventListener\('demoinfo'/, 'the sheet heading does not follow the panel');
  assert.match(src, /txt\(open \? 'demoInformation' : 'tableChat'\)/);
  assert.match(src, /dispatchEvent\(new Event\('demoinfo:close'\)\)/, 'closing the sheet leaves the panel open for next time');
});
