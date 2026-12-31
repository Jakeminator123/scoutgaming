// Chefens översikt ur planbokens rader, utan databas. Talen stäms av mot spelade händer i prov/hand/rapporten.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bolag } from '@scout/grund-bolag';
import type { Chefsrad } from '@scout/grund-planbok/rapport';
import { bolagslank, byggOversikt } from '../oversikten.ts';

const bolag = (slug: string, val: Partial<Bolag> = {}): Bolag => ({
  id: `id-${slug}`, slug, namn: `Bolag ${slug}`, lage: 'active', hus: false, valuta: 'SEK', revision: 1, ...val,
});
const rad = (slug: string, valuta: string, insats: number, ater: number, val: Partial<Chefsrad> = {}): Chefsrad => ({
  bolagId: `id-${slug}`, valuta, rundor: 2, insats, ater, netto: insats - ater, aktiva: 2, varavScout: { rundor: 0, insats: 0, ater: 0 }, ...val,
});
const BOLAGEN = [bolag('scout', { hus: true }), bolag('a'), bolag('b', { valuta: 'EUR' }), bolag('c', { lage: 'suspended' }), bolag('borta', { lage: 'removed' })];
const bygg = (val: Partial<Parameters<typeof byggOversikt>[0]>) =>
  byggOversikt({ val: { dagar: 7, valuta: null }, bolagen: BOLAGEN, rader: [], fore: [], aktiva: [], aktivaFore: [], ...val });

test('bolagen har störst insats först, ett borttaget behåller namnet och pengarna utan länk, och aktiva läggs aldrig ihop', () => {
  const { bolagen, summa, scout, aktiva, aktivaFore } = bygg({
    rader: [
      rad('a', 'SEK', 500, 700, { varavScout: { rundor: 1, insats: 200, ater: 50 } }), rad('c', 'SEK', 900, 0),
      rad('borta', 'SEK', 1500, 100, { varavScout: { rundor: 1, insats: 30, ater: 0 } }), rad('okant', 'SEK', 10, 0),
    ],
    // En av spelarna har spelat hos två bolag.
    aktiva: [{ valuta: 'SEK', aktiva: 5 }],
    aktivaFore: [{ valuta: 'EUR', aktiva: 9 }],
  });
  assert.deepEqual(bolagen, [
    { bolagId: 'id-borta', namn: 'Bolag borta', slug: null, valuta: 'SEK', rundor: 2, insats: 1500, ater: 100, netto: 1400, aktiva: 2 },
    { bolagId: 'id-c', namn: 'Bolag c', slug: 'c', valuta: 'SEK', rundor: 2, insats: 900, ater: 0, netto: 900, aktiva: 2 },
    { bolagId: 'id-a', namn: 'Bolag a', slug: 'a', valuta: 'SEK', rundor: 2, insats: 500, ater: 700, netto: -200, aktiva: 2 },
    { bolagId: 'id-okant', namn: null, slug: null, valuta: 'SEK', rundor: 2, insats: 10, ater: 0, netto: 10, aktiva: 2 },
  ]);
  assert.deepEqual(summa, { valuta: 'SEK', rundor: 8, insats: 2910, ater: 800, netto: 2110 });
  assert.deepEqual([scout, aktiva, aktivaFore], [{ rundor: 2, insats: 230, ater: 50 }, 5, null]);
});

test('två valutor visas var för sig, också perioden före, och utan rundor gäller Scouts valuta', () => {
  const rader = [rad('a', 'SEK', 500, 100), rad('b', 'EUR', 900, 1000), rad('a', 'EUR', 50, 0)];
  const bada = { rader, fore: [rad('a', 'SEK', 300, 0)], aktiva: [{ valuta: 'EUR', aktiva: 3 }, { valuta: 'SEK', aktiva: 2 }] };
  const i = (valuta: string | null) => {
    const { bolagen, aktiva, ...bild } = bygg({ ...bada, val: { dagar: 7, valuta } });
    return [bild.valuta, bild.valutor, bild.summa.insats, bild.summa.netto, bild.fore?.insats ?? null, aktiva, bolagen.map(({ slug }) => slug)];
  };
  const euro = ['EUR', ['EUR', 'SEK'], 950, -50, null, 3, ['b', 'a']];
  assert.deepEqual(i('SEK'), ['SEK', ['EUR', 'SEK'], 500, 400, 300, 2, ['a']]);
  assert.deepEqual(i('EUR'), euro);
  // Störst insats är förvalet, också när adressen säger en valuta som ingen har spelat i.
  assert.deepEqual([i(null), i('USD')], [euro, euro]);

  const tom = bygg({ val: { dagar: 30, valuta: 'USD' } });
  assert.deepEqual([tom.dagar, tom.valuta, tom.summa.insats, tom.aktiva, tom.bolagen], [30, 'SEK', 0, 0, []]);
  assert.throws(() => bygg({ bolagen: [bolag('a')] }), /Scouts eget bolag/);

  // Bolagets sida öppnas med samma val.
  assert.equal(bolagslank('a', { dagar: 7, valuta: 'SEK', valutor: ['SEK'] }), '/chef/bolag/a');
  assert.equal(bolagslank('a', { dagar: 30, valuta: 'SEK', valutor: ['SEK'] }), '/chef/bolag/a?dagar=30');
  assert.equal(bolagslank('a', { dagar: 7, valuta: 'SEK', valutor: ['EUR', 'SEK'] }), '/chef/bolag/a?dagar=7&valuta=SEK');
});
