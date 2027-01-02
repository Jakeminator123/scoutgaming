import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SKON, VILAN } from '@scout/innehall-rorelser/paket/graf';
import type { Schemarad } from '../format.ts';
import { forLanga, ospelbara, provaSchema, saknas, uppgifter } from '../kontroll.ts';
import { BYTET, schemarad } from './hjalp.ts';

const VILA = schemarad('vila', VILAN, VILAN, 20);
const KORT = { plats: 1, hand: 1, kort: 1 };
const GIV = schemarad('ge-kort', SKON, SKON, 27, {
  mal: KORT,
  kedja: [
    { ...schemarad('drag', SKON, BYTET, 8).kedja[0]! },
    { ...schemarad('kort', BYTET, SKON, 20).kedja[0]! },
  ],
});
const variant = (mer: Partial<Schemarad> = {}): Schemarad => ({ ...VILA, val: 'variant', hurOfta: 'ibland', slutord: 'nickar', ...mer });

test('ett helt schema har inga brister', () => {
  assert.deepEqual(provaSchema([VILA, variant(), variant({ slutord: null, hurOfta: null }), { ...VILA, val: 'bortvald' }, GIV]), []);
  // Nivåerna är öppna uppåt, och en rad får vara lugn.
  assert.deepEqual(provaSchema([{ ...VILA, niva: 5, lugn: true }]), []);
});

test('varje brist har sin mening', () => {
  const [drag, kort] = GIV.kedja as [Schemarad['kedja'][number], Schemarad['kedja'][number]];
  const nyVersion = { ...kort.fran, version: 'en annan' };
  const KALLAN = 'bara en delning tar kortet från en annan hand, och den ska vara lägre än handen som får det';
  const fall: readonly (readonly [Schemarad, string])[] = [
    [{ ...VILA, niva: 0 }, 'nivån ska vara ett heltal från 1'],
    [{ ...VILA, niva: 1.5 }, 'nivån ska vara ett heltal från 1'],
    [{ ...VILA, handling: '', kravs: false }, 'handlingen saknas'],
    [{ ...VILA, mal: { plats: 8 } }, 'platsen ska vara 1 till 7'],
    [{ ...VILA, mal: { plats: 1, hand: 5 } }, 'handen ska vara 1 till 4'],
    [{ ...VILA, mal: { hand: 1 } }, 'en hand kräver en plats'],
    [{ ...VILA, mal: { kort: 0 } }, 'kortets nummer ska vara ett heltal från 1'],
    [{ ...VILA, mal: { plats: 1, hand: 3, franHand: 1 } }, KALLAN],
    [{ ...VILA, handling: 'dela', kravs: false, mal: { plats: 1, hand: 3, franHand: 3 } }, KALLAN],
    [{ ...VILA, kedja: [] }, 'kedjan är tom'],
    [{ ...GIV, kedja: [{ ...drag, start: -1 }, kort] }, 'en bit i kedjan saknar film eller rutor'],
    [{ ...GIV, kedja: [drag, { ...kort, fran: nyVersion }] }, 'bit 2 i kedjan börjar inte där förra biten slutade'],
    [{ ...GIV, fran: VILA.fran }, 'kedjan börjar i en annan ställning än raden'],
    [{ ...GIV, till: VILA.till }, 'kedjan slutar i en annan ställning än raden'],
    [{ ...GIV, rutor: 28 }, 'antalet rutor stämmer inte med kedjan'],
    [{ ...VILA, hurOfta: 'ofta' }, 'hur ofta får bara stå på en variant'],
    [{ ...VILA, slutord: 'nickar' }, 'slutordet får bara stå på en variant'],
    [{ ...VILA, beskrivning: ' ' }, 'beskrivningen saknas'],
    [{ ...VILA, stamning: 'a'.repeat(41) }, 'stämningen får ha högst 40 tecken'],
  ];
  for (const [rad, brist] of fall) assert.deepEqual(provaSchema([rad]), [`Rad 1: ${brist}.`]);
  assert.deepEqual(provaSchema([]), ['Schemat har inga rader.']);
});

test('en väg har högst ett förval, och en variant kräver ett på samma väg', () => {
  assert.deepEqual(provaSchema([VILA, GIV, { ...VILA }]), ['Rad 3: vägen har redan ett förval.']);
  const UTAN = 'en variant kräver ett förval på samma väg';
  assert.deepEqual(provaSchema([variant()]), [`Rad 1: ${UTAN}.`]);
  assert.deepEqual(provaSchema([variant(), { ...VILA, val: 'bortvald' }]), [`Rad 1: ${UTAN}.`]);
  // Samma handling åt ett annat håll är en annan väg.
  assert.deepEqual(provaSchema([variant(), schemarad('vila', VILAN, 'A1.2', 20)]), [`Rad 1: ${UTAN}.`]);
  assert.deepEqual(provaSchema([VILA, variant({ slutord: 'Nickar' })]), ['Rad 2: slutordet ska vara a till z, siffror och bindestreck, högst 40 tecken.']);
});

