import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Korthandelse } from '@scout/visning-ovningsspel/motor';
import { skapaRegi } from '../regi.ts';
import { lotsasrum } from './lotsasrum.ts';

const SNABBT = { kort: 1, vand: 1 };
const HANDEN: readonly Korthandelse[] = [
  { slag: 'kort', till: 'spelare', nr: 0, kort: { r: 'A', s: '♠' } },
  { slag: 'kort', till: 'dealer', nr: 0, kort: { r: '9', s: '♦' } },
  { slag: 'kort', till: 'spelare', nr: 1, kort: { r: '5', s: '♣' } },
  { slag: 'kort', till: 'dealer', nr: 1, kort: null },
];
const SLUTET: readonly Korthandelse[] = [
  { slag: 'hojning', insats: 200 },
  { slag: 'kort', till: 'spelare', nr: 2, kort: { r: '4', s: '♥' } },
  { slag: 'vand', till: 'dealer', nr: 1, kort: { r: 'K', s: '♠' } },
  { slag: 'utfall', utfall: 'vinst', utbetalt: 400 },
];
const slagen = (handelser: readonly Korthandelse[]) => handelser.map(({ slag }) => slag);

test('dealern gör allt i ordning, och varje händelse visas när den syns på bordet', async () => {
  const { salong, gjort } = lotsasrum();
  const regi = skapaRegi('blackjack', SNABBT);
  const visade: Korthandelse[] = [];
  regi.rummet(salong, [], [{ plats: 'insats', belopp: 100 }]);
  await regi.spela(HANDEN, (en) => visade.push(en), () => []);
  await regi.spela(SLUTET, (en) => visade.push(en), () => [{ plats: 'insats', belopp: 100 }, { plats: 'dubbelt', belopp: 100 }]);
  await regi.gorUpp(200, 400);
  assert.deepEqual(visade, [...HANDEN, ...SLUTET]);
  assert.deepEqual(gjort, [
    'lägg blackjack-0-insats 100',
    'dela A♠', 'dela 9♦', 'dela 5♣', 'dela dolt',
    'lägg blackjack-0-dubbelt 100', 'dela 4♥', 'vänd K♠',
    'betala blackjack-0-vinsten 200', 'vila', 'vänta',
    'tillbaka blackjack-0-insats', 'tillbaka blackjack-0-dubbelt', 'tillbaka blackjack-0-vinsten',
  ]);
});

test('en förlorad insats går till dealern, och bonusen till spelaren betalas ändå', async () => {
  const { salong, gjort } = lotsasrum();
  const regi = skapaRegi('trekort', SNABBT);
  regi.rummet(salong, [], [{ plats: 'ante', belopp: 100 }, { plats: 'spela', belopp: 100 }]);
  gjort.length = 0;
  await regi.gorUpp(200, 100);
  assert.deepEqual(gjort, [
    'hämta trekort-0-ante trekort-0-spela till dealern', 'betala trekort-0-vinsten 100', 'vila', 'vänta', 'tillbaka trekort-0-vinsten',
  ]);
});

test('utan rum går händelserna i samma ordning', async () => {
  const visade: Korthandelse[] = [];
  const regi = skapaRegi('blackjack', SNABBT);
  await regi.spela([...HANDEN, ...SLUTET], (en) => visade.push(en), () => []);
  await regi.gorUpp(200, 400);
  await regi.stada();
  assert.deepEqual(visade, [...HANDEN, ...SLUTET]);
});

test('lämnar spelaren bordet mitt i given blir rundan klar ändå, och korten ligger där när hon kommer tillbaka', async () => {
  const forsta = lotsasrum({ hall: true });
  const regi = skapaRegi('blackjack', SNABBT);
  const visade: Korthandelse[] = [];
  regi.rummet(forsta.salong, [], []);
  const klart = regi.spela([...HANDEN, ...SLUTET], (en) => visade.push(en), () => []);
  assert.deepEqual(visade, []);
  regi.lamna();
  await klart;
  assert.deepEqual(slagen(visade), slagen([...HANDEN, ...SLUTET]));
  assert.equal(forsta.gjort.at(-1), 'avbryt och töm');

  const andra = lotsasrum();
  regi.rummet(andra.salong, visade, []);
  assert.deepEqual(andra.gjort, ['ligger A♠', 'ligger 9♦', 'ligger 5♣', 'ligger dolt', 'ligger 4♥', 'bort dolt', 'ligger K♠']);
});

test('en ny hand väntar inte på utbetalningen från den förra', async () => {
  const { salong, gjort } = lotsasrum({ hall: true });
  const regi = skapaRegi('blackjack', SNABBT);
  regi.rummet(salong, HANDEN, [{ plats: 'insats', belopp: 100 }]);
  gjort.length = 0;
  const betalt = regi.gorUpp(100, 200);
  const stadat = regi.stada();
  regi.satsa([{ plats: 'insats', belopp: 100 }]);
  await betalt;
  assert.deepEqual(gjort, [
    'betala blackjack-0-vinsten 100', 'avbryt', 'tillbaka blackjack-0-insats', 'tillbaka blackjack-0-vinsten', 'samla', 'lägg blackjack-1-insats 100',
  ]);
  regi.lamna();
  await stadat;
});
