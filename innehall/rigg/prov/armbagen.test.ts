// Mätningen av armbågen: sammanräkningen på kända tal, och provdockans tre spår på båda dockorna. Hela mätningen är ett kommando.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dockansTre, GRANSEN, langsCirkeln, matRorelse, nas, neutral, person, rakna, spridning } from './armbagen.ts';

test('median och kvartiler på kända tal, oavsett ordning', () => {
  assert.deepEqual(spridning([5, 1, 3, 2, 4]), { minst: 1, nedre: 2, median: 3, ovre: 4, storst: 5 });
  // Mellan två tal gäller en rak linje.
  assert.deepEqual(spridning([4, 1, 3, 2]), { minst: 1, nedre: 1.75, median: 2.5, ovre: 3.25, storst: 4 });
  assert.throws(() => spridning([]), /inget att räkna på/);
});

test('en lång rörelse väger inte mer, och en utan mätpunkter räknas inte', () => {
  const svar = rakna([[0, 0, 0, 0, 0, 0, 0], [1, 0.5, 0.75], [], [1]]);
  assert.deepEqual(svar, { rorelser: 3, punkter: 11, minst: 0, nedre: 0.375, median: 0.75, ovre: 0.875, storst: 1 });
  assert.deepEqual([GRANSEN, GRANSEN - 0.01].map((median) => nas({ ...svar, median })), [true, false]);
});

test('flytten längs cirkeln är 5 cm åt varje håll och ändrar inte armens längder', () => {
  const arm = { s: [0.1, 0.3, -1.6], e: [0.3, 0.2, -1.5], w: [0.1, 0.05, -1.4] };
  const flyttar = langsCirkeln(arm);
  const avstand = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((x, i) => x - b[i]!));
  const nara = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} mot ${b}`);
  assert.equal(flyttar.length, 2);
  for (const flytt of flyttar) {
    const ny = arm.e.map((x, i) => x + flytt[i]!);
    nara(Math.hypot(...flytt), 0.05);
    nara(avstand(ny, arm.s), avstand(arm.e, arm.s));
    nara(avstand(ny, arm.w), avstand(arm.e, arm.w));
  }
  assert.ok(avstand(flyttar[0]!, flyttar[1]!) > 0.05);
  // Är armen nästan rak ryms inte flytten på cirkeln.
  assert.deepEqual(langsCirkeln({ s: [0, 0, 0], e: [0.27, 0.01, 0], w: [0.53, 0, 0] }), []);
});

test('armbågen följer flytten på den neutrala dockan men inte på en person', async () => {
  const [utan, med] = [await neutral(), await person()];
  for (const rorelse of dockansTre()) {
    const [neutrals, personens] = [utan, med].map((docka) => matRorelse(docka, rorelse, 'cirkeln', 20)) as [number[], number[]];
    // Var tjugonde ruta räcker här och håller provet kort. Samma punkter på båda, så att det bara är dockan som skiljer.
    assert.ok(neutrals.length > 0 && neutrals.length === personens.length, `${rorelse.namn}: ${neutrals.length} och ${personens.length} punkter`);
    const [a, b] = [neutrals, personens].map((andelar) => spridning(andelar).median) as [number, number];
    assert.ok(a > GRANSEN, `${rorelse.namn}, neutral: ${a}`);
    assert.ok(b < GRANSEN, `${rorelse.namn}, person: ${b}`);
  }
});
