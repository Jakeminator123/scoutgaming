// Regeln för kartans högerruta. En ny knapp får ett fall här som säger var den hamnar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Klippval } from '@scout/innehall-rorelsescheman/format';
import { createElement } from 'react';
import type { Klipprad } from '../../../../klippvalsrutter.ts';
import { rita } from '../../../../prov/rita.ts';
import { justera } from '../../../../texter/justera.ts';
import type { Spelunderlag } from '../dockscen.ts';
import { type Flyttlista, flyttlistan, hogerruta, type Knapp, type Listhandelse, merOppnas, type Ordning, vagenAttVisa } from '../hogerruta.ts';
import type { Klipp, Ruta, Vag } from '../karta.ts';

const KORTET = { handling: 'ge-kort', mal: { plats: 2, hand: 1, kort: 1 }, fran: 'A2.3', till: 'A2.3' } as const;
const BITEN = { film: 1, fran: 'A2.3', till: 'A2.3', forsta: 1, sista: 50 };
let nr = 0;
const klipp = (val: Klippval, falt: Partial<Klipp> = {}): Klipp =>
  ({ id: `klipp#${++nr}`, val, hurOfta: null, slutord: null, niva: 1, ms: 2000, metod: 'rorelse', tagning: [BITEN], ...falt });
/** Ett klipp som är inlagt hos dealern. Listans har en fil, och ett eget har ingen. */
function inlagt(val: Klippval, rad: Partial<Klipprad> = {}): Klipp {
  const eget = rad.fil === null;
  const hela: Klipprad = {
    klipp: { slag: 'rorelse', id: `rorelse-${nr}`, version: 1 }, kort: KORTET, namn: `Klipp ${nr}`, granskning: 'godkand', val,
    listans: eget ? null : 'forval', valt: true, revision: null, fil: 'ge-kort.p2.h1.k1.A2.3-A2.3', ...rad,
  };
  return klipp(val, { metod: hela.klipp.slag === 'film' ? 'film' : 'rorelse', tagning: eget ? [] : [BITEN], rad: hela });
}
const nytt = (rad: Partial<Klipprad> = {}): Klipp => inlagt('bortvald', { granskning: 'ny', valt: false, fil: null, ...rad });
const film = (val: Klippval, granskning: Klipprad['granskning']): Klipp =>
  inlagt(val, { klipp: { slag: 'film', id: `film-${nr}` }, granskning, fil: null, valt: granskning !== 'ny' });

function ordningen(klippen: readonly Klipp[], lage: { justerar?: boolean; harSpar?: boolean; harDirektiv?: boolean } = {}): Ordning {
  const vag = { id: 'vagen', fran: 'A2.3', till: 'A2.3', klipp: klippen };
  const ruta: Ruta = { id: 'ge-kort.p2.h1.k1', stadium: 'giv', handling: 'ge-kort', mal: KORTET.mal, kravs: true, vagar: klippen.length > 0 ? [vag] : [] };
  return hogerruta({ ruta, vag: klippen.length > 0 ? vag : null, justerar: false, harSpar: true, harDirektiv: false, ...lage });
}
/** Platserna utan klippet som spelas, som har ett eget prov. */
const platserna = ({ spelas: _spelas, ...platser }: Ordning) => platser;
const knapparna = ({ fylld, bredvid, mer }: Ordning): readonly Knapp[] => [...(fylld ? [fylld] : []), ...bredvid, ...mer];

test('ett hål har ingen knapp, också när Justera är begärt', () => {
  for (const justerar of [false, true]) assert.deepEqual(platserna(ordningen([], { justerar })), { lage: 'hal', fylld: null, bredvid: [], mer: [] });
});

test('ett hål har direktivet och ingen fylld knapp, också när Justera är begärt, och utan dealer finns inget att skriva på', () => {
  for (const justerar of [false, true]) {
    assert.deepEqual(platserna(ordningen([], { justerar, harDirektiv: true })), { lage: 'hal', fylld: null, bredvid: ['direktiv'], mer: [] });
    assert.ok(!knapparna(ordningen([], { justerar, harDirektiv: false })).includes('direktiv'));
  }
});

