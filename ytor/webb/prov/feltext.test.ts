import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { KontoFelKod } from '@scout/grund-konton';
import { feltext, inloggningsfel, kontofel } from '../texter/fel/konto.ts';
import type { Sprak } from '../texter/sprak.ts';

/** Koderna skrivna en gång till. Typen fäller en kod som saknas här, och provet en som saknas bland texterna. */
const KODER = Object.keys({
  felformad: 0, ej_inloggad: 0, nekad: 0, saknas: 0, fel_metod: 0, inaktuell: 0, upptaget: 0, sista_admin: 0,
  stangt: 0, for_stor: 0, fel_typ: 0, ogiltigt: 0, for_manga: 0, lagring: 0, okant: 0,
} satisfies Record<KontoFelKod | 'okant', 0>);
const SPRAK: readonly Sprak[] = ['sv', 'en'];

test('varje kod har en egen mening på båda språken', () => {
  for (const sprak of SPRAK) {
    const texter = KODER.map((kod) => feltext({ kod }, sprak));
    assert.deepEqual(Object.keys(kontofel[sprak]).sort(), [...KODER].sort());
    for (const text of texter) assert.match(text, /^\p{Lu}.{10,}\.$/u);
    assert.equal(new Set(texter).size, KODER.length, `två koder har samma text på ${sprak}`);
  }
  for (const kod of KODER) assert.notEqual(feltext({ kod }, 'sv'), feltext({ kod }, 'en'), kod);
});

test('en okänd kod ger den allmänna texten, aldrig det som servern skrev', () => {
  for (const sprak of SPRAK) {
    const allman = feltext({ kod: 'okant' }, sprak);
    for (const kod of ['', 'PRIVAT TEXT', 'toString', 'constructor', '__proto__', 'EJ_INLOGGAD']) {
      assert.equal(feltext({ kod }, sprak), allman, kod);
      assert.equal(inloggningsfel({ kod }, sprak), allman, kod);
    }
  }
});

test('för många försök säger ungefär hur många minuter man väntar', () => {
  const text = (vanta?: number) => inloggningsfel({ kod: 'for_manga', ...(vanta === undefined ? {} : { vanta }) }, 'sv');
  assert.match(text(1), /ungefär en minut /);
  assert.match(text(60), /ungefär en minut /);
  assert.match(text(61), /ungefär 2 minuter /);
  assert.match(text(900), /ungefär 15 minuter /);
  assert.match(feltext({ kod: 'for_manga', vanta: 900 }, 'en'), /about 15 minutes /);
  for (const okand of [undefined, 0, -5, Number.NaN]) assert.match(text(okand), /Vänta en stund/);
  // Tiden hör bara till den koden.
  assert.equal(feltext({ kod: 'lagring', vanta: 900 }, 'sv'), feltext({ kod: 'lagring' }, 'sv'));
});

test('vid inloggningen ser fel namn och fel lösenord lika ut, och skiljer sig från allt annat', () => {
  for (const sprak of SPRAK) {
    const fel = inloggningsfel({ kod: 'ej_inloggad' }, sprak);
    assert.equal(inloggningsfel({ kod: 'ogiltigt' }, sprak), fel);
    for (const kod of KODER.filter((en) => en !== 'ej_inloggad' && en !== 'ogiltigt')) assert.notEqual(inloggningsfel({ kod }, sprak), fel, kod);
    // Den som inte har loggat in har inget konto att skylla på.
    assert.equal(inloggningsfel({ kod: 'nekad' }, sprak), inloggningsfel({ kod: 'lagring' }, sprak));
  }
});
