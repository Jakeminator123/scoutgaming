// De speglade filerna är precis som intaget skrev dem.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { KVITTO } from '../figur/kvitto.ts';
import { INTAG } from '../regler.ts';
import { avtryck } from '../ta-in.ts';

const RIGG = join(import.meta.dirname, '..');
const RATT = 'Ändra i games eller i regler.ts och kör ta-in.ts. LAS-MIG.md visar hur.';

test('varje speglad fil har kvittots avtryck', () => {
  const andrade = Object.entries(KVITTO.filer).filter(([fil, { efter }]) => avtryck(readFileSync(join(RIGG, fil), 'utf8')) !== efter);
  assert.deepEqual(andrade.map(([fil]) => fil), [], `Filerna är ändrade för hand. ${RATT}`);
});

test('kvittot har samma filer som regler.ts', () => {
  assert.deepEqual(Object.entries(KVITTO.filer).map(([till, { ur }]) => ({ ur, till })), INTAG.filer.map(({ ur, till }) => ({ ur, till })));
  assert.match(KVITTO.fran, /^[0-9a-f]{7,40}$/);
});

test('figur/ har inga andra filer än de speglade, bordet.ts, index.ts och kvittot', () => {
  const vantade = [...Object.keys(KVITTO.filer).filter((fil) => fil.startsWith('figur/')), 'figur/bordet.ts', 'figur/index.ts', 'figur/kvitto.ts'];
  const finns = readdirSync(join(RIGG, 'figur'), { recursive: true }).map((fil) => `figur/${String(fil).replaceAll('\\', '/')}`);
  assert.deepEqual(finns.toSorted(), vantade.toSorted(), RATT);
});
