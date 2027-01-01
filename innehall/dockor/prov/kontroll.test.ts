import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Dealer } from '../format.ts';
import { provaDealer } from '../kontroll.ts';

const DEALER: Dealer = { namn: 'Provdealern', slag: 'docka', person: null, agare: 'scout' };
/** Det som kommer utifrån kan vara vad som helst. */
const med = (andrat: Record<string, unknown>): Dealer => ({ ...DEALER, ...andrat }) as Dealer;

test('en docka och en film utan person godkänns, med ett namn på 1 till 120 tecken', () => {
  for (const andrat of [{}, { slag: 'film' }, { namn: 'D' }, { namn: 'å'.repeat(120) }]) {
    assert.deepEqual(provaDealer(med(andrat)), [], JSON.stringify(andrat));
  }
});

test('varje fält prövas, och varje brist är en mening', () => {
  const fall: [Record<string, unknown>, string][] = [
    [{ namn: '  ' }, 'Dealern: namnet saknas.'],
    [{ namn: 7 }, 'Dealern: namnet ska vara text.'],
    [{ namn: 'å'.repeat(121) }, 'Dealern: namnet får ha högst 120 tecken.'],
    [{ slag: 'bild' }, 'Dealern: slaget ska vara docka eller film.'],
    [{ slag: undefined }, 'Dealern: slaget ska vara docka eller film.'],
    [{ person: '00000000-0000-4000-8000-000000000001' }, 'Dealern: personen går inte att välja än.'],
    [{ person: undefined }, 'Dealern: personen går inte att välja än.'],
    [{ agare: 'bolag' }, 'Dealern: ägaren ska vara Scout.'],
    [{ agare: undefined }, 'Dealern: ägaren ska vara Scout.'],
    [{ status: 'ready' }, 'Dealern: "status" får inte finnas här.'],
  ];
  for (const [andrat, brist] of fall) assert.deepEqual(provaDealer(med(andrat)), [brist], brist);
  assert.equal(provaDealer(med({ namn: '', slag: '', person: '', agare: '' })).length, 4, 'alla brister på en gång');
  assert.deepEqual(provaDealer(null as unknown as Dealer), ['Dealern saknas eller har fel form.']);
});

test('en ny dealer får inte heta som en raderad', () => {
  for (const namn of ['Raderad dealer', ' raderad   DEALER ', 'Raderad\tdealer']) {
    assert.deepEqual(provaDealer(med({ namn })), ['Dealern: namnet är det som en raderad dealer får.'], namn);
  }
  for (const namn of ['Raderad dealer 2', 'Raderaddealer']) assert.deepEqual(provaDealer(med({ namn })), [], namn);
});
