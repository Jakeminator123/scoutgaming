// Regeln för kartans högerruta. En ny knapp får ett fall här som säger var den hamnar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Klippval } from '@scout/innehall-rorelsescheman/format';
import { createElement } from 'react';
import type { Klippfilm, Klipprad } from '../../../../klippvalsrutter.ts';
import { rita } from '../../../../prov/rita.ts';
import { justera } from '../../../../texter/justera.ts';
import { kartan as ord } from '../../../../texter/kartan.ts';
import { klippval } from '../../../../texter/klippval.ts';
import type { Spelunderlag } from '../dockscen.ts';
import type { Filmunderlag } from '../filmscen.ts';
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
const film = (val: Klippval, granskning: Klipprad['granskning'], filmen: Klippfilm | null = null): Klipp =>
  inlagt(val, { klipp: { slag: 'film', id: `film-${nr}` }, granskning, fil: null, valt: granskning !== 'ny', film: filmen });
const SKON = { namn: 'A2.3', version: '1' } as const;
/** Filmen med sin adress. Utan tagning har klippet kommit på ett annat sätt än ur en kapad film. */
const medFilm = (tagning: string | null = 'tagning-1'): Klippfilm => ({
  handling: 'ge-kort', plats: 2, hand: 1, kort: 1, riktning: null, fran: SKON, till: SKON, rutor: 61, bilderPerSekund: 30, bild: { bredd: 960, hojd: 540 },
  utsnitt: { x: 0, y: 0, bredd: 960, hojd: 540 }, genomskinlighet: 'mask', handbyte: null, slappruta: 45,
  film: `filmklipp/${++nr}/film.webm`, spar: `filmklipp/${nr}/spar.json`, tagning,
});

/** Hos en egen docka: rörelsen är inte färdig för henne. Listans går att välja ändå, och ett eget gör det inte. */
const ogjortListans = (val: Klippval = 'forval'): Klipp => inlagt(val, { fil: null, listans: 'forval', ofardig: { jobb: null } });
const ogjortEget = (): Klipp => nytt({ ofardig: { jobb: null } });

