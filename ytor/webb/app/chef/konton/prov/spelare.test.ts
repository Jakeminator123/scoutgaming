// Sökordet ur adressen, och träffarnas ordning. Vem som ser vilka spelare prövas mot en databas i bolagsgrans.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FLEST_TRAFFAR, inloggningsrad, lasSokord, traffarna } from '../spelare.ts';

test('sökordet kapas till 80 tecken, och ett styrtecken eller en tom ruta fäller aldrig sidan', () => {
  const ord = (varde: string) => lasSokord(new URLSearchParams({ sok: varde }));
  assert.equal(lasSokord(new URLSearchParams()), '');
  assert.equal(ord('   '), '');
  assert.equal(ord('  Prov  spelaren '), 'Prov  spelaren');
  assert.equal(ord('x'.repeat(200)), 'x'.repeat(80));
  // Kapas mellan tecken, aldrig mitt i ett. Det som blir kvar slutar inte på ett blanksteg.
  assert.equal(ord('🂡'.repeat(81)), '🂡'.repeat(80));
  assert.equal(ord(`${'x'.repeat(79)} y`), 'x'.repeat(79));
  assert.equal(ord('\u0000prov\u0007spelaren\u009f'), 'prov spelaren');
  // Så här ser namnet ut i databasen, också när det skrivs med lösa accenter.
  assert.equal(ord('A\u030asa'), '\u00c5sa');
  assert.equal(ord('%_\\'), '%_\\');
});

test('ett visningsnamn som inte är användarnamnet får en egen rad, också för den som loggar in med e-post', () => {
  assert.equal(inloggningsrad({ namn: 'Kvällsspelaren', inloggning: 'prov.kund' }), 'Användarnamn prov.kund');
  // En annan har tagit användarnamnet som visningsnamn.
  assert.equal(inloggningsrad({ namn: 'prov.kund', inloggning: 'annan' }), 'Användarnamn annan');
  assert.equal(inloggningsrad({ namn: 'prov.kund', inloggning: null }), 'Loggar in med e-post');
  assert.equal(inloggningsrad({ namn: 'Prov.Kund', inloggning: 'prov.kund' }), null);
  assert.equal(inloggningsrad({ namn: null, inloggning: null }), null, 'ett oläst konto');
});

test('träffarna står i sökningens ordning, och en full lista säger att den är kapad', () => {
  const rader = [{ id: 'c' }, { id: 'a' }, { id: 'b' }];
  assert.deepEqual(traffarna(['a', 'b', 'okand', 'c'], rader), { rader: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], fler: false });
  assert.deepEqual(traffarna([], rader), { rader: [], fler: false });
  const ids = Array.from({ length: FLEST_TRAFFAR }, (_, nr) => `id-${nr}`);
  const alla = ids.map((id) => ({ id }));
  assert.deepEqual(traffarna(ids, alla.toReversed()), { rader: alla, fler: true });
  assert.equal(traffarna(ids.slice(1), alla).fler, false);
});
