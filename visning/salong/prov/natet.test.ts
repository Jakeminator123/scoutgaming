import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FILMDELAR, filmdelVid, FILMSLUT } from '../film/delar.ts';
import { glesa, kanter, trianglar } from '../film/natet.ts';

/** Punkter i en skev ordning, samma varje gång. */
function prickar(antal: number): { x: number[]; y: number[] } {
  let fro = 11;
  const slump = (): number => (fro = (fro * 16807) % 2147483647) / 2147483647;
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i < antal; i++) {
    x.push(slump());
    y.push(slump());
  }
  return { x, y };
}

test('ingen punkt ligger inne i en annan triangels cirkel', () => {
  const { x, y } = prickar(60);
  const t = trianglar(x, y);
  assert.ok(t.length > 0);
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [t[i]!, t[i + 1]!, t[i + 2]!];
    const [ax, ay, bx, by, cx, cy] = [x[a]!, y[a]!, x[b]!, y[b]!, x[c]!, y[c]!];
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    const mx = ((ax ** 2 + ay ** 2) * (by - cy) + (bx ** 2 + by ** 2) * (cy - ay) + (cx ** 2 + cy ** 2) * (ay - by)) / d;
    const my = ((ax ** 2 + ay ** 2) * (cx - bx) + (bx ** 2 + by ** 2) * (ax - cx) + (cx ** 2 + cy ** 2) * (bx - ax)) / d;
    const r = Math.hypot(ax - mx, ay - my);
    for (let p = 0; p < x.length; p++) if (p !== a && p !== b && p !== c) assert.ok(Math.hypot(x[p]! - mx, y[p]! - my) >= r - 1e-9);
  }
});

test('trianglarna täcker hela ytan utan att ligga på varandra', () => {
  // En fyrkant med en punkt i mitten och inget annat: fyra trianglar och ytan 1.
  const x = [0, 1, 1, 0, 0.5];
  const y = [0, 0, 1, 1, 0.5];
  const t = trianglar(x, y);
  assert.equal(t.length, 12);
  let yta = 0;
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [t[i]!, t[i + 1]!, t[i + 2]!];
    yta += Math.abs((x[b]! - x[a]!) * (y[c]! - y[a]!) - (x[c]! - x[a]!) * (y[b]! - y[a]!)) / 2;
  }
  assert.ok(Math.abs(yta - 1) < 1e-9);
});

test('varje kant räknas en gång', () => {
  const k = kanter([0, 1, 2, 2, 1, 3]);
  assert.equal(k.length / 2, 5);
});

test('glesa väljer olika punkter som ligger långt från varandra', () => {
  const { x, y } = prickar(400);
  const valda = glesa(x, y, 50);
  assert.equal(new Set(valda).size, 50);
  let narmast = Infinity;
  for (const a of valda) for (const b of valda) if (a < b) narmast = Math.min(narmast, Math.hypot(x[a]! - x[b]!, y[a]! - y[b]!));
  // Femtio slumpade punkter hade legat närmare än så här.
  assert.ok(narmast > 0.06, String(narmast));
});

test('filmens delar står i tidsordning och ryms före slutet', () => {
  for (const [i, del] of FILMDELAR.entries()) assert.ok(del.start < (FILMDELAR[i + 1]?.start ?? FILMSLUT));
  assert.equal(filmdelVid(0), 0);
  assert.equal(FILMDELAR[filmdelVid(5.6)]?.id, 'natet');
  assert.equal(filmdelVid(FILMSLUT), FILMDELAR.length - 1);
});
