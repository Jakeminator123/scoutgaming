import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/* Blackjack mobile, short phones (max-height 700px: 375x667, 390x664, 320x568): the open chat stayed in the page flow
   under the 780px stage, so a tap on the chat icon opened it below the screen edge and the player saw no chat; and
   style.css's 78dvh cap (SV2-785), more specific than side-panel.css's max-height:none, made 320x568 scroll inside the
   drawer to reach Send. The open chat is now the SV2-785 sheet there too: fixed at the bottom, 160px below the top so
   the chat icon stays tappable, its height through --chat-sheet (no second !important). */
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const style = strip(readFileSync(new URL('../public/style.css', import.meta.url), 'utf8'));
const panel = strip(readFileSync(new URL('../public/side-panel.css', import.meta.url), 'utf8'));
const shortBlock = (() => { const i = panel.indexOf('@media (max-width: 820px) and (max-height: 700px) {'); assert.ok(i >= 0, 'the short-phone block'); let d = 0, j = panel.indexOf('{', i); for (let k = j; k < panel.length; k++) { if (panel[k] === '{') d++; else if (panel[k] === '}' && --d === 0) return panel.slice(j + 1, k); } return ''; })();
const OPEN = 'aside.side.chat-open:not(:has(#demoInfo:not([hidden])))';

test('short phones: the open chat is a fixed sheet at the bottom, 160px below the top', () => {
  const rule = shortBlock.match(new RegExp(OPEN.replace(/[()[\]:.#]/g, '\\$&') + ' \\{([^}]*)\\}'));
  assert.ok(rule, 'one rule for the open chat (not while Demo information is open: SV2-828 keeps its sheet)');
  assert.match(rule[1], /--chat-sheet: calc\(100dvh - 160px\)/);
  assert.match(rule[1], /position: fixed/); assert.match(rule[1], /bottom: 0/); assert.match(rule[1], /top: auto/);
  assert.match(shortBlock, /:is\(\.table-company, \.sidebar-hands\) \{ display: none; \}/, 'players row and Hands & results step aside');
  assert.match(shortBlock, /\.log \{ min-height: 60px; flex: 1 1 auto; \}/, 'the log takes the rest');
});

test('short phones: the height goes through --chat-sheet, without a second !important', () => {
  assert.match(style, /aside\.side\.chat-open \{ height: var\(--chat-sheet, 78dvh\); max-height: var\(--chat-sheet, 78dvh\) !important;/, 'taller phones keep 78dvh');
  assert.doesNotMatch(shortBlock, /!important/, 'the short-phone block needs none');
  assert.doesNotMatch(panel, /max-height: none !important/, 'the max-height:none that lost to style.css is gone');
});
