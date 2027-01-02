// Kortspåret och släpprutan ur ett leds knutar, utan databas och filmer. Listorna är påhittade och av olika form, och rörelserna är ett
// kort som glider rakt fram: node verktyg/prov.ts tjanster/dealerworker/jobb/rakna-kort.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FilFel } from '@scout/grund-filer';
import { foreslaSnitt, type Snittled } from '@scout/innehall-filmklipp/tagning';
import type { Ruta, Spar } from '@scout/innehall-rorelser/format';
import type { Lista } from '@scout/innehall-rorelser/paket/format';
import { avtryck, HELA, KAPADE, rorelseUr } from '../prov/pahittade-rorelser.ts';
import { raknaKort, sparlasare } from './rakna-kort.ts';

const hitta = (lista: Lista, nr: number) => lista.rader.find((rad) => rad.avtryck === avtryck(nr))!;
/** Ledet som film `nr` blir när den spelas i `rutor` rutor med början i ruta 100. */
function ledet(lista: Lista, nr: number, rutor = hitta(lista, nr).rutor): Snittled {
  const { snitt, brister } = foreslaSnitt(lista, [avtryck(nr)], { forsta: 100, sista: 99 + rutor });
  assert.deepEqual(brister, []);
  return snitt!.led[0]!;
}

test('släpprutan är knuten där kortet landar, räknad från ledets första ruta, i båda listorna', () => {
  for (const [lista, nr, landar] of [[HELA, 3, 12], [HELA, 4, 14], [HELA, 5, 10], [KAPADE, 19, 11], [KAPADE, 21, 11]] as const) {
    const rad = hitta(lista, nr);
    const led = ledet(lista, nr);
    const raknat = raknaKort(led, rorelseUr(rad), lista.bilderPerSekund);
    assert.equal(raknat?.slappruta, landar, `film ${nr}`);
    assert.equal(raknat.spar?.bilderPerSekund, lista.bilderPerSekund);
    assert.deepEqual(raknat.spar.drag.map((drag) => drag.rutor.length), [rad.rutor]);
    // Från landningen ligger kortet still.
    const [drag] = raknat.spar.drag;
    assert.notDeepEqual(drag?.rutor[landar - 1], drag?.rutor[landar]);
    assert.deepEqual(drag?.rutor[landar], drag?.rutor[landar + 1]);
  }
});

test('filmen får gå i en annan takt än rörelsen, och kortet landar då i knutens filmruta', () => {
  const led = ledet(HELA, 3, 41);
  const knut = led.knutar.find(({ rorelseruta }) => rorelseruta === 12)!;
  const raknat = raknaKort(led, rorelseUr(hitta(HELA, 3)), 30);
  assert.equal(raknat?.slappruta, knut.filmruta - 100);
  assert.equal(raknat.slappruta, 24);
  assert.equal(raknat.spar?.drag[0]?.rutor.length, 41);
});

test('ett led utan kort har inget spår, och släpprutan är en ensam landning', () => {
  assert.deepEqual(raknaKort(ledet(HELA, 1), null, 30), { spar: null, slappruta: null });
  const medLandning = { ...ledet(HELA, 3), kort: null };
  assert.deepEqual(raknaKort(medLandning, null, 30), { spar: null, slappruta: 12 });
});

test('ett led med kort där inget landar får sitt spår, också när kortet aldrig syns', () => {
  const led = ledet(KAPADE, 20);
  const raknat = raknaKort(led, rorelseUr(hitta(KAPADE, 20)), 25);
  assert.equal(raknat?.slappruta, null);
  assert.deepEqual(raknat.spar, { form: 1, bilderPerSekund: 25, drag: [] });
});

