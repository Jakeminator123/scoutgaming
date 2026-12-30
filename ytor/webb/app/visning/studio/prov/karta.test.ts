import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Klippkort, klipprad, rutnat, summera } from '../karta.ts';
import { exempelkort } from '../pahittat.ts';

const ett = (andring: Partial<Klippkort>): Klippkort => ({
  stadium: 'GIV',
  namn: 'Ett klipp',
  fran: 'A2M',
  till: 'A2M',
  plats: 1,
  kort: 1,
  finns: true,
  varianter: 0,
  ...andring,
});

test('summan per stadium är summan av rutorna, och hålen räknas med i det som krävs', () => {
  assert.deepEqual(
    summera([ett({ stadium: 'AVSLUT' }), ett({}), ett({ kort: 2, finns: false }), ett({ kort: 3, varianter: 4 })]),
    [
      { stadium: 'GIV', finns: 2, av: 3 },
      { stadium: 'AVSLUT', finns: 1, av: 1 },
    ],
  );
  const rutor = rutnat(exempelkort).flatMap((rad) => rad.rutor);
  const giv = summera(exempelkort).find((rad) => rad.stadium === 'GIV');
  assert.deepEqual(giv, { stadium: 'GIV', finns: rutor.filter((ruta) => ruta.finns).length, av: rutor.length });
  // Inget klippkort får falla mellan två stadier.
  assert.equal(summera(exempelkort).reduce((summa, rad) => summa + rad.av, 0), exempelkort.length);
});

test('rutnätet har sju platser och dealern, lika många kort på varje rad, och hålen är kvar', () => {
  const rader = rutnat(exempelkort);
  assert.deepEqual(rader.map((rad) => rad.plats), [1, 2, 3, 4, 5, 6, 7, 'dealer']);
  for (const { plats, rutor } of rader) {
    assert.deepEqual(rutor.map((ruta) => ruta.kort), [1, 2, 3, 4, 5], `plats ${plats}`);
  }
  const hal = rader.flatMap((rad) => rad.rutor).filter((ruta) => !ruta.finns);
  assert.ok(hal.length > 0, 'exemplet ska visa hål');
  assert.deepEqual(
    rutnat([ett({ kort: 2, finns: false }), ett({})])[0]?.rutor.map((ruta) => ruta.finns),
    [true, false],
  );
});

test('raden byggs ur fälten för en spelare, för dealern, för en plats utan kort och utan mål', () => {
  assert.equal(klipprad(ett({ plats: 2 })), 'GIV A2M-P2H1C1-A2M');
  assert.equal(klipprad(ett({ plats: 'dealer', kort: 3 })), 'GIV A2M-DC3-A2M');
  assert.equal(klipprad(ett({ stadium: 'SPELARENS TUR', fran: 'A1', till: 'A1', plats: 7, kort: null })), 'SPELARENS TUR A1-P7-A1');
  assert.equal(klipprad(ett({ stadium: 'REDO', fran: 'A1', till: 'A2.3', plats: null, kort: null })), 'REDO A1-A2.3');
});