test('en variant börjar och slutar i samma version av ställningarna som sitt förval', () => {
  const ny = { ...VILA.fran, version: 'en annan' };
  const [bit] = VILA.kedja as [Schemarad['kedja'][number]];
  const BRIST = ['Rad 2: en variant kräver ett förval på samma väg.'];
  assert.deepEqual(provaSchema([VILA, variant({ till: ny, kedja: [{ ...bit, till: ny }] })]), BRIST);
  assert.deepEqual(provaSchema([VILA, variant({ fran: ny, kedja: [{ ...bit, fran: ny }] })]), BRIST);
  // En annan version ger inte plats för ett förval till: då skulle ett klipp kunna sluta där inget annat börjar.
  assert.deepEqual(provaSchema([VILA, { ...VILA, till: ny, kedja: [{ ...bit, till: ny }] }]), ['Rad 2: vägen har redan ett förval.']);
});

test('kravet på en rad är kontraktets, åt båda hållen', () => {
  const FRAN = schemarad('fran-skon', SKON, VILAN, 9, { kravs: false });
  const BRIST = ['Rad 1: kravet stämmer inte med handlingen.'];
  assert.deepEqual(provaSchema([FRAN]), []);
  assert.deepEqual(provaSchema([{ ...VILA, kravs: false }]), BRIST);
  assert.deepEqual(provaSchema([{ ...FRAN, kravs: true }]), BRIST);
});

test('uppgifterna är förvalens mål för hand 1 och för det som inte har någon hand, en gång var', () => {
  const rader = [
    VILA, schemarad('vila', VILAN, 'A1.2', 20), GIV, { ...GIV, till: VILA.till }, { ...GIV, mal: { ...KORT, hand: 2 } },
    { ...GIV, mal: { kort: 3 } }, { ...GIV, mal: { kort: 4 }, val: 'bortvald' as const }, schemarad('samla-in', 'S1', 'S1', 9, { mal: { plats: 2 } }),
    schemarad('dela', VILAN, SKON, 9, { mal: { plats: 1, hand: 2 } }),
  ];
  assert.deepEqual(uppgifter(rader), [
    { handling: 'vila', mal: {} }, { handling: 'ge-kort', mal: KORT }, { handling: 'ge-kort', mal: { kort: 3 } }, { handling: 'samla-in', mal: { plats: 2 } },
  ]);
});

test('saknas pekar ut platsen och kortet, inte bara handlingen', () => {
  const ge = (mal: Schemarad['mal']) => ({ handling: 'ge-kort', mal });
  const ska = [ge(KORT), ge({ ...KORT, plats: 2 }), ge({ kort: 1 }), ge({ kort: 1 }), { handling: 'marker', mal: { plats: 1, riktning: 'ut' as const } }];
  // Fältens ordning i målet spelar ingen roll.
  assert.deepEqual(saknas([ge({ kort: 1, hand: 1, plats: 1 }), { handling: 'marker', mal: { plats: 1, riktning: 'in' } }], ska), [ska[1], ska[2], ska[4]]);
  assert.deepEqual(saknas(ska, ska), []);
});