test('går platsen eller landningen inte att räkna blir det inget klipp, aldrig en gissning', () => {
  const led = ledet(HELA, 3);
  const spar = rorelseUr(hitta(HELA, 3));
  const med = (andrat: Partial<Spar>): Spar => ({ ...spar, ...andrat });
  const utanKort = (bort: (n: number) => boolean): Ruta[] => spar.frames.map((ruta, n) => (bort(n) ? { ...ruta, card: null } : ruta));
  const [start, landning, slut] = led.knutar as [Snittled['knutar'][number], Snittled['knutar'][number], Snittled['knutar'][number]];
  for (const [vad, ettLed, rorelsen] of [
    ['rörelsen finns inte', led, null],
    ['ledet följer ingen rörelse', { ...led, rorelse: null, knutar: [] }, spar],
    ['landningen har ingen knut', { ...led, knutar: [start, slut] }, spar],
    ['två landningar och ingen vet vilken', { ...led, knutar: [start, { filmruta: 105, rorelseruta: 5 }, landning, slut] }, med({ rests: undefined } as unknown as Spar)],
    ['kortet syns inte där det landar', led, med({ synligt: spar.frames.map((_, n) => n !== 12) })],
    ['kortet saknas där det landar', led, med({ frames: utanKort((n) => n === 12) })],
    ['rörelsen är kortare än ledet', led, med({ frames: spar.frames.slice(0, 15) })],
    ['kortet har ett läge som inte går att räkna', led, med({ frames: spar.frames.map((ruta) => ({ ...ruta, card: { ...ruta.card!, l: [0, 0, 0] } })) })],
  ] as const) assert.equal(raknaKort(ettLed, rorelsen, 30), null, vad);
  // Landar kortet i en annan bit av filmen är det här ledet utan landning, men kortet har ändå sin plats.
  assert.equal(raknaKort({ ...led, knutar: [start, slut] }, med({ rests: 40 }), 30)?.slappruta, null);
  // Ledet slutar precis när kortet landar.
  const kapat = { ...led, sista: 112, rorelse: { ...led.rorelse!, sista: 12 }, knutar: [start, landning] };
  assert.equal(raknaKort(kapat, spar, 30)?.slappruta, 12);
});

test('samma led ger samma text, med högst sex decimaler', () => {
  const text = (): string => JSON.stringify(raknaKort(ledet(KAPADE, 19, 29), rorelseUr(hitta(KAPADE, 19)), 25));
  assert.equal(text(), text());
  assert.doesNotMatch(text(), /\.\d{7}|e-/);
});

test('spåret saknas när paketet säger nej, men ett lager som inte svarar är ett fel', async () => {
  const val = { avbryt: new AbortController().signal } as Parameters<typeof sparlasare>[0];
  const fel = (ett: unknown) => sparlasare(val, async () => async () => Promise.reject(ett as Error));
  const paketfel = Object.assign(new Error('paketet är ett annat'), { name: 'Paketfel' });
  assert.equal(await fel(paketfel)(avtryck(3)), null);
  assert.equal(await fel(new FilFel('saknas'))(avtryck(3)), null);
  await assert.rejects(fel(new FilFel('lagring'))(avtryck(3)), { kod: 'lagring' });
  const sluten = sparlasare(val, () => Promise.reject(paketfel));
  assert.deepEqual([await sluten(avtryck(3)), await sluten(avtryck(4))], [null, null]);

  const fragade: string[][] = [];
  let oppnad = 0;
  const las = sparlasare(val, async () => {
    oppnad += 1;
    return async ({ kedja }) => {
      fragade.push(kedja.map((bit) => bit.avtryck));
      return { klipp: (film) => rorelseUr(hitta(HELA, Number.parseInt(film.slice(0, 2), 16))), helGiv: () => assert.fail('inga hela givar') };
    };
  });
  assert.equal((await las(avtryck(3)))?.rests, 12);
  assert.equal((await las(avtryck(4)))?.rests, 14);
  assert.deepEqual([oppnad, fragade], [1, [[avtryck(3)], [avtryck(4)]]], 'paketet öppnas en gång, och en film läses i taget');
});
