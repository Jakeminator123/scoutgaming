import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reglagelage } from '../reglagelage.ts';

const varde = (tal: number, min: number, max: number, steg: number) => reglagelage(tal, { min, max, steg }).varde;

test('ett värde hamnar på närmaste steg, och aldrig utanför gränserna', () => {
  assert.deepEqual(reglagelage(-40, { min: -10, max: 10, steg: 5 }), { varde: -10, andel: 0 });
  assert.deepEqual(reglagelage(40, { min: -10, max: 10, steg: 5 }), { varde: 10, andel: 1 });
  assert.deepEqual(reglagelage(1.9, { min: -10, max: 10, steg: 5 }), { varde: 0, andel: 0.5 });
  assert.equal(varde(3, -10, 10, 5), 5);
  assert.equal(varde(Number.POSITIVE_INFINITY, 0, 10, 1), 10);
});

test('stegen räknas från min, som i webbläsaren', () => {
  assert.equal(varde(4, 1, 10, 3), 4);
  assert.equal(varde(6, 1, 10, 3), 7);
});

test('ett steg med decimaler ger ett jämnt tal, och det sista steget går att nå', () => {
  assert.equal(varde(0.3, 0, 1, 0.1), 0.3);
  assert.equal(varde(0.31, 0, 0.3, 0.1), 0.3);
  assert.equal(varde(0.35, 0.25, 1, 0.1), 0.35);
  assert.equal(varde(3e-7, 0, 1e-6, 1e-7), 3e-7);
});

test('ligger max inte på ett steg är det högsta värdet steget före', () => {
  assert.deepEqual(reglagelage(10, { min: 0, max: 10, steg: 4 }), { varde: 8, andel: 0.8 });
  assert.deepEqual(reglagelage(3, { min: 0, max: 3, steg: 5 }), { varde: 0, andel: 0 });
});

test('en skala eller ett värde som inte går att använda ger min och 0, aldrig NaN', () => {
  const trasiga = [
    { min: 5, max: 5, steg: 1 },
    { min: 5, max: 1, steg: 1 },
    { min: 5, max: 9, steg: 0 },
    { min: 5, max: 9, steg: -1 },
    { min: 5, max: 9, steg: Number.NaN },
    { min: 5, max: Number.NaN, steg: 1 },
    { min: 5, max: Number.POSITIVE_INFINITY, steg: 1 },
  ];
  for (const skala of trasiga) assert.deepEqual(reglagelage(7, skala), { varde: 5, andel: 0 }, JSON.stringify(skala));
  assert.deepEqual(reglagelage(7, { min: Number.NaN, max: 9, steg: 1 }), { varde: 0, andel: 0 });
  assert.deepEqual(reglagelage(Number.NaN, { min: 5, max: 9, steg: 1 }), { varde: 5, andel: 0 });
});
