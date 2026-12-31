import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Fyrhorning } from '@scout/innehall-bord/format';
import type { Filmklipp, Uppgiftsfil } from '../format.ts';
import { overTaket, provaKlipp, provaUppgiftsfil } from '../kontroll.ts';
import { KLIPP } from './provklipp.ts';

const HORN: Fyrhorning = [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]];

/** Varje ändring ska ge just en brist, och den ska handla om rätt sak. */
function nekar(fall: readonly (readonly [andring: object, brist: RegExp])[]): void {
  for (const [andring, brist] of fall) {
    const brister = provaKlipp({ ...KLIPP, ...andring });
    assert.equal(brister.length, 1, `${JSON.stringify(andring)}: ${brister.join(' ')}`);
    assert.match(brister[0]!, brist);
  }
}

test('ett helt klipp godkänns, också utan det som får vara tomt', () => {
  assert.deepEqual(provaKlipp(KLIPP), []);
  const tomt = { plats: null, hand: null, kort: null, tagning: null, rorelse: null, handbyte: null, slappruta: null };
  assert.deepEqual(provaKlipp({ ...KLIPP, ...tomt }), []);
  assert.deepEqual(provaKlipp({ ...KLIPP, riktning: 'in', gjordUr: { klipp: 'klipp-2', satt: 'baklanges' } }), []);
  assert.equal(provaKlipp(null).length, 1);
});

test('varje fält har databasens gränser', () => {
  nekar([
    [{ plats: 8 }, /platsen/],
    [{ hand: 5 }, /handen/],
    [{ kort: 0 }, /kortets nummer/],
    [{ riktning: 'upp' }, /riktningen/],
    [{ handling: 'x'.repeat(81) }, /handlingen/],
    [{ fran: { namn: 'x'.repeat(41), version: 'v1' } }, /Ankaret i början: namnet/],
    [{ till: { namn: 'A1' } }, /Ankaret i slutet: versionen/],
    [{ rutor: 0, handbyte: null, slappruta: null }, /antalet rutor/],
    [{ bilderPerSekund: 29.97 }, /bilder per sekund/],
    [{ metod: 'annan' }, /metoden/],
    [{ genomskinlighet: 'webm' }, /genomskinligheten/],
    [{ generation: '' }, /generationen/],
    [{ kamera: 'x'.repeat(41) }, /kameran/],
    [{ rattighet: 'ja' }, /rättigheten/],
    [{ granskning: 'ja' }, /granskningen/],
    [{ bild: { bredd: 1152.5, hojd: 960 } }, /Bilden: bredden/],
    [{ utsnitt: { x: 0, y: 0, bredd: 0, hojd: 960 } }, /Utsnittet: bredden/],
  ]);
  for (const falt of Object.keys(KLIPP)) {
    const { [falt as keyof Filmklipp]: _bort, ...resten } = KLIPP;
    assert.notDeepEqual(provaKlipp(resten), [], `${falt} får inte utelämnas`);
  }
});

test('rutorna ligger i klippet, och i ordning', () => {
  nekar([
    [{ slappruta: 48 }, /släpprutan finns inte/],
    [{ slappruta: -1 }, /släpprutan ska vara/],
    [{ handbyte: 48 }, /handbytets ruta finns inte/],
    [{ tagning: { forsta: 5, sista: 4 } }, /Tagningen: sista/],
    [{ tagning: { forsta: 5 } }, /Tagningen: sista rutan/],
    [{ rorelse: { ...KLIPP.rorelse, sista: -1 } }, /Rörelsen: sista/],
    [{ rorelse: { ...KLIPP.rorelse, forsta: 60 } }, /Rörelsen: sista rutan kommer före/],
    [{ rorelse: { ...KLIPP.rorelse, version: undefined } }, /Rörelsen: versionen/],
  ]);
  assert.deepEqual(provaKlipp({ ...KLIPP, slappruta: 47, handbyte: 0, tagning: { forsta: 5, sista: 5 } }), []);
});

test('bara en genererad film har kvalitet, och den har det alltid', () => {
  for (const metod of ['genererad-dockfilm', 'genererad-ankarbild']) {
    assert.deepEqual(provaKlipp({ ...KLIPP, metod, kvalitet: 'prov' }), []);
    nekar([[{ metod }, /ska ha en kvalitet/]]);
  }
  for (const metod of ['docka-filmad', 'filmad-person']) nekar([[{ metod, kvalitet: 'slutlig' }, /bara en genererad/]]);
});

test('ursprunget är helt eller inget alls, och aldrig klippet självt', () => {
  nekar([
    [{ gjordUr: { klipp: 'klipp-2' } }, /Ursprunget: sättet/],
    [{ gjordUr: { satt: 'baklanges' } }, /Ursprunget: källans id/],
    [{ gjordUr: { klipp: KLIPP.id, satt: 'baklanges' } }, /sig självt/],
  ]);
});

test('en valör, en person och en filadress nekas, var de än står', () => {
  nekar([
    [{ valor: 'K' }, /"valor" får inte finnas/],
    [{ person: 'x' }, /"person" får inte finnas/],
    [{ fil: 'klipp.mp4' }, /"fil" får inte finnas/],
    [{ rorelse: { ...KLIPP.rorelse, valor: 'K' } }, /Rörelsen: "valor"/],
  ]);
  const spar = { form: 1, bilderPerSekund: 24, drag: [{ nr: 1, rutor: Array(48).fill(null).with(3, HORN) }] } as const;
  const hel: Uppgiftsfil = { klipp: KLIPP, spar };
  assert.deepEqual(provaUppgiftsfil(hel), []);
  assert.deepEqual(provaUppgiftsfil({ klipp: KLIPP, spar: null }), []);
  const fel: readonly (readonly [unknown, RegExp])[] = [
    [[], /Uppgiftsfilen/],
    [{ klipp: KLIPP }, /kortspåret saknas/],
    [{ ...hel, valor: 'K' }, /"valor"/],
    [{ ...hel, klipp: { ...KLIPP, plats: 9 } }, /platsen/],
    [{ ...hel, spar: { ...spar, bilderPerSekund: 30 } }, /samma som klippets/],
    [{ ...hel, spar: { ...spar, drag: [{ ...spar.drag[0], valor: 'K' }] } }, /Kort 1 i kortspåret: "valor"/],
    [{ ...hel, spar: { ...spar, drag: [{ nr: 2, rutor: spar.drag[0].rutor }] } }, /numret/],
    [{ ...hel, spar: { ...spar, drag: [{ nr: 1, rutor: spar.drag[0].rutor.slice(1) }] } }, /rutorna ska vara 48/],
    [{ ...hel, spar: { ...spar, drag: [{ nr: 1, rutor: spar.drag[0].rutor.with(5, [[0, 0, 0]] as never) }] } }, /rutorna ska vara 48/],
  ];
  for (const [fil, brist] of fel) assert.match(provaUppgiftsfil(fil).join(' '), brist);
});

test('masken räknas in i telefonens tak', () => {
  const over = (bredd: number, hojd: number, genomskinlighet: 'gron' | 'mask') => overTaket({ bild: { bredd, hojd }, genomskinlighet });
  assert.equal(over(1152, 960, 'mask'), false);
  assert.equal(over(1728, 972, 'mask'), true);
  assert.equal(over(1728, 972, 'gron'), false);
  // 64 gånger 136 makroblock är precis taket, och en punkt till blir en rad till.
  assert.equal(over(1024, 2176, 'gron'), false);
  assert.equal(over(1024, 2177, 'gron'), true);
});
