// Vad som går att göra med ett spelarkonto, orsaken och händelsernas namn. Spärren prövas mot en databas i bolagsskrivning.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Spelarstatus } from '@scout/grund-planbok/konto';
import { andra } from '../../../../texter/chef/konton.ts';
import { atgarder, lasOrsak } from '../atgarder.ts';
import { handelsenamn, tidpunkt } from '../handelser.ts';

test('ett aktivt konto spärras, ett spärrat öppnas, båda går att stänga och ett stängt har ingen åtgärd', () => {
  const val = (status: Spelarstatus) => atgarder(status).map(({ lage, knapp }) => [lage, knapp]);
  assert.deepEqual(val('active'), [['blocked', 'Spärra'], ['closed', 'Stäng för gott']]);
  assert.deepEqual(val('blocked'), [['active', 'Öppna'], ['closed', 'Stäng för gott']]);
  assert.deepEqual(val('closed'), []);
  // Frågan säger vad som händer med insatsen och saldot, och vad som inte går att ångra.
  assert.deepEqual(atgarder('active')[0]?.foljder, [
    'Spelaren loggas ut direkt.', 'En insats som redan är lagd gäller och handen spelas klart.', 'Saldot ändras inte.',
  ]);
  assert.match(andra.closed.foljder.join(' '), /går inte att ångra.*Saldot och händelserna finns kvar/);
});

test('orsaken är 1 till 500 tecken, utan tecken som databasen nekar', () => {
  assert.equal(lasOrsak('  Spelaren bad om det '), 'Spelaren bad om det');
  assert.equal(lasOrsak('x'), 'x');
  assert.equal(lasOrsak(` ${'x'.repeat(500)} `), 'x'.repeat(500));
  for (const nej of ['', '   ', '\n\t', '\u0000', 'x'.repeat(501)]) assert.equal(lasOrsak(nej), null, JSON.stringify(nej.slice(0, 5)));
  assert.equal(lasOrsak('första\u0000andra\nraden'), 'första andra raden');
});

test('plånbokens sju slag har namn, och ett okänt slag får ett eget ord', () => {
  assert.deepEqual(
    ['start_credit', 'stake', 'insurance', 'double', 'split', 'payout', 'refill'].map(handelsenamn),
    ['Startkredit', 'Insats', 'Försäkring', 'Dubbling', 'Delning', 'Utbetalning', 'Påfyllning'],
  );
  for (const okant of ['', 'bonus', 'toString', '__proto__']) assert.equal(handelsenamn(okant), 'Annan händelse', okant);
  // Svensk tid: sommar och vinter, också när servern går i en annan.
  assert.match(tidpunkt(new Date('2026-07-01T22:30:00Z')), /^2 juli 2026.* 00:30$/);
  assert.match(tidpunkt(new Date('2026-12-31T22:30:00Z')), /^31 dec\. 2026.* 23:30$/);
});
