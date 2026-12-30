import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { avtryck, koplage, type Kopval, type Prisuppgifter } from '../prisrutelage.ts';

const pris: Prisuppgifter = {
  vantat: { namn: 'Väntat pris', cent: 48, liten: 'Omkring 24 krediter' },
  hogst: { namn: 'Högsta pris', cent: 500 },
  kvar: { namn: 'Kvar att köpa för i dag', cent: 1500 },
  rader: [
    { namn: 'Det här skickas', varde: 'Fem bilder' },
    { namn: 'Till', varde: 'Bildtjänsten' },
  ],
  prislista: 'Priser från 1 december 2026',
};
const kop = { plan: 'plan-1', ja: 'Ja, skicka bilderna och betala', knapp: 'Beställ för högst 5 USD', onKop: () => {} };
const ja = avtryck(pris, kop);

const OPPEN = { kryssat: true, kryssLast: false, knappLast: false };
const UTAN_JA = { kryssat: false, kryssLast: false, knappLast: true };

test('knappen är låst utan ja och öppen med ja', () => {
  assert.deepEqual(koplage(pris, kop, null), UTAN_JA);
  assert.deepEqual(koplage(pris, kop, ja), OPPEN);
  // Samma uppgifter i nya objekt, som när sidan ritas om, är samma ja.
  assert.deepEqual(koplage(structuredClone(pris), { ...kop, onKop: () => {} }, ja), OPPEN);
});

test('ett ja faller när planen eller något som visas ändras', () => {
  const [skickas, till] = pris.rader as [Prisuppgifter['rader'][number], Prisuppgifter['rader'][number]];
  const andrat: Record<string, [Prisuppgifter, Kopval]> = {
    'en annan plan med samma ord och pris': [pris, { ...kop, plan: 'plan-2' }],
    'väntat pris': [{ ...pris, vantat: { ...pris.vantat, cent: 49 } }, kop],
    krediterna: [{ ...pris, vantat: { ...pris.vantat, liten: 'Omkring 25 krediter' } }, kop],
    'högsta pris': [{ ...pris, hogst: { ...pris.hogst, cent: 501 } }, kop],
    'ordet för priset': [{ ...pris, hogst: { ...pris.hogst, namn: 'Ungefär' } }, kop],
    'kvar av taket': [{ ...pris, kvar: { ...pris.kvar, cent: 1400 } }, kop],
    'vad som skickas': [{ ...pris, rader: [{ ...skickas, varde: 'Sex bilder' }, till] }, kop],
    mottagaren: [{ ...pris, rader: [skickas, { ...till, varde: 'Filmtjänsten' }] }, kop],
    'radens namn': [{ ...pris, rader: [skickas, { ...till, namn: 'Från' }] }, kop],
    'en ny rad': [{ ...pris, rader: [...pris.rader, { namn: 'Sparas', varde: 'I 30 dagar' }] }, kop],
    prislistan: [{ ...pris, prislista: 'Priser från 2 december 2026' }, kop],
    jatexten: [pris, { ...kop, ja: 'Ja, betala' }],
    knappen: [pris, { ...kop, knapp: 'Beställ' }],
  };
  for (const [namn, [nyttPris, nyttKop]] of Object.entries(andrat)) assert.deepEqual(koplage(nyttPris, nyttKop, ja), UTAN_JA, namn);
});

test('ett skäl, ett avstängt köp och ett oläsbart tal låser trots ja', () => {
  const last = { ...kop, last: 'Det räcker inte till i dag' };
  assert.deepEqual(koplage(pris, last, avtryck(pris, last)), { kryssat: true, kryssLast: true, knappLast: true });
  const av = { avstangt: 'Köp är avstängt' };
  assert.deepEqual(koplage(pris, av, avtryck(pris, av)), { kryssat: false, kryssLast: true, knappLast: true });
  for (const rad of ['vantat', 'hogst', 'kvar'] as const) {
    for (const cent of [Number.NaN, 12.5, undefined as unknown as number]) {
      const trasigt = { ...pris, [rad]: { ...pris[rad], cent } };
      const lage = koplage(trasigt, kop, avtryck(trasigt, kop));
      assert.deepEqual([lage.kryssLast, lage.knappLast], [true, true], `${rad} ${cent}`);
    }
  }
});

test('medan köpet laddar är krysset låst, men knappen inte avstängd, så att den behåller fokus', () => {
  const laddar = { ...kop, laddar: true };
  // Jaet är förbrukat när knappen trycks, så krysset visas för köpet som pågår.
  assert.deepEqual(koplage(pris, laddar, null), { kryssat: true, kryssLast: true, knappLast: false });
  assert.deepEqual(koplage(pris, { ...laddar, laddar: false }, null), UTAN_JA);
});

test('rutan ritar det som räknas ut här, stoppar ett andra köp och förbrukar jaet', () => {
  const kalla = readFileSync(new URL('../prisruta.tsx', import.meta.url), 'utf8');
  assert.match(kalla, /const lage = koplage\(pris, kop, jaFor\);/);
  assert.match(kalla, /<Knapp\b[^>]*\bdisabled=\{lage\.knappLast\}/);
  // Medan köpet laddar är knappen inte avstängd. Då är det bara den här raden som hindrar ett andra köp.
  assert.match(kalla, /<Knapp\b[^>]*\bladdar=\{kop\.laddar\}/);
  // Ett ja som har fallit kommer inte tillbaka.
  assert.match(kalla, /^ {2}if \(jaFor !== null && jaFor !== visas\) godkann\(null\);$/m);
  assert.match(kalla, /type="checkbox"\s+checked=\{lage\.kryssat\}\s+disabled=\{lage\.kryssLast\}/);
  assert.match(kalla, /godkann\(null\);\s+kop\.onKop\(\);/);
});
