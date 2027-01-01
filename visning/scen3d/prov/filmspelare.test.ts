// Kön med påhittade huvuden och egen klocka. Klockan går 60 bilder i sekunden, och filmerna har 20 rutor i sekunden när inget annat sägs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kravLed, skapaFilmspelare } from '../filmspelare.ts';
import type { Filmhuvud, Filmklipp, Filmled } from '../typer.ts';

const PER_SEKUND = 20;
const klipp = (adress: string, bilderPerSekund: number): Filmklipp => ({
  adress,
  bilderPerSekund,
  bild: { bredd: 16, hojd: 9 },
  utsnitt: { x: 0, y: 0, bredd: 16, hojd: 9 },
  genomskinlighet: 'gron',
});
const led = (adress: string, forsta: number, sista: number, takt = PER_SEKUND): Filmled => ({ klipp: klipp(adress, takt), forsta, sista });
/** Ett led på elva rutor, en halv sekund, som börjar på sin tid. */
const paTid = (adress: string, tidigast: number): Filmled => ({ ...led(adress, 0, 10), tidigast });

/** Vad en film gör. Utan rad går den som den ska. */
type Beteende = {
  /** Rutan som syns när filmen har gått så här många ms från `fran`. */
  ruta?: (fran: number, ms: number) => number;
  ladda?: () => void | Promise<void>;
  utanGront?: boolean;
};

function uppstallning(leden: readonly Filmled[], beteenden: Readonly<Record<string, Beteende>> = {}) {
  let nu = 0;
  let klara = 0;
  /** Varje ruta som visades: huvudet, ledet, rutan och tiden. Utan huvud står bilden kvar. */
  const visade: { huvud: number | null; led: number; ruta: number; nu: number }[] = [];
  const laddade: { huvud: number; adress: string; ruta: number; nu: number }[] = [];
  /** Filmerna som har varit framme, i ordning. */
  const framme: string[] = [];
  const slappta: number[] = [];
  const spelar = [false, false];
  const huvud = (nr: 0 | 1): Filmhuvud => {
    let film = '';
    let takt = PER_SEKUND;
    let fran = 0;
    let start: number | null = null;
    const rutan = (): number => {
      if (start === null) return fran;
      const vanlig = (fr: number, ms: number): number => fr + Math.floor((ms * takt) / 1000 + 0.01);
      return (beteenden[film]?.ruta ?? vanlig)(fran, nu - start);
    };
    return {
      bild: nr,
      ladda(ett, ruta) {
        laddade.push({ huvud: nr, adress: ett.adress, ruta, nu });
        [film, takt, fran, start] = [ett.adress, ett.bilderPerSekund, ruta, null];
        return beteenden[film]?.ladda?.();
      },
      spela() {
        start = nu;
        spelar[nr] = true;
      },
      stanna() {
        [fran, start] = [rutan(), null];
        spelar[nr] = false;
      },
      ruta: rutan,
      slapp: () => slappta.push(nr),
    };
  };
  kravLed(leden);
  const spelare = skapaFilmspelare(leden, [huvud(0), huvud(1)], {
    framme(_, { adress }) {
      framme.push(adress);
      return !beteenden[adress]?.utanGront;
    },
    visa: (nr, ledet, ruta) => visade.push({ huvud: nr, led: ledet, ruta, nu }),
    klar: () => klara++,
  });
  const ga = (sekunder: number): void => {
    for (const slut = nu + sekunder * 1000; nu < slut; ) {
      nu += 1000 / 60;
      spelare.tick(nu);
    }
  };
  /** En dold flik: klockan går och inga bilder kommer. */
  const hoppa = (sekunder: number): void => void (nu += sekunder * 1000);
  /** Förbereder, glömmer det som visades då, och startar. */
  const starta = async (): Promise<void> => {
    await spelare.forbered();
    visade.length = laddade.length = framme.length = 0;
    spelare.spela();
  };
  const rutor = (nr: number): number[] => visade.filter((en) => en.led === nr).map(({ ruta }) => ruta);
  return { spelare, visade, laddade, framme, slappta, spelar, ga, hoppa, starta, rutor, klara: () => klara };
}

const fran = (forsta: number, sista: number): number[] => Array.from({ length: sista - forsta + 1 }, (_, i) => forsta + i);

