import assert from 'node:assert/strict';
import { test } from 'node:test';
import { provaBakgrund } from '../kontroll.ts';
import { RUMMEN, UTAN_BILD } from '../rummen.ts';

test('alla tjugo rummen går genom kontrollen', () => {
  assert.equal(RUMMEN.length, 20);
  for (const { id, namn, ursprung, visning } of RUMMEN) {
    assert.deepEqual(provaBakgrund({ id, namn, ursprung, visning: { ...visning, bild: `/${id}.jpg`, telefonbild: null } }), [], id);
  }
});

test('inga två rum har samma id, namn, fil eller avtryck', () => {
  for (const nyckel of ['id', 'namn', 'fil', 'sha256'] as const) {
    assert.equal(new Set(RUMMEN.map((rum) => rum[nyckel])).size, RUMMEN.length, nyckel);
  }
});

test('filen är en väg inne i mappen med bilder, och avtrycket är helt', () => {
  for (const { id, fil, sha256 } of RUMMEN) {
    assert.match(fil, /^[a-z]+\/[a-z-]+\.jpg$/, id);
    assert.match(sha256, /^[0-9a-f]{64}$/, id);
  }
});

test('varje rum har ett mätt ljus och en känd rätt', () => {
  for (const { id, ursprung, visning } of RUMMEN) {
    assert.notEqual(visning.ljus, null, id);
    // Ett foto säger tjänsten och sidan. En egen bild säger sättet och dagen.
    const form = ursprung.licens === 'CC0' ? /^Poly Haven, https:\/\/polyhaven\.com\/a\/[a-z0-9_]+(?:\. .+\.)?$/ : /^Egen bild, .+ den \d{1,2} [a-z]+ 2026/;
    assert.match(ursprung.kalla, form, id);
    assert.ok(['CC0', 'Egen bild'].includes(ursprung.licens), id);
  }
});

test('listan bär inget uppdragsnummer, ingen lokal sökväg och ingen e-postadress', () => {
  const text = JSON.stringify([RUMMEN, UTAN_BILD]);
  assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-/i);
  assert.doesNotMatch(text, /[a-z]:[\\/](?!\/)|\\\\|\/(?:home|users)\/|@/i);
});

test('de två byggda rummen säger varför de saknas', () => {
  assert.deepEqual(UTAN_BILD.map(({ namn }) => namn), ['Salong', 'Spelhall']);
  for (const { namn, skal } of UTAN_BILD) assert.match(skal, /ingen bild/, namn);
});
