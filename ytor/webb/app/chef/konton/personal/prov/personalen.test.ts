// Personalens lista och knappar, utan databas. Rutterna prövas mot databasen i prov/klick/startat/sidan/bolagsskrivning.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { personal, personalfel, taBort } from '../../../../../texter/chef/personal.ts';
import { somPersoner } from '../personalen.ts';
import { foljder, kanTasBort, lasSvar, nejet } from '../steg.ts';

type Konto = Parameters<typeof somPersoner>[0][number];
const id = (nr: number): string => `00000000-0000-4000-8000-${String(nr).padStart(12, '0')}`;
const JAG = id(1);
const konto = (nr: number, val: Partial<Konto> = {}): Konto => ({
  id: id(nr), roll: 'admin', status: 'active', visningsnamn: `Person ${nr}`, klart: true, epost: `hemlig${nr}@scout.test`, ...val,
});
/** Det egna kontot, en som väntar, en som loggar in med ett namn, och en utan både namn och adress. */
const KONTON = [
  konto(1), konto(2, { visningsnamn: 'Inbjuden', klart: false }), konto(3, { epost: null }),
  konto(4, { visningsnamn: 'Inbjuden', epost: null }),
];

// admin-ny-sidor rad 104.
test('hela e-postadressen lämnar aldrig servern, och inget annat ur kontot heller', () => {
  const personer = somPersoner(KONTON, JAG);
  assert.deepEqual(personer, [
    { id: id(1), namn: 'Person 1', epost: 'h***@scout.test', vantar: false, du: true },
    // Kontots namn är Inbjuden tills personen kan välja ett eget. Då visas den maskerade adressen.
    { id: id(2), namn: 'h***@scout.test', epost: 'h***@scout.test', vantar: true, du: false },
    { id: id(3), namn: 'Person 3', epost: null, vantar: false, du: false },
    { id: id(4), namn: personal.utanNamn, epost: null, vantar: false, du: false },
  ]);
  assert.doesNotMatch(JSON.stringify(personer), /hemlig/);
});

test('två som heter likadant får aldrig samma adress i listan, och frågan före Ta bort pekar ut en enda', () => {
  const namnen = (...lokala: string[]) =>
    somPersoner(lokala.map((lokal, nr) => konto(nr + 2, { visningsnamn: 'Inbjuden', epost: `${lokal}@scout.test` })), JAG).map(({ namn }) => namn);
  assert.deepEqual(namnen('kassa', 'kontor', 'ledning'), ['ka***@scout.test', 'ko***@scout.test', 'l***@scout.test']);
  // Den ena adressen kan vara början på den andra, och fler än två kan vara lika.
  for (const lokala of [['prov', 'prov2'], ['a', 'ab', 'abc'], ['prov.ett', 'prov.tva', 'prov.tre']]) {
    const fragor = namnen(...lokala).map(taBort.fraga);
    assert.equal(new Set(fragor).size, lokala.length, fragor.join(' '));
    for (const fraga of fragor) assert.match(fraga, /\*\*\*@scout\.test/);
  }
});

test('frågan före Ta bort lovar bara en ny inbjudan när mejlet är påslaget', () => {
  for (const vantar of [false, true]) {
    assert.match(foljder({ vantar }, true).join(' '), /du kan bjuda in personen på nytt/i);
    assert.doesNotMatch(foljder({ vantar }, false).join(' '), /du kan bjuda in/i);
    assert.match(foljder({ vantar }, false).join(' '), /mejlet är påslaget/);
  }
  assert.match(foljder({ vantar: false }, false).join(' '), /loggas ut direkt.*går inte att ångra/);
});

// account-actions rad 122.
test('det egna kontot har ingen Ta bort, och alla andra har den', () => {
  assert.deepEqual(somPersoner(KONTON, JAG).map(kanTasBort), [false, true, true, true]);
  assert.deepEqual(somPersoner(KONTON, id(3)).map(kanTasBort), [true, true, false, true]);
});

// account-actions rad 95.
test('bara ett uttryckligt ja räknas som skickat, och nejen säger vad som hände', () => {
  assert.deepEqual([{ skickat: true }, { skickat: false }, { ok: true }].map(lasSvar), ['skickad', 'sparad', 'borttagen']);
  for (const ra of [null, {}, [], 'ok', { ok: false }, { skickat: 'ja' }, { skickat: true, lank: 'x' }, { ok: true, skickat: true }]) {
    assert.equal(lasSvar(ra), null, JSON.stringify(ra));
  }
  for (const [kod, mening] of Object.entries(personalfel)) assert.equal(nejet({ kod }), mening);
  assert.match(nejet({ kod: 'ej_inloggad' }), /Logga in igen/, 'utan egen mening gäller kontots');
});
