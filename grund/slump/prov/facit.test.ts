// Självtestets 20 frön ur den gamla koden. facit.json är raderna ur facitkörningen, ordagrant.
// Avtrycket är sha256 över hela utskriften, så ett enda ändrat ord ur generatorn fäller provet.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createRng } from '../generator.ts';
import { runSelfTest, selfTestHeader, selfTestReport } from '../stickprov.ts';

type Facitrad = { prov: string; fro: string; utfall: { gront: boolean; resultat: string; spar: string } };
const facit = JSON.parse(readFileSync(new URL('./facit.json', import.meta.url), 'utf8')) as Facitrad[];

// Rad 4 drogs förr med ett snurr på 37 fickor. Orden och talen är desamma, bara namnet skiljer.
const NY = /int\(0, 37\) chi-square \((\d+) draws, 36 df;/;
const GAMMAL = 'rouletteSpin(37 pockets) chi-square ($1 spins, 36 df;';

test('facit har de 20 fröna facit-1 till facit-20, alla gröna', () => {
  assert.deepEqual(facit.map((rad) => rad.fro), Array.from({ length: 20 }, (_, i) => `facit-${i + 1}`));
  assert.ok(facit.every((rad) => rad.utfall.gront));
  assert.equal(new Set(facit.map((rad) => rad.utfall.spar)).size, 20);
});

for (const { fro, utfall } of facit) {
  test(`självtestet med fröet ${fro} ger samma utskrift som den gamla koden`, () => {
    const resultat = runSelfTest(createRng({ mode: 'seeded', seed: fro, allowDeterministic: true }), { scale: 0.25 });
    const rader = [selfTestHeader(true), ...selfTestReport(resultat)];
    assert.match(rader[4]!, NY);
    rader[4] = rader[4]!.replace(NY, GAMMAL);
    assert.equal(rader.at(-1), utfall.resultat);
    assert.equal(createHash('sha256').update(rader.map((rad) => rad.trim()).join('\n')).digest('hex'), utfall.spar, rader.join('\n'));
  });
}
