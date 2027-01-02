// Exemplet i LAS-MIG.md körs som det står, så att den som kopierar det får se hela rundan och har rätt påse efteråt.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import * as blackjack from '../blackjack/index.ts';
import * as motor from '../motor/index.ts';

const lasmig = readFileSync(new URL('../LAS-MIG.md', import.meta.url), 'utf8');
/** En funktion som får vänta, skapad av sin text. */
const Funktion = (async () => {}).constructor as new (...text: readonly string[]) => (...varden: readonly unknown[]) => Promise<{
  readonly pase: motor.Pase;
  readonly lage: blackjack.Lage;
}>;

test('exemplet i LAS-MIG.md visar varje händelse till och med utfallet, och påsen stämmer efteråt', async () => {
  const exemplet = stripTypeScriptTypes(/```ts\n(.*?)```/s.exec(lasmig)![1]!).replace(/^import .*$/gm, '');
  const slut = new Set<string>();
  for (let fro = 0; fro < 200; fro++) {
    const visade: motor.Korthandelse[] = [];
    const val = motor.froslump(fro + 1000);
    // Det som exemplet importerar, och sidans två egna funktioner.
    const namnen = {
      ...motor,
      ...blackjack,
      webbslump: () => motor.froslump(fro),
      visa: async (handelse: motor.Korthandelse) => void visade.push(handelse),
      valj: async (dragen: readonly blackjack.Drag[]) => dragen[motor.heltal(val, dragen.length)]!,
    };
    const { pase, lage } = await new Funktion(...Object.keys(namnen), `${exemplet}\nreturn { pase, lage: svar.lage };`)(...Object.values(namnen));
    assert.deepEqual(visade.at(-1), { slag: 'utfall', utfall: lage.utfall, utbetalt: lage.utbetalt });
    assert.deepEqual(motor.oppnaKort(visade, 'spelare'), lage.kort.spelare);
    assert.deepEqual(motor.oppnaKort(visade, 'dealer'), lage.kort.dealer);
    assert.deepEqual(pase, { marker: motor.START - lage.insats + lage.utbetalt, insats: 0 });
    slut.add(lage.utfall!);
  }
  assert.equal(slut.size, 5, 'alla sätt som en runda kan sluta på ska ha prövats');
});
