// The mobile roulette client (Emil 12 Nov): phones and desktops sit at the same table. The server only counts who is there
// and with which client (the round poll's vy), and passes the client of a chat line on; the layout itself is the page's
// (public/roulette/js/vy.mjs, ui-mobil.mjs, chatt-mobil.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRouletteRoutes } from '../server/roulette-routes.mjs';
import { matt, B, H_MIN, H_MAX, FAST } from '../public/roulette/js/vy.mjs';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const fakeRes = () => { const r = { status: 0, headers: {}, body: null, getHeader: k => r.headers[k], setHeader: (k, v) => { r.headers[k] = v; },
  writeHead(code, h = {}) { r.status = code; Object.assign(r.headers, h); return r; }, end() { return r; } }; return r; };
const routes = () => createRouletteRoutes({ publicDir: PUBLIC, tablesFile: path.join(mkdtempSync(path.join(tmpdir(), 'roulette-mobil-')), 'roulette-tables.json'),
  sendFile: () => {}, json: (res, code, o) => { res.status = code; res.body = o; }, body: async req => req.body, bo: { user: async () => null },
  chat: null, guest: req => req.headers.g ?? null, sameOrigin: () => true });

test('the round poll counts who is at the table, phones and desktops apart, in the same round', async () => {
  const r = routes();
  const poll = async (g, vy) => { const res = fakeRes(); await r.api({ method: 'GET', url: `/api/roulette/round?table=${vy ? `&vy=${vy}` : ''}`, headers: { g } }, res, 'roulette/round'); return res.body; };
  const a = await poll('mobil-1', 'm');
  assert.deepEqual(a.vid, { alla: 1, mobil: 1, desktop: 0 });
  await poll('desk-1', 'd');
  const c = await poll('desk-2');                                    // an older page without vy counts as a desktop
  assert.deepEqual(c.vid, { alla: 3, mobil: 1, desktop: 2 });
  const b = await poll('mobil-1', 'm');                              // the same guest again is still one
  assert.deepEqual(b.vid, { alla: 3, mobil: 1, desktop: 2 });
  // one table, one round: the phone and the desktop are in the same round with the same seed and clock
  const d = await poll('desk-1', 'd');
  assert.equal(b.rundor.at(-1).nr, d.rundor.at(-1).nr);
  assert.equal(b.rundor.at(-1).seed, d.rundor.at(-1).seed);
  assert.equal(b.rundor.at(-1).stangerAt, d.rundor.at(-1).stangerAt);
});

test('a bet from a phone and one from a desktop land in the same round', async () => {
  const r = routes();
  const bet = async (g, insatser) => { const res = fakeRes(); await r.api({ method: 'POST', url: '/api/roulette/bets', headers: { g }, body: { table: '', namn: g, insatser } }, res, 'roulette/bets'); return res; };
  const m = await bet('mobil-1', [{ id: 'split-14-17', amount: 25 }, { id: 'line-25', amount: 5 }]);
  const d = await bet('desk-1', [{ id: 'red', amount: 100 }]);
  assert.equal(m.status, 200); assert.equal(d.status, 200);
  assert.equal(m.body.nr, d.body.nr);
  const res = fakeRes();
  await r.api({ method: 'GET', url: '/api/roulette/round?table=&vy=m', headers: { g: 'mobil-1' } }, res, 'roulette/round');
  assert.equal(res.body.rundor.at(-1).spelare, 2);
  assert.deepEqual(res.body.rundor.at(-1).mina.map(b => b.id), ['split-14-17', 'line-25']);
});

test('the phone layout: 390 wide, the picture and the table share the height, a short window is scaled by its height', () => {
  const fast = FAST;                                                    // everything but the picture and the 13 table rows
  for (const [b, h] of [[390, 844], [360, 640], [390, 664], [412, 915], [430, 932], [320, 568], [768, 1024], [393, 852], [360, 800]]) {
    const m = matt(b, h);
    assert.ok(m.H >= H_MIN && m.H <= H_MAX, `${b}x${h}: height ${m.H}`);
    assert.ok(m.rad >= 22 && m.rad <= 34 && m.video >= 200 && m.video <= m.hel, `${b}x${h}: rows ${m.rad}, picture ${m.video}`);
    assert.ok(fast + m.video + 13 * m.rad <= m.H + 0.5, `${b}x${h}: everything fits (${fast + m.video + 13 * m.rad} of ${m.H})`);
    assert.ok(B * m.k <= b + 0.01 && m.H * m.k <= h + 0.01, `${b}x${h}: inside the window`);
    assert.ok(m.x >= -0.01, `${b}x${h}: centred`);
  }
  const d = matt(390, 844);
  assert.equal(d.video, 328); assert.equal(d.rad, 32); assert.equal(d.k, 1);   // the design size: tall fields, the picture cropped from below
});
