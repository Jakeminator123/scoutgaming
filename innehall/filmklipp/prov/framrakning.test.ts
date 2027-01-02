// Vilka kort som går att räkna fram ur ett klipp: ur spelets riktiga lista, och på påhittade bord med andra mått.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bordsmatt, Kortlage } from '@scout/innehall-bord/format';
import { tillFilt } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { flyttaKort } from '@scout/innehall-rorelser/harled';
import { helGiv, kallkort, overlapp } from '@scout/innehall-rorelser/prov/provspar';
import { STANDARD_1 } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import {
  BORDET, type Framrakning, framraknade, iKortordning, type Kortbord, LANGSTA_FLYTT, type Listrad, sammaKort, type Spelarkort, spelarkort,
} from '../framrakning.ts';
import { kortUrFilm } from '../kortfoljd.ts';

type Kallan = Parameters<typeof framraknade>[0];
const namnet = ({ plats, hand, kort }: Spelarkort): string => `P${plats}H${hand}C${kort}`;
const med = (svar: readonly Framrakning[], utfall: Framrakning['utfall']): string[] =>
  svar.filter((ett) => ett.utfall === utfall).map(({ mal }) => namnet(mal)).sort();
/** Klippet som är gjort för raden i listan. */
const klippFor = (rad: Listrad): Kallan => ({
  ...spelarkort(rad)!, handling: rad.handling, riktning: rad.mal.riktning ?? null, fran: rad.fran, till: rad.till, bordsform: MATT.form,
});
const sammaVag = (a: Listrad, b: Listrad): boolean => a.handling === b.handling && a.fran.namn === b.fran.namn && a.till.namn === b.till.namn;
const kortrader = STANDARD_1.filter((rad) => spelarkort(rad) !== null);

test('ur varje kort i listan går resten av handen, och inget utanför platsen, handlingen och vägen', () => {
  const ettor = kortrader.filter(({ mal }) => mal.kort === 1);
  assert.ok(ettor.length > 0);
  for (const rad of kortrader) {
    const [klipp, vad] = [klippFor(rad), `${rad.handling} ${namnet(spelarkort(rad)!)} ${rad.fran.namn} > ${rad.till.namn}`];
    const svar = framraknade(klipp, STANDARD_1);
    const handen = kortrader.filter((en) => sammaVag(en, rad) && en.mal.plats === klipp.plats && en.mal.hand === klipp.hand && en.mal.kort !== klipp.kort);
    const handens = [...new Set(handen.map((en) => namnet(spelarkort(en)!)))].sort();
    const mojliga = med(svar, 'mojligt');
    assert.deepEqual(mojliga.filter((id) => id.startsWith(`P${klipp.plats}H${klipp.hand}`)), handens, vad);
    // Hand 1 och 2 ligger alltid för långt från varandra. Hand 3 och 4 ligger tätare intill, så dit avgör måtten.
    if (klipp.kort === 1 && klipp.hand! <= 2) {
      assert.deepEqual(mojliga.filter((id) => id.startsWith(`P${klipp.plats}H${3 - klipp.hand!}`)), [], `${vad}: den andra av de två första händerna är för långt bort`);
    }
    for (const { langst, utfall } of svar) assert.equal(utfall, langst <= LANGSTA_FLYTT ? 'mojligt' : 'for-langt', `${vad}: gränsen avgör`);
    for (const { mal } of svar) {
      assert.equal(mal.plats, klipp.plats, vad);
      assert.ok(kortrader.some((en) => sammaVag(en, rad) && sammaKort(spelarkort(en)!, mal)), `${vad}: målet står i listan`);
    }
    assert.ok(!svar.some(({ mal }) => sammaKort(mal, spelarkort(rad)!)), `${vad}: aldrig sig självt`);
    assert.equal(new Set(svar.map(({ mal }) => namnet(mal))).size, svar.length, `${vad}: varje kort en gång`);
    assert.deepEqual(svar, svar.toSorted((a, b) => b.langst - a.langst || iKortordning(a.mal, b.mal)), `${vad}: störst först`);
  }
});

