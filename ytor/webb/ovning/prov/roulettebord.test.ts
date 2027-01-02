import assert from 'node:assert/strict';
import { test } from 'node:test';
import { START } from '@scout/visning-ovningsspel/motor';
import { ORDNING } from '@scout/visning-ovningsspel/roulette';
import type { Salong } from '@scout/visning-salong';
import { skapaRoulettebord } from '../roulettebord.ts';

/** Slumpen som alltid ger samma nummer. */
const alltid = (nummer: number) => () => (ORDNING.indexOf(nummer) + 0.5) / ORDNING.length;

function lotsashjul() {
  const gjort: string[] = [];
  let slapp: (() => void) | null = null;
  const salong = {
    hjul: {
      falt: () => [3, 0, -1],
      snurra: (nummer: number) => {
        slapp?.();
        gjort.push(`snurra ${nummer}`);
        return new Promise<void>((klar) => (slapp = klar));
      },
      vann: (nummer: number | null) => void gjort.push(`vann ${nummer}`),
      peka: () => {},
    },
    marker: {
      lagg: async (stapel: string, belopp: number) => void gjort.push(`lägg ${stapel} ${belopp}`),
      flytta: async (stapel: string) => void gjort.push(`bort ${stapel}`),
      tom: () => void gjort.push('töm'),
    },
    giv: { hamta: async (staplar: readonly string[]) => void gjort.push(`hämta ${staplar.join(' ')}`) },
  } as unknown as Salong;
  return { salong, gjort, stanna: () => slapp?.() };
}

test('markerna på duken, snurren och utbetalningen', async () => {
  const { salong, gjort, stanna } = lotsashjul();
  const bord = skapaRoulettebord(alltid(7));
  bord.framme(salong);
  bord.satsa({ slag: 'rod' });
  bord.satsa({ slag: 'rod' });
  bord.valj(25);
  bord.satsa({ slag: 'nummer', tal: 7 });
  bord.satsa({ slag: 'jamnt' });
  assert.deepEqual(bord.las().pase, { marker: START - 250, insats: 250 });
  const klart = bord.snurra();
  // Medan kulan rullar går inget att ändra.
  bord.satsa({ slag: 'svart' });
  bord.angra();
  assert.deepEqual([bord.las().fas, bord.las().staplar.length], ['snurrar', 3]);
  stanna();
  await klart;
  // Röd ger 400 och nummer sju 900. Jämnt förlorar.
  const { fas, snurr, netto, pase, senaste } = bord.las();
  assert.deepEqual([fas, snurr?.nummer, netto, pase, senaste], ['slut', 7, 1050, { marker: START + 1050, insats: 0 }, [7]]);
  assert.ok(gjort.includes('vann 7') && gjort.includes('hämta roulette-0-jamnt'), gjort.join('\n'));
});

test('en ny marker efter snurren börjar om med tom duk', async () => {
  const { salong, gjort, stanna } = lotsashjul();
  const bord = skapaRoulettebord(alltid(0));
  bord.framme(salong);
  bord.satsa({ slag: 'svart' });
  const klart = bord.snurra();
  stanna();
  await klart;
  assert.equal(bord.las().netto, -100);
  bord.satsa({ slag: 'udda' });
  assert.deepEqual(bord.las().staplar.map(({ satsning }) => satsning.slag), ['udda']);
  assert.ok(gjort.includes('lägg roulette-1-udda 100'), gjort.join('\n'));
});

test('lämnar besökaren hjulet mitt i snurren blir den klar, och duken är sig lik när hen kommer tillbaka', async () => {
  const forsta = lotsashjul();
  const bord = skapaRoulettebord(alltid(12));
  const lamna = bord.framme(forsta.salong);
  bord.satsa({ slag: 'rod' });
  const klart = bord.snurra();
  lamna();
  await klart;
  assert.deepEqual([bord.las().fas, bord.las().snurr?.nummer, bord.las().netto], ['slut', 12, 100]);
  const andra = lotsashjul();
  bord.framme(andra.salong);
  assert.deepEqual(andra.gjort, ['vann 12']);
});

test('utan rum går det att snurra ändå, också utan marker på duken', async () => {
  const bord = skapaRoulettebord(alltid(0), 1);
  await bord.snurra();
  assert.deepEqual([bord.las().snurr?.nummer, bord.las().netto, bord.las().pase.marker], [0, null, START]);
});
