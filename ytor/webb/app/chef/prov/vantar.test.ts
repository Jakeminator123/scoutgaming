// Det som väntar på chefen, utan databas. Läsningarna prövas i prov/klick/startat/sidan/bolagsgrans.test.ts, mot databasen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bolag } from '@scout/grund-bolag';
import type { Chefsrad } from '@scout/grund-planbok/rapport';
import type { Spel } from '@scout/grund-publicering';
import { byggOversikt, talen } from '../oversikten.ts';
import { vantarader, vantebesked } from '../vantar.ts';

const bolag = (slug: string, val: Partial<Bolag> = {}): Bolag => ({
  id: `id-${slug}`, slug, namn: `Bolag ${slug}`, lage: 'active', hus: false, valuta: 'SEK', revision: 1, ...val,
});
type Vantande = Pick<Spel, 'id' | 'namn' | 'lage' | 'pausadAv'>;
const spel = (id: string, lage: Spel['lage'] = 'live', pausadAv: Spel['pausadAv'] = null): Vantande => ({ id, namn: `Spel ${id}`, lage, pausadAv });
const hos = (slug: string, ...spelen: Vantande[]) => ({ bolag: { id: `id-${slug}` }, spel: spelen });

// admin-ny-sidor rad 23.
test('varje sak står en gång, i fast ordning, med vem som pausade och bolaget som raden leder till', () => {
  const rader = vantarader({
    // c är avstängt: där går inget spel att öppna. d har varken scen eller spel, och scenen kommer först.
    bolagen: [bolag('a'), bolag('b'), bolag('c', { lage: 'suspended' }), bolag('d'), bolag('e')],
    spelen: [
      hos('a', spel('1', 'draft'), spel('2', 'paused', 'operator'), spel('3'), spel('4', 'paused', 'erasure')),
      hos('b'), hos('c', spel('5', 'paused', 'operator')), hos('d'), hos('e', spel('6', 'paused', 'scout')),
    ],
    medScen: new Set(['id-a', 'id-b']),
  });
  assert.deepEqual(rader.map(({ slag, namn, rad, slug }) => [slag, namn, rad, slug]), [
    ['pausat', 'Spel 2', 'Bolag a · Pausat av bolaget', 'a'],
    ['pausat', 'Spel 4', 'Bolag a · Pausat, dealern tas bort', 'a'],
    ['pausat', 'Spel 6', 'Bolag e · Pausat av Scout', 'e'],
    ['inte_oppnat', 'Spel 1', 'Bolag a · Inte öppnat', 'a'],
    ['utan_scen', 'Bolag d', 'Har ingen scen. Den läggs ut i studion, och sedan kan bolaget publicera ett spel.', 'd'],
    ['utan_scen', 'Bolag e', 'Har ingen scen. Den läggs ut i studion, och sedan kan bolaget publicera ett spel.', 'e'],
    ['utan_spel', 'Bolag b', 'Har inget spel än.', 'b'],
  ]);
  assert.equal(new Set(rader.map(({ nyckel }) => nyckel)).size, rader.length);
});

// admin-ny-sidor rad 40.
test('Inget väntar sägs bara när allt är läst och listan är tom', () => {
  const klart = vantarader({ bolagen: [bolag('a')], spelen: [hos('a', spel('1'))], medScen: new Set(['id-a']) });
  assert.deepEqual(klart, []);
  assert.equal(vantebesked(klart), 'Inget väntar');
  assert.equal(vantebesked(null), 'Kunde inte läsas');
  assert.equal(vantebesked(vantarader({ bolagen: [bolag('a')], spelen: [hos('a')], medScen: new Set() })), null);
});

// admin-ny-sidor rad 62.
test('ett tal som inte gick att läsa blir aldrig en nolla: det stoppar översikten, och sidan säger det', () => {
  const med = (val: Partial<Record<'rundor' | 'insats' | 'ater', unknown>>) => {
    const rad = { bolagId: 'id-a', valuta: 'SEK', rundor: 1, insats: 100, ater: 0, netto: 100, aktiva: 1, varavScout: { rundor: 0, insats: 0, ater: 0 }, ...val };
    return byggOversikt({
      val: { dagar: 7, valuta: null }, bolagen: [bolag('scout', { hus: true }), bolag('a')], rader: [rad as Chefsrad], fore: [], aktiva: [], aktivaFore: [],
    });
  };
  assert.equal(med({}).summa.insats, 100);
  for (const falt of ['rundor', 'insats', 'ater'] as const) {
    for (const varde of [null, undefined, '', '100', Number.NaN, 0.5, true]) assert.throws(() => med({ [falt]: varde }), RangeError, `${falt} ${String(varde)}`);
  }
  // Inga rundor före är inte 0 före.
  const { stort, resten } = talen(med({}));
  assert.deepEqual([stort, ...resten].map(({ nu, fore }) => [nu, fore]), [[100, null], [100, null], [0, null], [1, null]]);
});
