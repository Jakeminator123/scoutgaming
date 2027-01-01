import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Scenval } from '../../../../valen.ts';
import { jamka, samma, type Utkast } from '../utkast.ts';

const VAL: Scenval = { dealer: 'docka', bakgrund: 'studio', bord: 'gron', sko: 'klar', slask: 'klar' };
const BAS: Utkast = { namn: 'Provscen A', val: VAL };
const med = (namn: string, val: Partial<Scenval> = {}): Utkast => ({ namn, val: { ...VAL, ...val } });

test('mitt namn och den andras utseende läggs ihop utan en fråga, och inget ändras på plats', () => {
  const [mitt, sparat] = [med('Mitt namn'), med(BAS.namn, { bakgrund: 'venedig' })];
  const fore = structuredClone({ BAS, mitt, sparat });
  assert.deepEqual(jamka(BAS, mitt, sparat), { utkast: med('Mitt namn', { bakgrund: 'venedig' }), krockar: [], kvar: [] });
  assert.deepEqual(jamka(BAS, sparat, mitt).utkast, med('Mitt namn', { bakgrund: 'venedig' }));
  assert.deepEqual({ BAS, mitt, sparat }, fore);
});

test('samma ändring i båda flikarna är ingen krock, och varken ordningen eller ett blanksteg i namnet är en skillnad', () => {
  const sparat = med('Samma namn', { bord: 'vinrod' });
  const omvand = Object.fromEntries(Object.entries(sparat.val).reverse()) as Scenval;
  const mitt: Utkast = { namn: '  Samma   namn ', val: omvand };
  assert.ok(samma(mitt, sparat));
  for (const bas of [BAS, null]) assert.deepEqual(jamka(bas, mitt, sparat), { utkast: sparat, krockar: [], kvar: [] });
  assert.ok(!samma(sparat, med('Samma Namn', { bord: 'vinrod' })));
});

test('har båda bytt namn krävs ett val, och båda valen fungerar', () => {
  const [mitt, sparat] = [med('Mitt'), med('Annat')];
  assert.deepEqual(jamka(BAS, mitt, sparat).kvar, ['namn']);
  assert.deepEqual(jamka(BAS, mitt, sparat, { namn: 'sparat' }), { utkast: sparat, krockar: ['namn'], kvar: [] });
  assert.deepEqual(jamka(BAS, mitt, sparat, { namn: 'mitt' }), { utkast: mitt, krockar: ['namn'], kvar: [] });
});

test('mitt bord hamnar aldrig i den andras rum: utseendet väljs helt', () => {
  const [mitt, sparat] = [med(BAS.namn, { bord: 'vinrod' }), med(BAS.namn, { bakgrund: 'venedig' })];
  assert.deepEqual(jamka(BAS, mitt, sparat).kvar, ['utseende']);
  assert.deepEqual(jamka(BAS, mitt, sparat, { utseende: 'mitt' }).utkast, mitt);
  assert.deepEqual(jamka(BAS, mitt, sparat, { utseende: 'sparat' }).utkast, sparat);
});

test('är basen okänd är varje skillnad en krock, och inget är klart förrän alla är valda', () => {
  const [mitt, sparat] = [med('Mitt', { bord: 'vinrod' }), med('Annat')];
  assert.deepEqual(jamka(null, mitt, sparat).kvar, ['namn', 'utseende']);
  assert.deepEqual(jamka(null, mitt, sparat, { utseende: 'mitt' }).kvar, ['namn']);
  const valt = { utseende: 'mitt', namn: 'sparat' } as const;
  assert.deepEqual(jamka(null, mitt, sparat, valt), { utkast: med('Annat', { bord: 'vinrod' }), krockar: ['namn', 'utseende'], kvar: [] });
  assert.deepEqual(jamka(null, med('Annat', { bord: 'vinrod' }), sparat).kvar, ['utseende']);
});