test('varje läge med alla delar på plats: direktivet står sist bredvid, och aldrig i Justera', () => {
  const med = { harDirektiv: true };
  assert.deepEqual(platserna(ordningen([inlagt('forval'), nytt()], med)),
    { lage: 'nytt', fylld: 'godkann', bredvid: ['underkann', 'valen', 'spela', 'direktiv'], mer: ['justera', 'tagningen', 'flytta'] });
  assert.deepEqual(platserna(ordningen([inlagt('forval'), inlagt('variant')], med)),
    { lage: 'granskat', fylld: 'spela', bredvid: ['valen', 'direktiv'], mer: ['justera', 'tagningen', 'flytta'] });
  assert.deepEqual(platserna(ordningen([film('forval', 'godkand'), film('bortvald', 'underkand')], med)),
    { lage: 'granskat', fylld: null, bredvid: ['valen', 'godkann', 'direktiv'], mer: ['underkann-igen', 'flytta'] });
  assert.deepEqual(platserna(ordningen([inlagt('forval')], { ...med, justerar: true })), { lage: 'justera', fylld: null, bredvid: [], mer: [] });
});

test('direktivet är aldrig fyllt och flyttar ingen annan knapp', () => {
  for (const klippen of [[], [klipp('forval')], [inlagt('bortvald')], [nytt()], [film('forval', 'godkand')], [film('bortvald', 'ny')], [film('bortvald', 'underkand')]]) {
    const [utan, med] = [false, true].map((harDirektiv) => platserna(ordningen(klippen, { harDirektiv })));
    assert.deepEqual(med, { ...utan, bredvid: [...utan!.bredvid, 'direktiv'] });
  }
});

test('ett klipp som inte är inlagt går att spela som förut, men har inga val', () => {
  assert.deepEqual(platserna(ordningen([klipp('forval')])), { lage: 'granskat', fylld: 'spela', bredvid: [], mer: ['justera', 'tagningen'] });
});

test('bara granskade klipp: Spela är fylld och valen står bredvid, också när allt är bortvalt', () => {
  const ratt = { lage: 'granskat', fylld: 'spela', bredvid: ['valen'], mer: ['justera', 'tagningen', 'flytta'] };
  assert.deepEqual(platserna(ordningen([inlagt('forval'), inlagt('variant')])), ratt);
  // En egen rörelse som är bortvald är underkänd, men går att välja igen. Ett bortvalt klipp justeras inte.
  assert.deepEqual(platserna(ordningen([inlagt('bortvald'), inlagt('bortvald', { granskning: 'underkand', fil: null })])), { ...ratt, mer: ['tagningen', 'flytta'] });
});

test('ett nytt klipp: Godkänn är fylld, Underkänn och Spela är det inte, och listans klipp går att välja bredvid', () => {
  assert.deepEqual(platserna(ordningen([inlagt('forval'), nytt(), nytt()])),
    { lage: 'nytt', fylld: 'godkann', bredvid: ['underkann', 'valen', 'spela'], mer: ['justera', 'tagningen', 'flytta'] });
  // Bara det nya: inget att välja förrän det är godkänt, och ingen fil att spela.
  assert.deepEqual(platserna(ordningen([nytt()])), { lage: 'nytt', fylld: 'godkann', bredvid: ['underkann'], mer: [] });
  assert.deepEqual(ordningen([klipp('forval'), nytt()]).bredvid, ['underkann', 'spela']);
});

test('ett underkänt filmklipp går att godkänna men inte att välja, och då är inget fyllt', () => {
  assert.deepEqual(platserna(ordningen([film('bortvald', 'underkand')])), { lage: 'granskat', fylld: null, bredvid: ['godkann'], mer: [] });
  assert.deepEqual(ordningen([film('forval', 'godkand'), film('bortvald', 'underkand')]).bredvid, ['valen', 'godkann']);
  assert.deepEqual(platserna(ordningen([film('bortvald', 'ny'), film('bortvald', 'underkand')])), { lage: 'nytt', fylld: 'godkann', bredvid: ['underkann'], mer: [] });
});

