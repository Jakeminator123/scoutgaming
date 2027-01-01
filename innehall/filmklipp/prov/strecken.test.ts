// Strecken på remsan, utan databas. Snitten är gjorda ur de två påhittade listorna: en med knutar där korten landar, och en med en
// lucka och ett led som ingen vet vad det visar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { flyttat, hoppfarg, HOPPGRANSER, type Ledkant, ledkanter, medStrecken, snittForHand, strecken } from '../strecken.ts';
import { foreslaSnitt, provaSnitt, type Snitt } from '../tagning.ts';
import { avtryck, HELA, KAPADE } from './smalistor.ts';

/** Led som delar ruta 10, en lucka till 25, och två led bredvid varandra. Det andra har tre knutar. */
const LED: readonly Ledkant[] = [
  { forsta: 2, sista: 10, minst: 1 }, { forsta: 10, sista: 20, minst: 2 }, { forsta: 25, sista: 30, minst: 1 }, { forsta: 31, sista: 38, minst: 1 },
];
const RUTOR = 40;
const EGNA = [2, 10, 25, 31, 38];
const byt = (rutorna: readonly number[], i: number, ruta: number): number[] => rutorna.map((en, nr) => (nr === i ? ruta : en));

test('strecken är ett fler än leden, med rutan före och efter', () => {
  const nu = strecken(LED, RUTOR);
  assert.deepEqual(nu?.map(({ ruta, fore, efter }) => [ruta, fore, efter]), [[2, 1, 2], [10, 9, 11], [25, 20, 25], [31, 30, 31], [38, 38, 39]]);
  assert.deepEqual(strecken(LED, RUTOR, EGNA), nu, 'ledens egna rutor');
  const kanten = strecken([{ forsta: 0, sista: 39, minst: 1 }], RUTOR);
  assert.deepEqual(kanten?.map(({ fore, efter }) => [fore, efter]), [[null, 0], [39, null]], 'vid filmens kanter');
});

test('ett streck får gå så långt som gränserna säger, och inte en ruta till', () => {
  const nu = strecken(LED, RUTOR)!;
  assert.deepEqual(nu.map(({ lagst, hogst }) => [lagst, hogst]), [[0, 9], [3, 18], [17, 29], [27, 37], [32, 39]]);
  for (const [i, { lagst, hogst }] of nu.entries()) {
    for (let ruta = -2; ruta <= RUTOR + 2; ruta += 1) {
      assert.equal(strecken(LED, RUTOR, byt(EGNA, i, ruta)) !== null, ruta >= lagst && ruta <= hogst, `streck ${i} på ruta ${ruta}`);
    }
  }
  // Flyttas nästa streck först får det här gå längre, och luckan är lika bred som förut.
  const flyttade = strecken(LED, RUTOR, [2, 22, 29, 31, 38]);
  assert.deepEqual(flyttade?.map(({ ruta, fore, lagst, hogst }) => [ruta, fore, lagst, hogst]), [[2, 1, 0, 21], [22, 21, 3, 22], [29, 24, 29, 29], [31, 30, 31, 37], [38, 38, 32, 39]]);
});

test('ett långt steg stannar vid gränsen, och där ryms strecket', () => {
  const nu = strecken(LED, RUTOR)!;
  assert.deepEqual([1, -1, 5, 30, -30].map((steg) => flyttat(nu[1]!, steg)), [11, 9, 15, 18, 3]);
  for (const [i, streck] of nu.entries()) {
    for (const steg of [-30, 30]) assert.ok(strecken(LED, RUTOR, byt(EGNA, i, flyttat(streck, steg))), `streck ${i}, ${steg} rutor`);
  }
});

test('fel antal streck och rutor som inte är hela tal ger null', () => {
  for (const fel of [[], EGNA.slice(1), [...EGNA, 39], byt(EGNA, 1, 10.5), byt(EGNA, 1, NaN), byt(EGNA, 0, -1), byt(EGNA, 4, RUTOR)]) {
    assert.equal(strecken(LED, RUTOR, fel), null, fel.join(' '));
  }
  assert.equal(strecken([], RUTOR), null, 'utan led');
  assert.equal(strecken(LED, 38), null, 'en film som är kortare än snittet');
});

/** Förslaget, lagt så att filmen har rutor både före och efter. */
function forslag(lista: typeof HELA, foljd: readonly number[], forsta: number, sista: number): Snitt {
  const { snitt } = foreslaSnitt(lista, foljd.map(avtryck), { forsta, sista });
  assert.ok(snitt);
  return snitt;
}
const SNITTEN = [
  { snitt: forslag(HELA, [1, 2, 3, 4, 5], 3, 70), rutor: 80 },
  { snitt: forslag(KAPADE, [24], 5, 104), rutor: 120 },
] as const;
const rutorna = (snitt: Snitt): number[] => [...snitt.led.map(({ forsta }) => forsta), snitt.led.at(-1)!.sista];