test('det som krävs går att spela från vilan och tillbaka, och det andra kommer hem, med schemats egna förval', () => {
  const ge = (fran: string, till: string, mal: Schemarad['mal'] = KORT): Schemarad => schemarad('ge-kort', fran, till, 9, { mal });
  const [TILL, FRAN, DRAG] = [schemarad('till-skon', VILAN, SKON, 9), schemarad('fran-skon', SKON, VILAN, 9, { kravs: false }), schemarad('dra-kort', SKON, BYTET, 9)];
  const [UT, PLATS, IN] = [schemarad('samla-in', VILAN, 'S1', 9), schemarad('samla-in', 'S1', 'S1', 9, { mal: { plats: 2 } }), schemarad('samla-in', 'S1', VILAN, 9)];
  const HEM = schemarad('hand-hem', 'A3', SKON, 9, { mal: KORT, kravs: false });
  const fri = (fran: string, till: string, handling = 'titta', mal: Schemarad['mal'] = {}): Schemarad => schemarad(handling, fran, till, 9, { mal, kravs: false });
  const DELA = fri(VILAN, 'S2', 'dela', { plats: 1, hand: 2 });
  const uppgift = ({ handling, mal }: Schemarad) => ({ handling, mal });
  const hel = [VILA, TILL, FRAN, DRAG, GIV, UT, PLATS, IN];
  const utan = (bort: Schemarad): readonly Schemarad[] => hel.filter((rad) => rad !== bort);
  const fall: Readonly<Record<string, readonly [readonly Schemarad[], readonly Schemarad[]]>> = {
    'hela schemat': [hel, []],
    'handen kommer inte hem från skon': [utan(FRAN), [GIV]],
    'handen kommer inte till skon': [utan(TILL), [DRAG, GIV]],
    'insamlingen börjar aldrig': [utan(UT), [PLATS, IN]],
    'insamlingen slutar aldrig': [utan(IN), [UT, PLATS]],
    'kortet läggs men handen blir kvar': [[...utan(GIV), ge(BYTET, 'A3')], [GIV]],
    'en egen väg hem från kortet': [[...utan(GIV), ge(BYTET, 'A3'), HEM], []],
    'kortet går hem själv, men inte handen vid skon': [[VILA, TILL, DRAG, ge(BYTET, VILAN)], [GIV]],
    'vägen hem är bortvald': [[...utan(FRAN), { ...FRAN, val: 'bortvald' }], [GIV]],
    'vägen hem börjar i en annan version av skon': [[...utan(FRAN), { ...FRAN, fran: { ...FRAN.fran, version: 'en annan' } }], [GIV]],
    'vilan går bara till en annan ställning': [[...utan(VILA), schemarad('vila', VILAN, 'A1.2', 9), schemarad('vila', 'A1.2', VILAN, 9)], [VILA]],
    'inget börjar i vilan': [[GIV, fri(SKON, SKON)], [GIV, fri(SKON, SKON)]],
    'det som inte krävs kommer hem från skon': [[...hel, fri(VILAN, SKON)], []],
    'det som inte krävs har ingen väg hem': [[...hel, fri('S2', 'S2')], [fri('S2', 'S2')]],
    'det som inte krävs går inte att nå, men kommer hem': [[...hel, fri('S2', VILAN)], []],
    'ett av två förval för samma sak stannar': [[...hel, fri(VILAN, VILAN), fri(VILAN, 'S2')], [fri(VILAN, 'S2')]],
    'en delning till hand 2 stannar': [[...hel, DELA], [DELA]],
    'en delning till hand 2 har en egen väg hem': [[...hel, DELA, fri('S2', SKON, 'hand-hem', DELA.mal)], []],
    'det som inte krävs stannar bara när det är ett förval': [[...hel, { ...fri('S2', 'S2'), val: 'bortvald' }], []],
  };
  for (const [vad, [rader, vantat]] of Object.entries(fall)) {
    const namnen = (alla: readonly { handling: string; mal: object }[]) => new Set(alla.map((en) => JSON.stringify([en.handling, en.mal])));
    assert.deepEqual(namnen(ospelbara(rader)), namnen(vantat.map(uppgift)), vad);
  }
});

test('en giv till skon eller handbytet ryms i kortets tid, och en ruta till är för mycket', () => {
  // 25 bilder i sekunden: 1000 ms är precis 25 rutor.
  const tider = { ledMs: 10_000, kortMs: 1000 };
  const ge = (till: string, rutor: number, mer: Partial<Schemarad> = {}): Schemarad => schemarad('ge-kort', SKON, till, rutor, { mal: KORT, ...mer });
  for (const till of [SKON, BYTET]) {
    assert.deepEqual(forLanga([ge(till, 25)], tider, 25), []);
    assert.deepEqual(forLanga([ge(till, 26)], tider, 25), [ge(till, 26)]);
  }
  // En giv till vilan eller till kortet mäts inte här, och en bortvald spelas aldrig.
  assert.deepEqual(forLanga([ge(VILAN, 99), ge('A3', 99), ge(SKON, 99, { val: 'bortvald' })], tider, 25), []);
});

test('vägen till skon, vändningen och delningen ryms var för sig i ledtiden', () => {
  const tider = { ledMs: 1000, kortMs: 1 };
  for (const handling of ['till-skon', 'vand-kort', 'dela']) {
    assert.deepEqual(forLanga([schemarad(handling, VILAN, SKON, 25)], tider, 25), [], handling);
    assert.equal(forLanga([schemarad(handling, VILAN, SKON, 26), schemarad(handling, VILAN, SKON, 26, { val: 'variant' })], tider, 25).length, 2, handling);
  }
  assert.deepEqual(forLanga([schemarad('vila', VILAN, VILAN, 999)], tider, 25), []);
});