test('skarvrutan visas en gång, huvudena turas om och ingen ruta blir över', async () => {
  const { visade, ga, starta, rutor } = uppstallning([led('a', 10, 30), led('b', 0, 20), led('c', 5, 25)]);
  await starta();
  ga(4);
  assert.deepEqual([rutor(0), rutor(1), rutor(2)], [fran(10, 30), fran(1, 20), fran(6, 25)]);
  const huvuden = [0, 1, 2].map((nr) => [...new Set(visade.filter((en) => en.led === nr).map(({ huvud }) => huvud))]);
  assert.deepEqual(huvuden, [[1], [0], [1]]);
  // Också över skarven står varje ruta sin tid, en bild på skärmen mer eller mindre.
  for (const [i, { nu }] of visade.entries()) if (i > 0) assert.ok(Math.abs(nu - visade[i - 1]!.nu - 50) < 17.5, `bild ${i}`);
});

test('bytet väntar på den sista rutan, också när filmen går långsammare än klockan', async () => {
  const halvfart = (fr: number, ms: number): number => fr + Math.floor((ms * PER_SEKUND) / 2000 + 0.01);
  const { visade, ga, starta, rutor } = uppstallning([led('a', 0, 20), led('b', 0, 5)], { a: { ruta: halvfart } });
  await starta();
  ga(1.9);
  assert.equal(rutor(1).length, 0);
  ga(1);
  assert.deepEqual([rutor(0), rutor(1)], [fran(0, 20), fran(1, 5)]);
  assert.ok(visade.every(({ huvud }) => huvud !== null));
});

test('en film som hoppar förbi ledets slut visar aldrig rutan utanför, och ledet blir ändå klart', async () => {
  const hoppar = (fr: number, ms: number): number => (ms < 500 ? fr + Math.floor(ms / 50) : fr + 40);
  const { visade, ga, starta } = uppstallning([led('a', 0, 20), led('b', 0, 5)], { a: { ruta: hoppar } });
  await starta();
  ga(1);
  const [fore, sista, efter] = visade.slice(visade.findIndex(({ ruta }) => ruta === 9));
  assert.equal(fore!.huvud, 1);
  assert.deepEqual([sista!.led, sista!.ruta, sista!.huvud], [0, 20, null]);
  assert.deepEqual([efter!.led, efter!.ruta, efter!.huvud], [1, 1, 0]);
});

test('nästa film ställs fram 0,75 s före skarven, och direkt när ledet är kortare', async () => {
  const { visade, laddade, ga, starta } = uppstallning([led('a', 0, 40), led('b', 0, 6), led('c', 3, 9)]);
  await starta();
  ga(4);
  const skarv = (nr: number): number => visade.find((en) => en.led === nr)!.nu;
  const [, b, c] = laddade;
  assert.deepEqual([b!.adress, b!.ruta, c!.adress, c!.ruta], ['b', 1, 'c', 4]);
  assert.ok(Math.abs(skarv(1) - b!.nu - 750) < 60, `${skarv(1) - b!.nu} ms före`);
  assert.ok(c!.nu - skarv(1) < 20);
  assert.notEqual(b!.huvud, c!.huvud);
});

test('inget led fastnar, hur låg takten än är: nästa film ställs fram senast vid den sista rutan', async () => {
  for (const takt of [0.25, 0.5, 1, 1.3, 2, 30]) {
    const { visade, laddade, ga, starta, rutor, klara } = uppstallning([led('a', 0, 2, takt), led('b', 0, 2, takt), led('c', 4, 4, takt)]);
    await starta();
    ga(12 + 10 / takt);
    assert.deepEqual([rutor(0), rutor(1), rutor(2), klara()], [fran(0, 2), fran(1, 2), [4], 1], `${takt} bilder per sekund`);
    const sista = visade.find((en) => en.led === 0 && en.ruta === 2)!.nu;
    assert.ok(laddade[1]!.nu <= sista, `${takt} bilder per sekund: ${laddade[1]!.nu - sista} ms efter den sista rutan`);
  }
});

test('vid vanliga takter ställs nästa film fram i samma ruta som alltid: den första med högst 0,75 s kvar', async () => {
  for (const [takt, ruta] of [[24, 43], [25, 43], [30, 39], [60, 16]] as const) {
    const { visade, laddade, ga, starta, rutor } = uppstallning([led('a', 0, 60, takt), led('b', 0, 6, takt)]);
    await starta();
    ga(4);
    assert.deepEqual([rutor(0), rutor(1)], [fran(0, 60), fran(1, 6)], `${takt} bilder per sekund`);
    assert.equal(visade.findLast(({ nu }) => nu <= laddade[1]!.nu)!.ruta, ruta, `${takt} bilder per sekund`);
  }
});

