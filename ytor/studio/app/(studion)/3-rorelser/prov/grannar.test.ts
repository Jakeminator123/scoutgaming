// Rundans ordning och grannarna, mot en känd lista och mot standard-1.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Klippmal, Klippval, Schemarad } from '@scout/innehall-rorelsescheman/format';
import { STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Handling } from '@scout/spel-blackjack/kontrakt/handlingar';
import { forstaVagen, grannarna, type Vald } from '../grannar.ts';
import type { Klipprad } from '../../../../klippvalsrutter.ts';
import { byggKarta, iUrvalet, type Kartrad, laget, type Ruta, type Urval } from '../karta.ts';

const TAKT = { bilderPerSekund: 25, metod: 'rorelse' } as const;
const KRAVS: Urval = { bara: 'kravs', hogstaNiva: null };
const ALLT: Urval = { bara: 'allt', hogstaNiva: null };

type Mer = { val?: Klippval; niva?: Schemarad['niva'] };
function rad(handling: Handling, mal: Klippmal, vag = 'A2.3-A2.3', { val = 'forval', niva = 1 }: Mer = {}): Schemarad {
  const [fran, till] = vag.split('-').map((namn) => ({ namn, version: 'v1' })) as [Schemarad['fran'], Schemarad['till']];
  return {
    handling, mal, niva, kravs: false, fran, till, kedja: [{ avtryck: 'film', start: 0, rutor: 50, fran, till }],
    rutor: 50, val, hurOfta: null, slutord: null, beskrivning: null, stamning: null, styrs: false,
  };
}

/** Rutan med just den vägen, eller med sin första. */
function valj(rutor: readonly Ruta[], id: string, vagen?: string, urval = ALLT): Vald {
  const ruta = rutor.find((en) => en.id === id);
  assert.ok(ruta, id);
  const vag = vagen === undefined ? forstaVagen(ruta, urval) : ruta.vagar.find(({ fran, till }) => `${fran}-${till}` === vagen);
  assert.ok(vag, `${id} ${vagen ?? ''}`);
  return { ruta, vag };
}
const skriv = (vald: Vald | null): string | null => vald && `${vald.ruta.id} ${vald.vag.fran}-${vald.vag.till}`;
const bada = (rutor: readonly Ruta[], vald: Vald, urval = ALLT) => {
  const { fore, efter } = grannarna(rutor, vald, urval);
  return [skriv(fore), skriv(efter)];
};

/** Från det första klippet till det sista, granne för granne. Stannar om ordningen skulle gå runt. */
function rundan(rutor: readonly Ruta[], urval: Urval): Vald[] {
  const foljden = [valj(rutor, 'vila', undefined, urval)];
  for (let nasta = grannarna(rutor, foljden[0]!, urval).efter; nasta; nasta = grannarna(rutor, nasta, urval).efter) {
    foljden.push(nasta);
    assert.ok(foljden.length < 1000, 'ordningen går runt');
  }
  return foljden;
}

const STANDARD = byggKarta(STANDARD_1, TAKT);

test('given går runt bordet: plats 7, dealern, och sedan kort 2 till plats 1. Kort 3 till 7 går plats för plats', () => {
  const idn = rundan(STANDARD, KRAVS).map(({ ruta }) => ruta.id);
  const efter = (id: string): string | undefined => idn[idn.indexOf(id) + 1];
  assert.equal(efter('ge-kort.p7.h1.k1'), 'ge-kort.k1');
  assert.equal(efter('ge-kort.k1'), 'ge-kort.p1.h1.k2');
  assert.equal(efter('ge-kort.k2'), 'ge-kort.p1.h1.k3');
  assert.equal(efter('ge-kort.p1.h1.k7'), 'ge-kort.p2.h1.k3');
  assert.equal(efter('ge-kort.p7.h1.k7'), 'vand-kort');
  assert.equal(efter('vand-kort'), 'ge-kort.k3');
});