test('dealerns egna kort, ett klipp utan kort och ett bord av en annan form ger inget', () => {
  const rad = kortrader[0]!;
  assert.ok(framraknade(klippFor(rad), STANDARD_1).length > 0);
  for (const andrat of [{ plats: null, hand: null }, { hand: null }, { kort: null }, { bordsform: 'rektangel' }, { handling: 'svep' }, { riktning: 'ut' }] satisfies readonly Partial<Kallan>[]) {
    assert.deepEqual(framraknade({ ...klippFor(rad), ...andrat }, STANDARD_1), [], JSON.stringify(andrat));
  }
  const dealerns = STANDARD_1.filter(({ handling, mal }) => handling === rad.handling && mal.kort !== undefined && mal.plats === undefined);
  assert.ok(dealerns.length > 0);
  assert.deepEqual(framraknade(klippFor(rad), dealerns), []);
});

// Ett påhittat bord ------------------------------------------------------------------------------------------------------

const ANKARE = { namn: 'P1', version: 'v1' };
const SPELET = 'provhandling';
const rad = (plats: number, hand: number, kort: number, andrat: Partial<Listrad> = {}): Listrad =>
  ({ handling: SPELET, mal: { plats, hand, kort }, fran: ANKARE, till: ANKARE, ...andrat });
const KLIPPET: Kallan = { handling: SPELET, plats: 1, hand: 1, kort: 1, riktning: null, fran: ANKARE, till: ANKARE, bordsform: 'provform' };
const matt = (kamera: Partial<Bordsmatt['kamera']> = {}): Bordsmatt => ({ ...MATT, form: 'provform', kamera: { ...MATT.kamera, ...kamera } });
/** Korten ligger på en rad i bilden, så många punkter åt höger från kort 1 som `steg` säger. */
const raden = (steg: readonly number[], m = matt(), vridning: readonly number[] = []): Kortbord => ({
  matt: m,
  lage: ({ plats, hand, kort }) => {
    const x = plats === 1 && hand === 1 ? steg[kort - 1] : undefined;
    return x === undefined ? null : { mitt: tillFilt({ x: 700 + x, y: 500 }, m.kamera)!, vridning: vridning[kort - 1] ?? 0, skala: 1 };
  },
});

test('gränsen prövas på båda sidor, med bordets egen kamera', () => {
  const lista = [1, 2, 3, 4].map((kort) => rad(1, 1, kort));
  for (const kamera of [{}, { hojd: 2.4, brannvidd: 900 }]) {
    const svar = framraknade(KLIPPET, lista, raden([0, LANGSTA_FLYTT - 0.01, LANGSTA_FLYTT + 0.01, -20], matt(kamera)));
    assert.deepEqual(svar.map(({ mal, utfall }) => [mal.kort, utfall]), [[3, 'for-langt'], [2, 'mojligt'], [4, 'mojligt']]);
    assert.ok(Math.abs(svar[2]!.langst - 20) < 1e-6);
  }
  // En kamera med längre brännvidd visar samma två kort längre ifrån varandra.
  const fast = raden([0, 40]);
  const narmare: Kortbord = { matt: matt({ brannvidd: MATT.kamera.brannvidd * 2 }), lage: fast.lage };
  assert.deepEqual([fast, narmare].map((bord) => framraknade(KLIPPET, lista, bord).map(({ utfall }) => utfall)), [['mojligt'], ['for-langt']]);
});

test('antalet platser och händer kommer ur bordet och listan, och ett kort som bordet inte har är inte med', () => {
  const lage = ({ plats, hand, kort }: Spelarkort): Kortlage | null =>
    (plats > 2 || hand > 1 ? null : { mitt: tillFilt({ x: 300 * plats + 10 * kort, y: 500 }, MATT.kamera)!, vridning: 0, skala: 1 });
  const lista = [1, 2, 3].flatMap((plats) => [1, 2].flatMap((hand) => [1, 2].map((kort) => rad(plats, hand, kort))));
  const svar = framraknade(KLIPPET, lista, { matt: matt(), lage });
  assert.deepEqual(svar.map(({ mal, utfall }) => [namnet(mal), utfall]), [['P2H1C2', 'for-langt'], ['P2H1C1', 'for-langt'], ['P1H1C2', 'mojligt']]);
  assert.deepEqual(framraknade({ ...KLIPPET, plats: 3 }, lista, { matt: matt(), lage }), [], 'källan har ingen plats på bordet');
  assert.deepEqual(framraknade(KLIPPET, lista), [], 'det riktiga bordet har en annan form');
  assert.equal(BORDET.lage({ plats: 9 as never, hand: 1, kort: 1 }), null);
});