test('Spela gäller det nya klippet när det har en egen fil, annars kortets första, och aldrig ett klipp utan fil', () => {
  const [listans, medFil] = [inlagt('forval'), nytt({ fil: 'egen-fil' })];
  for (const [vad, klippen, vantat] of [
    ['bara granskade', [listans, inlagt('variant')], listans], ['nytt utan fil', [listans, nytt()], listans],
    ['nytt med fil', [listans, nytt(), medFil, nytt({ fil: 'nasta-fil' })], medFil], ['förvalet utan fil', [inlagt('forval', { fil: null }), medFil], medFil],
    ['ingen fil alls', [inlagt('forval', { fil: null }), nytt()], null], ['hål', [], null],
  ] as const) {
    const svaret = ordningen(klippen);
    assert.equal(svaret.spelas, vantat, vad);
    assert.equal(knapparna(svaret).includes('spela'), vantat !== null, vad);
  }
});

test('ett godkänt filmklipp går att underkänna igen under Mer, också bredvid ett nytt, men en dockas rörelse gör det inte', () => {
  assert.deepEqual(platserna(ordningen([film('forval', 'godkand')])), { lage: 'granskat', fylld: null, bredvid: ['valen'], mer: ['underkann-igen', 'flytta'] });
  assert.deepEqual(platserna(ordningen([film('forval', 'godkand'), film('bortvald', 'ny')])),
    { lage: 'nytt', fylld: 'godkann', bredvid: ['underkann', 'valen'], mer: ['underkann-igen', 'flytta'] });
  for (const klippen of [[film('bortvald', 'underkand')], [inlagt('forval')], [klipp('forval')]]) assert.ok(!ordningen(klippen).mer.includes('underkann-igen'));
});

test('listans vägar som dealern inte har klipp på ligger under Mer, vilken väg som än visas, och utan egna klipp är ingen av dem annan', () => {
  const vag = (id: string, ...klippen: readonly Klipp[]): Vag => ({ id, fran: 'A2.3', till: 'A2.3', klipp: klippen });
  const mer = (visas: number, ...vagar: readonly Vag[]) =>
    hogerruta({ ruta: { id: 'ge-kort.p2.h1.k1', stadium: 'giv', handling: 'ge-kort', mal: KORTET.mal, kravs: true, vagar }, vag: vagar[visas]!, justerar: false, harSpar: true, harDirektiv: false })
      .mer.includes('andra-vagar');
  const [listans, hennes] = [vag('listans', klipp('forval')), vag('hennes', inlagt('forval'))];
  assert.deepEqual([mer(0, listans, hennes), mer(1, listans, hennes)], [true, true]);
  assert.deepEqual([mer(0, listans, vag('till', klipp('forval'))), mer(0, hennes, vag('till', nytt())), mer(0, hennes)], [false, false, false]);
});

test('Justera öppnas bara för en rörelse med spår, och är då det enda läget', () => {
  const begart = { justerar: true, harSpar: true };
  const oppet = { lage: 'justera', fylld: null, bredvid: [], mer: [] };
  assert.deepEqual(platserna(ordningen([klipp('forval')], begart)), oppet);
  assert.deepEqual(platserna(ordningen([inlagt('forval'), nytt()], begart)), oppet);
  // Utan spår står knappen kvar och säger att det kommer.
  const utan = ordningen([klipp('forval')], { ...begart, harSpar: false });
  assert.deepEqual([utan.lage, utan.mer], ['granskat', ['justera', 'tagningen']]);
  for (const [vad, klippen] of [['film', [film('forval', 'godkand')]], ['bortvald', [klipp('bortvald')]], ['hål', []]] as const) {
    const svaret = ordningen(klippen, begart);
    assert.notEqual(svaret.lage, 'justera', vad);
    assert.ok(!knapparna(svaret).includes('justera'), vad);
  }
});

