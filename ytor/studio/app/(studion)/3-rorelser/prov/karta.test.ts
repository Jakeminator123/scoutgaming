// Kartans räkning mot en känd lista som provet själv bygger, och mot kontraktet och standard-1. Inget prov nämner ett antal
// ur paketets lista.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Klippmal, Schemarad } from '@scout/innehall-rorelsescheman/format';
import { STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { tolkaRad } from '@scout/innehall-rorelsescheman/lasbar-rad';
import { HANDLINGAR, type Handling } from '@scout/spel-blackjack/kontrakt/handlingar';
import { kartan as texten, rutnamn } from '../../../../texter/kartan.ts';
import type { Klipprad } from '../../../../klippvalsrutter.ts';
import {
  arNytt, byggKarta, halskal, handerMedHal, iUrvalet, type Kartrad, laget, nivaer, raden, rutnatet, STADIER, summan, summera, type Ruta, type Urval,
} from '../karta.ts';

const TAKT = { bilderPerSekund: 25, metod: 'rorelse' } as const;
const KRAVS: Urval = { bara: 'kravs', hogstaNiva: null };
const ALLT: Urval = { bara: 'allt', hogstaNiva: null };
const ankare = (namn: string): Schemarad['fran'] => ({ namn, version: `version-${namn}` });

function rad(handling: Handling, mal: Klippmal, mer: Partial<Schemarad> = {}, [fran, till] = ['A2.3', 'A2.3']): Schemarad {
  const andar = { fran: ankare(fran!), till: ankare(till!) };
  return {
    handling, mal, niva: 1, kravs: HANDLINGAR[handling].kravs, ...andar, kedja: [{ avtryck: `${handling}-film`, start: 0, rutor: 50, ...andar }],
    rutor: 50, val: 'forval', hurOfta: null, slutord: null, beskrivning: null, stamning: null, styrs: false, ...mer,
  };
}

const P2K3 = { plats: 2, hand: 1, kort: 3 };
const LISTAN: readonly Schemarad[] = [
  rad('vila', {}, {}, ['A1', 'A1']),
  rad('till-skon', {}, { niva: 2 }, ['A1', 'A2.3']),
  rad('ge-kort', P2K3, { val: 'bortvald' }),
  rad('ge-kort', P2K3),
  rad('ge-kort', P2K3, { val: 'variant', hurOfta: 'sallan', slutord: 'lugn' }),
  rad('ge-kort', P2K3, { niva: 2 }, ['A2M', 'A2.3']),
  rad('ge-kort', { kort: 1 }),
  rad('ge-kort', { plats: 1, hand: 2, kort: 2 }, { niva: 2 }),
  rad('hand-hem', P2K3, {}, ['A3', 'A1']),
  rad('ratta-kort', { plats: 1, kort: 1 }, { niva: 4, val: 'bortvald' }),
  rad('samla-in', {}, { val: 'bortvald' }, ['A1', 'S1']),
];
const KARTAN = byggKarta(LISTAN, TAKT);
const hitta = (rutor: readonly Ruta[], id: string): Ruta => {
  const ruta = rutor.find((en) => en.id === id);
  assert.ok(ruta, id);
  return ruta;
};
const finns = (rutor: readonly Ruta[], urval: Urval) => summan(summera(rutor, urval)).finns;

test('varje stadiums summa är rutornas, och helheten är stadiernas', () => {
  for (const urval of [KRAVS, ALLT, { ...ALLT, hogstaNiva: 1 }]) {
    const summor = summera(KARTAN, urval);
    assert.deepEqual(summor.map(({ stadium }) => stadium), STADIER);
    for (const { stadium, finns: har, av } of summor) {
      const rutor = iUrvalet(KARTAN, urval).filter((ruta) => ruta.stadium === stadium);
      assert.deepEqual([har, av], [rutor.filter((ruta) => laget(ruta, urval) === 'finns').length, rutor.length], stadium);
    }
    assert.equal(summan(summor).av, iUrvalet(KARTAN, urval).length);
  }
  // Vila, till skon, och två kort. Insamlingen är bortvald.
  assert.equal(finns(KARTAN, KRAVS), 4);
  // Hand 2 och vägen hem kommer till. Rättningen är bortvald.
  assert.equal(finns(KARTAN, ALLT), 6);
});

test('ett borttaget klipp blir ett hål med rätt skäl, och summan sjunker med ett', () => {
  for (const [handling, mal, id, urval, skal] of [
    ['vila', {}, 'vila', KRAVS, 'kravs'],
    ['ge-kort', { kort: 1 }, 'ge-kort.k1', KRAVS, 'kravs'],
    ['ge-kort', { plats: 1, hand: 2, kort: 2 }, 'ge-kort.p1.h2.k2', ALLT, 'reserv'],
  ] as const) {
    const utan = byggKarta(LISTAN.filter((en) => en.handling !== handling || JSON.stringify(en.mal) !== JSON.stringify(mal)), TAKT);
    assert.equal(halskal(hitta(KARTAN, id), urval), null, id);
    assert.deepEqual([laget(hitta(utan, id), urval), halskal(hitta(utan, id), urval)], ['saknas', skal], id);
    assert.equal(finns(utan, urval), finns(KARTAN, urval) - 1, id);
    assert.equal(summan(summera(utan, urval)).av, summan(summera(KARTAN, urval)).av, id);
  }
});

test('en tom lista: inget finns, och allt som krävs är hål', () => {
  const tom = byggKarta([], TAKT);
  const { finns: har, av } = summan(summera(tom, KRAVS));
  assert.equal(har, 0);
  // Vila, till skon, draget och vändningen, sju kort till sju platser och till dealern, och insamlingen med och utan plats.
  assert.equal(av, 4 + 7 * 7 + 7 + 8);
  assert.ok(iUrvalet(tom, KRAVS).every((ruta) => halskal(ruta, KRAVS) === 'kravs'));
  assert.ok(tom.filter(({ kravs }) => !kravs).every((ruta) => halskal(ruta, ALLT) === 'reserv'));
  assert.ok(tom.every(({ stadium }) => stadium !== 'tillbaka'));
});

test('en delning från en annan hand har en egen ruta under Allt: den krävs aldrig, och står bredvid rutnätet', () => {
  const delningar = (rutor: readonly Ruta[]) => rutor.filter(({ id }) => id.startsWith('dela.p3.'));
  const tom = byggKarta([], TAKT);
  const [nara, andra] = [['dela.p3.h2', 'dela.p3.h3', 'dela.p3.h4'], ['dela.p3.h3.f1', 'dela.p3.h4.f1', 'dela.p3.h4.f2']];
  assert.deepEqual(delningar(tom).map(({ id }) => id), [...nara, ...andra]);
  assert.ok(delningar(tom).every((ruta) => !ruta.kravs && halskal(ruta, ALLT) === 'reserv'));
  assert.deepEqual(delningar(iUrvalet(tom, KRAVS) as Ruta[]), []);
  const { nat, resten } = rutnatet(tom, 'delning', 1);
  assert.deepEqual(nat?.rader[2]?.rutor.map((ruta) => ruta?.id), nara);
  assert.deepEqual(delningar(resten).map(({ id }) => id), andra);
  assert.equal(rutnamn(hitta(tom, 'dela.p3.h3.f1')), 'Dela på plats 3, hand 3, från hand 1');

  // Ett klipp på den ena fyller aldrig den andra, och listans ordning avgör inget.
  const [vanlig, ettan] = [rad('dela', { plats: 3, hand: 3 }), rad('dela', { plats: 3, hand: 3, franHand: 1 })];
  const finnsPa = (...rader: readonly Schemarad[]) => delningar(byggKarta(rader, TAKT)).filter((ruta) => laget(ruta, ALLT) === 'finns').map(({ id }) => id);
  assert.deepEqual([finnsPa(vanlig), finnsPa(ettan), finnsPa(ettan, vanlig)], [['dela.p3.h3'], ['dela.p3.h3.f1'], ['dela.p3.h3', 'dela.p3.h3.f1']]);
  const vagarna = delningar(byggKarta([ettan, vanlig], TAKT)).flatMap(({ vagar }) => vagar.map(({ id }) => id));
  assert.deepEqual([vagarna.length, new Set(vagarna).size], [2, 2]);
});

test('en ruta med flera vägar har varianterna bara på sin väg, och förvalet först', () => {
  const { vagar } = hitta(KARTAN, 'ge-kort.p2.h1.k3');
  assert.deepEqual(vagar.map(({ fran, till, klipp }) => [fran, till, klipp.map(({ val }) => val)]), [
    ['A2.3', 'A2.3', ['forval', 'variant', 'bortvald']], ['A2M', 'A2.3', ['forval']],
  ]);
  const [, variant] = vagar[0]!.klipp;
  assert.deepEqual([variant?.hurOfta, variant?.slutord, variant?.ms, variant?.metod], ['sallan', 'lugn', 2000, 'rorelse']);
  const idn = KARTAN.flatMap((ruta) => [ruta.id, ...ruta.vagar.flatMap((vag) => [vag.id, ...vag.klipp.map(({ id }) => id)])]);
  assert.equal(new Set(idn).size, idn.length);
});

test('tagningen säger vilka bilder i vilken film, och samma film har samma nummer', () => {
  const [a, b, c] = ['A2.3', 'A2M', 'A3'].map(ankare) as [Schemarad['fran'], Schemarad['fran'], Schemarad['fran']];
  const kedja = [
    { avtryck: 'x', start: 0, rutor: 8, fran: a, till: b }, { avtryck: 'y', start: 0, rutor: 9, fran: b, till: c }, { avtryck: 'y', start: 8, rutor: 12, fran: c, till: a },
  ];
  const [ruta] = byggKarta([rad('ge-kort', { kort: 1 }, { kedja, rutor: 27 })], TAKT).filter(({ vagar }) => vagar.length > 0);
  assert.deepEqual(ruta!.vagar[0]!.klipp[0]!.tagning, [
    { film: 1, fran: 'A2.3', till: 'A2M', forsta: 1, sista: 8 }, { film: 2, fran: 'A2M', till: 'A3', forsta: 1, sista: 9 }, { film: 2, fran: 'A3', till: 'A2.3', forsta: 9, sista: 20 },
  ]);
});

test('bara bortvalda klipp räknas inte som finns, och en nivå gör det som ligger högre till hål', () => {
  const insamlingen = hitta(KARTAN, 'samla-in');
  assert.deepEqual([laget(insamlingen, KRAVS), halskal(insamlingen, KRAVS)], ['bortvald', 'bortvald']);
  const ettan: Urval = { bara: 'allt', hogstaNiva: 1 };
  for (const id of ['till-skon', 'ge-kort.p1.h2.k2', 'ratta-kort.p1.k1']) {
    assert.deepEqual([laget(hitta(KARTAN, id), ettan), halskal(hitta(KARTAN, id), ettan)], ['saknas', 'hogre-niva'], id);
  }
  assert.equal(laget(hitta(KARTAN, 'till-skon'), { ...ettan, hogstaNiva: 2 }), 'finns');
  // En väg på nivå 1 räcker, fast den andra ligger högre.
  assert.equal(laget(hitta(KARTAN, 'ge-kort.p2.h1.k3'), ettan), 'finns');
  // Nivån stryker aldrig en ruta, och det parkerade går inte att välja som nivå.
  assert.deepEqual(iUrvalet(KARTAN, ettan), iUrvalet(KARTAN, ALLT));
  assert.deepEqual(nivaer(KARTAN), [1, 2]);
});

/** Kort 1 till dealern, med det som dealern säger om varje klipp. */
const DEALERNS = { handling: 'ge-kort', mal: { kort: 1 }, fran: 'A2.3', till: 'A2.3' } as const;
const medVal = (...klippen: readonly Partial<Klipprad>[]): Ruta => hitta(byggKarta(klippen.map((falt, nr): Kartrad => {
  const val = falt.val ?? 'bortvald';
  const dess: Klipprad = {
    klipp: { slag: 'rorelse', id: `rorelse-${nr}`, version: 1 }, kort: DEALERNS, namn: `Klipp ${nr + 1}`, granskning: 'godkand', listans: null, valt: true,
    revision: null, fil: null, ...falt, val,
  };
  return { ...rad('ge-kort', DEALERNS.mal, { val }), rad: dess, bilderPerSekund: 50 };
}), TAKT), 'ge-kort.k1');

test('klipp utan förval är inte bortvalda: en variant ensam, ett ogranskat och ett utan val säger utan-forval', () => {
  const bortvalt = { val: 'bortvald', granskning: 'underkand' } as const;
  const [ogranskat, oprovat] = [{ granskning: 'ny', valt: false }, { valt: false }] as const;
  for (const klippen of [[{ val: 'variant' }], [ogranskat], [oprovat], [bortvalt, ogranskat], [bortvalt, { val: 'variant' }]] as const) {
    const ruta = medVal(...klippen);
    assert.deepEqual([halskal(ruta, KRAVS), laget(ruta, KRAVS)], ['utan-forval', 'saknas'], JSON.stringify(klippen));
  }
  // Ett underkänt filmklipp som ingen hann välja är också ett nej.
  for (const klippen of [[bortvalt], [bortvalt, {}], [{ granskning: 'underkand', valt: false }]] as const) {
    assert.deepEqual([halskal(medVal(...klippen), KRAVS), laget(medVal(...klippen), KRAVS)], ['bortvald', 'bortvald'], JSON.stringify(klippen));
  }
  assert.equal(halskal(medVal(ogranskat, { val: 'forval' }), KRAVS), null);
  // Förvalet på en högre nivå går före: klippet finns, bara inte i urvalet.
  const hogre = byggKarta([rad('ge-kort', { kort: 1 }, { niva: 2 }), rad('ge-kort', { kort: 1 }, { val: 'variant' })], TAKT);
  assert.equal(halskal(hitta(hogre, 'ge-kort.k1'), { ...KRAVS, hogstaNiva: 1 }), 'hogre-niva');
});

test('ett inlagt klipp bär dealerns rad och sin egen takt, och ett ur listan bär ingen', () => {
  const [forval, nytt] = medVal({ granskning: 'ny', valt: false }, { val: 'forval', revision: 3 }).vagar[0]!.klipp;
  assert.deepEqual([forval!.rad?.namn, forval!.rad?.revision, forval!.ms, arNytt(forval!)], ['Klipp 2', 3, 1000, false]);
  assert.deepEqual([nytt!.rad?.namn, arNytt(nytt!)], ['Klipp 1', true]);
  assert.ok(KARTAN.every((ruta) => ruta.vagar.every((vag) => vag.klipp.every((klipp) => !('rad' in klipp) && !arNytt(klipp)))));
});

test('rutnätet: platserna och dealern sist, tomt för kort 1 i en ny hand, och resten bredvid', () => {
  const { nat, resten } = rutnatet(KARTAN, 'giv', 2);
  assert.deepEqual(nat?.rader.map(({ plats }) => plats), [1, 2, 3, 4, 5, 6, 7, null]);
  assert.deepEqual(nat?.kolumner, [1, 2, 3, 4, 5, 6, 7]);
  assert.ok(nat?.rader.slice(0, 7).every(({ rutor: [forsta, andra] }) => forsta === null && andra?.mal.hand === 2));
  assert.equal(nat?.rader.at(-1)?.rutor[0]?.id, 'ge-kort.k1');
  assert.ok(KARTAN.every(({ id }) => !/^ge-kort\..*h[234]\.k1$/.test(id)));
  assert.deepEqual(resten.map(({ id }) => id), ['dra-kort', 'titta']);
  assert.deepEqual(rutnatet(KARTAN, 'delning', 1).nat?.kolumner, [2, 3, 4]);
  assert.deepEqual(rutnatet(KARTAN, 'tillbaka', 1).resten.map(({ id }) => id), ['ratta-kort.p1.k1']);
  assert.equal(rutnatet(KARTAN, 'avslut', 1).nat, null);
  // Varje ruta syns någonstans, när alla händer har valts.
  const synliga = STADIER.flatMap((stadium) => [1, 2, 3, 4].flatMap((hand) => {
    const { nat: ett, resten: andra } = rutnatet(KARTAN, stadium, hand);
    return [...andra, ...(ett?.rader.flatMap(({ rutor }) => rutor) ?? [])].flatMap((ruta) => (ruta ? [ruta.id] : []));
  }));
  assert.deepEqual([...new Set(synliga)].sort(), KARTAN.map(({ id }) => id).sort());
});

test('ett hål på en annan hand än den valda sägs, och en hel hand sägs inte ha hål', () => {
  const hander = [1, 2, 3, 4];
  const hela = byggKarta([], TAKT).filter(({ handling }) => handling === 'ge-kort').map(({ mal }) => rad('ge-kort', mal));
  assert.deepEqual(handerMedHal(byggKarta(hela, TAKT), 'giv', hander, ALLT), []);
  const mal: Klippmal = { plats: 5, hand: 3, kort: 2 };
  const arMalet = (en: Schemarad): boolean => JSON.stringify(en.mal) === JSON.stringify(mal);
  assert.deepEqual(handerMedHal(byggKarta(hela.filter((en) => !arMalet(en)), TAKT), 'giv', hander, ALLT), [3]);
  // Bortvalt och för hög nivå är också hål.
  assert.deepEqual(handerMedHal(byggKarta(hela.map((en) => (arMalet(en) ? { ...en, val: 'bortvald' as const } : en)), TAKT), 'giv', hander, ALLT), [3]);
  const hogre = byggKarta(hela.map((en) => (arMalet(en) ? { ...en, niva: 2 as const } : en)), TAKT);
  assert.deepEqual(handerMedHal(hogre, 'giv', hander, { ...ALLT, hogstaNiva: 1 }), [3]);
  // Dealerns kort syns med varje hand, så ett hål där hör inte till någon av dem.
  assert.deepEqual(handerMedHal(byggKarta(hela.filter((en) => en.mal.plats !== undefined), TAKT), 'giv', hander, ALLT), []);
  assert.equal(texten.andraSaknar([3]), 'Det saknas klipp på hand 3.');
  assert.equal(texten.andraSaknar([3, 4]), 'Det saknas klipp på hand 3 och 4.');
});

test('en rad utanför tabellen får en egen ruta som inte krävs, och en okänd handling nekas', () => {
  const rutor = byggKarta([rad('ge-kort', { plats: 1, hand: 1, kort: 8 }), rad('peka', { plats: 1, hand: 2 })], TAKT);
  for (const id of ['ge-kort.p1.h1.k8', 'peka.p1.h2']) assert.deepEqual([hitta(rutor, id).kravs, laget(hitta(rutor, id), ALLT)], [false, 'finns']);
  assert.equal(finns(rutor, KRAVS), 0);
  // De står i platsernas ordning, hur listan än är ordnad.
  const rattningar = byggKarta([2, 7, 1].map((plats) => rad('ratta-kort', { plats, kort: 1 })), TAKT).filter(({ handling }) => handling === 'ratta-kort');
  assert.deepEqual(rattningar.map(({ mal }) => mal.plats), [1, 2, 7]);
  assert.throws(() => byggKarta([{ ...rad('vila', {}), handling: 'okand' }], TAKT), RangeError);
});

test('den läsbara raden går fram och tillbaka, och stadiet står på svenska', () => {
  const ruta = hitta(KARTAN, 'ge-kort.p2.h1.k3');
  const text = raden(ruta, ruta.vagar[0]!, 'lugn');
  assert.equal(text, 'GIV A2.3-P2H1C3-A2.3-lugn');
  assert.deepEqual(tolkaRad(text), { stadium: 'giv', fran: 'A2.3', till: 'A2.3', mal: P2K3, slutord: 'lugn' });
  const erbjudandet = hitta(KARTAN, 'erbjud-forsakring');
  assert.equal(raden(erbjudandet, { id: '', fran: 'A1', till: 'A1', klipp: [] }, null), 'FÖRSÄKRING A1-A1');
});

test('varje handling i kontraktet har rutor, varje mål följer dess regler, och varje namn finns en gång', () => {
  const tom = byggKarta([], TAKT);
  const utan = (Object.keys(HANDLINGAR) as Handling[]).filter((handling) => tom.every((ruta) => ruta.handling !== handling));
  // Hemvägen ingår i given, och en rättning behövs bara när listan har den.
  assert.deepEqual(utan, ['hand-hem', 'ratta-kort']);
  for (const { id, handling, stadium, mal, kravs } of tom) {
    const regler = HANDLINGAR[handling];
    assert.equal(stadium, regler.stadium, id);
    assert.ok(!kravs || regler.kravs, id);
    for (const falt of ['plats', 'hand', 'kort', 'riktning'] as const) {
      if (regler[falt] === 'maste') assert.notEqual(mal[falt], undefined, `${id} saknar ${falt}`);
      if (regler[falt] === 'aldrig') assert.equal(mal[falt], undefined, `${id} har ${falt}`);
    }
  }
  assert.equal(new Set(tom.map(rutnamn)).size, tom.length);
  assert.equal(rutnamn({ handling: 'ge-kort', mal: { plats: 2, hand: 2, kort: 3 } }), 'Kort 3 till plats 2, hand 2');
});

test('varje rad i standard-1 hamnar i precis en ruta, och går att skriva som en läsbar rad', () => {
  const rutor = byggKarta(STANDARD_1, TAKT);
  const iRutorna = rutor.flatMap((ruta) => ruta.vagar.flatMap((vag) => {
    assert.ok(raden(ruta, vag, null).length > 0);
    return vag.klipp.map(({ niva, val }) => JSON.stringify([ruta.handling, ruta.mal, vag.fran, vag.till, niva, val]));
  }));
  assert.deepEqual(iRutorna.sort(), STANDARD_1.map(({ handling, mal, fran, till, niva, val }) => JSON.stringify([handling, mal, fran.namn, till.namn, niva, val])).sort());
});
