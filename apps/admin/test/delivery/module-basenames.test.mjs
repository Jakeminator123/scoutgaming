import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// Två moduler med samma basnamn i samma mapp: en import utan ändelse går till den webpack råkar välja.
// table-publish.mjs och .tsx gav en odefinierad komponent på bolagets sida utan att något prov föll.
const studio = fileURLToPath(new URL('../..', import.meta.url));
const MODULE = /\.(?:mjs|cjs|js|jsx|ts|tsx|mts)$/;
const TYPES = /\.d\.m?ts$/;

export function moduleCollisions(files) {
  const groups = new Map();
  for (const file of files) {
    if (!MODULE.test(file) || TYPES.test(file)) continue;
    const base = file.replace(MODULE, '');
    groups.set(base, [...(groups.get(base) ?? []), file]);
  }
  return [...groups.values()].filter(group => group.length > 1);
}

const filesUnder = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
  if (entry.name === 'node_modules') return [];
  const path = join(dir, entry.name);
  return entry.isDirectory() ? filesUnder(path) : [path];
});

test('a module and its type file are fine, two modules with one name are not', () => {
  assert.deepEqual(moduleCollisions(['a/b.mjs', 'a/b.d.mts', 'a/c.tsx', 'a/c.module.css', 'd/b.tsx']), []);
  assert.deepEqual(moduleCollisions(['a/b.mjs', 'a/b.tsx']), [['a/b.mjs', 'a/b.tsx']]);
});

test('no folder in the Studio app has two modules with the same name', () => {
  const files = ['components', 'lib', 'client'].flatMap(dir => filesUnder(join(studio, dir))).map(file => relative(studio, file));
  assert.deepEqual(moduleCollisions(files), []);
});
