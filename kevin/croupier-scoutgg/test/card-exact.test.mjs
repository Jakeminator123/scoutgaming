import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

// Kevin 24 Nov ("NO WE NEED TO REGENERATE ... MAKE SURE THE SHOE AND THE CARDS ARE SAME SIZE ... USE A CARD COLOR TO MAKE IT TRACK
// BETTER"): deal takes filmed with the card at the game's own size in key colours (script/live_exact.py) carry tracks marked
// exact: the page draws its card on the filmed outline as it is, and where the card lies it is the quad the page draws at rest.
const game = readFileSync(new URL('../public/game-cards.js', import.meta.url), 'utf8');
const layer = readFileSync(new URL('../public/dealer-layer.js', import.meta.url), 'utf8');
const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const local = readFileSync(new URL('../server/local-dealers.mjs', import.meta.url), 'utf8');

test('an exact track is drawn as it is, its prop is not cut out by the page, and a test server can play another build', () => {
  assert.match(game, /const exact = track => Boolean\(fixed && chosenDealer\.faceTracks\?\.\[track\]\?\.exact\);/);
  assert.ok(game.includes("if (exact(p?.track)) { const r = viewScale(); return Math.abs(r - 1) < .005 ? t : scaled(t, r); }"), 'no flattening or lean added; only another view\'s card scale');
  assert.ok(game.includes("if (flip && exact('flip')) laid = layDown(t, pending, pending.seat);"), 'the turned hole card too');
  assert.match(layer, /const at = seat && !cardOut\?\.\(track\) && cardAt\(seat\);/, 'the page does not cut a prop that is out of the clip already');
  assert.match(app, /cardOut: track => Boolean\(dealer\.keyed\?\.packed && dealer\.faceTracks\?\.\[track\]\?\.out\)/);
  assert.match(local, /process\.env\[`LOCAL_BUILD_\$\{id\}`\]/);
});

// the quad the page draws at rest (card-table-layout.js feltMatrix, game-cards.js seatShear; dealers.js FLAT and cardScale)
const SPOT = { 1: [110, 1025], 2: [253, 1075], 3: [396, 1105], 4: [540, 1115], 5: [684, 1105], 6: [827, 1075], 7: [970, 1025], dealer: [540, 895], hole: [540, 895], flip: [540, 895] };
const W = 79, H = 106, K = 1.45, FLAT = .535, TURN = .8, LEAN = Math.tan(33 * Math.PI / 180);
function restQuad(seat) {
  const vx = SPOT[4][0], vy = SPOT[1][1] - (SPOT[4][0] - SPOT[1][0]) / LEAN;
  const sh = ['dealer', 'hole', 'flip'].includes(seat) ? 0 : (SPOT[seat][0] - vx) / (SPOT[seat][1] - vy);
  const t = Math.atan(-TURN * FLAT * sh), s = (1 - TURN) * sh, c = Math.cos(t), n = Math.sin(t);
  const m = [K * (c + s * FLAT * n), K * FLAT * n, K * (-n + s * FLAT * c), K * FLAT * c];
  return [[-W / 2, -H / 2], [W / 2, -H / 2], [W / 2, H / 2], [-W / 2, H / 2]].map(([x, y]) => [m[0] * x + m[2] * y, m[1] * x + m[3] * y]);
}

test('every exact track on this machine ends on the card the page draws at rest, and never leaves the frame or breaks', () => {
  const base = new URL('../public/media/dealers/skorpionlive/', import.meta.url);
  if (!existsSync(base)) return;
  let n = 0;
  for (const dir of readdirSync(base).filter(d => d.startsWith('live-'))) {
    const p = new URL(`${dir}/tracks.json`, base);
    if (!existsSync(p)) continue;
    for (const [name, t] of Object.entries(JSON.parse(readFileSync(p, 'utf8')))) {
      if (!t.exact) continue; n++;
      const seat = name.replace(/v$/, ''), where = `${dir} ${name}`, rest = restQuad(seat), last = t.frames.at(-1).q;
      last.forEach(([x, y], i) => assert.ok(Math.hypot(x - rest[i][0], y - rest[i][1]) < .6, `${where}: corner ${i} at rest is ${Math.hypot(x - rest[i][0], y - rest[i][1]).toFixed(1)} px from the game's card`));
      assert.ok(t.out, `${where}: its prop is out of the clip`);
      assert.equal(t.back.length, t.firstFrame - t.backFrom, `${where}: a back for every frame from backFrom to the face`);
      for (const f of [...t.back, ...t.frames]) for (const [x, y] of f.q) assert.ok(Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) < 1400 && Math.abs(y) < 1400, `${where}: a corner off the table`);
      assert.ok(Number.isInteger(t.down) && t.down >= t.firstFrame && t.down <= t.firstFrame + t.frames.length - 1, `${where}: down inside the face frames`);
    }
  }
  if (n) assert.ok(n >= 3, `exact tracks checked: ${n}`);
});
