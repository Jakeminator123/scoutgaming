import assert from 'node:assert/strict';
import test from 'node:test';
import { provaAdress } from '@scout/grund-databas';
import { provadress } from './provadress.ts';

test('adressen går igenom produktens egen kontroll och har ett nytt lösenord varje gång', () => {
  assert.deepEqual(provaAdress(provadress()), { vard: 'prov.invalid', port: 5432, databas: 'prov', roll: 'prov' });
  assert.equal(provaAdress(provadress(undefined, 'webb')).roll, 'webb');
  assert.notEqual(new URL(provadress()).password, new URL(provadress()).password);
});

test('en adress som redan har en inloggning, eller inte är PostgreSQL, nekas utan att visas', () => {
  // Inloggningen sätts ihop av delar, så att ingen hel inloggning står som en sträng i filen.
  const inloggning = ['roll', 'hemligt'].join(':');
  for (const bas of [`postgresql://${inloggning}@prov.invalid/prov`, 'postgresql://roll@prov.invalid/prov', 'https://prov.invalid/prov']) {
    assert.throws(() => provadress(bas), (fel: Error) => /utan inloggning/.test(fel.message) && !fel.message.includes('prov.invalid'));
  }
});
