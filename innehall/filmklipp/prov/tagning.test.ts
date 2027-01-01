import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Spelkort } from '@scout/innehall-rorelser/format';
import { kortIRuta, kortsparUr, type Stodpunkt } from '../kortspar.ts';
import { provaSnitt, provaTagning, rorelserutaVid, type Snitt, type Snittled, type Tagningsuppgift } from '../tagning.ts';

const TAGNING = { rutor: 200 };
const ankare = (namn: string, version = 'v1') => ({ namn, version });

/** Ett kort som landar på ruta 30 av 48. Filmen har 24 bilder i sekunden och rörelsen 30. */
const GIV: Snittled = {
  handling: 'ge-kort',
  plats: 4,
  hand: 1,
  kort: 1,
  riktning: null,
  forsta: 10,
  sista: 58,
  fran: ankare('Start'),
  till: ankare('Mitten'),
  rorelse: { avtryck: 'a'.repeat(64), forsta: 0, sista: 60 },
  knutar: [{ filmruta: 10, rorelseruta: 0 }, { filmruta: 40, rorelseruta: 37 }, { filmruta: 58, rorelseruta: 60 }],
};
/** Delar skarvrutan med given. Ingen vet vad biten visar, och den följer ingen rörelse. */
const OKAND: Snittled = {
  ...GIV, handling: null, plats: null, hand: null, kort: null, forsta: 58, sista: 80, fran: ankare('Mitten'), till: ankare('Slut'), rorelse: null, knutar: [],
};
/** Börjar efter stilla rutor. */
const SIST: Snittled = {
  ...GIV, handling: 'marker', hand: null, kort: null, riktning: 'in', forsta: 90, sista: 199, fran: ankare('Slut'), till: ankare('Start'),
  rorelse: { avtryck: 'b'.repeat(64), forsta: 12, sista: 80 },
  knutar: [{ filmruta: 90, rorelseruta: 12 }, { filmruta: 199, rorelseruta: 80 }],
};
const snitt = (...led: readonly unknown[]) => ({ form: 1, led });

/** Varje version ska ge just en brist, och den ska handla om rätt sak. */
function nekar(fall: readonly (readonly [version: unknown, brist: RegExp])[]): void {
  for (const [version, brist] of fall) {
    const brister = provaSnitt(version, TAGNING);
    assert.equal(brister.length, 1, `${brist}: ${brister.join(' ') || 'godkändes'}`);
    assert.match(brister[0]!, brist);
  }
}

test('ett rätt snitt godkänns: delad skarvruta, stilla rutor emellan och ett led utan rörelse', () => {
  const hel: Snitt = { form: 1, led: [GIV, OKAND, SIST] };
  assert.deepEqual(provaSnitt(hel, TAGNING), []);
  // Samma svar när raden har varit i databasen.
  assert.deepEqual(provaSnitt(JSON.parse(JSON.stringify(hel)), TAGNING), []);
  assert.deepEqual(provaSnitt(snitt({ ...OKAND, forsta: 0, sista: 1 }), { rutor: 2 }), []);
});

