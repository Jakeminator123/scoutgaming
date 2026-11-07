import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { backgroundLayout, chairRect, dealerDrawRect, dealerPlacement, getTableGeometry, planeToScene, sceneToPlane, tableStripRect } from '../scene/geometry.mjs';

const read = path => JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/studio-root/coordinates/${path}.json`, import.meta.url)), 'utf8'));
const near = (actual, expected, message, epsilon = 1e-6) => assert.ok(Math.abs(actual - expected) < epsilon, `${message}: ${actual} ≠ ${expected}`);
// Palmas Jakob-profil (lounge-dealers.ts) i studions dealerform.
const jakob = { plane: { width: 1080, height: 1920, fps: 24 }, body: { crownY: 165, handY: 915, waistY: 814, cropHeight: 990 }, card: { width: 79, height: 106 }, lounge: { desktop: { scale: 1.22 } } };
const paow = { plane: { width: 1080, height: 1920, fps: 24 }, body: { crownY: 152, handY: 835, waistY: 735, cropHeight: 910 }, card: { width: 79, height: 106 } };

test('gemensam kontaktpunkt: samma tal som Palmas fitDealerToTable för olivbordet', () => {
  const table = read('tables/olive-blackjack-v1');
  const g = getTableGeometry(table, 'desktop'), p = dealerPlacement(jakob, table, g, 'desktop');
  const s = .5625 * 1.22 * g.rect[2] / (1920 * .8597301349325337);
  const contactY = g.rect[1] + g.rect[3] * 183 / 768;
  near(p.s, s, 'skala'); near(p.contactY, contactY, 'kontakt');
  near(p.x, g.rect[0] + g.rect[2] / 2 - 540 * s, 'x'); near(p.y, contactY + (3 - 814) * s, 'y');
  assert.equal(p.rule, 'palma');
  // Midjan ligger tre källpixlar under kontaktraden, i alla vyer och bordsplaceringar.
  for (const layout of ['desktop', 'mobile']) {
    const geometry = getTableGeometry(table, layout), q = dealerPlacement(jakob, table, geometry, layout);
    near(q.y + 814 * q.s, geometry.contactY + 3 * q.s, `midja ${layout}`);
  }
});

test('PAOW-bordsmallen: film-px 672 är bordets överkant och skalan är 0,5625 på dator', () => {
  const table = read('tables/paow-gron-filt-v1');
  const g = getTableGeometry(table, 'desktop'), p = dealerPlacement(paow, table, g, 'desktop');
  assert.equal(p.rule, 'filmTemplate');
  near(g.rect[2], 960, 'bordsbredd'); near(p.s, .5625, 'skala');
  // u = (filmX + 313,33) · 1,125: dealerplanets vänsterkant ligger 313,33 film-px in i bordet.
  near(p.x, g.rect[0] + 313.3333333 * p.s, 'x', 1e-3);
  near(p.y, g.rect[1] - 672 * p.s + 3 * p.s, 'y (med Palmas 3 px överlapp)', 1e-3);
  // Mallens box 4 (film 540, 1115) hamnar på bordets ankare för plats 4.
  const box4 = planeToScene(p, 540, 1115);
  near(box4.x, g.seats[3].card.x, 'box 4 x', .01); near(box4.y, g.seats[3].card.y + 3 * p.s, 'box 4 y (+3 px överlapp)', .01);
  const back = sceneToPlane(p, box4.x, box4.y);
  near(back.cx, 540, 'tillbaka cx'); near(back.cy, 1115, 'tillbaka cy');
});

test('utan mall och Palma-kalibrering följer skalan kortbredden', () => {
  const table = read('tables/navy-blackjack-v1');
  const g = getTableGeometry(table, 'desktop'), p = dealerPlacement(paow, table, g, 'desktop');
  assert.equal(p.rule, 'card');
  near(p.s * 79, g.cardWidth, 'kortbredd');
});

test('sourceFit flyttar bara dealerns pixlar, segment för segment', () => {
  const table = read('tables/olive-blackjack-v1');
  const p = dealerPlacement(jakob, table, getTableGeometry(table, 'desktop'), 'desktop');
  const clip = { sourceFit: { schemaVersion: 1, plane: { width: 1080, height: 1920, fps: 24 }, lead: 0, cuts: [10], fits: [[1, 0, 0], [1.1, 54, -96]] } };
  assert.deepEqual(dealerDrawRect(p, null, 0), [p.x, p.y, p.width, p.height]);
  assert.deepEqual(dealerDrawRect(p, clip, 3, 1080, 1920), [p.x, p.y, p.width, p.height]);
  const [x, y, w, h] = dealerDrawRect(p, clip, 10, 540, 960);
  near(x, p.x + 54 * p.width / 1080, 'tx'); near(y, p.y - 96 * p.height / 1920, 'ty'); near(w, p.width * 1.1, 'w'); near(h, p.height * 1.1, 'h');
  assert.throws(() => dealerDrawRect(p, clip, 0, 1920, 1080), /bildformat/);
});

test('bakgrund (cover), stol och bordsremsa', () => {
  const [x, y, w, h] = backgroundLayout({ width: 1672, height: 941 }, 'desktop');
  near(w / h, 1672 / 941, 'proportion'); assert.ok(w >= 1920 - 1e-9 && h >= 1080 - 1e-9); near(x, (1920 - w) / 2, 'x'); near(y, (1080 - h) / 2, 'y');
  const mobile = backgroundLayout({ width: 1672, height: 941 }, 'mobile');
  near(mobile[3], 1920, 'mobil höjd');
  const chair = { media: { width: 1024, height: 512 }, layouts: { desktop: { x: .5, y: .42, width: .18 }, mobile: { x: .5, y: .47, width: .42 } } };
  const r = chairRect(chair, 'desktop');
  near(r[2], 345.6, 'stolsbredd'); near(r[3], 172.8, 'stolshöjd'); near(r[0] + r[2] / 2, 960, 'mitt'); near(r[1] + r[3], .42 * 1080, 'nederkant');
  const table = read('tables/olive-blackjack-v1');
  const p = dealerPlacement(jakob, table, getTableGeometry(table, 'desktop'), 'desktop');
  const strip = tableStripRect(p, jakob);
  near(strip[0], p.x + 460 * p.s, 'remsa x'); near(strip[1], p.contactY, 'remsa y'); near(strip[2], 160 * p.s, 'remsa b'); near(strip[3], 12 * p.s, 'remsa h');
});
