// Ett dubbeltryck träffar aldrig knappen som just kom, fokus tappas aldrig till sidan, och en dialog täcker aldrig Försök igen.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bordsfas } from '../bordsvy.ts';
import {
  bordetTarEmot, byttaPlats, dialogEfter, type Dialoglage, type Dialogval, fokusEfter, harFler, harMer, knappnyckel, type Knappyta, nyDialog, oppnaKnappar, SPARR_MS, tarEmot,
} from '../fokus.ts';
import type { Kommandolage } from '../spela.ts';
import type { Konsolbild } from '../tryck.ts';

test('ett pektryck på en knapp som kom där en annan stod väntar i 400 ms, men tangentbordet hålls inte tillbaka', () => {
  assert.equal(SPARR_MS, 400);
  for (const [nu, tar] of [[1000, false], [1399, false], [1400, true], [9000, true]] as const) {
    assert.equal(tarEmot({ pekare: true, bytt: 1000, nu }), tar, `${nu - 1000} ms`);
    assert.equal(tarEmot({ pekare: false, bytt: 1000, nu }), true);
  }
  assert.equal(tarEmot({ pekare: true, bytt: -Infinity, nu: 0 }), true, 'en knapp som aldrig har bytt plats');
});

test('när scenen kommer eller faller tar konsolen emot direkt, och bara rutorna väntar. Ett dialogbyte gäller båda', () => {
  const tar = (iRutan: boolean, nu: number, { scenbyte = -Infinity, dialogbyte = -Infinity }, pekare = true): boolean => bordetTarEmot({ pekare, iRutan, scenbyte, dialogbyte, nu });
  const [scenen, dialogen, bada] = [{ scenbyte: 1000 }, { dialogbyte: 1000 }, { scenbyte: 1000, dialogbyte: 1300 }];
  assert.deepEqual([tar(false, 1000, scenen), tar(true, 1000, scenen), tar(true, 1000 + SPARR_MS - 1, scenen), tar(true, 1000 + SPARR_MS, scenen)], [true, false, false, true]);
  assert.deepEqual([tar(false, 1000, dialogen), tar(true, 1000, dialogen), tar(false, 1000 + SPARR_MS, dialogen)], [false, false, true]);
  assert.deepEqual([tar(false, 1000 + SPARR_MS, bada), tar(true, 1000 + SPARR_MS, bada)], [false, false], 'det senaste bytet gäller');
  assert.equal(tar(true, 1000, bada, false), true, 'tangentbordet hålls aldrig tillbaka');
});

test('spärren gäller knappen som täcker en annans plats, också till en del, och ingen annan', () => {
  const yta = (nyckel: string, x: number, y = 0): Knappyta => ({ nyckel, x, y, b: 100, h: 44 });
  const fore = [yta('hit', 0), yta('stand', 108)];
  assert.deepEqual(byttaPlats(fore, [yta('nasta', 0), yta('lamna', 216)]), ['nasta']);
  assert.deepEqual(byttaPlats(fore, [yta('nasta', 60)]), ['nasta'], 'halva knappen');
  assert.deepEqual(byttaPlats(fore, [yta('lamna', 0, 44)]), [], 'raden under, kant mot kant');
  assert.deepEqual(byttaPlats(fore, fore), [], 'ingen har flyttat');
  assert.deepEqual(byttaPlats(fore, [yta('stand', 0)]), ['stand'], 'en knapp som gled in på grannens plats');
  assert.deepEqual(byttaPlats([], fore), []);
});

const TOM: Konsolbild = {
  rutor: [], marker: [], drag: [], angra: false, upprepa: false, redo: false, nasta: false, lamna: false, sido: { pp: [], tp: [] }, alla: [], insatsruta: null,
  rensa: false, dubblaInsatsen: false, forsakra: null, pafyllning: null, paus: false,
};

