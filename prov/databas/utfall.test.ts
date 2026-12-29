import assert from 'node:assert/strict';
import test from 'node:test';
import type { TestEvent } from 'node:test/reporters';
import rapportera, { kravHelKorning, type Utfall } from './utfall.ts';

const HEL: Utfall = { tests: 2, pass: 2, fail: 0, cancelled: 0, skipped: 0, todo: 0 };
const summering = (fil: string, utfall: Partial<Utfall> = {}): string => `${JSON.stringify({ fil, utfall: { ...HEL, ...utfall } })}\n`;

test('bara en hel körning räknas, och talen är summan av filerna', () => {
  const rapport = summering('a.test.ts') + summering('b.test.ts', { tests: 1, pass: 1 });
  assert.deepEqual(kravHelKorning(rapport, ['a.test.ts', 'b.test.ts']), { ...HEL, tests: 3, pass: 3 });
});

test('rött, avbrutet, överhoppat, todo, noll prov och en fil utan summering är fel som säger vilken fil', () => {
  const a = summering('a.test.ts');
  for (const [rapport, skal] of [
    [summering('b.test.ts', { pass: 1, fail: 1 }), /"fail":1.*\nb\.test\.ts: 1 av 2 prov blev inte gröna/],
    [summering('b.test.ts', { pass: 1, cancelled: 1 }), /"cancelled":1.*\nb\.test\.ts: 1 av 2/],
    [summering('b.test.ts', { pass: 1, skipped: 1 }), /"skipped":1.*\nb\.test\.ts: 1 av 2/],
    [summering('b.test.ts', { pass: 1, todo: 1 }), /"todo":1.*\nb\.test\.ts: 1 av 2/],
    [summering('b.test.ts', { tests: 0, pass: 0 }), /b\.test\.ts: saknar prov/],
    [`${JSON.stringify({ fil: 'b.test.ts', hoppas: 'sviten' })}\n${summering('b.test.ts')}`, /b\.test\.ts: sviten hoppas över/],
    ['', /b\.test\.ts: .*avslutades innan alla prov var klara/],
    [summering('b.test.ts').slice(0, -10), /b\.test\.ts: .*avslutades innan/],
  ] as const) {
    assert.throws(() => kravHelKorning(a + rapport, ['a.test.ts', 'b.test.ts']), (fel: Error) => {
      assert.match(fel.message, skal);
      assert.doesNotMatch(fel.message, /a\.test\.ts/);
      return true;
    });
  }
  assert.throws(() => kravHelKorning('', []), /inte hel/, 'en körning utan filer');
});

test('rapporten läser händelserna, aldrig det som ett prov skriver ut', async () => {
  const counts = { tests: 1, passed: 0, failed: 0, cancelled: 0, skipped: 1, todo: 0, suites: 0, topLevel: 1 };
  const handelser = [
    { type: 'test:stdout', data: { file: 'a.test.ts', message: `${summering('a.test.ts')}# skipped 0\n` } },
    { type: 'test:pass', data: { file: 'a.test.ts', name: 'x', skip: true } },
    { type: 'test:pass', data: { file: 'a.test.ts', name: 'y' } },
    { type: 'test:summary', data: { file: 'a.test.ts', counts } },
    { type: 'test:summary', data: { counts: { ...counts, passed: 1 } } },
  ] as unknown as TestEvent[];
  const rader: unknown[] = [];
  for await (const rad of rapportera((async function* () { yield* handelser; })())) rader.push(JSON.parse(rad));
  assert.deepEqual(rader, [
    { fil: 'a.test.ts', hoppas: 'x' },
    { fil: 'a.test.ts', utfall: { tests: 1, pass: 0, fail: 0, cancelled: 0, skipped: 1, todo: 0 } },
  ]);
});
