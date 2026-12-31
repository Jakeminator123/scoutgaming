import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KORTLAGEN } from '@scout/innehall-personer/format';
import { arUtkast, kortvisning } from '../personlage.ts';

test('varje läge har sitt eget ord, och ett låst Ta emot säger alltid varför', () => {
  const alla = KORTLAGEN.map((lage) => ({ lage, ...kortvisning(lage) }));
  assert.deepEqual(alla.map(({ ord }) => ord), ['Samtycke saknas', 'Bevis saknas', 'Klar att använda', 'Raderas', 'Raderad']);
  // Skälet eller raden i stället för knapparna, aldrig båda och aldrig ingen.
  for (const { lage, last, rad } of alla) assert.match([last, rad].filter((text) => text !== null).join('|'), /^\p{Lu}[^|]+\.$/u, lage);
  assert.equal(new Set(alla.map(({ last, rad }) => last ?? rad)).size, KORTLAGEN.length);
});

test('texten går bara att säga ja till medan samtycket saknas, och den som raderas eller är raderad har inga knappar', () => {
  const med = (har: (visning: ReturnType<typeof kortvisning>) => boolean) => KORTLAGEN.filter((lage) => har(kortvisning(lage)));
  assert.deepEqual(med(({ lasTexten }) => lasTexten), ['samtycke-saknas']);
  assert.deepEqual(med(({ last }) => last === null), ['raderas', 'raderad']);
  assert.deepEqual(med(({ ton }) => ton === 'godkant'), ['klar']);
  // Ett ja till ett utkast syns inte i läget. Därför går det att ta tillbaka också när samtycket saknas.
  assert.deepEqual(med(({ taTillbaka }) => taTillbaka), [...(arUtkast ? ['samtycke-saknas'] : []), 'bevis-saknas', 'klar']);
});
