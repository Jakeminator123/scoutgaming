// Filmens led ur en riktig plan: rätt klipp till rätt kort, korten på bordets tider, och början mitt i given.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Kortspar, Scenklipp } from '@scout/innehall-filmklipp/format';
import type { Filmdealerled, Filmrorelse } from '@scout/visning-scen3d';
import { filmleden, filmrader, filmrorelsen } from '../filmplanen.ts';
import { korttider } from '../klocka.ts';
import { scenplanen } from '../scenplanen.ts';
import { RUNDAN } from './rundan.ts';
import { KLIPPEN, LANDNING, sparet } from './scen.ts';

const [, lage, presentation] = RUNDAN[1]!;
const TIDERNA = korttider(presentation!).map(({ syns }) => syns - presentation!.startAt);
const KORTEN = ['P4H1C1', 'P4H1C2', 'DC1', 'DC2'];
const DERAS = ['film-ge-kort-4-1-1', 'film-ge-kort-4-1-2', 'film-ge-kort-1', 'film-ge-kort-2'];
/** Klippet till en adress, eller null för den som saknas. */
const ur = (klippen: readonly Scenklipp[], saknas: readonly string[] = []) => (fil: string): Filmrorelse | null => {
  const klippet = klippen.find(({ film }) => film === fil);
  return klippet && !saknas.includes(fil) ? filmrorelsen(klippet, klippet.spar && sparet(klippet)) : null;
};
function leden(nu: number, { klippen = KLIPPEN, saknas = [] }: { klippen?: readonly Scenklipp[]; saknas?: readonly string[] } = {}) {
  const stegen = scenplanen({ lage, presentation: presentation!, ny: true, forsta: false }, null).leden(filmrader(klippen));
  const { bord, led } = filmleden(stegen, ur(klippen, saknas), nu);
  return { bord: bord.kort.map(({ id }) => id), led, korten: led.filter(({ lagger }) => lagger) };
}
/** När ledets kort ligger, i ms från planens början. */
const ligger = ({ film, tidigast = 0 }: Filmdealerled, nu: number): number => Math.round(nu + tidigast + (film ? (film.slappruta! * 1000) / film.klipp.bilderPerSekund : 0));

test('varje kort får sitt eget klipp, och släpprutan infaller när kortet ska synas, vilken takt filmen än har', () => {
  for (const takt of [30, 24]) {
    const klippen = KLIPPEN.map((ett) => ({ ...ett, bilderPerSekund: takt }));
    const { bord, led, korten } = leden(0, { klippen });
    assert.deepEqual([bord, korten.map(({ lagger }) => lagger!.id), korten.map(({ film }) => film!.klipp.adress)], [[], KORTEN, DERAS]);
    assert.deepEqual(korten.map((ett) => ligger(ett, 0)), TIDERNA.map(Math.round), `${takt} bilder per sekund`);
    // Vägen till skon slutar där det första kortet börjar, och leden står i tidsordning.
    const skon = led.find(({ film }) => film?.klipp.adress === 'film-till-skon')!;
    assert.ok(Math.abs(skon.tidigast! + (14 * 1000) / takt - korten[0]!.tidigast!) < 1);
    assert.ok(led.every(({ tidigast }, i) => tidigast! >= (led[i - 1]?.tidigast ?? 0)));
  }
  // Valet räknar i trettiondelar, ett mål som saknas är inget mål, och en handling som spelet inte känner till är inte med.
  const [kortet] = filmrader([{ ...KLIPPEN.find(({ film }) => film === 'film-ge-kort-1')!, rutor: 48, bilderPerSekund: 24, handling: 'ge-kort' }]);
  assert.deepEqual([kortet!.rutor, kortet!.mal, kortet!.kravs, kortet!.fil], [60, { kort: 1 }, true, 'film-ge-kort-1']);
  assert.deepEqual(filmrader([{ ...KLIPPEN[0]!, handling: 'jonglera' }]), []);
  // En delning från en annan hand säger vilken, så att valet aldrig tar den för den vanliga.
  const delningen: Scenklipp = { ...KLIPPEN[0]!, handling: 'dela', plats: 4, hand: 3 };
  assert.deepEqual(filmrader([delningen, { ...delningen, franHand: 1 }]).map(({ mal }) => mal), [{ plats: 4, hand: 3 }, { plats: 4, hand: 3, franHand: 1 }]);
});