test('en start som uteblir: efter 3 s räknar klockan rutorna, och nästa led går som vanligt', async () => {
  const { visade, ga, starta, rutor } = uppstallning([led('a', 0, 10), led('b', 0, 10), led('c', 0, 10)], { b: { ruta: (fr) => fr } });
  await starta();
  ga(3);
  assert.deepEqual(rutor(1), [1]);
  ga(3);
  assert.deepEqual([rutor(1), rutor(2)], [fran(1, 10), fran(1, 10)]);
  assert.deepEqual(visade.filter((en) => en.led === 1).map(({ huvud }) => huvud), [0, ...fran(2, 10).map(() => null)]);
  // Den kvarstående bilden ligger på huvud 0, så nästa film kommer på det andra.
  assert.ok(visade.filter((en) => en.led === 2).every(({ huvud }) => huvud === 1));
});

test('en film som fastnar mitt i: varje ruta kommer ändå en gång, i ordning', async () => {
  const fastnar = (fr: number, ms: number): number => fr + Math.min(6, Math.floor(ms / 50 + 0.01));
  const { visade, ga, starta, rutor, klara } = uppstallning([led('a', 0, 15)], { a: { ruta: fastnar } });
  await starta();
  ga(5);
  assert.deepEqual(rutor(0), fran(0, 15));
  assert.deepEqual(visade.map(({ huvud }) => huvud === null), fran(0, 15).map((ruta) => ruta > 6));
  assert.equal(klara(), 1);
});

/** De tre sätten som en film kan falla bort på utan väntan. */
const BORTFALL: readonly Beteende[] = [
  { ladda: () => Promise.reject(new Error('trasig')) },
  {
    ladda() {
      throw new Error('trasig');
    },
  },
  { utanGront: true },
];

test('en film som inte går att läsa eller saknar grönt faller bort utan väntan, och rutorna räknas ändå', async () => {
  for (const b of BORTFALL) {
    const { visade, ga, starta, rutor, klara } = uppstallning([led('a', 0, 10), led('b', 0, 10), led('c', 0, 10)], { b });
    await starta();
    ga(0.4);
    // Det nekade löftet hinner fram mellan två bilder.
    await new Promise(setImmediate);
    ga(1.4);
    assert.deepEqual([rutor(0), rutor(1), rutor(2)], [fran(0, 10), fran(1, 10), fran(1, 10)]);
    // Huvud 1 visar bilden som står kvar, så både b och c ställs fram på huvud 0.
    assert.deepEqual([0, 1, 2].map((nr) => visade.find((en) => en.led === nr)!.huvud), [1, null, 0]);
    assert.ok(visade.every((en) => (en.huvud === null) === (en.led === 1)));
    assert.equal(klara(), 1);
  }
});

test('en film som aldrig blir framme stoppar inte rundan, och kommer den för sent visas den inte', async () => {
  let blirKlar = (): void => {};
  let forsta = true;
  const ladda = (): void | Promise<void> => {
    if (forsta) forsta = false;
    else return new Promise((klart) => (blirKlar = klart));
  };
  const { visade, framme, ga, starta, rutor } = uppstallning([led('a', 0, 10), led('b', 0, 10), led('c', 0, 10)], { b: { ladda } });
  await starta();
  ga(3.4);
  assert.equal(rutor(1).length, 0);
  ga(0.3);
  blirKlar();
  await new Promise(setImmediate);
  ga(2);
  assert.deepEqual([rutor(1), rutor(2)], [fran(1, 10), fran(1, 10)]);
  assert.ok(visade.every((en) => (en.huvud === null) === (en.led === 1)));
  assert.deepEqual(framme, ['a', 'c']);
});

test('sista ledet: klar kommer en gång, filmen står still, och en ny start börjar i första rutan', async () => {
  const { spelare, spelar, visade, ga, starta, rutor, klara } = uppstallning([led('a', 0, 10), led('b', 0, 10)]);
  await starta();
  ga(0.9);
  assert.equal(klara(), 0);
  assert.ok(spelare.gar());
  ga(2);
  assert.equal(klara(), 1);
  assert.ok(!spelare.gar());
  assert.deepEqual(spelar, [false, false]);
  visade.length = 0;
  spelare.spela();
  ga(2);
  assert.deepEqual([rutor(0), rutor(1), klara()], [fran(0, 10), fran(1, 10), 2]);
});