test('varje fält har sin gräns, och inget annat fält får följa med', () => {
  nekar([
    [{ ...snitt(GIV), form: 2 }, /formen/],
    [{ ...snitt(GIV), person: 'x' }, /Snittet: "person" får inte finnas/],
    [snitt({ ...GIV, valor: 'K' }), /Led 1: "valor" får inte finnas/],
    [snitt(GIV, { ...OKAND, segment: 'x' }), /Led 2: "segment" får inte finnas/],
    [snitt({ ...GIV, fran: { ...GIV.fran, fil: 'x' } }), /ankaret i början: "fil"/],
    [snitt({ ...GIV, rorelse: { ...GIV.rorelse, id: 'x' } }), /rörelsen: "id"/],
    [snitt({ ...GIV, knutar: GIV.knutar.map((knut, i) => (i === 1 ? { ...knut, tid: 1 } : knut)) }), /knut 2: "tid"/],
    [snitt({ ...GIV, handling: '' }), /handlingen saknas/],
    [snitt({ ...GIV, handling: 'x'.repeat(81) }), /handlingen får ha högst 80/],
    [snitt({ ...GIV, handling: 'ge "kort"' }), /handlingen får inte ha citattecken/],
    [snitt({ ...GIV, handling: 'ge\0kort' }), /handlingen får inte ha/],
    [snitt({ ...GIV, handling: 'ge\ud800kort' }), /handlingen får inte ha/],
    [snitt({ ...GIV, plats: 8 }), /platsen/],
    [snitt({ ...GIV, hand: 5 }), /handen/],
    [snitt({ ...GIV, kort: 0 }), /kortets nummer/],
    [snitt({ ...GIV, riktning: 'upp' }), /riktningen/],
    [snitt({ ...GIV, till: ankare('x'.repeat(41)) }), /ankaret i slutet: namnet/],
    [snitt({ ...GIV, till: ankare('Mitten', 'a\\b') }), /ankaret i slutet: versionen/],
    [snitt({ ...GIV, forsta: 10.5 }), /första rutan/],
    [snitt({ ...GIV, rorelse: { ...GIV.rorelse, avtryck: 'A'.repeat(64) } }), /avtrycket/],
    [snitt({ ...GIV, knutar: GIV.knutar.with(1, { filmruta: 40, rorelseruta: 36.5 }) }), /knut 2: rörelsens ruta/],
  ]);
  for (const falt of Object.keys(GIV)) {
    const { [falt as keyof Snittled]: _bort, ...resten } = GIV;
    assert.notDeepEqual(provaSnitt(snitt(resten), TAGNING), [], `${falt} får inte utelämnas`);
  }
});

test('leden ligger i filmen, i ordning, och möts där de delar ruta', () => {
  const utan = (forsta: number, sista: number): Snittled => ({ ...OKAND, forsta, sista });
  nekar([
    [snitt(), /minst ett led/],
    [snitt(utan(5, 5)), /minst två rutor/],
    [snitt(utan(6, 5)), /minst två rutor/],
    [snitt(utan(5, 200)), /finns inte i filmen/],
    [snitt(GIV, { ...OKAND, forsta: 57 }), /Led 1 och 2 går in i varandra/],
    [snitt(SIST, GIV), /Led 1 och 2 går in i varandra eller ligger i fel ordning/],
    [snitt(GIV, { ...OKAND, fran: ankare('Annat') }), /Led 1 och 2 delar en ruta/],
    [snitt(GIV, { ...OKAND, fran: ankare('Mitten', 'v2') }), /Led 1 och 2 delar en ruta/],
  ]);
  // Med en stilla ruta emellan är det inte samma bild, och då prövas inte ankaret.
  assert.deepEqual(provaSnitt(snitt(GIV, { ...OKAND, forsta: 59, fran: ankare('Annat') }), TAGNING), []);
});

test('knutarna börjar och slutar i ändarna och ökar i både film och rörelse', () => {
  const [start, landning, slut] = GIV.knutar as readonly [Stodpunkt, Stodpunkt, Stodpunkt];
  const med = (...knutar: readonly Stodpunkt[]) => snitt({ ...GIV, knutar });
  nekar([
    [snitt({ ...GIV, rorelse: null }), /utan rörelse har inga knutar/],
    [med({ ...start, filmruta: 11 }, landning, slut), /ledets ändar/],
    [med(start, landning, { ...slut, filmruta: 57 }), /ledets ändar/],
    [med({ ...start, rorelseruta: 1 }, landning, slut), /rörelsens ändar/],
    [med(start, landning, { ...slut, rorelseruta: 59 }), /rörelsens ändar/],
    [med(start, { ...landning, filmruta: 10 }, slut), /öka i både/],
    [med(start, { ...landning, rorelseruta: 60 }, slut), /öka i både/],
    [med(start, { ...landning, filmruta: 59 }, slut), /öka i både/],
  ]);
  // Utan knutar, och med en enda, är minst en ände fel.
  for (const version of [med(), med(start), med(slut)]) assert.notDeepEqual(provaSnitt(version, TAGNING), []);
  assert.deepEqual(provaSnitt(med(start, slut), TAGNING), []);
});

