import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KORTLAGEN, type Kortlage } from '@scout/innehall-personer/format';
import { arUtkast, kortvisning, valbaraPersoner } from '../personlage.ts';

test('varje läge har sitt eget ord, säger vad som gäller, och ett ja till ett utkast sägs rakt ut som inget ja', () => {
  const alla = KORTLAGEN.map((lage) => ({ lage, ...kortvisning(lage) }));
  assert.deepEqual(alla.map(({ ord }) => ord), ['Samtycke saknas', 'Bevis saknas', 'Klar att använda', 'Raderas', 'Raderad']);
  // Skälet till låset eller raden, aldrig ingen.
  for (const { lage, last, rad } of alla) for (const text of new Set([last ?? rad, rad ?? last])) assert.match(text ?? '', /^\p{Lu}.+\.$/u, lage);
  assert.equal(new Set(alla.map(({ last, rad }) => last ?? rad)).size, KORTLAGEN.length);
  assert.equal(kortvisning('samtycke-saknas').rad, arUtkast ? 'Texten är ett utkast, så ett ja räknas inte än.' : null);
});

test('varje knapp finns bara i sitt läge, och den som raderas eller är raderad har inga', () => {
  const med = (har: (visning: ReturnType<typeof kortvisning>) => boolean) => KORTLAGEN.filter((lage) => har(kortvisning(lage)));
  assert.deepEqual(med(({ lasTexten }) => lasTexten), ['samtycke-saknas']);
  assert.deepEqual(med(({ lamnaBevis }) => lamnaBevis), ['bevis-saknas']);
  assert.deepEqual(med(({ knytDealer }) => knytDealer), ['klar']);
  assert.deepEqual(med(({ last }) => last !== null), ['samtycke-saknas', 'bevis-saknas']);
  assert.deepEqual(med(({ ton }) => ton === 'godkant'), ['klar']);
  // Ett ja till ett utkast syns inte i läget. Därför går det att ta tillbaka också när samtycket saknas.
  assert.deepEqual(med(({ taTillbaka }) => taTillbaka), [...(arUtkast ? ['samtycke-saknas'] : []), 'bevis-saknas', 'klar']);
});

test('vet ingen om raderingen började visas personen aldrig som orörd, men servern har sista ordet', () => {
  for (const lage of KORTLAGEN) {
    const okand = kortvisning(lage, true);
    if (lage === 'raderas' || lage === 'raderad') {
      assert.deepEqual(okand, kortvisning(lage));
      continue;
    }
    const { ord, lasTexten, lamnaBevis, knytDealer, last, rad } = okand;
    assert.deepEqual({ ord, lasTexten, lamnaBevis, knytDealer, last }, { ord: 'Oklart', lasTexten: false, lamnaBevis: false, knytDealer: false, last: null }, lage);
    assert.match(rad ?? '', /^Vi vet inte om raderingen började\./);
  }
});

test('i valet står beteckningen efter namnet bara när någon annan i listan heter likadant, också en som inte är klar', () => {
  const person = (slut: string, namn: string | null, lage: Kortlage = 'klar') => ({ id: `00000000-0000-4000-8000-000000${slut}`, namn, lage, leverantor: 'inte-lamnat' as const });
  const personer = [
    person('1a2b3c', 'Provperson A'), person('4d5e6f', 'Provperson A'), person('777777', 'Provperson B'),
    person('888888', 'Provperson C'), person('999999', 'Provperson C', 'bevis-saknas'), person('aaaaaa', null, 'raderad'),
  ];
  assert.deepEqual(valbaraPersoner(personer).map(({ id, namn }) => [id.slice(-6), namn]), [
    ['1a2b3c', 'Provperson A (1A2B3C)'], ['4d5e6f', 'Provperson A (4D5E6F)'], ['777777', 'Provperson B'], ['888888', 'Provperson C (888888)'],
  ]);
});
