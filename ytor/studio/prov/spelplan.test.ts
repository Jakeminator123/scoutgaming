// Korten i varje ruta av de egna klippen. Planen vet inget om filmen, så provet behöver ingen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Fyrhorning, KortId } from '@scout/innehall-bord/format';
import type { Bordsbild, Bordskort } from '@scout/visning-scen3d';
import { kortfoljderna, planera, type Planklipp, valoren } from '../spelplan.ts';

const TOMT: readonly Bordskort[] = [];
const idn = ({ kort }: Pick<Bordsbild, 'kort'>): string => kort.map(({ id }) => id).join(' ');
const klippet = (nytt: Partial<Planklipp>): Planklipp => ({ rutor: 20, handling: null, plats: null, slutar: null, kortfoljder: [], spar: null, ...nytt });
const giv = (lagger: KortId, rutor: readonly [number, number] = [0, 11]): Planklipp => klippet({ handling: 'ge-kort', kortfoljder: [{ rutor, lagger }] });
const klart = (id: KortId): Bordskort => ({ id, motiv: valoren(id) });

test('kortet läggs exakt i släpprutan, och i klippets sista ruta när den är okänd', () => {
  const uppgifter = { handling: 'ge-kort', plats: 4, hand: 1, kort: 1, rutor: 20 } as const;
  for (const [slappruta, vantad] of [[11, 11], [0, 0], [null, 19]] as const) {
    const { kort, efter } = planera([klippet({ handling: 'ge-kort', kortfoljder: kortfoljderna({ ...uppgifter, slappruta }) })], TOMT);
    if (vantad > 0) assert.equal(idn(kort(0, vantad - 1)), '', `ruta ${vantad - 1}`);
    assert.deepEqual(kort(0, vantad).kort, [klart('P4H1C1')]);
    assert.deepEqual(efter, [klart('P4H1C1')]);
  }
  // Ett känt klipp som inte rör något kort ändrar inget, och ett okänt inte heller.
  assert.deepEqual(kortfoljderna({ ...uppgifter, handling: 'hand-hem', slappruta: 3 }), []);
  assert.equal(planera([klippet({})], [klart('DC1')]).efter[0]!.id, 'DC1');
});

test('i skarvrutan ligger samma kort i båda klippen, och bilden är samma objekt så länge inget har ändrats', () => {
  const { kort } = planera([giv('P1H1C1'), giv('DC1'), klippet({ handling: 'vila' })], TOMT);
  const forsta = kort(0, 0);
  for (let ruta = 1; ruta < 11; ruta++) assert.equal(kort(0, ruta), forsta);
  const efterEtt = kort(0, 11);
  assert.notEqual(efterEtt, forsta);
  // Klippets sista ruta är nästa klipps första, och spelaren hoppar över den andra av dem.
  for (const [led, ruta] of [[0, 19], [1, 0], [1, 1], [1, 10]] as const) assert.equal(kort(led, ruta), efterEtt, `${led}:${ruta}`);
  assert.equal(idn(kort(1, 11)), 'P1H1C1 DC1');
  assert.equal(kort(2, 0), kort(1, 19));
  assert.equal(kort(2, 19), kort(1, 11));
  // Svaret beror bara på led och ruta, i vilken ordning de än frågas: en film som hänger och hoppar ger samma kort.
  assert.equal(kort(0, 3), forsta);
});

test('det dolda kortet är dolt tills det vänds, och ett taget kort är borta från följdens första ruta och behåller sin valör', () => {
  const tittar = klippet({ rutor: 61, handling: 'titta', kortfoljder: [{ rutor: [1, 39], tar: 'DC2', lagger: 'DC2' }] });
  const vander = { ...tittar, handling: 'vand-kort' };
  const { kort, efter } = planera([giv('DC2'), tittar, vander], TOMT);
  const dolt = { kort: [{ id: 'DC2', motiv: null }] };
  assert.deepEqual([kort(0, 11), kort(1, 0)], [dolt, dolt]);
  assert.deepEqual([kort(1, 1), kort(1, 38)], [{ kort: [] }, { kort: [] }]);
  assert.deepEqual([kort(1, 39), kort(2, 0)], [dolt, dolt]);
  assert.deepEqual([kort(2, 1).kort, efter], [[], [klart('DC2')]]);
  // Delas DC2 en gång till är det dolt igen, och det gamla är borta medan dealern kommer med det nya.
  const igen = planera([giv('DC2')], efter);
  assert.deepEqual([igen.kort(0, 0), igen.kort(0, 11)], [{ kort: [] }, dolt]);

});