test('varje flytt som ryms ger ett snitt som går att spara, och rörelsen är densamma', () => {
  const luckor = SNITTEN.flatMap(({ snitt: { led } }) => led.slice(1).map(({ forsta }, i) => forsta - led[i]!.sista));
  assert.ok(luckor.some((lucka) => lucka > 1) && luckor.includes(0), 'snitten ska ha både en lucka och delade rutor');
  assert.ok(SNITTEN.some(({ snitt }) => snitt.led.some(({ knutar }) => knutar.length > 2)), 'snitten ska ha knutar inne i leden');
  for (const { snitt, rutor } of SNITTEN) {
    const egna = rutorna(snitt);
    const prova = (nya: readonly number[]): Snitt => {
      const nytt = medStrecken(snitt, nya, rutor);
      assert.ok(nytt, nya.join(' '));
      assert.deepEqual(provaSnitt(nytt, { rutor }), [], nya.join(' '));
      assert.deepEqual(rutorna(nytt), nya);
      const fasta = ({ led }: Snitt) => led.map(({ forsta: _f, sista: _s, knutar, ...resten }) => ({ ...resten, knutar: knutar.map(({ rorelseruta }) => rorelseruta) }));
      assert.deepEqual(fasta(nytt), fasta(snitt), 'det som dealern gör');
      return nytt;
    };
    for (const [i, { lagst, hogst }] of strecken(ledkanter(snitt), rutor)!.entries()) {
      for (let ruta = lagst; ruta <= hogst; ruta += 1) prova(byt(egna, i, ruta));
      assert.equal(medStrecken(snitt, byt(egna, i, lagst - 1), rutor), null);
      assert.equal(medStrecken(snitt, byt(egna, i, hogst + 1), rutor), null);
    }
    // Alla strecken i följd så långt åt var sitt håll som de går, varv efter varv. Talen är fasta, så provet gör alltid samma sak.
    let nu: readonly number[] = egna;
    for (let varv = 0; varv < 300; varv += 1) {
      const i = (varv * 7) % egna.length;
      const { lagst, hogst } = strecken(ledkanter(snitt), rutor, nu)![i]!;
      nu = byt(nu, i, lagst + ((varv * 31) % (hogst - lagst + 1)));
      prova(nu);
    }
  }
});

test('ett streck som flyttas fram och tillbaka ger samma snitt igen', () => {
  for (const { snitt, rutor } of SNITTEN) {
    assert.deepEqual(medStrecken(snitt, rutorna(snitt), rutor), snitt);
  }
});

test('knutarna inne i ledet följer med i proportion', () => {
  const led = { ...SNITTEN[0].snitt.led[2]!, forsta: 10, sista: 30, knutar: [[10, 0], [20, 12], [30, 20]].map(([filmruta, rorelseruta]) => ({ filmruta: filmruta!, rorelseruta: rorelseruta! })) };
  const snitt: Snitt = { form: 1, led: [{ ...led, rorelse: { ...led.rorelse!, forsta: 0, sista: 20 } }] };
  const knutarna = (...nya: number[]) => medStrecken(snitt, nya, 60)?.led[0]!.knutar.map(({ filmruta }) => filmruta);
  assert.deepEqual(knutarna(10, 50), [10, 30, 50]);
  assert.deepEqual(knutarna(0, 30), [0, 15, 30]);
  assert.deepEqual(knutarna(10, 12), [10, 11, 12], 'det kortaste ledet');
  assert.equal(knutarna(10, 11), undefined, 'tre knutar ryms inte på två rutor');
});

test('för hand: en följd som går ihop är förslaget, och annars läggs en skarv där', () => {
  const hel = [1, 2, 3, 4, 5].map(avtryck);
  assert.deepEqual(snittForHand(HELA, hel, 91), foreslaSnitt(HELA, hel, { forsta: 0, sista: 90 }).snitt);

  // Film 1 slutar inte där film 3 börjar. De tre sista går ihop.
  const delad = snittForHand(HELA, [1, 3, 4, 5].map(avtryck), 101);
  assert.ok(delad);
  assert.deepEqual(provaSnitt(delad, { rutor: 101 }), []);
  assert.deepEqual(delad.led.map(({ handling }) => handling), ['hamta', 'lagg', 'lagg', 'lagg']);
  const [forsta, andra] = delad.led;
  assert.deepEqual([forsta!.forsta, forsta!.sista, andra!.forsta, delad.led.at(-1)!.sista], [0, 25, 26, 100], 'en av fyra filmer får en fjärdedel');
  assert.deepEqual(strecken(ledkanter(delad), 101)![1], { ruta: 26, fore: 25, efter: 26, lagst: 2, hogst: andra!.sista - 2 });

  // Ingen går ihop med nästa, inte heller samma film två gånger.
  const isar = snittForHand(HELA, [1, 1, 1].map(avtryck), 62);
  assert.deepEqual(isar?.led.map(({ forsta: a, sista: b }) => [a, b]), [[0, 20], [21, 40], [41, 61]]);
});

test('för hand: en okänd eller tom följd och en för kort film ger null', () => {
  assert.equal(snittForHand(HELA, [], 100), null);
  assert.equal(snittForHand(HELA, [avtryck(200)], 100), null);
  assert.equal(snittForHand(HELA, [avtryck(1), avtryck(200), avtryck(3)], 100), null);
  assert.ok(snittForHand(HELA, [1, 1, 1].map(avtryck), 6), 'två rutor var är det minsta');
  for (const rutor of [0, 1, 2, 5]) assert.equal(snittForHand(HELA, [1, 1, 1].map(avtryck), rutor), null, `${rutor} rutor`);
});

test('hoppets färg på båda sidor om varje gräns', () => {
  assert.deepEqual(HOPPGRANSER, { gront: 1.5, gult: 3 });
  assert.deepEqual([0, 1.5, 1.51, 3, 3.01, 255].map(hoppfarg), ['gront', 'gront', 'gult', 'gult', 'rott', 'rott']);
});