test('stall visar rutan genast och stannar filmen, och av två som väntar gäller den sista', async () => {
  const { spelare, spelar, visade, ga, starta } = uppstallning([led('a', 0, 10), led('b', 4, 10)], { b: { ladda: () => Promise.resolve() } });
  await starta();
  ga(0.2);
  visade.length = 0;
  assert.equal(spelare.stall(0, 7), undefined);
  assert.deepEqual(visade.map(({ led: nr, ruta }) => [nr, ruta]), [[0, 7]]);
  assert.deepEqual([spelar, spelare.gar()], [[false, false], false]);
  await Promise.all([spelare.stall(1, 5), spelare.stall(1, 4)]);
  ga(1);
  assert.deepEqual(visade.map(({ led: nr, ruta }) => [nr, ruta]), [[0, 7], [1, 4]]);
  for (const [nr, ruta] of [[1, 3], [1, 11], [2, 4], [0, 1.5]] as const) assert.throws(() => spelare.stall(nr, ruta), RangeError);
  assert.throws(() => kravLed([]), RangeError);
  assert.throws(() => kravLed([led('a', 5, 4)]), RangeError);
});

test('före start visas båda huvudena, en tidig start väntar på det, och efter stang händer inget mer', async () => {
  const { spelare, visade, slappta, ga } = uppstallning([led('a', 0, 10), led('b', 0, 10)], { a: { ladda: () => Promise.resolve() } });
  const redo = spelare.forbered();
  spelare.spela();
  assert.ok(spelare.gar());
  ga(0.1);
  assert.equal(visade.length, 0);
  await redo;
  assert.deepEqual(visade.map(({ huvud, led: nr, ruta }) => [huvud, nr, ruta]), [[1, 1, 1], [0, 0, 0]]);
  await new Promise(setImmediate);
  ga(0.2);
  assert.ok(visade.length > 3);
  const antal = visade.length;
  const sen = spelare.stall(0, 3);
  spelare.stang();
  spelare.stang();
  await sen;
  spelare.spela();
  ga(1);
  assert.equal(visade.length, antal);
  assert.deepEqual([slappta, spelare.gar()], [[0, 1], false]);
});

test('faller den första filmen bort syns inget av nästa före dess tur, vare sig starten är tidig eller sen', async () => {
  for (const a of BORTFALL) {
    for (const tidig of [true, false]) {
      const { spelare, visade, ga, rutor, klara } = uppstallning([led('a', 0, 20), led('b', 0, 20)], { a });
      if (tidig) spelare.spela();
      await spelare.forbered();
      // Korten läggs för första rutan, men ingen film syns.
      assert.deepEqual(visade.map(({ huvud, led: nr, ruta }) => [huvud, nr, ruta]), [[null, 0, 0]]);
      visade.length = 0;
      if (!tidig) spelare.spela();
      // Det nekade löftet hinner fram mellan två bilder.
      ga(0.02);
      await new Promise(setImmediate);
      ga(3);
      assert.deepEqual([rutor(0), rutor(1)], [fran(0, 20), fran(1, 20)]);
      assert.ok(visade.every((en) => (en.huvud === null) === (en.led === 0)));
      assert.equal(klara(), 1);
    }
  }
});

test('en första film som är sen men kommer visas från början, också när den föll bort före starten', async () => {
  let blirKlar = (): void => {};
  const sen = uppstallning([led('a', 0, 10), led('b', 0, 10)], { a: { ladda: () => new Promise((klart) => (blirKlar = klart)) } });
  const redo = sen.spelare.forbered();
  await new Promise(setImmediate);
  assert.equal(sen.visade.length, 0, 'nästa film visas inte medan den första väntar');
  blirKlar();
  await redo;
  assert.deepEqual(sen.visade.map(({ huvud, led: nr }) => [huvud, nr]), [[1, 1], [0, 0]]);

  let forsok = 0;
  const ladda = (): void => {
    if (++forsok === 1) throw new Error('trasig');
  };
  const { visade, ga, starta, rutor } = uppstallning([led('a', 0, 10), led('b', 0, 10)], { a: { ladda } });
  await starta();
  ga(2);
  assert.deepEqual([rutor(0), rutor(1)], [fran(0, 10), fran(1, 10)]);
  assert.ok(visade.every(({ huvud }) => huvud !== null));
});