test('fokus går till Ta kort, annars till den första öppna knappen', () => {
  const satsar = oppnaKnappar({ ...TOM, marker: [{ mark: 100, valbar: false }, { mark: 500, valbar: true }], angra: true, redo: true, rensa: true, lamna: true });
  assert.deepEqual(satsar, ['mark-500', 'angra', 'redo', 'fler', 'mer'], 'en stängd mark är inte öppen, och Rensa och Lämna bordet ligger i dialogerna');
  assert.equal(fokusEfter('nasta', satsar), 'mark-500');
  assert.equal(fokusEfter('redo', oppnaKnappar({ ...TOM, drag: ['stand', 'hit'] })), 'hit');
  assert.equal(fokusEfter('stand', oppnaKnappar({ ...TOM, nasta: true, lamna: true })), 'nasta');
  assert.equal(fokusEfter('stand', oppnaKnappar(TOM)), null);
});

test('en knapp som kommer tillbaka efter ett avbrott får sitt fokus igen: Stanna blir aldrig Ta kort', () => {
  assert.equal(fokusEfter('stand', ['hit', 'stand']), 'stand');
});

/** De sju som binder pengar, tar bort något eller öppnar en dialog. */
const SJU = ['ja', 'double', 'split', 'rensa', 'fler', 'mer', 'lamna'];

test('de sju knapparna får aldrig fokus av sig själva, så ett andra Enter dubblar, delar, försäkrar eller lämnar aldrig', () => {
  for (const nyckel of SJU) {
    for (const forsvann of ['', 'redo', 'stand', 'nasta', 'mark-500']) assert.equal(fokusEfter(forsvann, [nyckel]), null, `${forsvann} till ${nyckel}`);
    assert.equal(fokusEfter('redo', [nyckel, 'stand']), 'stand', nyckel);
  }
  assert.equal(fokusEfter('stand', SJU), null, 'inte heller när bara de finns');
  for (const nyckel of ['ja', 'double', 'split', 'rensa', 'lamna']) {
    assert.equal(fokusEfter(nyckel, ['hit', 'stand', nyckel]), null, `${nyckel} är tillbaka vid nästa hand, och fokus väntar`);
    assert.equal(fokusEfter(nyckel, ['hit', 'stand']), 'hit', `utan ${nyckel}`);
  }
  for (const nyckel of ['fler', 'mer']) assert.equal(fokusEfter(nyckel, ['hit', nyckel]), nyckel, 'men den som själv gick dit får vara kvar');
});

test('försäkringsfrågan ger fokus åt Nej, med och utan Ja', () => {
  for (const ja of [true, false]) {
    const finns = oppnaKnappar({ ...TOM, forsakra: { belopp: 2_500, ja }, paus: true });
    assert.deepEqual(finns, [...(ja ? ['ja'] : []), 'nej', 'mer']);
    for (const forsvann of ['', 'redo', 'stand']) assert.equal(fokusEfter(forsvann, finns), 'nej');
  }
});

const MARK = [{ mark: 500, valbar: false }];

test('Fler val och Mer finns när minst ett av deras val finns, så att Rensa går att nå också efter Redo', () => {
  for (const val of [{ rensa: true }, { dubblaInsatsen: true }, { alla: MARK }, { sido: { pp: MARK, tp: [] } }, { sido: { pp: [], tp: MARK } }]) {
    assert.deepEqual([harFler({ ...TOM, ...val }), harMer({ ...TOM, ...val })], [true, false], JSON.stringify(val));
  }
  for (const val of [{ pafyllning: 0 }, { paus: true }, { lamna: true }]) {
    assert.deepEqual([harFler({ ...TOM, ...val }), harMer({ ...TOM, ...val })], [false, true], JSON.stringify(val));
  }
  assert.deepEqual([harFler(TOM), harMer(TOM)], [false, false]);
});

