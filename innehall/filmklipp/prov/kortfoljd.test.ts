import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Fyrhorning, HandNr, KortId, Plats, Punkt } from '@scout/innehall-bord/format';
import { kortHorn, tillBild } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import type { Rorelse } from '@scout/innehall-rorelser/format';
import type { Kortmal } from '@scout/innehall-rorelser/harled';
import { helGiv, kallkort, overlapp } from '@scout/innehall-rorelser/prov/provspar';
import { type Bildpunkt, type Kortfilm, kortUrFilm } from '../kortfoljd.ts';
import type { Knutled } from '../kortspar.ts';

const { bild: KAMERABILD } = MATT.kamera;
/** Hela kamerans bild i full storlek: filmens punkter är kamerans. */
const HEL = { bild: KAMERABILD, utsnitt: { x: 0, y: 0, ...KAMERABILD }, bilderPerSekund: 60 };
const KRAV = { matt: MATT, langstaFlytt: 80 };

function mal(id: KortId, lage = kortplats(id)): Kortmal {
  const [, plats, hand, kort] = /^(?:P(\d)H(\d)|D)C(\d+)$/.exec(id)!;
  return {
    id: 'prov-mal',
    version: 1,
    namn: `Kort till ${id}`,
    plats: plats ? (Number(plats) as Plats) : null,
    hand: hand ? (Number(hand) as HandNr) : null,
    kort: Number(kort),
    lage,
  };
}

const FORSTA = 200;
/** Ledet mitt i en tagning, med två filmrutor per ruta i rörelsen och en knut i landningen. */
function led({ landning, spar }: Rorelse, sista = spar.frames.length - 1): Knutled {
  return ledGenom(0, landning!, sista);
}
/** Ledet med en knut i var och en av rörelsens rutor, från den första till den sista. */
function ledGenom(...rutor: readonly number[]): Knutled {
  const knutar = [...new Set(rutor)].map((n) => ({ filmruta: FORSTA + 2 * n, rorelseruta: n }));
  return { forsta: knutar[0]!.filmruta, sista: knutar.at(-1)!.filmruta, knutar };
}

function fryst<T>(v: T): T {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(fryst);
    Object.freeze(v);
  }
  return v;
}

const iRuta = ({ spar }: Kortfilm, ruta: number): Fyrhorning | null => spar.drag.find(({ rutor }) => rutor[ruta])?.rutor[ruta] ?? null;
const mitten = (horn: Fyrhorning): number[] => [0, 1, 2].map((i) => horn.reduce((summa, p) => summa + p[i]!, 0) / 4);
const avstand = (a: readonly number[], b: readonly number[]): number => Math.hypot(...a.map((x, i) => x - b[i]!));
const iKameran = (p: readonly number[]): Bildpunkt => {
  const { x, y } = tillBild(p as unknown as Punkt, MATT.kamera)!;
  return [x, y];
};
const flyttad = ([x, y]: Bildpunkt, [dx, dy]: Bildpunkt): Bildpunkt => [x + dx, y + dy];

// Kort 1 till 7 i hand 1 på tre platser och hos dealern, ur platsens kort 1, med båda vägarna hem. Källan är fryst: ändras den kastar koden.
const FALL = (['P1H1', 'P4H1', 'P7H1', 'D'] as const).flatMap((hand) =>
  [helGiv, overlapp].flatMap((gor) => {
    const kalla = fryst(gor(kallkort(`${hand}C1`)));
    return (hand === 'D' ? [1, 3, 4] : [1, 2, 3, 4, 5, 6, 7]).map((nr) => {
      const id = `${hand}C${nr}` as KortId;
      const film = kortUrFilm(kalla, fryst(mal(id)), fryst(led(kalla)), fryst(HEL), { matt: MATT, langstaFlytt: 200 });
      return { vad: `${id} ur ${kalla.namn}`, id, kalla, film, landar: 2 * kalla.landning! };
    });
  }),
);

