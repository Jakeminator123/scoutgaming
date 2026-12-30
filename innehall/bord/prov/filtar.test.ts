import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BORDEN } from '../filtar.ts';
import { provaBord } from '../kontroll.ts';
import { MATT } from '../matt.ts';

test('de fyra borden godkänns och har måttens form', () => {
  assert.deepEqual(BORDEN.map(({ namn }) => namn), ['Grafit', 'Casinogrön', 'Vinröd', 'Nattblå']);
  for (const bord of BORDEN) {
    assert.deepEqual(provaBord(bord), [], bord.namn);
    assert.equal(bord.form, MATT.form, bord.namn);
  }
});

test('inga två bord har samma id, filt eller tryck', () => {
  for (const nyckel of ['id', 'filt', 'tryck'] as const) {
    assert.equal(new Set(BORDEN.map((bord) => bord[nyckel])).size, BORDEN.length, nyckel);
  }
});

/** Hur ljus en färg är för ögat, 0 till 1. */
function ljushet(farg: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(farg.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test('trycket går att läsa mot filten', () => {
  for (const { namn, filt, tryck } of BORDEN) {
    const [ljus, mork] = [ljushet(tryck), ljushet(filt)];
    assert.ok((ljus + 0.05) / (mork + 0.05) >= 4.5, namn);
  }
});