test('en delning flyttar det andra kortet från handen närmast före, till hand 2, 3 och 4, och inget annat kort rörs', () => {
  for (const hand of [2, 3, 4] as const) {
    // Varje tidigare hand ligger med två kort, som i spelet.
    const ligger = ([1, 2, 3] as const).filter((nr) => nr < hand).flatMap((nr) => [klart(`P3H${nr}C1`), klart(`P3H${nr}C2`)]);
    const flyttat = ligger.at(-1)!;
    const kvar = ligger.slice(0, -1);
    const dela = klippet({ handling: 'dela', plats: 3, kortfoljder: kortfoljderna({ handling: 'dela', plats: 3, hand, kort: null, slappruta: 9, rutor: 20 }) });
    const { kort, efter } = planera([dela], ligger);
    assert.deepEqual(kort(0, 8).kort, kvar, `hand ${hand}, på väg`);
    assert.deepEqual(efter, [...kvar, { id: `P3H${hand}C1`, motiv: flyttat.motiv }], `hand ${hand}`);
  }
  // Ett klipp som säger en annan hand tar kortet ur den.
  const ettan = kortfoljderna({ handling: 'dela', plats: 3, hand: 3, franHand: 1, kort: null, slappruta: 9, rutor: 20 });
  assert.deepEqual(ettan, [{ rutor: [0, 9], tar: 'P3H1C2', lagger: 'P3H3C1' }]);
});

test('insamlingen tar bara platsens kort, och allt som är kvar när dealern går hem', () => {
  const ligger = (['P2H1C1', 'P2H2C1', 'P5H1C1', 'DC1'] as const).map(klart);
  const samla = (plats: Planklipp['plats'], slutar: string): Planklipp => klippet({ handling: 'samla-in', plats, slutar });
  const { kort, efter } = planera([samla(null, 'S1'), samla(2, 'S1'), samla(null, 'A1')], ligger);
  assert.equal(idn(kort(1, 18)), 'P2H1C1 P2H2C1 P5H1C1 DC1');
  assert.deepEqual([idn(kort(1, 19)), idn(kort(2, 18))], ['P5H1C1 DC1', 'P5H1C1 DC1']);
  assert.deepEqual(efter, []);
});

test('ett kortspår visar kortet på väg fram till släpprutan, dealerns andra utan valör, och 48 platser har var sin valör', () => {
  const horn = (x: number): Fyrhorning => [[x, 0, 0], [x + 1, 0, 0], [x + 1, 0, 1], [x, 0, 1]];
  const spar = { form: 1, bilderPerSekund: 30, drag: [{ nr: 1, rutor: [null, horn(1), horn(2), horn(3), horn(4)] }] } as const;
  for (const [plats, id, motiv] of [[4, 'P4H1C1', valoren('P4H1C1')], [null, 'DC2', null]] as const) {
    const uppgifter = { handling: 'ge-kort', plats, hand: plats && 1, kort: plats ? 1 : 2, slappruta: 3, rutor: 5 } as const;
    const { kort } = planera([klippet({ rutor: 5, handling: 'ge-kort', kortfoljder: kortfoljderna(uppgifter, spar), spar })], TOMT);
    assert.deepEqual(kort(0, 0), { kort: [] });
    assert.deepEqual(kort(0, 2), { kort: [], losa: [{ horn: horn(2), motiv }] });
    // Från släpprutan ligger kortet på sin plats, också om spåret fortsätter.
    for (const ruta of [3, 4]) assert.deepEqual(kort(0, ruta), { kort: [{ id, motiv }] });
  }
  const platser = ([1, 2, 3, 4, 5, 6, 7] as const).flatMap((plats) => ([1, 2, 3, 4, 5, 6] as const).map((nr) => `P${plats}H1C${nr}` as const));
  const alla = [...platser, 'DC1', 'DC2', 'DC3', 'DC4', 'DC5', 'DC6'] as const;
  assert.equal(new Set(alla.map((id) => Object.values(valoren(id)).join(''))).size, alla.length);
});
