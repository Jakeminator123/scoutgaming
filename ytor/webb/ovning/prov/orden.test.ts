import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FORDEL as BACCARAT } from '@scout/visning-ovningsspel/baccarat';
import { FORDEL as BLACKJACK } from '@scout/visning-ovningsspel/blackjack';
import type { Kort, Korthandelse } from '@scout/visning-ovningsspel/motor';
import { FORDEL as ROULETTE } from '@scout/visning-ovningsspel/roulette';
import { FORDEL as TREKORT } from '@scout/visning-ovningsspel/trekort';
import type { Bordslage } from '../kortbord.ts';
import { handerna, hjulraden, kortraden, pengarna } from '../orden.ts';
import type { Hjullage } from '../roulettebord.ts';
import { ovning } from '../../texter/spelare/ovning.ts';

const LAGE: Bordslage = {
  pase: { marker: 4900, insats: 100 }, pafyllt: false, fas: 'satsa', val: 'insats', visade: [], drag: [], netto: null, utfall: null,
};
const kort = (till: string, nr: number, r: Kort['r'] | null, s: Kort['s'] = '♠'): Korthandelse => ({ slag: 'kort', till, nr, kort: r && { r, s } });
const mellanslag = (text: string): string => text.replace(/\s/g, ' ');

test('en hand säger vad den är värd först när korten syns', () => {
  const blackjack = [kort('spelare', 0, 'A'), kort('dealer', 0, 'K'), kort('spelare', 1, '6'), kort('dealer', 1, null)];
  const [min, dealerns] = handerna('blackjack', blackjack, 'sv');
  assert.deepEqual([min.namn, min.varde, dealerns.namn, dealerns.varde, dealerns.dolda], ['Du', '17', 'Dealern', '10', 1]);
  assert.deepEqual(handerna('baccarat', [kort('spelare', 0, '7'), kort('bank', 0, '9'), kort('spelare', 1, '8')], 'sv').map(({ namn, varde }) => [namn, varde]), [['Spelare', '5'], ['Bank', '9']]);
  const tva = [kort('spelare', 0, 'Q'), kort('spelare', 1, '7', '♥')];
  assert.equal(handerna('trekort', tva, 'sv')[0].varde, null);
  assert.equal(handerna('trekort', [...tva, kort('spelare', 2, '2')], 'sv')[0].varde, 'dam hög');
  assert.equal(handerna('trekort', [...tva, kort('spelare', 2, '7')], 'en')[0].varde, 'a pair');
});

test('raden berättar hur det går vid korten', () => {
  const visade = [kort('spelare', 0, 'A'), kort('dealer', 0, 'K'), kort('spelare', 1, '6'), kort('dealer', 1, null)];
  const hander = handerna('blackjack', visade, 'sv');
  const rad = (nytt: Partial<Bordslage>) => mellanslag(kortraden('blackjack', { ...LAGE, visade, ...nytt }, hander, 'sv'));
  assert.match(rad({}), /^Blackjack betalar 3 till 2\./);
  assert.equal(rad({ pafyllt: true }), 'Markerna var slut, så du har fått nya.');
  assert.equal(rad({ fas: 'delas' }), 'Dealern delar ut.');
  assert.equal(rad({ fas: 'val' }), 'Din tur. Du har 17, och dealern visar 10.');
  assert.equal(rad({ fas: 'slut', utfall: 'vinst', netto: 1500 }), 'Din hand är bäst. Du vinner 1 500.');
  assert.equal(rad({ fas: 'slut', utfall: 'tjock', netto: -100 }), 'Över 21. 100 till huset.');
});

test('raden berättar var kulan landade', () => {
  const lage: Hjullage = { pase: { marker: 5000, insats: 0 }, pafyllt: false, marker: 100, staplar: [], fas: 'slut', netto: null, senaste: [7], snurr: { nummer: 7, farg: 'rod', utbetalt: 0, vinnare: [] } };
  assert.equal(hjulraden({ ...lage, fas: 'snurrar', snurr: null }, 'sv'), 'Kulan rullar.');
  assert.equal(hjulraden(lage, 'sv'), '7, röd.');
  assert.equal(hjulraden({ ...lage, netto: 0 }, 'sv'), '7, röd. Insatsen tillbaka.');
  assert.equal(pengarna(-25, 'en'), '25 to the house');
});

test('texten säger samma fördel för huset som spelen räknar med', () => {
  for (const [sprak, tecken] of [['sv', ','], ['en', '.']] as const) {
    const tal = (spel: 'blackjack' | 'baccarat' | 'trekort' | 'roulette') =>
      [...ovning[sprak][spel].regler.matchAll(/(\d+[.,]\d+)\s*%/g)].map(([, ett]) => ett);
    const skrivet = (fordel: number) => fordel.toFixed(2).replace('.', tecken);
    assert.deepEqual(tal('blackjack'), [skrivet(BLACKJACK)]);
    assert.deepEqual(tal('baccarat'), [BACCARAT.bank, BACCARAT.spelare, BACCARAT.lika].map(skrivet));
    assert.deepEqual(tal('trekort'), [skrivet(TREKORT)]);
    assert.deepEqual(tal('roulette'), [skrivet(ROULETTE)]);
  }
});
