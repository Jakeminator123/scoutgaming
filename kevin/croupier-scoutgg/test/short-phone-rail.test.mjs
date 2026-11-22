import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/* SV2-843 (Oleh, 13 Nov): on short phones (<= 700 px high) the page scrolls - scout-ui.css puts the chat drawer in the
   flow under a 780 px stage - but the dealer rail nav#studio (style.css: position fixed, top 100px, z 7) stayed put and
   covered the drawer's Table chat / Demo information row when it scrolled past. In that layout the rail is absolute, so
   it scrolls away with the video. Taller phones keep the fixed rail (the drawer is fixed too, nothing scrolls). */
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
const ui = strip(readFileSync(new URL('../public/scout-ui.css', import.meta.url), 'utf8'));
const style = strip(readFileSync(new URL('../public/style.css', import.meta.url), 'utf8'));
const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');

test('SV2-843: in the short-phone scrolling layout the dealer rail scrolls with the page', () => {
  const block = /@media \(max-width:820px\) and \(max-height:700px\) \{([\s\S]*?)\n\}/.exec(ui);
  assert.ok(block, 'the short-phone block exists');
  assert.match(block[1], /\.side \{ position:relative;/, 'that block is the one where the drawer is in the flow');
  assert.match(block[1], /\n\s*\.studio \{ position:absolute; \}/, 'the rail is absolute there');
});

test('SV2-843: taller phones keep the fixed rail, and scout-ui.css is loaded after style.css so the override wins', () => {
  assert.match(style, /@media \(max-width: 820px\) \{[\s\S]*?\.studio \{ position: fixed; left: 6px; top: 100px; z-index: 7;/, 'phone rail fixed at top 100px');
  const order = ['/style.css', '/scout-ui.css'].map(h => html.indexOf(`href="${h}"`));
  assert.ok(order[0] > -1 && order[1] > order[0], 'scout-ui.css after style.css');
  assert.doesNotMatch(style, /\.app \{ position: relative;[^}]*\}\s*\n?\s*\}?\s*@media \(max-width/, 'sanity: no phone-level positioned .app sneaked in');
});