test('saknas klippet, eller hinner det inte, läggs kortet utan film på sin tid och aldrig före', () => {
  const alla = leden(0, { saknas: KLIPPEN.map(({ film }) => film) });
  assert.deepEqual(alla.led.map((ett) => [ett.lagger?.id, ett.film, ligger(ett, 0)]), KORTEN.map((id, i) => [id, null, Math.round(TIDERNA[i]!)]));
  const ett = leden(0, { saknas: ['film-ge-kort-4-1-2'] });
  assert.deepEqual([ett.korten.map(({ film }) => film?.klipp.adress ?? null), ett.korten.map((en) => ligger(en, 0))], [DERAS.map((fil, i) => (i === 1 ? null : fil)), TIDERNA.map(Math.round)]);
  // Klipp som är så långa att kortet före inte har landat när de måste börja: vartannat kort får gå utan hand.
  const langa = KLIPPEN.map((en) => (en.handling === 'ge-kort' ? { ...en, slappruta: 19, rutor: 20, bilderPerSekund: 15 } : en));
  const trangt = leden(0, { klippen: langa });
  assert.deepEqual([trangt.korten.map(({ film }) => film !== null), trangt.korten.map((en) => ligger(en, 0))], [[true, false, true, false], TIDERNA.map(Math.round)]);
});

test('mitt i given: korten vars tid har gått ligger, det som har börjat får gå utan hand, och nästa hela klipp spelas', () => {
  const borjar = (LANDNING * 1000) / 30;
  for (const [nu, passerade, film] of [
    [TIDERNA[0]! - 1, 0, [false, true, true, true]], [TIDERNA[0]!, 1, [true, true, true]], [TIDERNA[1]! - borjar + 1, 1, [false, true, true]], [TIDERNA[2]! - borjar - 301, 2, [true, true]], [TIDERNA[3]!, 4, []],
  ] as const) {
    const { bord, korten, led } = leden(nu);
    assert.deepEqual([bord, korten.map((en) => en.film !== null)], [KORTEN.slice(0, passerade), film], `${nu} ms`);
    assert.deepEqual(korten.map((en) => ligger(en, nu)), TIDERNA.slice(passerade).map(Math.round), `${nu} ms`);
    assert.ok(led.every(({ film: en, tidigast }) => !en || tidigast! >= 299), `${nu} ms: ett klipp hinner inte ställas fram`);
  }
  // Kommer planen före sin tid väntar leden på den.
  assert.deepEqual(leden(-1_000).korten.map((en) => ligger(en, -1_000)), TIDERNA.map(Math.round));
  // Efter planen händer inget mer.
  assert.deepEqual(leden(60_000), { bord: KORTEN, led: [], korten: [] });
});

test('kortspåret blir ett kort per ruta, och ett spår som inte hör till klippet ger ingen film', () => {
  const klippet = KLIPPEN.find(({ film }) => film === 'film-ge-kort-1')!;
  const helt: Kortspar = sparet(klippet), nasta = helt.drag[0]!.rutor[3]!;
  // Två kort: det som läggs, och nästa ur skon i de sista rutorna.
  const tva: Kortspar = { ...helt, drag: [helt.drag[0]!, { nr: 2, rutor: helt.drag[0]!.rutor.map((_, ruta) => (ruta > 15 ? nasta : null)) }] };
  const { spar, slappruta, rutor } = filmrorelsen(klippet, tva)!;
  assert.deepEqual([spar.length, spar[3], spar[14], spar[16], slappruta, rutor], [20, nasta, null, nasta, LANDNING, 20]);
  const trasiga: unknown[] = [null, {}, 'text', { ...helt, bilderPerSekund: 24 }, { ...helt, drag: [{ nr: 1, rutor: helt.drag[0]!.rutor.slice(1) }] }, { ...helt, drag: [{ nr: 1, rutor: Array(20).fill([[0, 0]]) }] }];
  for (const fel of trasiga) assert.equal(filmrorelsen(klippet, fel), null, JSON.stringify(fel));
  // Ett klipp utan spår har inget kort i handen.
  assert.ok(filmrorelsen({ ...klippet, spar: null }, null)!.spar.every((horn) => horn === null));
});
