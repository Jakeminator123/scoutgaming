import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { PAOW_FACE_TRACKS } from '../public/dealer-card-tracks-paow.js';

// Kevin 24 Nov ("when he takes the card from the shoe its wierd redner its breaks", "this is a uneversial on all dealers please use
// the open source tools to fix this"): a track holds the filmed card's BACK from the moment it leaves the shoe until it shows its
// face (track.backFrom, track.back: SAM 2, ~/croupier-arkiv/sam2-local/sam2_backtrack.py). The page reads a back frame by its
// place (card-face-projection.js backAtTime: frame - backFrom), so the frames must follow one another, end before the face, and
// meet the face where it begins (no jump when the game's back turns into its face).
const centre = q => [q.reduce((s, p) => s + p[0], 0) / 4, q.reduce((s, p) => s + p[1], 0) / 4];
function checkTracks(name, tracks, { atLeast }) {
  const withBack = Object.entries(tracks).filter(([, t]) => t.back?.length);
  assert.ok(withBack.length >= atLeast, `${name}: ${withBack.length} tracks with a back, at least ${atLeast}`);
  for (const [k, t] of withBack) {
    assert.ok(Number.isInteger(t.backFrom) && t.backFrom >= 0, `${name} ${k}: backFrom`);
    assert.ok(t.backFrom + t.back.length <= t.firstFrame, `${name} ${k}: the back ends before the face (${t.backFrom}+${t.back.length} <= ${t.firstFrame})`);
    for (const f of t.back) for (const key of ['q', 'p', 'body']) {
      assert.equal(f[key].length, 4, `${name} ${k}: four corners`);
      assert.ok(f[key].every(([x, y]) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) < 1100 && Math.abs(y) < 1100), `${name} ${k}: corners on the frame`);
    }
    // where the back ends right before the face, it lies near the face's first place (blended into it)
    if (t.backFrom + t.back.length === t.firstFrame) {
      const [a, b] = [centre(t.back.at(-1).q), centre(t.frames[0].q)];
      assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 160, `${name} ${k}: the back meets the face (${Math.round(Math.hypot(a[0] - b[0], a[1] - b[1]))} px)`);
    }
  }
}

test('Paow: her cards have their backs from the shoe, in order, ending where their faces begin', () => {
  checkTracks('paow', PAOW_FACE_TRACKS, { atLeast: 12 });
});

for (const dealer of ['skorpionlive', 'betssondam']) {
  const cur = new URL(`../public/media/dealers/${dealer}/current.json`, import.meta.url);
  const dir = existsSync(cur) ? JSON.parse(readFileSync(cur, 'utf8')).dir : null;
  const file = dir && new URL(`../public/media/dealers/${dealer}/${dir}/tracks.json`, import.meta.url);
  // the live dealers' builds are local media (not in git): checked where they are
  test(`${dealer}: the same for the live dealer's build`, { skip: !file || !existsSync(file) ? 'no local build' : false }, () => {
    checkTracks(dealer, JSON.parse(readFileSync(file, 'utf8')), { atLeast: 12 });
  });
}