test('varje mål landar rätt, och inget av kortet blir kvar på källans plats', () => {
  for (const { vad, id, kalla, film, landar } of FALL) {
    const facit = kortHorn(kortplats(id));
    const kallan = kalla.spar.frames[kalla.landning!]!.card!.c;
    assert.equal(film.rorelse.kort, Number(id.split('C')[1]), vad);
    let liggande = 0;
    for (let ruta = landar; ruta < film.hand.length; ruta++) {
      const horn = iRuta(film, ruta)!;
      // I överlappet tar nästa kort över, vid skon.
      if (avstand(mitten(horn), kortplats(id).mitt) > 0.15) continue;
      liggande++;
      for (const [i, p] of facit.entries()) assert.ok(avstand(horn[i]!, p) < 1e-5, `${vad}, ruta ${ruta}, hörn ${i}`);
      assert.ok(avstand(mitten(horn), kallan) > 0.005, `${vad}, ruta ${ruta} har kvar källans kort`);
    }
    // I överlappet tar nästa kort över fyra av rörelsens rutor efter landningen, och filmen har två rutor per ruta.
    assert.equal(liggande, kalla.handbyte === null ? 7 : film.hand.length - landar, vad);
  }
});

/** I de påhittade spåren är pekfingrets topp närmast kortets mitt. */
const TOPP = 8;

test('fingret stannar på samma ställe på kortet fram till släppet, och armbågen är källans', () => {
  for (const { vad, id, kalla, film, landar } of FALL) {
    const orord = kortUrFilm(kalla, mal(id, { ...kortplats(id), mitt: kalla.spar.frames[kalla.landning!]!.card!.c as unknown as Punkt }), led(kalla), HEL, KRAV);
    for (let ruta = 0; ruta <= landar; ruta++) {
      const frames = kalla.spar.frames;
      const [fore, efter] = [frames[Math.floor(ruta / 2)]!.R, frames[Math.ceil(ruta / 2)]!.R];
      const topp = [0, 1, 2].map((i) => (fore.p[TOPP]![i]! + efter.p[TOPP]![i]!) / 2);
      const kortflytt = mitten(iRuta(film, ruta)!).map((x, i) => x - mitten(iRuta(orord, ruta)!)[i]!);
      const { hand, armbage, flytt } = film.hand[ruta]!;
      assert.ok(avstand(armbage, iKameran([0, 1, 2].map((i) => (fore.e[i]! + efter.e[i]!) / 2))) < 1e-9, `${vad}, ruta ${ruta}: armbågen är källans`);
      assert.ok(avstand(hand[TOPP]!, iKameran(topp)) < 1e-9, `${vad}, ruta ${ruta}: handen är källans`);
      assert.ok(avstand(flyttad(hand[TOPP]!, flytt), iKameran(topp.map((x, i) => x + kortflytt[i]!))) < 1e-6, `${vad}, ruta ${ruta}`);
    }
  }
});

test('flytten är 0 i källans ändar, och finns kvar när ledet slutar i landningen', () => {
  for (const { vad, id, kalla, film, landar } of FALL) {
    for (const ruta of [0, film.hand.length - 1]) assert.deepEqual(film.hand[ruta]!.flytt, [0, 0], `${vad}, ruta ${ruta}`);
    assert.ok(Math.abs(film.langst - Math.max(...film.hand.map(({ flytt }) => Math.hypot(...flytt)))) < 1e-9, vad);
    assert.ok(film.langst > 1, vad);
    const kort = kortUrFilm(kalla, mal(id), led(kalla, kalla.landning!), HEL, { matt: MATT, langstaFlytt: 200 });
    assert.equal(kort.hand.length, landar + 1);
    assert.ok(Math.hypot(...kort.hand.at(-1)!.flytt) > 1, vad);
  }
});

test('en giv som är delad efter landningen räknas i två led, och de möts i samma flytt', () => {
  for (const { vad, id, kalla, film } of FALL) {
    const landning = kalla.landning!;
    const slut = kalla.spar.frames.length - 1;
    // Delat i landningen har båda leden en knut där. Delat senare har det andra ledet ingen landning att sätta en knut i.
    for (const delad of [landning, landning + 3]) {
      const rakna = (ett: Knutled): Kortfilm => kortUrFilm(kalla, mal(id), ett, HEL, { matt: MATT, langstaFlytt: 200 });
      const [lagger, hem] = [rakna(ledGenom(0, landning, delad)), rakna(ledGenom(delad, slut))];
      assert.ok(Math.hypot(...lagger.hand.at(-1)!.flytt) > 1, vad);
      assert.deepEqual(hem.hand[0], lagger.hand.at(-1), `${vad}, delad i ruta ${delad}`);
      assert.deepEqual([...lagger.hand, ...hem.hand.slice(1)], film.hand, `${vad}, delad i ruta ${delad}`);
      assert.deepEqual(iRuta(hem, 0), iRuta(lagger, lagger.hand.length - 1), vad);
      assert.deepEqual(hem.hand.at(-1)!.flytt, [0, 0], vad);
    }
  }
});

