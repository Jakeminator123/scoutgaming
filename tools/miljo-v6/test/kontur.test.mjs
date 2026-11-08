// Konturmätningen på syntetisk alfa (inga filer, inget nät): en överkant med urtag mätt per kolumn och förenklad till
// högst 16 punkter, och J3-konturen rastrerad på 2048 × 928 mätt tillbaka.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TABLE_STANDARD } from '../../../packages/presentation/contracts/table-standard.mjs';
import { KONTUR_MAX, konturBrak, matKontur } from '../lib/kontur.mjs';

/** RGBA med alfa 255 från överkanten top(x) och nedåt, 0 där top(x) är null. */
function bild(width, height, top) {
  const data = Buffer.alloc(width * height * 4);
  for (let x = 0; x < width; x++) {
    const t = top(x); if (t === null) continue;
    for (let y = Math.ceil(t); y < height; y++) data[(y * width + x) * 4 + 3] = 255;
  }
  return { width, height, data };
}

test('en rak kant med urtag ger urtagets steg och ändarna exakt', () => {
  const img = bild(200, 100, x => (x < 10 || x >= 190 ? null : x >= 80 && x < 120 ? 55 : 40));
  const k = matKontur(img);
  assert.deepEqual(k.px[0], [10, 40]);
  assert.deepEqual(k.px.at(-1), [189, 40]);
  for (const [x, y] of [[79, 40], [80, 55], [119, 55], [120, 40]]) assert.ok(k.px.some(p => p[0] === x && p[1] === y), `punkten ${x},${y}`);
  assert.ok(k.px.length <= KONTUR_MAX);
  assert.ok(k.px.every((p, i) => !i || p[0] > k.px[i - 1][0]), 'x växer strikt');
  assert.equal(k.max, 0);
});

test('ett hål mitt i bordet är ingen sammanhängande kontur', () => {
  const img = bild(100, 50, x => (x === 50 ? null : 10));
  assert.throws(() => matKontur(img), /sammanhängande/);
});

test('J3-konturen rastrerad på 2048 × 928 mäts tillbaka inom en px i medel och med högst 16 punkter', () => {
  const j3 = TABLE_STANDARD.contour.map(([x, y]) => [x * 2048, y * 928]);
  const top = x => {
    if (x < j3[0][0] || x > j3.at(-1)[0]) return null;
    let i = 0; while (i < j3.length - 2 && x > j3[i + 1][0]) i++;
    const [ax, ay] = j3[i], [bx, by] = j3[i + 1]; return ay + (by - ay) * (x - ax) / (bx - ax);
  };
  const k = matKontur(bild(2048, 928, top));
  assert.ok(k.px.length <= 16);
  assert.ok(k.medel < 1, `medel ${k.medel}`);
  const brak = konturBrak(k.px, { width: 2048, height: 928 });
  assert.ok(brak.every(([x, y]) => x > 0 && x < 1 && y > 0 && y < 1));
});
