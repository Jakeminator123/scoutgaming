// De speglade filerna är precis som intaget skrev dem, och ur samma version av games som rörelselistan.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { KVITTO as LISTANS_KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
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

test('riggen och rörelselistan är ur samma version av games: varje speglad fil finns i paketets styrkod', () => {
  // Typen kräver fältet, men kvittot skrivs av ett kommando: ett paket utan sin styrkod ger ett kvitto utan det.
  const styrkod: readonly string[] | undefined = LISTANS_KVITTO.styrkod;
  assert.ok(styrkod?.length, 'Listans kvitto bär ingen styrkod. Ta in ett paket som har mappen styrkod, i samma PR som riggen.');
  const andra = Object.entries(KVITTO.filer).filter(([, { fore }]) => !styrkod.includes(fore));
  assert.deepEqual(andra.map(([fil]) => fil), [], 'Filerna är speglade ur en annan version av games än paketet är gjort med. Ta in riggen och listan ur samma tagg, i samma PR.');
});

test('säger rörelselistans kvitto en commit i games är det riggens', () => {
  // Ett äldre paket säger ingen. Då räcker provet ovan.
  const { gamesCommit } = LISTANS_KVITTO;
  if (gamesCommit !== undefined) assert.equal(gamesCommit, KVITTO.fran, 'Listan är ur en annan commit av games än riggen. Ta in båda ur samma tagg.');
});

test('figur/ har inga andra filer än de speglade, bordet.ts, index.ts och kvittot', () => {
  const vantade = [...Object.keys(KVITTO.filer).filter((fil) => fil.startsWith('figur/')), 'figur/bordet.ts', 'figur/index.ts', 'figur/kvitto.ts'];
  const finns = readdirSync(join(RIGG, 'figur'), { recursive: true }).map((fil) => `figur/${String(fil).replaceAll('\\', '/')}`);
  assert.deepEqual(finns.toSorted(), vantade.toSorted(), RATT);
});