test('ett flyttat klipp justeras ur sitt eget spår, aldrig ur spåret som hör till kortets egen väg', async () => {
  // .tsx går att läsa först när rita.ts är laddad.
  const { Hogerruta } = await import('../hogerruta.tsx');
  const vag = { id: 'vagen', fran: 'A2.3', till: 'A2.3', klipp: [inlagt('forval', { fil: 'ratta-kort.p2.h1.k1.A2.3-A2.3' })] };
  const ruta: Ruta = { id: 'ge-kort.p2.h1.k1', stadium: 'giv', handling: 'ge-kort', mal: KORTET.mal, kravs: true, vagar: [vag] };
  const spelas = { bordsfil: '/bord.glb', dockfiler: '/docka/' } as Spelunderlag;
  const kanOppnas = (spar: string): boolean => {
    const html = rita(createElement(Hogerruta, { ruta, rutor: [ruta], urval: { bara: 'allt', hogstaNiva: null }, spelas, medSpar: [spar], dealerId: 'dockan', skrivna: [], onRor() {}, onTillKartan() {} }));
    assert.ok(html.includes(justera.knapp));
    return new RegExp(`<button[^>]*>${justera.knapp}</button>`).test(html);
  };
  assert.deepEqual([kanOppnas('ratta-kort.p2.h1.k1.A2.3-A2.3'), kanOppnas('ge-kort.p2.h1.k1.A2.3-A2.3')], [true, false]);
});

test('ett eget förval utan fil går varken att spela eller justera, för då hade listans rörelse visats', () => {
  const klippen = [inlagt('forval', { fil: null }), inlagt('variant')];
  for (const justerar of [false, true]) {
    assert.deepEqual(platserna(ordningen(klippen, { justerar })), { lage: 'granskat', fylld: null, bredvid: ['valen'], mer: ['tagningen', 'flytta'] });
  }
});

test('kortet stannar på dealerns väg när allt där är bortvalt, och utan egna klipp är det den första som förut', () => {
  const vag = (id: string, ...klippen: readonly Klipp[]): Vag => ({ id, fran: 'A2.3', till: 'A2.3', klipp: klippen });
  const visad = (...vagar: readonly Vag[]) =>
    vagenAttVisa({ id: 'ge-kort.p2.h1.k1', stadium: 'giv', handling: 'ge-kort', mal: KORTET.mal, kravs: true, vagar }, { bara: 'kravs', hogstaNiva: null })?.id;
  const listans = vag('listans', klipp('forval'));
  for (const val of ['forval', 'variant', 'bortvald'] as const) assert.equal(visad(listans, vag('hennes', inlagt(val))), 'hennes', val);
  assert.equal(visad(vag('bortvald', inlagt('bortvald')), listans, vag('forval', inlagt('forval'))), 'forval');
  assert.deepEqual([visad(vag('bortvald', klipp('bortvald')), listans), visad()], ['listans', undefined]);
});

test('varje knapp står på exakt en plats, och bara ett nytt klipp fyller Godkänn', () => {
  const sorter = [
    klipp('forval'), klipp('bortvald'), inlagt('forval'), inlagt('forval', { fil: null }), inlagt('bortvald'), nytt(), film('forval', 'godkand'), film('bortvald', 'ny'),
    film('bortvald', 'underkand'),
  ];
  const sedda = new Set<Knapp>();
  for (const a of sorter) {
    for (const b of [null, ...sorter]) {
      for (const [justerar, harSpar] of [[false, false], [false, true], [true, false], [true, true]] as const) {
        const klippen = b ? [a, b] : [a];
        const svaret = ordningen(klippen, { justerar, harSpar });
        const alla = knapparna(svaret);
        assert.equal(new Set(alla).size, alla.length, alla.join());
        assert.equal(svaret.fylld === 'godkann', svaret.lage === 'nytt');
        assert.ok(svaret.lage === 'justera' || (svaret.lage === 'nytt') === klippen.some(({ rad }) => rad?.granskning === 'ny'));
        for (const knapp of alla) sedda.add(knapp);
      }
    }
  }
  // Andra vägar kräver en ruta med flera och har sitt eget prov ovan.
  assert.deepEqual([...sedda].sort(), ['flytta', 'godkann', 'justera', 'spela', 'tagningen', 'underkann', 'underkann-igen', 'valen']);
});

