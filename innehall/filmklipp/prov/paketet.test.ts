import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MATT } from '@scout/innehall-bord/matt';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { iFoljd, motas } from '../foljd.ts';
import { klippUrPaketet, type Paketklipp } from '../paketet.ts';

/** Filmerna som ger ett kort till en plats, från handbytet till nästa handbyte. */
const GIVAR = LISTA.rader.filter(({ handling, fran, till, mal }) => handling === 'ge-kort' && fran === 'A2M' && till === 'A2M' && mal?.plats);

test('en film i listan ger sitt mål, sina ankare och var kortet läggs', () => {
  const rad = GIVAR[0]!;
  const klipp = klippUrPaketet(rad.avtryck)!;
  const { version } = LISTA.poser.A2M!;
  assert.deepEqual([klipp.handling, klipp.plats, klipp.hand, klipp.kort, klipp.riktning], ['ge-kort', rad.mal!.plats, rad.mal!.hand, rad.mal!.kort, null]);
  assert.deepEqual([klipp.fran, klipp.till], [{ namn: 'A2M', version }, { namn: 'A2M', version }]);
  assert.ok(klipp.kortfoljder.some(({ lagger }) => lagger === `P${rad.mal!.plats}H${rad.mal!.hand}C${rad.mal!.kort}`));
  assert.equal(klipp.rutor, rad.rutor);
  // Dealerns kort har varken plats eller hand.
  const dealerns = LISTA.rader.find(({ handling, mal }) => handling === 'ge-kort' && mal && !mal.plats)!;
  assert.deepEqual([klippUrPaketet(dealerns.avtryck)!.plats, klippUrPaketet(dealerns.avtryck)!.hand], [null, null]);
});

test('varje film är grön, i hela kamerans bild och ur paketets generation, och de möts', () => {
  const klipp = klippUrPaketet(GIVAR[0]!.avtryck)!;
  const { bredd, hojd } = MATT.kamera.bild;
  assert.deepEqual(klipp.utsnitt, { x: 0, y: 0, bredd, hojd });
  assert.deepEqual([klipp.bild, klipp.bilderPerSekund, klipp.genomskinlighet], [LISTA.bild, LISTA.bilderPerSekund, 'gron']);
  assert.equal(klipp.generation.length, 16);
  assert.ok(KVITTO.paket.startsWith(klipp.generation));
  assert.ok(GIVAR.length > 1);
  assert.deepEqual(iFoljd(GIVAR.map(({ avtryck }) => klippUrPaketet(avtryck)!)).utanfor, []);
});

test('ett okänt avtryck och en otolkad film ger null', () => {
  for (const avtryck of ['0'.repeat(64), '', 'toString']) assert.equal(klippUrPaketet(avtryck), null);
  const otolkad = LISTA.rader.find(({ handling }) => handling === undefined);
  if (otolkad) assert.equal(klippUrPaketet(otolkad.avtryck), null);
});

/** Filmen i listan med handlingen, ankarna och målet: plats och kort, bara kort, eller inget. */
function filmen(handling: string, fran: string, till: string, plats?: number, kort?: number): Paketklipp {
  const rad = LISTA.rader.find(
    (ett) =>
      ett.handling === handling && LISTA.poser[ett.fran]!.ankare === fran && LISTA.poser[ett.till]!.ankare === till
      && ett.mal?.plats === plats && ett.mal?.kort === kort && (ett.mal?.hand ?? 1) === 1,
  );
  assert.ok(rad, `${handling} ${fran} ${till} ${plats} ${kort}`);
  return klippUrPaketet(rad.avtryck)!;
}
const namnen = (klipp: readonly Paketklipp[]): string =>
  klipp.map(({ handling, plats, kort }) => (handling === 'ge-kort' ? `${plats ? `P${plats}` : 'D'}C${kort}` : `${handling}${plats ?? ''}`)).join(' ');
/** Följden ska vara densamma från vilken fil valet än börjar, framlänges och baklänges. */
function provaFoljden(klipp: readonly Paketklipp[], vantad: string): void {
  for (let i = 0; i < klipp.length; i++) {
    const vriden = [...klipp.slice(i), ...klipp.slice(0, i)];
    for (const filer of [vriden, vriden.toReversed()]) {
      const { foljd, utanfor } = iFoljd(filer);
      assert.equal(namnen(foljd), vantad);
      assert.deepEqual(utanfor, []);
      for (const [nr, ett] of foljd.slice(1).entries()) assert.ok(motas(foljd[nr]!, ett));
    }
  }
}

const [TILL, DRA, HEM] = [filmen('till-skon', 'A1', 'A2.3'), filmen('dra-kort', 'A2.3', 'A2M'), filmen('fran-skon', 'A2.3', 'A1')];

test('går klippen runt börjar följden i vilan, inte med det första kortet', () => {
  const [ett, fyra] = [filmen('ge-kort', 'A2M', 'A2M', 1, 1), filmen('ge-kort', 'A2M', 'A2M', 4, 1)];
  provaFoljden([ett, fyra, filmen('ge-kort', 'A2M', 'A1', 7, 1), TILL, DRA], 'till-skon dra-kort P1C1 P4C1 P7C1');
  provaFoljden([ett, HEM, filmen('ge-kort', 'A2M', 'A2.3', undefined, 1), DRA, TILL], 'till-skon dra-kort P1C1 DC1 fran-skon');
  // Ett klipp i vilan är ingen början när inget leder därifrån till korten.
  provaFoljden([filmen('vand-kort', 'A1', 'A1'), HEM, filmen('ge-kort', 'A2M', 'A2.3', undefined, 1), ett, DRA], 'dra-kort P1C1 DC1 fran-skon vand-kort');
  // Två vägar från vilan som inget följer på är ingen följd. Då spelas korten.
  assert.equal(namnen(iFoljd([TILL, filmen('svep', 'A1', 'A2.3'), fyra, ett]).foljd), 'P1C1 P4C1');
});

test('en hel hand spelas i handens ordning, hur filerna än är valda', () => {
  const hand = [
    TILL, DRA, filmen('ge-kort', 'A2M', 'A2M', 1, 1), filmen('ge-kort', 'A2M', 'A2M', 4, 1), filmen('ge-kort', 'A2M', 'A2.3', undefined, 1),
    filmen('ge-kort', 'A2.3', 'A2.3', undefined, 2), HEM, filmen('titta', 'A1', 'A1'), filmen('peka', 'A1', 'A1', 4), filmen('vand-kort', 'A1', 'A1'),
    filmen('samla-in', 'A1', 'S1'), filmen('samla-in', 'S1', 'S1', 1), filmen('samla-in', 'S1', 'S1', 4), filmen('samla-in', 'S1', 'A1'),
  ];
  provaFoljden(hand, 'till-skon dra-kort P1C1 P4C1 DC1 DC2 fran-skon titta peka4 vand-kort samla-in samla-in1 samla-in4 samla-in');
});
