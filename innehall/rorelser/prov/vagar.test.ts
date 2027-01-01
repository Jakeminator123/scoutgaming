// Tabellen över vägarna, rad för rad.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Framrakning, type Hal, type Skal, type Vag, vagarna, type Vagsvar } from '../vagar.ts';

const [HAR, KALLA] = [{ id: 'rorelsen', version: 2 }, { id: 'kallan', version: 5 }];
const GAR: Framrakning = { lage: 'gar', ur: KALLA };
/** Ett hål på en docka som går att göra rörelser för, och där servern har räknat fram en rörelse. */
const HAL: Hal = { slag: 'docka', hand: 1, kanGoras: true, rorelse: null, framrakning: GAR };
const INGA: Vagsvar = { vagar: [], stangda: [] };
const alla = (skal: Skal): Vagsvar => ({ vagar: [], stangda: (['gor-klar', 'rakna-fram', 'ladda-upp-rorelse'] as const).map((vag) => ({ vag, skal })) });
const SENARE = { vag: 'ladda-upp-rorelse', skal: 'kommer-senare' } as const;

const TABELLEN: readonly (readonly [vad: string, hal: Partial<Hal>, svar: Vagsvar])[] = [
  ['en filmdealer får bara ladda upp film', { slag: 'film' }, { vagar: [{ vag: 'ladda-upp-film', ur: null }], stangda: [] }],
  ['en filmdealer, också i hand 3', { slag: 'film', hand: 3, kanGoras: false, framrakning: null }, { vagar: [{ vag: 'ladda-upp-film', ur: null }], stangda: [] }],
  ['dockan kan inte göras', { kanGoras: false }, alla('gar-inte-att-gora')],
  ['dockan kan inte göras, och rörelsen finns', { kanGoras: false, rorelse: { ...HAR, bakad: false } }, alla('gar-inte-att-gora')],
  ['hand 3', { hand: 3 }, alla('star-kvar')],
  ['hand 4', { hand: 4, framrakning: null }, alla('star-kvar')],
  ['rörelsen finns men är inte bakad', { rorelse: { ...HAR, bakad: false } }, { vagar: [{ vag: 'gor-klar', ur: HAR }], stangda: [] }],
  ['rörelsen är bakad', { rorelse: { ...HAR, bakad: true } }, INGA],
  ['rörelsen är bakad på en docka som inte kan göras', { kanGoras: false, rorelse: { ...HAR, bakad: true } }, INGA],
  ['rörelsen saknas, och framräkningen går', {}, { vagar: [{ vag: 'rakna-fram', ur: KALLA }], stangda: [SENARE] }],
  ['hand 2', { hand: 2 }, { vagar: [{ vag: 'rakna-fram', ur: KALLA }], stangda: [SENARE] }],
  ['utan hand', { hand: null }, { vagar: [{ vag: 'rakna-fram', ur: KALLA }], stangda: [SENARE] }],
  ['ingen källa är prövad', { framrakning: null }, { vagar: [], stangda: [{ vag: 'rakna-fram', skal: 'ingen-kalla' }, SENARE] }],
  ...(['ingen-kalla', 'nar-inte', 'sparen-saknas', 'saker-pa-bordet'] as const).map((skal) =>
    [`framräkningen går inte: ${skal}`, { framrakning: { lage: 'gar-inte', skal } }, { vagar: [], stangda: [{ vag: 'rakna-fram', skal }, SENARE] }] as const),
];

test('varje hål får sina vägar och skälen för de andra', () => {
  for (const [vad, hal, svar] of TABELLEN) assert.deepEqual(vagarna({ ...HAL, ...hal }), svar, vad);
});

test('ingen väg står två gånger, och en docka får aldrig ladda upp film', () => {
  const rorelser = [null, { ...HAR, bakad: false }, { ...HAR, bakad: true }];
  const framrakningar: readonly (Framrakning | null)[] = [null, GAR, { lage: 'gar-inte', skal: 'nar-inte' }];
  for (const slag of ['docka', 'film'] as const) for (const hand of [null, 1, 2, 3, 4]) for (const kanGoras of [true, false]) {
    for (const rorelse of rorelser) for (const framrakning of framrakningar) {
      const hal: Hal = { slag, hand, kanGoras, rorelse, framrakning };
      const { vagar, stangda } = vagarna(hal);
      const namn: Vag[] = [...vagar, ...stangda].map(({ vag }) => vag);
      assert.equal(new Set(namn).size, namn.length, JSON.stringify(hal));
      assert.ok(vagar.length <= 1, JSON.stringify(hal));
      assert.equal(namn.includes('ladda-upp-film'), slag === 'film', JSON.stringify(hal));
    }
  }
});
