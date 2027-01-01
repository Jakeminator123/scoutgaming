// Den som spelar vid ett platt bord ska aldrig ladda ner 3D-koden, och den som har en scen först när bordet är öppnat.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

test('3D-koden läses bara som typ, och en enda gång med lat import()', () => {
  const mapp = new URL('../', import.meta.url), TRED = '(?:@scout/visning-scen3d|three)(?:/[^\'"]*)?';
  const filer = readdirSync(mapp).filter((fil) => /\.tsx?$/.test(fil));
  assert.ok(filer.length > 25);
  const [fasta, lata]: [string[], string[]] = [[], []];
  for (const fil of filer) {
    const text = readFileSync(new URL(fil, mapp), 'utf8');
    for (const [rad] of text.matchAll(new RegExp(`^(?:import|export)\\b(?! type\\b)[^;]*?['"]${TRED}['"]`, 'gm'))) fasta.push(`${fil}: ${rad}`);
    for (const _ of text.matchAll(new RegExp(`\\b(?:import|require)\\s*\\(\\s*['"]${TRED}['"]`, 'g'))) lata.push(fil);
  }
  assert.deepEqual(fasta, []);
  assert.deepEqual(lata, ['Dealerbild.tsx']);
});
