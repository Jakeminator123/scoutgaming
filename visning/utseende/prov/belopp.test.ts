import assert from 'node:assert/strict';
import { test } from 'node:test';
import { antal, belopp, usd } from '../belopp.ts';

// Intl skriver hårda mellanrum och ett eget minustecken. Här jämförs det som syns.
const synligt = (text: string) => text.replaceAll(/[\u00a0\u202f]/g, ' ').replaceAll('\u2212', '-');

test('varje valuta har sitt format, och en okänd skrivs efter talet', () => {
  assert.equal(synligt(belopp(800, 'SEK')), '8,00 kr');
  assert.equal(synligt(belopp(800, 'USD')), '8,00 US$');
  assert.equal(synligt(belopp(2500, 'USDT')), '25,00 USDT');
  assert.equal(synligt(belopp(1200, 'usd')), '12,00 usd');
  // Yen har inga decimaler i Intl. Här räknas alla valutor i hundradelar.
  assert.equal(synligt(belopp(150, 'JPY')), '1,50 JPY');
});

test('ett oläsbart tal eller en valuta som saknas blir ett streck, aldrig 0', () => {
  const trasiga = [undefined, null, '', '800', '4 USD', Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53, 800n, {}, [], true];
  for (const trasigt of trasiga) {
    assert.equal(belopp(trasigt, 'SEK'), '—');
    assert.equal(antal(trasigt), '—');
  }
  for (const valuta of [undefined, null, '', '  ']) assert.equal(belopp(800, valuta), '—');
});

test('beloppet är i ören: två siffror är decimaler, och ett bråktal läses inte', () => {
  assert.equal(synligt(belopp(0, 'SEK')), '0,00 kr');
  assert.equal(synligt(belopp(5, 'SEK')), '0,05 kr');
  assert.equal(synligt(belopp(125_050, 'SEK')), '1 250,50 kr');
  assert.equal(synligt(belopp(Number.MAX_SAFE_INTEGER, 'SEK')), '90 071 992 547 409,91 kr');
  assert.equal(belopp(12.5, 'SEK'), '—');
});

test('minus syns, och noll har aldrig minus', () => {
  assert.equal(synligt(belopp(-5, 'SEK')), '-0,05 kr');
  assert.equal(synligt(belopp(-125_050, 'USDT')), '-1 250,50 USDT');
  assert.equal(synligt(belopp(-0, 'SEK')), '0,00 kr');
  assert.equal(antal(-0), '0');
});

test('engelska har punkt och komma', () => {
  assert.equal(synligt(belopp(125_050, 'SEK', 'en')), 'SEK 1,250.50');
  assert.equal(synligt(belopp(125_050, 'USDT', 'en')), '1,250.50 USDT');
  assert.equal(antal(12_500, 'en'), '12,500');
  assert.equal(synligt(antal(12_500)), '12 500');
});

test('ett pris i studion skrivs med USD efter, och decimaler bara när de behövs', () => {
  assert.equal(synligt(usd(500)), '5 USD');
  assert.equal(synligt(usd(508)), '5,08 USD');
  assert.equal(synligt(usd(550)), '5,50 USD');
  assert.equal(synligt(usd(8)), '0,08 USD');
  assert.equal(synligt(usd(0)), '0 USD');
  assert.equal(synligt(usd(-0)), '0 USD');
  assert.equal(synligt(usd(-150)), '-1,50 USD');
  assert.equal(synligt(usd(125_000)), '1 250 USD');
  assert.equal(synligt(usd(125_050, 'en')), '1,250.50 USD');
  for (const trasigt of [undefined, null, '500', 12.5, Number.NaN]) assert.equal(usd(trasigt), '—');
});
