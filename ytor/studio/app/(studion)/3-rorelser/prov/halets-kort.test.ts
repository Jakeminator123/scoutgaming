// Hålets fasta kort: regeln med en påhittad lista, och att texten på det kommer fram i tagningsplanen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FORSTA_RADERNA, STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Klippmal, Schemarad } from '@scout/innehall-rorelsescheman/format';
import { arUppgift } from '@scout/innehall-rorelsescheman/kontroll';
import { planenFor } from '../../../../tagningsplanen.ts';
import { haletsKort, type Listor } from '../halets-kort.ts';
import { kortnyckel } from '../karta.ts';
import { kartanFor, kartunderlag, somKarta } from '../underlag.ts';

const rad = (handling: string, mal: Klippmal, fran: string, till: string, val: Schemarad['val'] = 'forval'): Schemarad => ({
  handling, mal, fran: { namn: fran, version: 'prov' }, till: { namn: till, version: 'prov' }, val, niva: 1, kravs: false, kedja: [], rutor: 1,
  hurOfta: null, slutord: null, beskrivning: null, stamning: null, styrs: false,
});
const ankarna = (handling: string, mal: Klippmal, { forsta = [], listan = [] }: Partial<Listor>) => {
  const kort = haletsKort({ handling, mal }, { forsta, listan });
  return kort && [kort.fran, kort.till];
};
const LISTORNA: Listor = { forsta: FORSTA_RADERNA, listan: STANDARD_1 };

test('först planens rad på rutan, sedan listans förval på rutan, sedan handlingens förval och sist handlingens första rad', () => {
  const mal = { plats: 2, hand: 1, kort: 1 };
  const bortvald = rad('ge-kort', mal, 'A', 'A', 'bortvald');
  const annan = rad('ge-kort', { kort: 1 }, 'B', 'B');
  const forval = rad('ge-kort', mal, 'C', 'C');
  const forsta = [rad('ge-kort', { kort: 1 }, 'X', 'X'), rad('ge-kort', { kort: 1, hand: 1, plats: 2 }, 'D', 'E'), rad('ge-kort', mal, 'F', 'F')];
  const listan = [bortvald, annan, forval];
  assert.deepEqual(ankarna('ge-kort', mal, { forsta, listan }), ['D', 'E']);
  assert.deepEqual(ankarna('ge-kort', mal, { listan }), ['C', 'C']);
  assert.deepEqual(ankarna('ge-kort', mal, { listan: [bortvald, annan] }), ['B', 'B']);
  assert.deepEqual(ankarna('ge-kort', mal, { listan: [bortvald] }), ['A', 'A']);
  assert.equal(ankarna('ge-kort', mal, { listan: [rad('titta', {}, 'A', 'A')] }), null);
  // Något som inte finns i spelet får inget kort, hur listan än ser ut.
  assert.equal(ankarna('ge-kort', { kort: 1, riktning: 'ut' }, { listan }), null);
  assert.equal(ankarna('okand-handling', {}, { listan: [rad('okand-handling', {}, 'A', 'A')] }), null);
});

test('vänta vid skon står där vägen till skon slutar, tills listan får en egen rad', () => {
  const listan = [rad('till-skon', {}, 'A', 'B')];
  assert.deepEqual(ankarna('vanta-vid-skon', {}, { listan }), ['B', 'B']);
  assert.deepEqual(ankarna('vanta-vid-skon', {}, { listan: [...listan, rad('vanta-vid-skon', {}, 'C', 'D')] }), ['C', 'D']);
  assert.equal(ankarna('vanta-vid-skon', {}, {}), null);
});

test('samma ruta har samma kort för dockan, en filmdealer och standardlistan, och det är en uppgift mellan listans ankare', () => {
  const namnen = new Set(STANDARD_1.flatMap(({ fran, till }) => [fran.namn, till.namn]));
  const fasta = new Map(kartunderlag().rutor.map(({ id, fast }) => [id, fast]));
  for (const slag of ['docka', 'film'] as const) {
    const { rutor } = kartanFor(somKarta({ id: 'prov', namn: 'Provdealer 1', slag }, []));
    assert.ok(rutor.length > 0);
    for (const { id, fast } of rutor) assert.deepEqual(fast, fasta.get(id), id);
  }
  for (const ruta of kartunderlag().rutor) {
    const kort = haletsKort(ruta, LISTORNA);
    assert.deepEqual(ruta.fast, kort ? { fran: kort.fran, till: kort.till } : undefined, ruta.id);
    if (kort) assert.ok(arUppgift(kort) && namnen.has(kort.fran) && namnen.has(kort.till), ruta.id);
  }
});

test('en ruta saknar kort bara när listan inte har någon rad för handlingen: då säger inget var handen börjar och slutar', () => {
  const iListan = new Set(STANDARD_1.map(({ handling }) => handling));
  // Väntan vid skon lånar ankaret av vägen dit.
  const harRad = (handling: string): boolean => iListan.has(handling) || (handling === 'vanta-vid-skon' && iListan.has('till-skon'));
  const { rutor } = kartunderlag();
  assert.ok(rutor.length > 0);
  for (const { id, handling, fast } of rutor) assert.equal(Boolean(fast), harRad(handling), id);

  // Utan en enda rad för marker har ingen av dess rutor ett kort, och med en rad för en annan plats har alla det.
  const [ut, hem] = [{ plats: 3, riktning: 'ut' as const }, { plats: 3, riktning: 'in' as const }];
  const annat = [rad('vila', {}, 'A', 'A'), rad('forsakring', ut, 'B', 'B')];
  assert.deepEqual([ut, hem].map((mal) => ankarna('marker', mal, { listan: annat })), [null, null]);
  assert.deepEqual([ut, hem].map((mal) => ankarna('marker', mal, { listan: [...annat, rad('marker', { plats: 1, riktning: 'ut' }, 'C', 'D')] })), [['C', 'D'], ['C', 'D']]);
});

test('marker och försäkring har egen början och eget slut för varje plats och riktning, när listan säger det', () => {
  for (const handling of ['marker', 'forsakring']) {
    const listan = [1, 2].flatMap((plats) => (['ut', 'in'] as const).map((riktning) => rad(handling, { plats, riktning }, `${riktning}${plats}`, `${riktning}${plats}S`)));
    for (const { mal, fran, till } of listan) assert.deepEqual(ankarna(handling, mal, { listan }), [fran.namn, till.namn], `${handling} ${fran.namn}`);
  }
});

test('en text på varje ruta som en ny dealer ska filma kommer fram i tagningsplanen', () => {
  const korten = new Map(FORSTA_RADERNA.map((en) => haletsKort(en, LISTORNA)!).map((kort) => [kortnyckel(kort), kort]));
  const kort = [...korten].map(([nyckel, ett]) => ({ kort: ett, beskrivning: nyckel, stamning: null, lugn: false, revision: 1 }));
  const plan = planenFor({ dealrar: [null], vald: null, filmer: [], kort }).plan!;
  const rader = [...plan.tagningar.flatMap(({ led }) => led), ...plan.ingar, ...plan.raknasFram];
  const framme = new Set(rader.flatMap(({ id, direktiv }) => (direktiv?.beskrivning === id ? [id] : [])));
  assert.deepEqual([...korten.keys()].filter((nyckel) => !framme.has(nyckel)), []);
});