test('källans eget läge som mål flyttar ingenting', () => {
  for (const gor of [helGiv, overlapp]) {
    const kallkortet = kallkort('P5H1C1');
    const kalla = gor(kallkortet);
    const film = kortUrFilm(kalla, mal('P5H1C1', kallkortet.lage), led(kalla), HEL, { matt: MATT, langstaFlytt: 0 });
    assert.equal(film.langst, 0);
    for (const [ruta, { flytt }] of film.hand.entries()) assert.deepEqual(flytt, [0, 0], `ruta ${ruta}`);
    assert.deepEqual(film.rorelse.spar.frames.map(({ R }) => R), kalla.spar.frames.map(({ R }) => R));
  }
});

test('svaret är detsamma i andelar av bilden för två bildstorlekar, och i kamerans punkter för ett utsnitt', () => {
  const kalla = helGiv(kallkort('P4H1C1'));
  const rakna = (klipp: Parameters<typeof kortUrFilm>[3]): Kortfilm => kortUrFilm(kalla, mal('P4H1C7'), led(kalla), klipp, KRAV);
  const utsnitt = { x: 216, y: 12, bredd: 1296, hojd: 960 };
  const [stor, halv, hel] = [
    rakna({ bild: { bredd: 1296, hojd: 960 }, utsnitt, bilderPerSekund: 60 }),
    rakna({ bild: { bredd: 648, hojd: 480 }, utsnitt, bilderPerSekund: 60 }),
    rakna(HEL),
  ];
  assert.deepEqual([stor.langst, halv.langst], [hel.langst, hel.langst]);
  for (const [ruta, lage] of hel.hand.entries()) {
    const [s, h] = [stor.hand[ruta]!, halv.hand[ruta]!];
    for (const [i, p] of [...lage.hand, lage.armbage].entries()) {
      const [ps, ph] = [[...s.hand, s.armbage][i]!, [...h.hand, h.armbage][i]!];
      // Kamerans punkt 216, 12 är utsnittets första. En halv så stor bild har kanten, en halv punkt utanför, på samma ställe.
      assert.ok(avstand(ps, [p[0] - 216, p[1] - 12]) < 1e-9, `ruta ${ruta}`);
      assert.ok(avstand([(ph[0] + 0.5) / 648, (ph[1] + 0.5) / 480], [(ps[0] + 0.5) / 1296, (ps[1] + 0.5) / 960]) < 1e-12, `ruta ${ruta}`);
    }
    assert.ok(avstand(s.flytt, lage.flytt) < 1e-9 && avstand(h.flytt, [lage.flytt[0] / 2, lage.flytt[1] / 2]) < 1e-9, `ruta ${ruta}`);
  }
});

test('ingen knut i landningen, en för lång flytt och ett mål som rörelsen inte når nekas', () => {
  const kalla = fryst(helGiv(kallkort('P4H1C1')));
  const hela = led(kalla);
  const { langst } = kortUrFilm(kalla, mal('P4H1C7'), hela, HEL, KRAV);
  assert.ok(langst > 30 && langst < 67, `${langst}`);
  assert.doesNotThrow(() => kortUrFilm(kalla, mal('P4H1C7'), hela, HEL, { matt: MATT, langstaFlytt: langst }));
  for (const langstaFlytt of [langst - 0.01, Number.NaN]) {
    assert.throws(() => kortUrFilm(kalla, mal('P4H1C7'), hela, HEL, { matt: MATT, langstaFlytt }), /för långt från kortet/);
  }
  const utan = { ...hela, knutar: [hela.knutar[0]!, hela.knutar.at(-1)!] };
  assert.throws(() => kortUrFilm(kalla, mal('P4H1C7'), utan, HEL, KRAV), /ingen knut i rutan/);
  // Landar kortet mellan två knutar är det lika okänt i ett led som slutar strax efter.
  assert.throws(() => kortUrFilm(kalla, mal('P4H1C7'), ledGenom(20, kalla.landning! + 1), HEL, KRAV), /ingen knut i rutan/);
  assert.throws(() => kortUrFilm(kalla, mal('P4H1C7'), { ...hela, sista: hela.sista + 1 }, HEL, KRAV), /ledets ändar/);
  // Nejen ur flyttaKort går vidare som de är.
  assert.throws(() => kortUrFilm(kalla, mal('P1H1C1'), hela, HEL, KRAV), /ligger vridet/);
});