test('varje ruta i rundan nås en gång, och bara den första och den sista har en enda granne', () => {
  for (const urval of [KRAVS, ALLT]) {
    const foljden = rundan(STANDARD, urval);
    const utom = new Set(['dra-kort', 'hand-hem']);
    const finns = iUrvalet(STANDARD, urval)
      .filter((ruta) => !utom.has(ruta.handling) && ruta.mal.franHand === undefined && laget(ruta, urval) === 'finns').map(({ id }) => id);
    const idn = foljden.map(({ ruta }) => ruta.id);
    assert.deepEqual([...new Set(idn)].sort(), finns.sort());
    // Bara insamlingen utan plats är med två gånger: från vilan och till vilan.
    assert.deepEqual(idn.filter((id, nr) => idn.indexOf(id) !== nr), ['samla-in']);
    assert.deepEqual([skriv(foljden[0]!)?.split(' ')[0], skriv(foljden.at(-1)!)], ['vila', 'samla-in S1-A1']);
    const antal = foljden.map((vald) => bada(STANDARD, vald, urval).filter((en) => en !== null).length);
    assert.deepEqual([antal[0], antal.at(-1), new Set(antal.slice(1, -1))], [1, 1, new Set([2])]);
    assert.deepEqual(foljden.slice(1).map((vald) => grannarna(STANDARD, vald, urval).fore?.ruta.id), idn.slice(0, -1));
  }
});

test('en delning från en annan hand är ett alternativ: den har den vanligas grannar, och är aldrig själv en granne', () => {
  const [forra, vanlig, ettan, nasta] = ['ge-kort.p3.h2.k2', 'dela.p3.h3', 'dela.p3.h3.f1', 'ge-kort.p3.h3.k2'];
  const [delad, kortet] = [{ plats: 3, hand: 3 }, 'A2.3-A2.3'];
  const korten = [rad('ge-kort', { plats: 3, hand: 2, kort: 2 }), rad('ge-kort', { ...delad, kort: 2 })];
  const [fran2, fran1] = [rad('dela', delad, 'A1-A1'), rad('dela', { ...delad, franHand: 1 }, kortet)];
  // Den andra möter korten och den vanliga gör det inte, men grannen är ändå den vanliga. Listans ordning avgör inget.
  for (const rutor of [byggKarta([...korten, fran2, fran1], TAKT), byggKarta([fran1, ...korten, fran2], TAKT)]) {
    for (const id of [vanlig, ettan]) assert.deepEqual(bada(rutor, valj(rutor, id!)), [`${forra} ${kortet}`, `${nasta} ${kortet}`], id);
    assert.deepEqual([bada(rutor, valj(rutor, forra!))[1], bada(rutor, valj(rutor, nasta!))[0]], [`${vanlig} A1-A1`, `${vanlig} A1-A1`]);
  }
  // Är den vanliga bortvald hoppas den över, för spelet tar aldrig den andra i stället.
  const utan = byggKarta([...korten, { ...fran2, val: 'bortvald' }, fran1], TAKT);
  assert.deepEqual([bada(utan, valj(utan, forra!))[1], bada(utan, valj(utan, nasta!))[0]], [`${nasta} ${kortet}`, `${forra} ${kortet}`]);

  // I den riktiga listan delas ingen hand två gånger när klippet spelas med sina grannar.
  const andra = STANDARD.filter(({ handling, mal }) => handling === 'dela' && mal.franHand !== undefined);
  assert.ok(andra.length > 0);
  for (const ruta of andra) {
    const { fore, efter } = grannarna(STANDARD, valj(STANDARD, ruta.id), ALLT);
    assert.ok([fore, efter].every((granne) => granne?.ruta.handling === 'ge-kort'), ruta.id);
    assert.deepEqual(bada(STANDARD, valj(STANDARD, ruta.id)), bada(STANDARD, valj(STANDARD, ruta.id.replace(/\.f\d$/, ''))), ruta.id);
  }
});

test('markerna går före insamlingen, och rundan slutar när korten är insamlade och handen är hemma i vilan', () => {
  const rutor = byggKarta([
    rad('vand-kort', {}, 'A1-A1'), rad('marker', { plats: 2, riktning: 'ut' }, 'A1-A1'), rad('marker', { plats: 1, riktning: 'in' }, 'A1-A1'),
    rad('samla-in', {}, 'A1-S1'), rad('samla-in', { plats: 1 }, 'S1-S1'), rad('samla-in', {}, 'S1-A1'),
  ], TAKT);
  assert.deepEqual(bada(rutor, valj(rutor, 'vand-kort')), [null, 'marker.p1.in A1-A1']);
  assert.deepEqual(bada(rutor, valj(rutor, 'marker.p2.ut')), ['marker.p1.in A1-A1', 'samla-in A1-S1']);
  assert.deepEqual(bada(rutor, valj(rutor, 'samla-in', 'S1-A1')), ['samla-in.p1 S1-S1', null]);
});