test('varje knapp i konsolen och dialogerna har ett eget namn', () => {
  const namn = [
    ...(['mark', 'alla'] as const).map((slag) => knappnyckel({ slag, mark: 500 })), ...(['pp', 'tp'] as const).map((falt) => knappnyckel({ slag: 'sido', falt, mark: 500 })),
    ...(['hit', 'stand', 'double', 'split'] as const).map((drag) => knappnyckel({ slag: 'drag', drag })), ...[true, false].map((ja) => knappnyckel({ slag: 'forsakra', ja })),
    ...(['angra', 'upprepa', 'redo', 'nasta', 'lamna', 'rensa', 'dubblaInsatsen', 'pafyllning', 'paus'] as const).map((slag) => knappnyckel({ slag })),
  ];
  assert.equal(new Set(namn).size, 19, namn.join(' '));
});

const ALLT: Konsolbild = { ...TOM, sido: { pp: MARK, tp: MARK }, rensa: true, pafyllning: 100_000, paus: true, lamna: true };
const LEDIG: Kommandolage = { lage: 'ledig', nej: null }, SKICKAR: Kommandolage = { lage: 'skickar', tryck: { slag: 'rensa' } };
const nekat = (vag: 'lobby' | null): Kommandolage => ({ lage: 'ledig', nej: { kod: 'LIMITS', vag } });
const VALEN: readonly Dialogval[] = ['fler', 'mer', 'paus'];
type Andrat = { fas?: Bordsfas; konsol?: Konsolbild; kommando?: Kommandolage; ansluten?: boolean };
const efter = (oppen: Dialoglage | null, { fas = 'insats', konsol = ALLT, kommando = LEDIG, ansluten = true }: Andrat = {}): Dialoglage | null =>
  dialogEfter(oppen, { bild: { fas, konsol }, kommando, ansluten });

test('en dialog stängs när valet försvinner, anslutningen bryts, svaret är osäkert eller ett nej har en väg ut', () => {
  assert.equal(efter(null), null, 'inget öppnas av sig självt');
  for (const val of VALEN) {
    const oppen = nyDialog(val, 'insats');
    assert.equal(efter(oppen), oppen, `${val} ligger kvar, som samma objekt`);
    for (const [vad, andrat] of [
      ['valet', { konsol: TOM }], ['anslutningen', { ansluten: false }], ['osäkert', { kommando: { lage: 'osakert', vag: null } }], ['en väg ut', { kommando: nekat('lobby') }],
    ] as const) assert.equal(efter(oppen, andrat), null, `${val}: ${vad}`);
  }
  assert.equal(efter(nyDialog('paus', 'insats'), { konsol: { ...ALLT, paus: false } }), null, 'pausen gäller redan, fast Mer finns kvar');
});

test('en dialog stängs när ett nytt insatsfönster öppnar, men inte när insatserna stänger', () => {
  for (const val of VALEN) {
    for (const fas of ['insats', 'utan_plats', 'fullt'] as const) {
      const iRundan = efter(nyDialog(val, 'insats'), { fas: 'given' });
      assert.equal(iRundan?.val, val, 'rundan börjar');
      assert.equal(efter(iRundan, { fas: 'min_tur' }), iRundan);
      assert.equal(efter(iRundan, { fas }), null, `${val}: nästa fönster, ${fas}`);
    }
  }
});

test('trycket i en dialog: Mer och pausfrågan stängs när det gick fram, Fler val ligger kvar, och ett nej visas i den', () => {
  for (const val of VALEN) {
    const tryckt: Dialoglage = { ...nyDialog(val, 'insats'), svar: 'vantar' };
    assert.equal(efter(tryckt, { kommando: SKICKAR }), tryckt, `${val} väntar på svaret`);
    assert.equal(efter(tryckt)?.val ?? null, val === 'fler' ? val : null, `${val}: gick fram`);
    const nej = efter(tryckt, { kommando: nekat(null) });
    assert.deepEqual([nej?.val, nej?.svar], [val, 'nej']);
    assert.equal(efter(nej, { kommando: nekat(null) }), nej, 'nejet ligger kvar');
    assert.deepEqual(efter(nej), nyDialog(val, 'insats'), 'nejet gick ut, och dialogen är som ny');
  }
  assert.equal(efter(nyDialog('mer', 'insats'), { kommando: nekat(null) })?.svar, null, 'ett nej från bordet hör inte till dialogen');
});
