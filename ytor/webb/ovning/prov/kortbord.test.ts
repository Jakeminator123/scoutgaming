import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Kort, type Korthandelse, START } from '@scout/visning-ovningsspel/motor';
import { skapaKortbord, type Spelet } from '../kortbord.ts';
import type { Regi } from '../regi.ts';
import { nyttKortbord } from '../spelen.ts';

/** En regi utan rum och utan väntan. Den skriver upp markerna som ligger på bordet. */
function snabbRegi() {
  const hogar: string[] = [];
  const gjort: string[] = [];
  const regi: Regi = {
    rummet: () => {},
    lamna: () => {},
    satsa: (nya) => void hogar.push(nya.map(({ plats, belopp }) => `${plats} ${belopp}`).join(', ')),
    async spela(handelser, visa, nya) {
      for (const handelse of handelser) {
        visa(handelse);
        if (handelse.slag === 'hojning') this.satsa(nya());
      }
    },
    gorUpp: async (insats, utbetalt) => void gjort.push(`${insats} ger ${utbetalt}`),
    stada: async () => void gjort.push('städa'),
    bjudIn: () => void gjort.push('bjud in'),
  };
  return { regi, hogar, gjort };
}

const ESS: Kort = { r: 'A', s: '♠' };
/** Ett spel som alltid slutar likadant: ett kort, ett drag, och sedan det som betalas ut. */
const spelet = (utbetalt: (insats: number) => number): Spelet<{ fas: 'spelare' | 'slut' }, 'vidare' | 'hoj', 'insats'> => ({
  id: 'blackjack',
  val: 'insats',
  starta: () => ({ lage: { fas: 'spelare' }, handelser: [{ slag: 'kort', till: 'spelare', nr: 0, kort: ESS }] }),
  dra: (_lage, drag) => {
    const insats = drag === 'hoj' ? 200 : 100;
    const slutet: Korthandelse = { slag: 'utfall', utfall: 'vinst', utbetalt: utbetalt(insats) };
    return { lage: { fas: 'slut' }, handelser: drag === 'hoj' ? [{ slag: 'hojning', insats }, slutet] : [slutet] };
  },
  mojliga: (_lage, marker) => (marker >= 100 ? ['vidare', 'hoj'] : ['vidare']),
  hogar: (insats, forsta) => [{ plats: 'insats', belopp: forsta }, ...(insats > forsta ? [{ plats: 'dubbelt', belopp: insats - forsta }] : [])],
});

test('en runda från insats till utbetalning, och nästa hand börjar med lika mycket', async () => {
  const { regi, hogar, gjort } = snabbRegi();
  const bord = skapaKortbord(spelet((insats) => insats * 2), { regi });
  assert.deepEqual([bord.las().fas, bord.las().pase], ['satsa', { marker: START - 100, insats: 100 }]);
  await bord.dela();
  assert.deepEqual([bord.las().fas, bord.las().drag, bord.las().visade.length], ['val', ['vidare', 'hoj'], 1]);
  await bord.dra('hoj');
  const slut = bord.las();
  assert.deepEqual([slut.fas, slut.netto, slut.utfall, slut.pase], ['slut', 200, 'vinst', { marker: START + 200, insats: 0 }]);
  await bord.dela();
  assert.deepEqual([bord.las().fas, bord.las().pase, bord.las().visade.length], ['val', { marker: START + 100, insats: 100 }, 1]);
  assert.deepEqual(hogar, ['insats 100, dubbelt 100', 'insats 100']);
  assert.deepEqual(gjort, ['bjud in', '200 ger 400', 'städa', 'bjud in']);
});

test('bara det som går just nu händer', async () => {
  const { regi } = snabbRegi();
  const bord = skapaKortbord(spelet(() => 0), { regi });
  await bord.dra('vidare');
  assert.equal(bord.las().fas, 'satsa');
  bord.angra();
  assert.deepEqual(bord.las().pase, { marker: START, insats: 0 });
  // Utan insats blir det ingen giv.
  await bord.dela();
  assert.equal(bord.las().fas, 'satsa');
  bord.lagg(25);
  await bord.dela();
  // Mitt i rundan går det varken att lägga, ta tillbaka eller dela igen.
  const fore = bord.las();
  bord.lagg(25);
  bord.angra();
  await bord.dela();
  assert.equal(bord.las(), fore);
  await bord.dra('vidare');
  assert.deepEqual([bord.las().netto, bord.las().pase], [-25, { marker: START - 25, insats: 0 }]);
  // En marker efteråt läggs ovanpå samma insats som sist.
  bord.lagg(100);
  assert.deepEqual([bord.las().fas, bord.las().pase.insats, bord.las().visade, bord.las().netto], ['satsa', 125, [], null]);
});

test('den som har spelat bort allt får nya marker', async () => {
  const { regi } = snabbRegi();
  const bord = skapaKortbord(spelet(() => 0), { regi });
  for (let nr = 0; nr < 9; nr++) bord.lagg(500);
  for (let nr = 0; nr < 4; nr++) bord.lagg(100);
  assert.deepEqual(bord.las().pase, { marker: 0, insats: START });
  await bord.dela();
  assert.deepEqual(bord.las().drag, ['vidare']);
  await bord.dra('vidare');
  assert.deepEqual(bord.las().pase, { marker: 0, insats: 0 });
  await bord.dela();
  assert.deepEqual([bord.las().fas, bord.las().pase.marker + bord.las().pase.insats], ['val', START]);
});

test('i trekort går det inte att satsa så mycket att man måste lägga sig', async () => {
  const { regi } = snabbRegi();
  const bord = nyttKortbord('trekort', { regi });
  for (let nr = 0; nr < 12; nr++) bord.lagg(500);
  for (let nr = 0; nr < 12; nr++) bord.lagg(100);
  assert.deepEqual([bord.las().pase, bord.kvar()], [{ marker: START / 2, insats: START / 2 }, 0]);
  await bord.dela();
  assert.ok(bord.las().drag.includes('spela'));
  await bord.dra('lagg');
  assert.deepEqual(bord.las().pase, { marker: START / 2, insats: 0 });
  // Den största insatsen ryms inte längre, så nästa hand börjar med den minsta markern.
  await bord.dela();
  assert.deepEqual(bord.las().visade.length ? bord.las().pase : null, { marker: START / 2 - 25, insats: 25 });
});

test('de tre riktiga övningsspelen går att spela till slut, och markerna stämmer efter varje hand', async () => {
  for (const spel of ['blackjack', 'baccarat', 'trekort'] as const) {
    const { regi } = snabbRegi();
    const bord = nyttKortbord(spel, { regi });
    for (let hand = 0; hand < 40; hand++) {
      const fore = bord.las().fas === 'slut' ? bord.las().pase.marker : bord.las().pase.marker + bord.las().pase.insats;
      const med = fore < 25 ? START : fore;
      await bord.dela();
      for (let drag = 0; bord.las().fas === 'val'; drag++) {
        assert.ok(drag < 12, `${spel} tar aldrig slut`);
        await bord.dra(bord.las().drag[hand % bord.las().drag.length]!);
      }
      const { fas, pase, netto } = bord.las();
      assert.equal(fas, 'slut');
      assert.equal(pase.insats, 0);
      assert.equal(pase.marker, med + netto!, `${spel}, hand ${hand}`);
    }
  }
});