test('hål, bortvalda och för hög nivå hoppas över, och det valda får själv vara bortvalt', () => {
  const kort = (plats: number): Klippmal => ({ plats, hand: 1, kort: 1 });
  const rutor = byggKarta([
    rad('ge-kort', kort(1)), rad('ge-kort', kort(3), undefined, { val: 'bortvald' }), rad('ge-kort', kort(4)),
    rad('ge-kort', kort(5), undefined, { niva: 2 }), rad('ge-kort', kort(6)), rad('peka', { plats: 1 }, 'A1-A1'),
  ], TAKT);
  const giv = (plats: number): string => `ge-kort.p${plats}.h1.k1`;
  const med = (plats: number): string => `${giv(plats)} A2.3-A2.3`;
  assert.deepEqual(bada(rutor, valj(rutor, giv(4))), [med(1), med(5)]);
  assert.deepEqual(bada(rutor, valj(rutor, giv(4)), { ...ALLT, hogstaNiva: 1 }), [med(1), med(6)]);
  assert.deepEqual(bada(rutor, valj(rutor, giv(3))), [med(1), med(4)]);
  // Pekningen krävs inte, så den är en granne bara när allt visas.
  assert.deepEqual([bada(rutor, valj(rutor, giv(6)))[1], bada(rutor, valj(rutor, giv(6)), KRAVS)[1]], ['peka.p1 A1-A1', null]);
});

test('ett kort i delar hör ihop: dra, ge, hem. En hel giv har dem redan i sig', () => {
  const [ett, tva] = [{ plats: 1, hand: 1, kort: 1 }, { plats: 2, hand: 1, kort: 1 }];
  const rutor = byggKarta([
    rad('till-skon', {}, 'A1-A2.3'), rad('dra-kort', {}, 'A2.3-A2M'),
    ...[ett, tva].flatMap((mal) => [rad('ge-kort', mal), rad('ge-kort', mal, 'A2M-A3'), rad('ge-kort', mal, 'A2M-A2M'), rad('hand-hem', mal, 'A3-A1'), rad('hand-hem', mal, 'A3-A2M')]),
  ], TAKT);
  const [forsta, andra, hem] = ['ge-kort.p1.h1.k1', 'ge-kort.p2.h1.k1', 'hand-hem.p1.h1.k1'];
  assert.deepEqual(bada(rutor, valj(rutor, forsta!)), ['till-skon A1-A2.3', `${andra} A2.3-A2.3`]);
  assert.deepEqual(bada(rutor, valj(rutor, 'dra-kort')), ['till-skon A1-A2.3', `${forsta} A2M-A3`]);
  // Hemvägen krävs inte, men hör till kortet också när bara det som krävs är valt.
  for (const urval of [ALLT, KRAVS]) assert.deepEqual(bada(rutor, valj(rutor, forsta!, 'A2M-A3'), urval), ['dra-kort A2.3-A2M', `${hem} A3-A1`]);
  assert.deepEqual(bada(rutor, valj(rutor, hem!, 'A3-A2M')), [`${forsta} A2M-A3`, `${andra} A2M-A3`]);
  // Slutar given med nästa kort draget är grannen nästa giv.
  assert.deepEqual(bada(rutor, valj(rutor, forsta!, 'A2M-A2M')), ['dra-kort A2.3-A2M', `${andra} A2M-A3`]);
  // Saknas draget är grannen klippet före.
  const utan = rutor.filter(({ handling }) => handling !== 'dra-kort');
  assert.deepEqual(bada(utan, valj(utan, forsta!, 'A2M-A3'))[0], 'till-skon A1-A2.3');
});

