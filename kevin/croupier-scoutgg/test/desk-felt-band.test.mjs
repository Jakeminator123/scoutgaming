import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Kevin 18 Nov (#k602d5, #kc59ad): on the desktop table boxes 3-5 stood on the widened room's rail. The felt below the
// printing is drawn a second time, stretched down, so all boxes with their side bets and names lie on the felt.
const css = readFileSync(new URL('../public/desk.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

test('the desktop table draws the room again below a cut, stretched down, only in the widened-room desktop layout', () => {
  const rule = css.match(/html\.desk\.room-wide \.app::after \{([^}]*)\}/);
  assert.ok(rule, 'html.desk.room-wide .app::after');
  const body = rule[1];
  assert.match(body, /background: var\(--room\)/, 'the same room picture');
  assert.match(body, /clip-path: inset\(var\(--felt-cut\) 0 0 0\)/, 'only below the cut');
  assert.match(body, /transform: scaleY\(var\(--felt-stretch\)\)/, 'stretched down');
  assert.match(body, /transform-origin: 50% var\(--felt-cut\)/, 'from the cut, so the cut row stays in place');
  assert.match(body, /z-index: 0/, 'under the frame (dealer, boxes, cards)');
  // its position is the room's own (.app::before), so the cut row lines up with the room under it
  const room = css.match(/html\.desk \.app::before \{([^}]*)\}/)[1];
  for (const prop of ['top', 'left', 'width', 'height']) assert.equal(body.match(new RegExp(`\\b${prop}: ([^;]+);`))[1], room.match(new RegExp(`\\b${prop}: ([^;]+);`))[1], prop);
  const vars = css.match(/html\.desk\.room-wide \{ --felt-cut: (\d+)%; --felt-stretch: ([\d.]+); \}/);
  assert.ok(vars && Number(vars[1]) > 60 && Number(vars[1]) < 72 && Number(vars[2]) > 1, 'the cut lies under the printing, above the rail');
});

test('the frame and the room themselves are not moved (cards keep landing on the boxes)', () => {
  assert.match(css, /--lift: \.025;/);
  assert.match(css, /--ftop: calc\(var\(--sh\) \* \(-\.075 - var\(--lift\)\)\);/);
  assert.ok(!/html\.desk[^{]*\.app::before \{[^}]*transform/.test(css), 'the room under it is not transformed');
});
