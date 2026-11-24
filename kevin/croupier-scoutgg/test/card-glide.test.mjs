import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

// Kevin 24 Nov ("cards are not fixed they twitching in utdelning, and from shoe to position ... card size sticks"): a deal
// track's GLIDE (~/croupier-arkiv/sam2-local/card_glide.py) is one rigid card, the game's own 79x106, on a smooth path that ends
// exactly at rest the frame the card is down. Checked on every track that has one: Paow's (in the repo) and the two live
// dealers' builds where they are on this machine.
const W = 79, H = 106;
const sets = { paow: JSON.parse(/export const PAOW_FACE_TRACKS = (\{.*\});?\s*$/s.exec(readFileSync(new URL('../public/dealer-card-tracks-paow.js', import.meta.url), 'utf8'))[1].replace(/;$/, '')) };
for (const d of ['skorpionlive', 'betssondam']) {
  const cur = new URL(`../public/media/dealers/${d}/current.json`, import.meta.url);
  if (!existsSync(cur)) continue;
  const t = new URL(`../public/media/dealers/${d}/${JSON.parse(readFileSync(cur, 'utf8')).dir}/tracks.json`, import.meta.url);
  if (existsSync(t)) sets[d] = JSON.parse(readFileSync(t, 'utf8'));
}

test('every glide is the same rigid card on every frame, ends at rest when the card is down, and never jumps', () => {
  let n = 0;
  for (const [dealer, tracks] of Object.entries(sets)) for (const [name, t] of Object.entries(tracks)) {
    const g = t.glide; if (!g) continue; n++;
    const where = `${dealer} ${name}`;
    assert.ok(Number.isInteger(g.from) && g.from >= 0 && g.from <= t.firstFrame, `${where}: starts at or before the first face frame`);
    assert.equal(g.q.length, t.firstFrame + t.frames.length - g.from, `${where}: one card per frame to the take's end`);
    let prev = null;
    g.q.forEach((q, i) => {
      // the same card: its sides are 79 and 106 on every frame, upright (not turned, not squeezed)
      assert.ok(Math.abs(Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) - W) < .05 && Math.abs(Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]) - H) < .05, `${where} frame ${g.from + i}: 79x106`);
      assert.ok(Math.abs(q[1][1] - q[0][1]) < .05 && Math.abs(q[3][0] - q[0][0]) < .05, `${where} frame ${g.from + i}: upright`);
      const c = [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2];
      if (prev) assert.ok(Math.hypot(c[0] - prev[0], c[1] - prev[1]) < 130, `${where} frame ${g.from + i}: no jump (${Math.hypot(c[0] - prev[0], c[1] - prev[1]).toFixed(0)} px)`);
      prev = c;
      if (g.from + i >= g.down) assert.ok(Math.hypot(c[0], c[1]) < .05, `${where} frame ${g.from + i}: at rest once it is down`);
    });
    // down, as the page finds it: the first face frame from which the filmed corners stay within 6 px of the end
    const end = t.frames.at(-1).q; let k = t.frames.length - 1;
    while (k > 0 && t.frames[k - 1].q.every(([x, y], j) => Math.hypot(x - end[j][0], y - end[j][1]) <= 6)) k--;
    assert.equal(g.down, t.firstFrame + k, `${where}: down where the page says the card is down`);
    if (g.mouth) assert.ok(Math.abs(Math.hypot(...g.mouth.u) - 1) < .01, `${where}: the mouth's direction is a unit vector`);
  }
  assert.ok(n >= 15, `glides checked: ${n}`);
});

test('the page draws the glide where a track has one, and ?cardglide=0 turns it off', () => {
  const p = readFileSync(new URL('../public/card-face-projection.js', import.meta.url), 'utf8'), g = readFileSync(new URL('../public/game-cards.js', import.meta.url), 'utf8');
  assert.match(p, /const GLIDE_DEFAULT = true;/); assert.match(p, /\[\?&\]cardglide=0\\b/);
  assert.match(g, /glideAtTime\(deal\.track, Math\.max\(deal\.time, firstFaceTime\(deal\.track\)\)\) \?\? faceAtTime\(/, 'the face rides the glide');
  assert.match(g, /rigid !== undefined \? rigid : backAtTime\(/, 'and so does the back, from the shoe');
  assert.match(g, /pastMouth\(laid\.body, t\.mouth\)/, 'it comes out of the shoe');
});
