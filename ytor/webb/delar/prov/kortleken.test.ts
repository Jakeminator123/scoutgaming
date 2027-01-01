// Valet i adressen, raderna i listan och orden för de fyra svaren. Läsningen ur databasen prövas i prov/klick/startat/sidan.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { signeradVag } from '@scout/grund-ingress';
import { tolkaSkobevissvar } from '@scout/spel-blackjack/kontrakt/skoredovisning';
import { kortleken } from '../../texter/kortleken.ts';
import { kortleksrader, svarsord, underlagsvag, valdSko } from '../kortleken.ts';

const BORD = '0b7f3c1e-5d2a-4f6b-8c9d-1e2f3a4b5c6d';
const OPPEN = '9a0e7c14-2b3d-4e5f-8a6b-7c8d9e0f1a2b';
const STANGD = '9a0e7c14-2b3d-4e5f-8a6b-7c8d9e0f1a2c';

test('en kortlek som används har ingen sluttid och går inte att kontrollera, och tiderna är svenska', () => {
  const svar = tolkaSkobevissvar({
    skor: [
      { skoId: OPPEN, commitment: 'a'.repeat(64), oppnad: Date.parse('2030-07-01T22:30:00Z'), stangd: null },
      { skoId: STANGD, commitment: 'b'.repeat(64), oppnad: Date.parse('2030-01-01T12:00:00Z'), stangd: Date.parse('2030-01-01T23:05:00Z') },
    ],
    vald: null,
  });
  const [oppen, stangd, ...resten] = kortleksrader(svar);
  assert.deepEqual(resten, []);
  assert.deepEqual({ ...oppen, oppnad: '' }, { id: OPPEN, oppnad: '', stangd: null, kod: 'a'.repeat(64), kontrollera: false });
  // Sommartid är två timmar före, vintertid en. Båda går över midnatt.
  assert.match(oppen!.oppnad, /^2 juli 2030.* 00:30$/);
  assert.deepEqual([stangd!.id, stangd!.kod, stangd!.kontrollera], [STANGD, 'b'.repeat(64), true]);
  assert.match(stangd!.oppnad, /^1 jan\. 2030.* 13:00$/);
  assert.match(stangd!.stangd!, /^2 jan\. 2030.* 00:05$/);
});

test('ett trasigt val i adressen är ingen vald kortlek', () => {
  assert.equal(valdSko(new URLSearchParams({ sko: STANGD })), STANGD);
  for (const sok of ['', 'sko=', 'sko=1', `sko=${STANGD.toUpperCase()}`, `sko=${STANGD}%0A`, `sko=${STANGD}/..`, `annat=${STANGD}`]) {
    assert.equal(valdSko(new URLSearchParams(sok)), null, sok);
  }
});

test('underlaget hämtas på ytans egen väg, som proxyn känner igen', () => {
  assert.equal(signeradVag('GET', underlagsvag('scout', BORD, STANGD)), 'skobevis');
  assert.equal(signeradVag('GET', underlagsvag('operator', BORD, STANGD)), 'bolagsbevis');
});

test('bara svaret som höll säger att kortleken stämmer', () => {
  for (const yta of ['scout', 'operator'] as const) {
    assert.match(svarsord(yta, 'verified'), /^Kortleken stämmer\. /);
    const andra = (['open', 'incomplete', 'failed'] as const).map((status) => svarsord(yta, status));
    for (const text of andra) assert.doesNotMatch(text, /Kortleken stämmer\./);
    assert.equal(new Set(andra).size, 3);
  }
});

test('när kortleken inte stämmer hör bolaget av sig till Scout, aldrig till en utvecklare som det inte har', () => {
  assert.equal(svarsord('operator', 'failed'), 'Kortleken stämmer inte. Hör av dig till Scout.');
  assert.equal(svarsord('scout', 'failed'), 'Kortleken stämmer inte. Hör av dig till utvecklaren.');
});

test('när kortlekarna inte går att läsa lovar sidan inget om spelet, som kan vara nere', () => {
  assert.match(kortleken.olast, /går inte att läsa just nu/);
  assert.doesNotMatch(kortleken.olast, /spelet/i);
});
