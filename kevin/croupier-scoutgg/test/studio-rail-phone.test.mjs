import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/* SV2-842 (Oleh, 13 Nov): on a phone, a Table Studio table (the ones with an operator logo) pushed the dealer avatar
   (button.studio-face in the rail nav#studio) down to the bottom of the video, into the panel under it: over Demo
   information's "Table chat" and against "AT THIS TABLE", with an empty dark box above it. The rail kept the 64px it
   reserves for "Back to Table Studio" (.studio-back), but below 900px that link is hidden (it lives in Table settings).
   The space is reserved only where the link shows. */
const css = readFileSync(new URL('../public/scout-ui.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

test('SV2-842: the rail makes room for the back link only from 900px, where the link shows', () => {
  assert.doesNotMatch(css, /(^|\n)body:has\(\.studio-back\) \.studio \{ padding-top:64px; \}/, 'no unconditional 64px on every width');
  assert.match(css, /@media \(min-width:900px\) \{ body:has\(\.studio-back\) \.studio \{ padding-top:64px; \} \}/, 'wide screens keep it');
  assert.match(css, /@media \(max-width:899px\) \{ \.studio-back \{ display:none; \} \}/, 'below 900px the link is hidden (in Table settings instead)');
});

test('SV2-842: no other rule pads the rail for a studio table on phones', () => {
  const pads = css.match(/\.studio \{[^}]*padding-top:\s*64px/g) ?? [];
  assert.equal(pads.length, 1, 'one rule pads the rail by 64px: the one inside the 900px query above');
});
