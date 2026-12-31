// Dörren ./handprov: precis den speglade filens handprov, och spärren som håller den och figurmodellen borta från spelaren.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as dorren from '@scout/innehall-rigg/handprov';
import { HANDLED, handFaults, handledensFel } from '../figur/hand-rule.ts';

test('dörren har precis tre värden, och de är den speglade filens egna', () => {
  assert.deepEqual(Object.keys(dorren).sort(), ['HANDLED', 'handFaults', 'handledensFel']);
  assert.equal(dorren.HANDLED, HANDLED);
  assert.equal(dorren.handFaults, handFaults);
  assert.equal(dorren.handledensFel, handledensFel);
});

test('webben, bordets klient och uppspelaren når aldrig figurmodellen, bakningen eller handprovet', () => {
  const { nar_aldrig: rader } = JSON.parse(readFileSync(new URL('../../../granser.json', import.meta.url), 'utf8')) as { nar_aldrig: Record<string, string[]> };
  for (const vem of ['spel/*/klient', 'ytor/webb', 'visning/scen3d/index.ts']) {
    for (const mal of ['innehall/rigg/figur', 'innehall/rigg/baka.ts', 'innehall/rigg/handprov.ts']) {
      assert.ok(rader[vem]?.includes(mal), `Raden ${vem} under nar_aldrig i granser.json saknar ${mal}.`);
    }
  }
});