test('fel form ger en brist och aldrig ett kast', () => {
  const hal = Array(2) as unknown[];
  for (const v of [undefined, null, 'text', 7, true, [], {}, Symbol('x'), { form: 1 }, { form: 1, led: null }, { form: 1, led: 'text' }, { form: 1, led: { 0: GIV } }]) {
    assert.notDeepEqual(provaSnitt(v, TAGNING), []);
  }
  for (const led of [undefined, null, 'text', 7, [], {}, 1n]) assert.notDeepEqual(provaSnitt(snitt(GIV, led), TAGNING), []);
  assert.equal(provaSnitt({ form: 1, led: hal }, TAGNING).length, 2);
  // Ett hål mitt i knutarna, där ändarna är rätta.
  const [start, , slut] = GIV.knutar;
  nekar([[snitt({ ...GIV, knutar: Object.assign(Array(3), { 0: start, 2: slut }) }), /knut 2 saknas/]]);
  for (const falt of Object.keys(GIV)) {
    for (const v of [undefined, 'x"', -1, 1n, Symbol('x'), {}, [null], hal]) {
      assert.notDeepEqual(provaSnitt(snitt({ ...GIV, [falt]: v }), TAGNING), [], falt);
    }
  }
});

/** Texten som jsonb ger: som JSON, med ett mellanslag efter varje kolon och komma. */
function jsonb(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(jsonb).join(', ')}]`;
  if (typeof v !== 'object' || v === null) return JSON.stringify(v);
  return `{${Object.entries(v).map(([nyckel, x]) => `${JSON.stringify(nyckel)}: ${jsonb(x)}`).join(', ')}}`;
}

test('den största tillåtna listan ryms i databasens 200 000 tecken', () => {
  const STORST = 2_147_483_647;
  const [flestLed, flestKnutar] = [150, 8];
  const storsta = (antalLed: number, antalKnutar: number) =>
    snitt(
      ...Array.from({ length: antalLed }, (_, i): Snittled => {
        const forsta = STORST - 10 * (antalLed - i);
        const knutar = Array.from({ length: antalKnutar }, (_x, k) => ({ filmruta: forsta + k, rorelseruta: forsta + k }));
        const sista = forsta + antalKnutar - 1;
        const langst = { namn: '😀'.repeat(40), version: 'ö'.repeat(100) };
        const mal = { handling: 'x'.repeat(80), plats: 7, hand: 4, kort: STORST, riktning: null } as const;
        return { ...mal, forsta, sista, fran: langst, till: langst, rorelse: { avtryck: 'f'.repeat(64), forsta, sista }, knutar };
      }),
    );
  const film = { rutor: STORST };
  const hel = storsta(flestLed, flestKnutar);
  assert.deepEqual(provaSnitt(hel, film), []);
  // Databasen räknar tecken, så en emoji är ett.
  const tecken = Array.from(jsonb(hel)).length;
  assert.ok(tecken <= 200_000, `${tecken} tecken`);
  assert.deepEqual(provaSnitt(storsta(flestLed + 1, 2), film), ['Snittet: högst 150 led får plats.']);
  assert.deepEqual(provaSnitt(storsta(1, flestKnutar + 1), film), ['Led 1: högst 8 knutar får plats.']);
});

test('rörelsens ruta är exakt i varje knut och går rakt emellan', () => {
  for (const { filmruta, rorelseruta } of GIV.knutar) assert.equal(rorelserutaVid(GIV.knutar, filmruta), rorelseruta);
  // Två olika lutningar: 37 rutor på 30 före landningen, och 23 på 18 efter.
  assert.equal(rorelserutaVid(GIV.knutar, 25), 18.5);
  assert.equal(rorelserutaVid(GIV.knutar, 49), 48.5);
});

test('utanför knutarna finns ingen ruta', () => {
  for (const ruta of [-1, 9, 9.99, 58.01, 59, NaN]) assert.equal(rorelserutaVid(GIV.knutar, ruta), null, `ruta ${ruta}`);
  assert.equal(rorelserutaVid([], 0), null);
});

test('med två knutar är det samma ruta som kortspåret visar, i två takter', () => {
  // Kortet glider 1 cm per ruta, så dess mitt säger vilken ruta av rörelsen som syns.
  const glider = Array.from({ length: 61 }, (_, n): Spelkort => ({ c: [n / 100, 0.001, -1], l: [0, 0, -1], n: [0, 1, 0] }));
  for (const [bilderPerSekund, sista] of [[24, 51], [60, 123]] as const) {
    const knutar = [{ filmruta: 3, rorelseruta: 0 }, { filmruta: sista, rorelseruta: 60 }] as const;
    const spar = kortsparUr(glider, knutar, { rutor: sista + 3, bilderPerSekund });
    for (let ruta = 0; ruta < sista + 3; ruta++) {
      const horn = kortIRuta(spar, 1, ruta);
      const vantad = rorelserutaVid(knutar, ruta);
      assert.equal(horn === null, vantad === null, `ruta ${ruta}`);
      if (horn && vantad !== null) assert.ok(Math.abs(horn.reduce((summa, [x]) => summa + x, 0) * 25 - vantad) < 1e-9, `ruta ${ruta}`);
    }
  }
});

const FARGER = [0, 177, 64, 3, 180, 66];
const UPPGIFT: Tagningsuppgift = {
  metod: 'filmad-person', kvalitet: null, kamera: 'kamera-1', bordsform: 'halvcirkel', rutor: 200, bilderPerSekund: 24,
  bild: { bredd: 1920, hojd: 1080 }, kort: 'syns', gront: { form: 1, kolumner: 2, rader: 1, farger: FARGER },
};

test('en hel tagning godkänns, också utan grön bakgrund och ur databasen', () => {
  assert.deepEqual(provaTagning(UPPGIFT), []);
  assert.deepEqual(provaTagning(JSON.parse(JSON.stringify(UPPGIFT))), []);
  assert.deepEqual(provaTagning({ ...UPPGIFT, metod: 'genererad-ankarbild', kvalitet: 'slutlig', kort: 'syns-inte', gront: null }), []);
});

test('tagningens fält har databasens gränser, och det gröna bär bara tal', () => {
  const gront = (andrat: object) => ({ gront: { ...UPPGIFT.gront, ...andrat } });
  const fall: readonly (readonly [andring: object, brist: RegExp])[] = [
    [{ metod: 'annan' }, /metoden/],
    [{ kvalitet: 'prov' }, /Tagningen: bara en genererad film/],
    [{ metod: 'genererad-dockfilm' }, /Tagningen: en genererad film ska ha/],
    [{ kamera: 'x'.repeat(41) }, /kameran/],
    [{ bordsform: '' }, /bordets form/],
    [{ rutor: 0 }, /antalet rutor/],
    [{ bilderPerSekund: 29.97 }, /bilder per sekund/],
    [{ bild: { bredd: 1920 } }, /Bilden: höjden/],
    [{ kort: true }, /korten ska vara/],
    [{ dealer: 'x' }, /Tagningen: "dealer" får inte finnas/],
    [{ gront: undefined }, /Det gröna saknas/],
    [gront({ form: 2 }), /Det gröna: formen/],
    [gront({ rader: 2 }), /Det gröna: färgerna/],
    [gront({ farger: FARGER.with(4, 256) }), /Det gröna: färgerna/],
    [gront({ farger: [...FARGER.slice(1), 'text'] }), /Det gröna: färgerna/],
    [gront({ farger: Array(6) }), /Det gröna: färgerna/],
    [gront({ namn: 'x' }), /Det gröna: "namn" får inte finnas/],
    [gront({ kolumner: 4097 }), /högst 4096 fält/],
  ];
  for (const [andring, brist] of fall) {
    const brister = provaTagning({ ...UPPGIFT, ...andring });
    assert.equal(brister.length, 1, `${brist}: ${brister.join(' ') || 'godkändes'}`);
    assert.match(brister[0]!, brist);
  }
  for (const v of [undefined, null, 'text', 7, [], {}, 1n]) assert.notDeepEqual(provaTagning(v), []);
  for (const falt of Object.keys(UPPGIFT)) {
    for (const v of [undefined, '', -1, [], {}, 1n]) assert.notDeepEqual(provaTagning({ ...UPPGIFT, [falt]: v }), [], falt);
  }
});

test('det största gröna ryms i databasens 65 536 tecken', () => {
  const storst = { form: 1, kolumner: 32, rader: 128, farger: Array<number>(32 * 128 * 3).fill(255) };
  assert.deepEqual(provaTagning({ ...UPPGIFT, gront: storst }), []);
  assert.ok(jsonb(storst).length <= 65_536, `${jsonb(storst).length} tecken`);
});