test('grannen spelas på vägen som möter det valda, annars på sin första spelbara', () => {
  const rutor = byggKarta([
    rad('vila', {}, 'A1-A1', { val: 'bortvald' }), rad('vila', {}, 'A1.2-A1.2'), rad('vila', {}, 'A1-A1.2'),
    rad('till-skon', {}, 'A1-A2.3'), rad('till-skon', {}, 'A1.2-A2.3'),
  ], TAKT);
  assert.deepEqual(bada(rutor, valj(rutor, 'vila', 'A1-A1.2')), [null, 'till-skon A1.2-A2.3']);
  assert.deepEqual(bada(rutor, valj(rutor, 'vila', 'A1-A1')), [null, 'till-skon A1-A2.3']);
  // Bara den bortvalda vägen möter, så den första spelbara tas.
  assert.deepEqual(bada(rutor, valj(rutor, 'till-skon', 'A1-A2.3')), ['vila A1.2-A1.2', null]);
});

test('i standard-1 möts varje par från vägen till skon till spelarnas sista kort', () => {
  const foljden = rundan(STANDARD, KRAVS);
  const idn = foljden.map(({ ruta }) => ruta.id);
  const biten = foljden.slice(idn.indexOf('till-skon'), idn.indexOf('ge-kort.p7.h1.k7') + 1);
  assert.equal(biten[0]?.ruta.id, 'till-skon');
  // Vägen till skon, 49 kort till spelarna och dealerns två första.
  assert.equal(biten.length, 1 + 7 * 7 + 2);
  for (const [nr, { vag, ruta }] of biten.slice(1).entries()) assert.equal(vag.fran, biten[nr]!.vag.till, ruta.id);
});

test('ett förval utan fil och en variant med fil på en annan väg: kartan säger att rutan finns, och då spelas den som granne', () => {
  const [ett, tva, tre] = [1, 2, 3].map((plats): Klippmal => ({ plats, hand: 1, kort: 1 }));
  let nr = 0;
  /** Raden som ett klipp hos dealern. Listans har en fil, och ett eget har ingen. */
  const hos = (schemarad: Schemarad, fil: string | null): Kartrad => ({
    ...schemarad,
    rad: {
      klipp: { slag: 'rorelse', id: `klipp-${++nr}`, version: 1 }, kort: { handling: schemarad.handling, mal: schemarad.mal, fran: schemarad.fran.namn, till: schemarad.till.namn },
      namn: `Klipp ${nr}`, granskning: 'godkand', val: schemarad.val, listans: fil === null ? null : 'forval', valt: true, revision: null, fil,
    } satisfies Klipprad,
  });
  const med = (...mitten: readonly Kartrad[]): readonly Ruta[] => byggKarta([hos(rad('ge-kort', ett!), 'fil-1'), ...mitten, hos(rad('ge-kort', tre!), 'fil-3')], TAKT);
  const [forsta, mitt, sista] = ['ge-kort.p1.h1.k1', 'ge-kort.p2.h1.k1', 'ge-kort.p3.h1.k1'];
  const eget = hos(rad('ge-kort', tva!), null);
  const variant = hos(rad('ge-kort', tva!, 'A2M-A3', { val: 'variant' }), 'fil-2');

  const rutor = med(eget, variant);
  assert.equal(laget(rutor.find(({ id }) => id === mitt)!, ALLT), 'finns');
  // Förvalets väg har inget att visa, så rutan spelas på vägen som har en rörelse.
  assert.deepEqual(bada(rutor, valj(rutor, forsta!)), [null, `${mitt} A2M-A3`]);
  assert.deepEqual(bada(rutor, valj(rutor, sista!)), [`${mitt} A2M-A3`, null]);

  // Utan någon rörelse alls, och när varianten är bortvald, hoppas rutan över som förut. Ett förval med fil går alltid före.
  for (const utan of [med(eget), med(eget, { ...variant, val: 'bortvald', rad: { ...variant.rad!, val: 'bortvald' } })]) {
    assert.deepEqual(bada(utan, valj(utan, forsta!)), [null, `${sista} A2.3-A2.3`]);
  }
  const medFil = med(hos(rad('ge-kort', tva!), 'fil-2b'), variant);
  assert.deepEqual(bada(medFil, valj(medFil, forsta!)), [null, `${mitt} A2.3-A2.3`]);
});