test('med ett enda led räcker det att ett av huvudena får fram filmen före starten', async () => {
  for (const trasigt of [1, 2]) {
    let forsok = 0;
    const ladda = (): void => {
      if (++forsok === trasigt) throw new Error('trasig');
    };
    const { spelare, visade } = uppstallning([led('a', 4, 10)], { a: { ladda } });
    await spelare.forbered();
    assert.ok(visade.every(({ led: nr, ruta }) => nr === 0 && ruta === 4));
    assert.equal(visade.findLast(({ huvud }) => huvud !== null)?.huvud, trasigt === 1 ? 1 : 0);
  }
});

test('en väntan i skarven: den förra bilden står kvar till ledets tid, hur lång den än är, och filmen kommer i tid', async () => {
  // Väntan är längre än vaktens 3 s, och en del av den är fliken dold.
  for (const dold of [0, 2]) {
    const { visade, laddade, ga, hoppa, starta, rutor, klara } = uppstallning([paTid('a', 200), paTid('b', 6000)]);
    await starta();
    ga(1.5);
    hoppa(dold);
    ga(5.5 - dold);
    assert.deepEqual([rutor(0), rutor(1), klara()], [fran(0, 10), fran(1, 10), 1]);
    assert.ok(visade.every(({ huvud }) => huvud !== null), 'vakten löste ut');
    const borjan = (nr: number): number => visade.find((en) => en.led === nr)!.nu;
    // Ledet börjar på ruta 1, en ruta efter skarvrutans tid.
    assert.ok(Math.abs(borjan(0) - 200) < 35 && Math.abs(borjan(1) - 6050) < 25, `${borjan(0)} och ${borjan(1)}`);
    assert.ok(Math.abs(borjan(1) - laddade[1]!.nu - 750) < 35, `${borjan(1) - laddade[1]!.nu} ms före`);
  }
  // Vakten räknar från ledets tid, så en film som är lite sen visas ändå.
  let blirKlar = (): void => {};
  const sen = uppstallning([paTid('a', 200), paTid('b', 6000)], { b: { ladda: () => new Promise((klart) => (blirKlar = klart)) } });
  const redo = sen.spelare.forbered();
  blirKlar();
  await redo;
  sen.visade.length = 0;
  sen.spelare.spela();
  sen.ga(6.2);
  assert.equal(sen.rutor(1).length, 0);
  blirKlar();
  await new Promise(setImmediate);
  sen.ga(2);
  assert.deepEqual(sen.rutor(1), fran(1, 10));
  assert.ok(sen.visade.every(({ huvud }) => huvud !== null));
});

test('en tid exakt på skarvrutan: den visas en gång, och bilderna går i jämn takt över skarven', async () => {
  const { visade, ga, starta, rutor } = uppstallning([paTid('a', 0), paTid('b', 500), paTid('c', 1000)]);
  await starta();
  ga(3);
  assert.deepEqual([rutor(0), rutor(1), rutor(2)], [fran(0, 10), fran(1, 10), fran(1, 10)]);
  for (const [i, { nu }] of visade.entries()) if (i > 0) assert.ok(Math.abs(nu - visade[i - 1]!.nu - 50) < 17.5, `bild ${i}`);
});

test('ett led vars tid är förbi hoppas över, och ett led vars tid är inne tar över fast det förra inte är klart', async () => {
  const dold = uppstallning([paTid('a', 0), paTid('b', 1000), paTid('c', 3000), paTid('d', 4000)]);
  await dold.starta();
  dold.ga(0.7);
  dold.hoppa(2.2);
  dold.ga(3);
  assert.deepEqual([0, 1, 2, 3].map(dold.rutor), [fran(0, 10), [], fran(1, 10), fran(1, 10)]);
  assert.ok(Math.abs(dold.visade.find((en) => en.led === 2)!.nu - 3050) < 35);

  const lang = uppstallning([{ ...led('a', 0, 60), tidigast: 0 }, paTid('b', 1000)]);
  await lang.starta();
  lang.ga(3);
  assert.deepEqual([lang.rutor(1), lang.klara()], [fran(1, 10), 1]);
  assert.ok(Math.abs(lang.visade.find((en) => en.led === 1)!.nu - 1100) < 70);

  // Är allt förbi när fliken syns igen är filmen slut, och inget av det visas.
  const sen = uppstallning([paTid('a', 0), paTid('b', 1000)]);
  await sen.starta();
  sen.ga(0.7);
  sen.hoppa(5);
  sen.ga(0.1);
  assert.deepEqual([sen.rutor(1), sen.klara()], [[], 1]);
});