test('Flytta till … ligger sist under Mer när ett klipp går att välja, aldrig fylld, och aldrig för ett nytt, ett underkänt eller ett som inte är inlagt', () => {
  for (const [vad, klippen] of [['godkänt', [inlagt('forval')]], ['bortvalt', [inlagt('bortvald')]], ['bredvid ett nytt', [nytt(), inlagt('variant')]], ['godkänd film', [film('forval', 'godkand')]]] as const) {
    const svaret = ordningen(klippen, { harDirektiv: true });
    assert.equal(svaret.mer.at(-1), 'flytta', vad);
    assert.ok(svaret.fylld !== 'flytta' && !svaret.bredvid.includes('flytta'), vad);
    assert.ok([svaret.fylld].filter(Boolean).length <= 1, vad);
  }
  for (const [vad, klippen] of [['nytt', [nytt()]], ['underkänd film', [film('bortvald', 'underkand')]], ['ny film', [film('bortvald', 'ny')]], ['inte inlagt', [klipp('forval')]], ['hål', []]] as const) {
    assert.ok(!knapparna(ordningen(klippen)).includes('flytta'), vad);
  }
  // I Justera finns bara lägets egna knappar.
  assert.ok(!knapparna(ordningen([inlagt('forval')], { justerar: true })).includes('flytta'));
});

test('handtaget öppnar listan Flytta till … varje gång, och en stängd Mer stänger listan', () => {
  // Det som hogerruta.tsx gör med läget: Mer ska synas när en lista är öppen, och öppnas när merOppnas säger det.
  const merlage = ({ klipp, bett }: Flyttlista) => ({ oppen: klipp !== null, bett });
  let lage: Flyttlista = { klipp: null, bett: 0 };
  /** Sant när Mer öppnas av händelsen. */
  const hander = (hande: Listhandelse): boolean => {
    const forra = lage;
    lage = flyttlistan(lage, hande);
    return merOppnas(merlage(forra), merlage(lage));
  };
  assert.equal(hander({ slag: 'handtag', klipp: 'klipp 2' }), true);
  assert.equal(lage.klipp, 'klipp 2');
  // Mer stängs för hand: listan är stängd, så kartan lyser inte längre för klippet, och Mer öppnas inte av sig själv.
  assert.equal(hander({ slag: 'mer-stangd' }), false);
  assert.equal(lage.klipp, null);
  // Samma handtag igen öppnar den på nytt.
  assert.equal(hander({ slag: 'handtag', klipp: 'klipp 2' }), true);
  assert.equal(lage.klipp, 'klipp 2');
  // Också när samma klipp redan är valt, till exempel när Mer hålls öppen av något annat där inne: varje tryck ber om listan igen.
  const [forra, nu] = [lage, flyttlistan(lage, { slag: 'handtag', klipp: 'klipp 2' })];
  assert.equal(nu.klipp, 'klipp 2');
  assert.notEqual(nu.bett, forra.bett);
  assert.equal(merOppnas({ oppen: true, bett: forra.bett }, { oppen: true, bett: nu.bett }), true);
  lage = nu;
  // Knappen i listan stänger och öppnar den utan att röra Mer, som redan är öppen. Inget annat öppnar den.
  assert.equal(hander({ slag: 'knapp', klipp: null }), false);
  assert.equal(lage.klipp, null);
  assert.equal(merOppnas({ oppen: true, bett: 3 }, { oppen: true, bett: 3 }), false);
  assert.equal(merOppnas({ oppen: true, bett: 3 }, { oppen: false, bett: 3 }), false);
  // Justera som just har stängts öppnar Mer en gång.
  assert.equal(merOppnas({ oppen: false, bett: 3 }, { oppen: true, bett: 3 }), true);
});
