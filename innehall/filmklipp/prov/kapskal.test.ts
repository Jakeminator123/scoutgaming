// Hindren för en tagning, och skälen per led fram och tillbaka genom jobbets framsteg.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kaphinder, KAPSKAL, type Kaplage, type Kapskal, lasTal, tillTal } from '../kapskal.ts';
import type { Tagningsuppgift } from '../tagning.ts';

const TAGNING: Pick<Tagningsuppgift, 'gront' | 'kort' | 'bild'> = {
  gront: { form: 1, kolumner: 1, rader: 1, farger: [0, 177, 64] }, kort: 'syns-inte', bild: { bredd: 1920, hojd: 1080 },
};

test('en tagning har högst ett hinder, och det som kräver en ny film går först', () => {
  const med = (andrat: Partial<Tagningsuppgift>, harSnitt = true): unknown => kaphinder({ ...TAGNING, ...andrat }, harSnitt);
  const STAENDE = { bild: { bredd: 1080, hojd: 1920 } };
  assert.equal(med({}), null);
  assert.equal(med({}, false), 'inget-snitt');
  assert.equal(med({ kort: 'syns' }, false), 'kort-syns');
  assert.equal(med({ ...STAENDE, kort: 'syns' }, false), 'fel-form');
  assert.equal(med({ ...STAENDE, kort: 'syns', gront: null }, false), 'inte-gron');
});

test('formen är kamerans, och ett mått som är avrundat till hela punkter duger', () => {
  const form = (bredd: number, hojd: number): unknown => kaphinder({ ...TAGNING, bild: { bredd, hojd } }, true);
  for (const [bredd, hojd] of [[1920, 1080], [3840, 2160], [1280, 720], [854, 480], [1366, 768], [160, 90]] as const) assert.equal(form(bredd, hojd), null, `${bredd}x${hojd}`);
  for (const [bredd, hojd] of [[1440, 1080], [1920, 1200], [2560, 1080], [1080, 1080], [720, 1280]] as const) assert.equal(form(bredd, hojd), 'fel-form', `${bredd}x${hojd}`);
});

test('läget ryms i köns framsteg och blir detsamma igen', () => {
  const skalen = Object.keys(KAPSKAL) as Kapskal[];
  const alla = 150;
  const fullt: Kaplage = { satt: 1, klara: 0, alla, skal: Object.fromEntries(Array.from({ length: alla }, (_, i) => [i + 1, skalen[i % skalen.length]!])) };
  for (const lage of [{ satt: 0, klara: 0, alla: 1, skal: {} }, { satt: 12, klara: 2, alla: 4, skal: { 3: 'utan-spar', 4: 'hal' } }, fullt] satisfies Kaplage[]) {
    const tal = JSON.parse(JSON.stringify(tillTal(lage))) as Record<string, unknown>;
    assert.deepEqual(lasTal(tal), lage);
    // Köns regel för ett fältnamn och ett tal, i grund/jobb/koder.ts.
    for (const [nyckel, varde] of Object.entries(tal)) assert.ok(/^[a-z][A-Za-z0-9]{0,39}$/.test(nyckel) && typeof varde === 'number', nyckel);
  }
  // Talen står i sparade jobb.
  assert.deepEqual(tillTal({ satt: 1, klara: 1, alla: 7, skal: { 2: 'utan-handling', 3: 'utan-spar', 4: 'hal', 5: 'nekat', 6: 'annan-fil', 7: 'saknar-fil' } }),
    { satt: 1, klara: 1, alla: 7, led2: 1, led3: 2, led4: 3, led5: 4, led6: 5, led7: 6 });
});

test('allt annat än ett läge blir null', () => {
  const ratt = { satt: 1, klara: 1, alla: 3, led2: 3 };
  assert.ok(lasTal(ratt));
  for (const fel of [
    null, undefined, 'klara', [], {}, { klara: 1 }, { alla: 3 }, { klara: 1, alla: 3 }, { ...ratt, satt: -1 }, { ...ratt, klara: 4 }, { ...ratt, klara: -1 }, { ...ratt, alla: 2.5 }, { ...ratt, klara: '1' },
    { ...ratt, led4: 1 }, { ...ratt, led0: 1 }, { ...ratt, led02: 1 }, { ...ratt, led2: 0 }, { ...ratt, led2: 7 }, { ...ratt, led2: 'hal' }, { ...ratt, fel: 1 },
  ]) assert.equal(lasTal(fel), null, JSON.stringify(fel));
});