test('ett kort eller en flyttad hand utanför filmens bild nekas', () => {
  const kalla = helGiv(kallkort('P4H1C1'));
  const film = kortUrFilm(kalla, mal('P4H1C7'), led(kalla), HEL, KRAV);
  const flyttade = film.hand.flatMap(({ hand, flytt }, ruta) => (Math.hypot(...flytt) > 0 ? [{ hand, flytt, horn: iRuta(film, ruta)! }] : []));
  // Kortet kommer från höger och handen håller i dess vänstra sida. Skon med de orörda korten ligger längre åt höger.
  const hoger = Math.max(...flyttade.flatMap(({ horn }) => horn.map((p) => iKameran(p)[0])));
  const vanster = Math.min(...flyttade.flatMap(({ hand, flytt }) => hand.map((p) => Math.min(p[0], flyttad(p, flytt)[0]))));
  const rakna = (fran: number, till: number): Kortfilm => {
    const utsnitt = { x: fran + 0.5, y: 0, bredd: till - fran, hojd: KAMERABILD.hojd };
    return kortUrFilm(kalla, mal('P4H1C7'), led(kalla), { bild: { bredd: 800, hojd: 600 }, utsnitt, bilderPerSekund: 60 }, KRAV);
  };
  assert.ok(iKameran(kalla.spar.frames[0]!.card!.c)[0] > hoger + 50);
  assert.doesNotThrow(() => rakna(vanster - 0.01, hoger + 0.01));
  assert.throws(() => rakna(vanster - 0.01, hoger - 0.01), /kortet hamnar utanför/);
  assert.throws(() => rakna(vanster + 0.01, hoger + 0.01), /handen hamnar utanför/);
});

/** Utsnittet mellan kanterna, i kamerans punkter. */
const mellanKanter = (vanster: number, uppe: number, hoger: number, nere: number) => ({
  bild: { bredd: 800, hojd: 600 },
  utsnitt: { x: vanster + 0.5, y: uppe + 0.5, bredd: hoger - vanster, hojd: nere - uppe },
  bilderPerSekund: 60,
});

test('en hand som är hel i filmen men flyttas ut ur den nekas', () => {
  // Från kort 7 till kort 1 på plats 7 går flytten åt vänster, och handen ligger till vänster om kortet.
  const kalla = helGiv(kallkort('P7H1C7'));
  const rakna = (klipp: Parameters<typeof kortUrFilm>[3]): Kortfilm => kortUrFilm(kalla, mal('P7H1C1'), led(kalla), klipp, KRAV);
  const flyttade = rakna(HEL).hand.filter(({ flytt }) => Math.hypot(...flytt) > 0);
  const kallan = Math.min(...flyttade.flatMap(({ hand }) => hand.map(([x]) => x)));
  const flyttadDit = Math.min(...flyttade.flatMap(({ hand, flytt }) => hand.map((p) => flyttad(p, flytt)[0])));
  assert.ok(flyttadDit < kallan - 30, `${flyttadDit} mot ${kallan}`);
  const { bredd, hojd } = KAMERABILD;
  assert.doesNotThrow(() => rakna(mellanKanter(flyttadDit - 0.01, 0, bredd - 1, hojd - 1)));
  assert.throws(() => rakna(mellanKanter(flyttadDit + 0.01, 0, bredd - 1, hojd - 1)), /handen hamnar utanför/);
});

test('bildens över- och underkant gäller som sidorna', () => {
  const kalla = helGiv(kallkort('P4H1C1'));
  const rakna = (klipp: Parameters<typeof kortUrFilm>[3]): Kortfilm => kortUrFilm(kalla, mal('P4H1C7'), led(kalla), klipp, KRAV);
  const yled = rakna(HEL).hand.flatMap(({ hand, flytt }) => (Math.hypot(...flytt) > 0 ? hand.flatMap((p) => [p[1], flyttad(p, flytt)[1]]) : []));
  const [uppe, nere] = [Math.min(...yled), Math.max(...yled)];
  const kapad = (fran: number, till: number) => mellanKanter(0, fran, KAMERABILD.bredd - 1, till);
  assert.doesNotThrow(() => rakna(kapad(uppe - 0.01, nere + 0.01)));
  assert.throws(() => rakna(kapad(uppe + 0.01, nere + 0.01)), /handen hamnar utanför/);
  assert.throws(() => rakna(kapad(uppe - 0.01, nere - 0.01)), /handen hamnar utanför/);
});