function ordningen(klippen: readonly Klipp[], lage: { justerar?: boolean; harSpar?: boolean; harDirektiv?: boolean; bestall?: boolean } = {}): Ordning {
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

test('på ett hål är Beställ den fyllda knappen när dealern är en docka, före direktivet, och aldrig på ett kort som har klipp', () => {
  for (const justerar of [false, true]) {
    assert.deepEqual(platserna(ordningen([], { justerar, bestall: true, harDirektiv: true })), { lage: 'hal', fylld: 'bestall', bredvid: ['direktiv'], mer: [] });
  }
  assert.deepEqual(platserna(ordningen([], { bestall: false, harDirektiv: true })), { lage: 'hal', fylld: null, bredvid: ['direktiv'], mer: [] });
  for (const klippen of [[inlagt('forval')], [nytt()], [ogjortEget()], [inlagt('bortvald')]]) assert.ok(!knapparna(ordningen(klippen, { bestall: true })).includes('bestall'));
});

test('Gör klar finns för ett klipp som inte är färdigt: fylld när inget går att spela, annars bredvid, och aldrig före Godkänn', () => {
  // Inget på kortet går att spela: Gör klar är det enda att göra.
  assert.deepEqual(platserna(ordningen([ogjortListans()])), { lage: 'granskat', fylld: 'gor-klar', bredvid: ['valen'], mer: ['flytta'] });
  assert.deepEqual(platserna(ordningen([ogjortEget()], { harDirektiv: true })), { lage: 'granskat', fylld: 'gor-klar', bredvid: ['direktiv'], mer: [] });
  // Något går att spela: då är det Spela som är fylld.
  assert.deepEqual(platserna(ordningen([inlagt('forval'), ogjortEget()])), { lage: 'granskat', fylld: 'spela', bredvid: ['valen', 'gor-klar'], mer: ['justera', 'tagningen', 'flytta'] });
  // Ett nytt färdigt klipp ska granskas först.
  assert.deepEqual(platserna(ordningen([nytt({ fil: 'eget' }), ogjortListans()])), { lage: 'nytt', fylld: 'godkann', bredvid: ['underkann', 'valen', 'spela', 'gor-klar'], mer: ['tagningen', 'flytta'] });
  for (const klippen of [[inlagt('forval')], [nytt()], [inlagt('forval', { fil: null })]]) assert.ok(!knapparna(ordningen(klippen)).includes('gor-klar'));
});

test('ett eget klipp som inte är färdigt går varken att granska, välja eller spela, också när det står ensamt', () => {
  const ensamt = ordningen([ogjortEget()]);
  assert.deepEqual([ensamt.lage, ensamt.spelas, knapparna(ensamt)], ['granskat', null, ['gor-klar']]);
  // Bredvid listans färdiga klipp: valen gäller det, och kortet är inte nytt.
  const bredvid = ordningen([inlagt('forval'), ogjortEget()]);
  assert.deepEqual([bredvid.lage, bredvid.fylld, bredvid.spelas?.rad?.ofardig], ['granskat', 'spela', undefined]);
  assert.ok(!knapparna(bredvid).some((knapp) => knapp === 'godkann' || knapp === 'underkann'));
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

test('Gör om står bredvid för ett nytt och ett underkänt filmklipp, under Mer för ett godkänt, och bara när klippet har en tagning', () => {
  assert.deepEqual(platserna(ordningen([film('bortvald', 'ny', medFilm())])),
    { lage: 'nytt', fylld: 'godkann', bredvid: ['spela-film', 'underkann', 'gor-om'], mer: ['om-filen'] });
  assert.deepEqual(platserna(ordningen([film('bortvald', 'underkand', medFilm())])),
    { lage: 'granskat', fylld: 'spela-film', bredvid: ['godkann', 'gor-om'], mer: ['om-filen'] });
  assert.deepEqual(platserna(ordningen([film('forval', 'godkand', medFilm())])),
    { lage: 'granskat', fylld: 'spela-film', bredvid: ['valen'], mer: ['underkann-igen', 'gor-om-godkant', 'om-filen', 'flytta'] });
  // Ett nytt bredvid det som redan gäller: var sin väg tillbaka.
  const bada = ordningen([film('forval', 'godkand', medFilm()), film('bortvald', 'ny', medFilm('tagning-2'))]);
  assert.deepEqual([bada.bredvid, bada.mer, bada.spelas], [['spela-film', 'underkann', 'gor-om', 'valen'], ['underkann-igen', 'gor-om-godkant', 'om-filen', 'flytta'], null]);
  for (const granskning of ['ny', 'godkand', 'underkand'] as const) {
    for (const filmen of [null, medFilm(null)]) {
      const alla = knapparna(ordningen([film('bortvald', granskning, filmen)]));
      assert.ok(!alla.some((knapp) => knapp.startsWith('gor-om')), granskning);
      // Utan adress finns inget att spela och inga mått att visa.
      assert.deepEqual([alla.includes('spela-film'), alla.includes('om-filen')], [filmen !== null, filmen !== null], granskning);
    }
  }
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
  for (const [vad, klippen] of [['film', [film('forval', 'godkand')]], ['film med adress', [film('forval', 'godkand', medFilm())]], ['bortvald', [klipp('bortvald')]], ['hål', []]] as const) {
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

test('en filmdealers klipp spelas som film, säger när filmen inte kan visas, och Gör om leder till rätt dealer och tagning', async () => {
  const { Hogerruta } = await import('../hogerruta.tsx');
  const { Filmkarta } = await import('../filmruta.tsx');
  const underlag = { filer: '/filmer', bordsfil: '/bord.glb' } as Filmunderlag;
  const rutan = (klippen: Klipp | readonly Klipp[], filmkartan: Filmunderlag | null, iGraStudio = false): string => {
    const vag = { id: 'vagen', fran: 'A2.3', till: 'A2.3', klipp: [klippen].flat() };
    const ruta: Ruta = { id: 'ge-kort.p2.h1.k1', stadium: 'giv', handling: 'ge-kort', mal: KORTET.mal, kravs: true, vagar: [vag] };
    return rita(createElement(Filmkarta, { underlag: filmkartan, iGraStudio }, createElement(Hogerruta, {
      ruta, rutor: [ruta], urval: { bara: 'allt', hogstaNiva: null }, spelas: null, medSpar: [], dealerId: 'dealern-1', skrivna: [], onRor() {}, onTillKartan() {},
    })));
  };
  const spela = new RegExp(`<button[^>]*>${ord.spela}</button>`);
  const lankar = (html: string): readonly string[] => [...html.matchAll(/href="([^"]*\/tagning\?[^"]*)"/g)].map(([, adress]) => adress!.replaceAll('&amp;', '&'));

  const ny = rutan(film('bortvald', 'ny', medFilm('tagning-7')), underlag);
  assert.ok(spela.test(ny) && !ny.includes(ord.filmenInteHar) && !ny.includes(ord.filmenSaknas));
  const [adressen, ...fler] = lankar(ny).map((adress) => new URL(adress, 'https://studion.test'));
  assert.deepEqual([Object.fromEntries(adressen!.searchParams), adressen!.hash, fler], [{ dealer: 'dealern-1', tagning: 'tagning-7' }, '#strecken', []]);
  // Måtten ligger hopfällda, och vägen i lagret skrivs aldrig ut.
  assert.ok(ny.includes(ord.omFilen) && ny.includes('960 × 540 punkter') && ny.includes('61 bilder'));
  assert.ok(!ny.includes('filmklipp/'));

  const utanLager = rutan(film('bortvald', 'ny', medFilm()), null);
  assert.ok(!spela.test(utanLager) && utanLager.includes(ord.filmenInteHar));
  for (const granskning of ['ny', 'godkand', 'underkand'] as const) {
    const utan = rutan(film('forval', granskning), underlag);
    assert.ok(!spela.test(utan) && utan.includes(ord.filmenSaknas), granskning);
  }
  const godkant = rutan(film('forval', 'godkand', medFilm()), underlag);
  assert.ok(godkant.indexOf(klippval.gorOmRad) > godkant.indexOf('<details'));
  assert.equal(lankar(godkant).length, 1);
  // Ett nytt och ett underkänt säger vad man ska göra utan att Mer öppnas.
  for (const granskning of ['ny', 'underkand'] as const) {
    const html = rutan(film('bortvald', granskning, medFilm()), underlag);
    assert.ok(html.includes(klippval.gorOmRad) && html.indexOf(klippval.gorOmRad) < html.indexOf('<details'), granskning);
  }

  // Varje klipp på kortet går att se innan någon svarar: knappen står på raden, före Godkänn, och säger vilket klipp den gäller.
  const spelaNamn = (html: string): readonly (string | undefined)[] =>
    html.split('<li').slice(1).map((rad) => new RegExp(`<button[^>]*aria-label="([^"]*)"[^>]*>${ord.spela}</button>`).exec(rad.split(`>${klippval.godkann}<`)[0]!)?.[1]);
  for (const tva of [
    [film('bortvald', 'ny', medFilm()), film('bortvald', 'ny', medFilm('tagning-2'))],
    [film('forval', 'godkand', medFilm()), film('variant', 'godkand', medFilm()), film('bortvald', 'underkand', medFilm())],
  ]) {
    assert.deepEqual(spelaNamn(rutan(tva, underlag)).toSorted(), tva.map(({ rad }) => ord.spelaKlippet(rad!.namn)).toSorted());
  }

  // Det som är valt spelas inte i Grå studio förrän en godkänd version av dealern har det, och då ska inget säga något annat.
  const valt = [film('forval', 'godkand', medFilm()), film('variant', 'godkand', medFilm())];
  const [utanStudio, medStudio] = [rutan(valt, underlag), rutan(valt, underlag, true)];
  assert.ok(utanStudio.includes(ord.filmenSpelasInte) && !utanStudio.includes(ord.tillGraStudio) && !utanStudio.includes(ord.filmenSpelas));
  for (const lofte of [klippval.forklaring, klippval.lagen.forval, klippval.lagen.variant]) assert.ok(!utanStudio.includes(lofte) && medStudio.includes(lofte), lofte);
  assert.ok(medStudio.includes(ord.tillGraStudio) && medStudio.includes(ord.filmenSpelas) && !medStudio.includes(ord.filmenSpelasInte));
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
    film('bortvald', 'underkand'), film('forval', 'godkand', medFilm()), film('bortvald', 'ny', medFilm()), film('bortvald', 'underkand', medFilm(null)),
    ogjortListans(), ogjortListans('bortvald'), ogjortEget(),
  ];
  const skaGranskas = ({ rad }: Klipp): boolean => rad?.granskning === 'ny' && !(rad.ofardig && rad.listans === null);
  const sedda = new Set<Knapp>();
  for (const a of sorter) {
    for (const b of [null, ...sorter]) {
      for (const [justerar, harSpar] of [[false, false], [false, true], [true, false], [true, true]] as const) {
        const klippen = b ? [a, b] : [a];
        const svaret = ordningen(klippen, { justerar, harSpar, bestall: true });
        const alla = knapparna(svaret);
        assert.equal(new Set(alla).size, alla.length, alla.join());
        assert.equal(svaret.fylld === 'godkann', svaret.lage === 'nytt');
        assert.ok(svaret.lage === 'justera' || (svaret.lage === 'nytt') === klippen.some(skaGranskas));
        // Gör klar finns precis när något på kortet inte är färdigt, och fyller aldrig knappen när något går att spela.
        assert.ok(svaret.lage === 'justera' || alla.includes('gor-klar') === klippen.some(({ rad }) => rad?.ofardig));
        assert.ok(svaret.fylld !== 'gor-klar' || svaret.spelas === null);
        assert.ok(!alla.includes('bestall'));
        for (const knapp of alla) sedda.add(knapp);
      }
    }
  }
  // Andra vägar kräver en ruta med flera och har sitt eget prov ovan.
  assert.deepEqual([...sedda].sort(),
    ['flytta', 'godkann', 'gor-klar', 'gor-om', 'gor-om-godkant', 'justera', 'om-filen', 'spela', 'spela-film', 'tagningen', 'underkann', 'underkann-igen', 'valen']);
});

test('Flytta till … ligger sist under Mer när ett klipp går att välja, aldrig fylld, och aldrig för ett nytt, ett underkänt eller ett som inte är inlagt', () => {
  for (const [vad, klippen] of [
    ['godkänt', [inlagt('forval')]], ['bortvalt', [inlagt('bortvald')]], ['bredvid ett nytt', [nytt(), inlagt('variant')]], ['godkänd film', [film('forval', 'godkand')]],
    // Efter Gör om och filmens mått, som också ligger under Mer.
    ['godkänd film ur en tagning', [film('forval', 'godkand', medFilm())]],
  ] as const) {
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
