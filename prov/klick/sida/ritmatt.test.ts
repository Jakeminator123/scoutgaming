import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mattvakt, type Ritmatt } from './ritmatt.ts';

test('ritytan ställs om i första rutan och när bredd, höjd eller pixeltäthet har ändrats, annars inte', () => {
  const andrade = mattvakt();
  const forsta: Ritmatt = { bredd: 390, hojd: 429, tathet: 2 };
  assert.equal(andrade(forsta), true);
  assert.equal(andrade({ ...forsta }), false);

  let nu = forsta;
  for (const nytt of [{ bredd: 1280 }, { hojd: 800 }, { tathet: 1.25 }]) {
    nu = { ...nu, ...nytt };
    assert.equal(andrade(nu), true, JSON.stringify(nytt));
    // Ändringen gäller en ruta. Nästa ruta med samma mått rör inte ritytan.
    assert.equal(andrade({ ...nu }), false, JSON.stringify(nytt));
  }
  // En scen som startas om har en ny ritare, och den ska få sina mått i första rutan.
  assert.equal(mattvakt()(nu), true);
});