test('ett kort som är vridet åt ett annat håll går aldrig, vid samma grad som rörelsen säger nej', () => {
  const kalla = helGiv(kallkort('P4H1C1'));
  const [ett, tva] = [1, 2].map((kort) => BORDET.lage({ plats: 4, hand: 1, kort })!) as [Kortlage, Kortlage];
  for (const [grader, gar] of [[0, true], [0.49, true], [-0.49, true], [0.51, false], [-0.51, false], [179.6, true], [90, false], [359.6, true]] as const) {
    const lage = { ...tva, vridning: ett.vridning + grader };
    const svar = framraknade({ ...KLIPPET, plats: 4, bordsform: MATT.form }, [rad(4, 1, 2)], { matt: MATT, lage: ({ kort }) => (kort === 1 ? ett : lage) });
    assert.equal(svar.length === 1, gar, `${grader} grader`);
    const flytta = () => flyttaKort(kalla, { id: 'prov', version: 1, namn: 'Provkortet', plats: 4, hand: 1, kort: 2, lage }, MATT);
    if (gar) flytta();
    else assert.throws(flytta, /vridet/, `${grader} grader`);
  }
});

test('det möjliga håller i räkningen på filmen med samma gräns', () => {
  for (const plats of [1, 4, 7] as const) {
    const svar = framraknade({ ...KLIPPET, plats, bordsform: MATT.form }, [1, 2, 3, 4, 5, 6, 7].map((kort) => rad(plats, 1, kort)));
    assert.equal(svar.length, 6);
    for (const kalla of [helGiv, overlapp].map((gor) => gor(kallkort(`P${plats}H1C1`)))) {
      const knutar = [0, kalla.landning!, kalla.spar.frames.length - 1].map((n) => ({ filmruta: n, rorelseruta: n }));
      for (const { mal } of svar) {
        const film = kortUrFilm(
          kalla, { id: 'prov', version: 1, namn: namnet(mal), ...mal, lage: BORDET.lage(mal)! }, { forsta: 0, sista: knutar.at(-1)!.filmruta, knutar },
          { bild: MATT.kamera.bild, utsnitt: { x: 0, y: 0, ...MATT.kamera.bild }, bilderPerSekund: 60 }, { matt: MATT, langstaFlytt: LANGSTA_FLYTT },
        );
        assert.equal(film.rorelse.kort, mal.kort);
      }
    }
  }
});

test('ankaret är klippets eget när korten delar det, och målets när det följer kortet', () => {
  const bord = raden([0, 10]);
  const P2 = (version: string) => ({ namn: 'P2', version });
  const ankarna = (till: Kallan['till'], lista: readonly Listrad[]) => framraknade({ ...KLIPPET, till }, lista, bord).map((ett) => [ett.fran, ett.till]);
  const egna = [rad(1, 1, 1, { till: P2('ett') }), rad(1, 1, 2, { till: P2('tva') })];
  const delat = [rad(1, 1, 1, { till: P2('bada') }), rad(1, 1, 2, { till: P2('bada') })];
  assert.deepEqual(ankarna(P2('bada'), delat), [[ANKARE, P2('bada')]]);
  assert.deepEqual(ankarna(P2('filmens'), delat), [[ANKARE, P2('filmens')]], 'filmens egen bild av en delad ställning');
  assert.deepEqual(ankarna(P2('ett'), egna), [[ANKARE, P2('tva')]], 'handen vid kortet flyttar med kortet');
  assert.deepEqual(ankarna(P2('filmens'), egna), [], 'ingen vet hur filmens egen ställning ser ut vid det andra kortet');
  // Källans kort står inte i listan.
  assert.deepEqual(ankarna(P2('bada'), delat.slice(1)), [[ANKARE, P2('bada')]]);
  assert.deepEqual(ankarna(P2('ett'), egna.slice(1)), []);
  // Två rader för samma kort: den första som duger.
  assert.deepEqual(ankarna(P2('filmens'), [...delat.slice(0, 1), rad(1, 1, 2, { till: P2('tva') }), ...delat.slice(1)]), [[ANKARE, P2('filmens')]]);
});
