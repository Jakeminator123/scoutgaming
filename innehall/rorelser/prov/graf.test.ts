// Provar grafen på en liten påhittad lista: kapningen, kanterna, den kortaste följden, luckor och stopp.
//
// En film skrivs som sin väg: ställning, antal rutor med båda ändarna, ställning och så vidare. Samma väg med samma rutor är
// samma bilder, alltså samma segment.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { KortId } from '@scout/innehall-bord/format';
import type { Lista, Rad, Skarv } from '../paket/format.ts';
import { grafUr, kedja, SKON, spela, VILAN, type Graf, type Kant, type Spelning, type Steg } from '../paket/graf.ts';

const BYTET = 'A2M';
type Vagen = readonly [string, ...(string | number)[]];

function film(avtryck: string, handling: string, vag: Vagen, mer: Partial<Rad> = {}): Rad {
  const poser = vag.filter((x) => typeof x === 'string');
  const langder = vag.filter((x) => typeof x === 'number');
  let ruta = 0;
  const skarvar = langder.slice(0, -1).map((langd, i): Skarv => {
    ruta += langd - 1;
    return [ruta, ruta, poser[i + 1]!];
  });
  return {
    avtryck,
    kategori: 'prov',
    mapp: 'L1',
    niva: 1,
    fran: poser[0]!,
    till: poser.at(-1)!,
    rutor: ruta + langder.at(-1)!,
    handling,
    segment: langder.map((langd, i) => `${poser[i]}-${langd}-${poser[i + 1]}`),
    ...(skarvar.length ? { skarvar } : {}),
    ...mer,
  };
}
/** Ett kort till plats 1, från handbytet till sin ställning och vidare. */
const giv = (avtryck: string, kort: number, rutor: number, vidare: string): Rad =>
  film(avtryck, 'ge-kort', [BYTET, 9, `K${kort}`, rutor, vidare], {
    mal: { plats: 1, hand: 1, kort },
    kort: [{ rutor: [0, 6], lagger: `P1H1C${kort}` }],
  });

// Svepet är kortare än vägen till skon, så en följd som får gå genom det väljer det.
const TILL_SKON = film('till-skon', 'till-skon', [VILAN, 10, SKON]);
const DRAGET = film('draget', 'dra-kort', [SKON, 8, BYTET]);
const FILMER: readonly Rad[] = [
  film('svepet', 'svep', [VILAN, 5, SKON]),
  TILL_SKON,
  DRAGET,
  giv('ett-skon', 1, 6, SKON),
  giv('ett-vilan', 1, 14, VILAN),
  giv('ett-bytet', 1, 7, BYTET),
  giv('tva-skon', 2, 6, SKON),
  giv('tva-bytet', 2, 7, BYTET),
  film('dealern', 'ge-kort', [BYTET, 9, SKON, 11, VILAN], { mal: { kort: 3 }, kort: [{ rutor: [0, 7], lagger: 'DC3' }] }),
  film('fran-skon', 'fran-skon', [SKON, 11, VILAN]),
  film('andas', 'vila', [VILAN, 20, VILAN]),
  film('vander', 'vand-kort', [VILAN, 30, VILAN], { kort: [{ rutor: [1, 20], tar: 'DC2', lagger: 'DC2' }] }),
  film('samlar-forst', 'samla-in', [VILAN, 4, 'S1']),
  film('samlar-sist', 'samla-in', ['S1', 6, VILAN]),
];

const listan = (rader: readonly Rad[]): Lista => ({
  bilderPerSekund: 30,
  bild: { bredd: 16, hojd: 9 },
  poser: Object.fromEntries(
    rader
      .flatMap(({ fran, till, skarvar = [] }) => [fran, till, ...skarvar.map(([, , pos]) => pos)])
      .map((namn) => [namn, { ankare: namn, version: `version-${namn}` }]),
  ),
  rader,
});
const graf = (rader: readonly Rad[] = FILMER): Graf => grafUr(listan(rader));
const utan = (...borta: string[]): Graf => graf(FILMER.filter(({ avtryck }) => !borta.includes(avtryck)));
const alla = ({ ut }: Graf): Kant[] => [...ut.values()].flat();
const kanten = (g: Graf, segment: string): Kant => {
  const lika = alla(g).filter((kant) => kant.segment === segment);
  assert.equal(lika.length, 1, `${segment} är inte precis en kant`);
  return lika[0]!;
};
const kort = (nr: number, mer: Partial<Steg> = {}): Steg => ({
  handling: 'ge-kort', mal: { plats: 1, hand: 1, kort: nr }, lagger: `P1H1C${nr}` as KortId, ...mer,
});
const vagen = ({ led }: Spelning): string[] => led.map(({ kant }) => kant.segment);
const stegen = ({ led }: Spelning): (number | null)[] => led.map(({ steg }) => steg);
const filmerna = ({ led }: Spelning): string[] => led.map(({ film: { avtryck, nr } }) => `${avtryck}:${nr}`);

test('en film kapas vid en skarv, och vid två', () => {
  const g = graf([giv('en', 1, 6, SKON), film('tva', 'titta', ['X', 5, 'Y', 6, 'Z', 7, 'X'])]);
  const { hemvag, lagger, filmer, ...lagt } = kanten(g, `${BYTET}-9-K1`);
  assert.deepEqual(lagt, { segment: `${BYTET}-9-K1`, fran: BYTET, till: 'K1', rutor: 9, handling: 'ge-kort', mal: { plats: 1, hand: 1, kort: 1 } });
  assert.deepEqual([hemvag, lagger, filmer], [false, 'P1H1C1', [{ avtryck: 'en', start: 0, nr: 0 }]]);
  const hem = kanten(g, `K1-6-${SKON}`);
  assert.deepEqual([hem.hemvag, hem.lagger, hem.filmer], [true, undefined, [{ avtryck: 'en', start: 8, nr: 1 }]]);
  assert.deepEqual(['X-5-Y', 'Y-6-Z', 'Z-7-X'].map((s) => kanten(g, s)).map(({ rutor, filmer: [bit] }) => [rutor, bit!.start]), [[5, 0], [6, 4], [7, 9]]);
  assert.deepEqual(g.ut.get('Y')!.map(({ till }) => till), ['Z']);
});

test('står filmen still i skarven börjar nästa bit i skarvens sista ruta', () => {
  const g = graf([film('still', 'titta', ['X', 5, 'Y', 6, 'Z'], { rutor: 13, skarvar: [[4, 7, 'Y']] })]);
  assert.deepEqual([kanten(g, 'X-5-Y').rutor, kanten(g, 'Y-6-Z').rutor], [5, 6]);
  assert.equal(kanten(g, 'Y-6-Z').filmer[0]!.start, 7);
});

test('ett kort i skarvrutan hör till biten där det rör sig', () => {
  const bada = (sista: number, forsta: number, skarv: Skarv) =>
    graf([film('byter', 'titta', ['X', 5, 'Y', 6, 'Z'], {
      rutor: 5 + 6 + skarv[1] - skarv[0] - 1,
      skarvar: [skarv],
      kort: [{ rutor: [0, sista], lagger: 'DC1' }, { rutor: [forsta, 12], tar: 'DC2' }],
    })]);
  for (const g of [bada(4, 4, [4, 4, 'Y']), bada(7, 7, [4, 7, 'Y']), bada(4, 4, [4, 7, 'Y'])]) {
    const [forst, sedan] = [kanten(g, 'X-5-Y'), kanten(g, 'Y-6-Z')];
    assert.deepEqual([forst.tar, forst.lagger, sedan.tar, sedan.lagger], [undefined, 'DC1', 'DC2', undefined]);
    assert.equal(sedan.hemvag, false, 'en bit som tar ett kort är ingen hemväg');
  }
});

test('lika segment är en kant med alla sina filmer, och den hela filmens handling och mål gäller', () => {
  const g = graf();
  const hem = kanten(g, `${SKON}-11-${VILAN}`);
  assert.deepEqual([hem.handling, hem.mal, hem.hemvag], ['fran-skon', undefined, false]);
  assert.deepEqual(hem.filmer, [{ avtryck: 'fran-skon', start: 0, nr: 0 }, { avtryck: 'dealern', start: 8, nr: 1 }]);
  assert.deepEqual(kanten(g, `${BYTET}-9-K1`).filmer.map(({ avtryck }) => avtryck), ['ett-skon', 'ett-vilan', 'ett-bytet']);
  const forst = kanten(graf([film('b', 'titta', ['X', 5, 'Y', 6, 'Z']), film('a', 'vila', ['X', 5, 'Y', 7, 'Z'])]), 'X-5-Y');
  assert.equal(forst.handling, 'titta', 'utan en hel film gäller den första i listan');
});

test('två hela filmer med samma bilder men olika handling: den första i listan gäller, och den andra blir en lucka', () => {
  const [a, b] = [film('a', 'titta', [VILAN, 5, VILAN]), film('b', 'peka', [VILAN, 5, VILAN])];
  const luckor = (...rader: Rad[]) => ['titta', 'peka'].filter((handling) => spela(graf(rader), [{ handling }]).luckor.length > 0);
  assert.deepEqual([luckor(a, b), luckor(b, a)], [['peka'], ['titta']]);
});

test('delar, filmer utan nivå och filmer utan handling är inte med', () => {
  const { niva: _niva, ...parkerad } = film('parkerad', 'titta', ['X', 4, 'Y']);
  const { handling: _handling, ...otolkad } = film('otolkad', 'titta', ['X', 5, 'Y']);
  const del = film('del', 'titta', ['X', 6, 'Y'], { ur: 'med', start: 0 });
  assert.deepEqual(alla(graf([parkerad, otolkad, del, film('med', 'titta', ['X', 7, 'Y'])])).map(({ segment }) => segment), ['X-7-Y']);
});

test('den kortaste vägen väljs, och skarvrutan räknas en gång', () => {
  const lang = film('omvagen', 'till-skon', [VILAN, 12, SKON]);
  const svar = spela(graf([lang, ...FILMER]), [kort(1)]);
  assert.deepEqual(vagen(svar), [`${VILAN}-10-${SKON}`, `${SKON}-8-${BYTET}`, `${BYTET}-9-K1`]);
  assert.deepEqual(stegen(svar), [null, null, 0]);
  assert.deepEqual([svar.rutor, svar.luckor, svar.stopp], [10 + 7 + 8, [], null]);
  // Två filmer med 5 och 6 rutor är 10 rutor i följd, alltså kortare än en film med 11.
  // Den långa står först i listan: den närmaste ställningen tas ändå först.
  const tva = [film('c', 'till-skon', ['X', 11, 'Y']), film('a', 'till-skon', ['X', 5, 'M']), film('b', 'dra-kort', ['M', 6, 'Y']), film('d', 'titta', ['Y', 3, 'Y'])];
  assert.deepEqual(vagen(spela(graf(tva), [{ handling: 'titta' }], 'X')), ['X-5-M', 'M-6-Y', 'Y-3-Y']);
  assert.deepEqual(spela(graf(), []), { led: [], rutor: 0, luckor: [], stopp: null });
});

test('kortast räknas över alla steg, inte ett steg i taget', () => {
  const g = graf([film('kort', 'titta', ['X', 5, 'Y']), film('tillbaka', 'fran-skon', ['Y', 30, 'X']), film('lang', 'titta', ['X', 10, 'X']), film('sen', 'peka', ['X', 4, 'X'])]);
  assert.deepEqual(vagen(spela(g, [{ handling: 'titta' }], 'X')), ['X-5-Y']);
  assert.deepEqual(vagen(spela(g, [{ handling: 'titta' }, { handling: 'peka' }], 'X')), ['X-10-X', 'X-4-X']);
});

test('följden går aldrig genom ett svep, en gest eller ett kort som ingen bad om', () => {
  assert.deepEqual(vagen(spela(graf(), [kort(1)]))[0], `${VILAN}-10-${SKON}`);
  const stoppad = spela(utan('till-skon'), [kort(1)]);
  assert.deepEqual([stoppad.stopp, stoppad.led, stoppad.luckor], [0, [], []]);
  const medMal = film('till-nagon', 'till-skon', [VILAN, 3, SKON], { mal: { plats: 2 } });
  const medKort = film('med-kort', 'till-skon', [VILAN, 4, SKON], { kort: [{ rutor: [0, 2], lagger: 'DC9' }] });
  assert.equal(spela(graf([medMal, medKort, ...FILMER.filter((rad) => rad !== TILL_SKON)]), [kort(1)]).stopp, 0);
});

test('en hemväg binder ihop två steg men gör aldrig steget en gång till', () => {
  const svar = spela(graf(), [kort(1), kort(2)]);
  assert.deepEqual(vagen(svar).slice(2), [`${BYTET}-9-K1`, `K1-7-${BYTET}`, `${BYTET}-9-K2`]);
  assert.deepEqual(stegen(svar), [null, null, 0, null, 1]);
  const { luckor } = spela(graf(), [{ handling: 'ge-kort', mal: { plats: 1, hand: 1, kort: 1 }, fran: 'K1' }]);
  assert.deepEqual(luckor, [0]);
});

test('en hemväg som egen hel film binder också ihop två steg, fast den har mål', () => {
  const mal = { plats: 1, hand: 1, kort: 1 } as const;
  const hem = film('hem', 'hand-hem', ['K1', 7, BYTET], { mal });
  const g = graf([...FILMER, hem]);
  const { handling, hemvag, filmer } = kanten(g, `K1-7-${BYTET}`);
  assert.deepEqual([handling, hemvag, filmer.map(({ avtryck }) => avtryck)], ['hand-hem', false, ['hem', 'ett-bytet']]);
  const svar = spela(g, [kort(1), kort(2)]);
  assert.deepEqual([vagen(svar), stegen(svar)], [vagen(spela(graf(), [kort(1), kort(2)])), [null, null, 0, null, 1]]);
  assert.deepEqual(stegen(spela(g, [kort(1), { handling: 'hand-hem', mal }], BYTET)), [0, 1], 'den går också att be om');
  const medKort = { ...hem, kort: [{ rutor: [0, 3], lagger: 'DC9' }] } as const;
  assert.equal(spela(graf([...FILMER.filter(({ avtryck }) => avtryck !== 'draget'), medKort]), [kort(1), kort(2)], BYTET).stopp, 1);
});

test('ett steg är gjort först när kortet är taget och lagt, och biten före kortet är bara väg', () => {
  const vander = film('vander', 'vand-kort', [VILAN, 5, SKON, 9, VILAN], { kort: [{ rutor: [6, 10], tar: 'DC2', lagger: 'DC2' }] });
  const vand = spela(graf([vander]), [{ handling: 'vand-kort' }]);
  assert.deepEqual([vagen(vand), stegen(vand)], [[`${VILAN}-5-${SKON}`, `${SKON}-9-${VILAN}`], [null, 0]]);
  const delar = film('delar', 'dela', [VILAN, 5, 'X', 6, 'Y', 4, SKON], { mal: { plats: 1, hand: 2 }, kort: [{ rutor: [2, 8], tar: 'P1H1C2', lagger: 'P1H2C1' }] });
  const [tar, lagger, hem] = [`${VILAN}-5-X`, 'X-6-Y', `Y-4-${SKON}`];
  assert.deepEqual([tar, lagger, hem].map((s) => kanten(graf([delar]), s).hemvag), [false, false, true]);
  const dela: Steg = { handling: 'dela', mal: { plats: 1, hand: 2 } };
  const delat = spela(graf([delar]), [{ ...dela, sedan: SKON }]);
  assert.deepEqual([vagen(delat), stegen(delat), delat.rutor], [[tar, lagger, hem], [0, 0, null], 5 + 5 + 3]);
  assert.deepEqual(vagen(spela(graf([delar]), [{ ...dela, fran: VILAN, till: 'Y', lagger: 'P1H2C1' }])), [tar, lagger]);
  // Är biten där kortet läggs precis en annan hel film gäller den filmens handling. Då gör den här filmen inget av stegen.
  const annan = film('annan', 'titta', ['X', 6, 'Y'], { kort: [{ rutor: [0, 4], lagger: 'P1H2C1' }] });
  const g = graf([delar, annan]);
  assert.deepEqual([spela(g, [dela]).luckor, spela(g, [{ handling: 'titta' }]).stopp], [[0], 0]);
});

test('en hel giv från skon med skarv vid handbytet går utan ett eget drag', () => {
  const hel = film('hel', 'ge-kort', [SKON, 8, BYTET, 9, 'K1', 6, SKON], { mal: { plats: 1, hand: 1, kort: 1 }, kort: [{ rutor: [3, 13], lagger: 'P1H1C1' }] });
  const svar = spela(graf([TILL_SKON, hel]), [kort(1, { sedan: SKON })]);
  assert.deepEqual([stegen(svar), filmerna(svar)], [[null, null, 0, null], ['till-skon:0', 'hel:0', 'hel:1', 'hel:2']]);
});

test('ett steg prövar handlingen, målet, kortet och ställningarna', () => {
  const gors = (steg: Steg): boolean => spela(graf(), [steg]).luckor.length === 0;
  assert.ok(gors(kort(1)));
  assert.ok(gors({ handling: 'ge-kort', mal: { kort: 3 } }));
  assert.ok(!gors({ handling: 'ge-kort', mal: { plats: 2, hand: 1, kort: 1 } }));
  assert.ok(!gors({ handling: 'ge-kort', mal: { plats: 1, hand: 2, kort: 1 } }));
  assert.ok(!gors({ handling: 'ge-kort' }), 'utan mål duger bara en film utan mål');
  assert.ok(!gors(kort(1, { lagger: 'P1H1C2' })));
  const markerIn = graf([film('marker-in', 'marker', [VILAN, 12, VILAN], { mal: { plats: 1, riktning: 'in' } })]);
  const marker = (riktning: 'ut' | 'in') => spela(markerIn, [{ handling: 'marker', mal: { plats: 1, riktning } }]).luckor;
  assert.deepEqual([marker('in'), marker('ut')], [[], [0]]);
  const samlar = spela(graf(), [{ handling: 'samla-in', fran: VILAN }, { handling: 'samla-in', till: VILAN }]);
  assert.deepEqual(vagen(samlar), [`${VILAN}-4-S1`, `S1-6-${VILAN}`]);
  assert.equal(spela(graf(), [{ handling: 'samla-in', till: VILAN }]).stopp, 0, 'början av insamlingen är inte slutet');
});

/** En delning på plats 1. Utan `franHand` tar den kortet från handen närmast före. */
const delning = (avtryck: string, hand: 2 | 3, rutor: number, franHand?: 1): Rad => film(avtryck, 'dela', [VILAN, rutor, SKON], {
  mal: { plats: 1, hand, ...(franHand && { franHand }) },
  kort: [{ rutor: [1, 3], tar: `P1H${franHand ?? hand - 1}C2` as KortId, lagger: `P1H${hand}C1` }],
});
const delar = (g: Graf, mal: Steg['mal']): Spelning => spela(g, [{ handling: 'dela', ...(mal && { mal }) }]);

test('två delningar till samma hand från olika händer är två vägar, och utan källhand gäller handen närmast före', () => {
  // Den från hand 1 är kortare, så den hade vunnit om källan inte räknades.
  const rader = [delning('ur-ett', 3, 6, 1), delning('ur-tva', 3, 9), delning('till-tva', 2, 7)];
  for (const g of [graf(rader), graf(rader.toReversed())]) {
    assert.deepEqual(filmerna(delar(g, { plats: 1, hand: 3 })), ['ur-tva:0']);
    assert.deepEqual(filmerna(delar(g, { plats: 1, hand: 3, franHand: 2 })), ['ur-tva:0']);
    assert.deepEqual(filmerna(delar(g, { plats: 1, hand: 3, franHand: 1 })), ['ur-ett:0']);
    assert.deepEqual(filmerna(delar(g, { plats: 1, hand: 2 })), ['till-tva:0']);
    // Kanten bär källan, och den vanliga är skriven som förut.
    assert.deepEqual([6, 9].map((rutor) => kanten(g, `${VILAN}-${rutor}-${SKON}`)).map(({ mal, tar }) => [mal, tar]), [
      [{ plats: 1, hand: 3, franHand: 1 }, 'P1H1C2'], [{ plats: 1, hand: 3 }, 'P1H2C2'],
    ]);
    assert.equal(alla(g).length, rader.length);
  }
});

test('finns bara delningen från en annan hand är steget utan källhand en lucka, och aldrig den', () => {
  const g = graf([delning('ur-ett', 3, 6, 1)]);
  assert.deepEqual([delar(g, { plats: 1, hand: 3 }).luckor, delar(g, { plats: 1, hand: 3, franHand: 1 }).luckor], [[0], []]);
  assert.deepEqual(delar(graf([delning('ur-tva', 3, 9)]), { plats: 1, hand: 3, franHand: 1 }).luckor, [0]);
});

test('sedan styr vägen hem', () => {
  const hem = (sedan: string) => vagen(spela(graf(), [kort(1, { sedan })], BYTET));
  assert.deepEqual(hem(SKON), [`${BYTET}-9-K1`, `K1-6-${SKON}`]);
  assert.deepEqual(hem(BYTET), [`${BYTET}-9-K1`, `K1-7-${BYTET}`]);
  assert.deepEqual(hem(VILAN), [`${BYTET}-9-K1`, `K1-14-${VILAN}`]);
  const over = spela(graf(), [kort(1, { sedan: SKON }), { handling: 'vand-kort' }], BYTET);
  assert.deepEqual(vagen(over), [`${BYTET}-9-K1`, `K1-6-${SKON}`, `${SKON}-11-${VILAN}`, `${VILAN}-30-${VILAN}`]);
  const ett = kedja(graf(), { fran: BYTET, till: SKON, steg: kort(1) });
  assert.deepEqual([vagen(ett), ett.rutor, ett.stopp], [hem(SKON), 14, null]);
});

test('ett steg utan film är en lucka: dealern går till vilan, och sedan gäller inte', () => {
  const marker: Steg = { handling: 'marker', mal: { plats: 1, riktning: 'ut' }, sedan: SKON };
  const svar = spela(graf(), [kort(1), marker, { handling: 'vand-kort' }], BYTET);
  assert.deepEqual(vagen(svar), [`${BYTET}-9-K1`, `K1-14-${VILAN}`, `${VILAN}-30-${VILAN}`]);
  assert.deepEqual([stegen(svar), svar.luckor, svar.stopp], [[0, null, 2], [1], null]);
  const sist = spela(graf(), [kort(1), marker], BYTET);
  assert.deepEqual([sist.led.at(-1)!.kant.till, sist.luckor], [VILAN, [1]]);
});

test('en film som inte går att nå ger stopp med stegets index, och det som hann spelas', () => {
  const svar = spela(utan('draget', 'ett-bytet'), [kort(1), kort(2), kort(1)], BYTET);
  assert.deepEqual([svar.stopp, vagen(svar), svar.rutor, svar.luckor], [1, [`${BYTET}-9-K1`], 9, []]);
  const ingenVagHem = spela(utan('ett-skon', 'till-skon'), [kort(1, { sedan: SKON })], BYTET);
  assert.deepEqual([ingenVagHem.stopp, vagen(ingenVagHem)], [0, [`${BYTET}-9-K1`]]);
  const ingenVila = spela(graf([DRAGET]), [{ handling: 'marker' }], SKON);
  assert.deepEqual([ingenVila.stopp, ingenVila.luckor], [0, []]);
});

test('en väntan kostar ingen tid men står i följden', () => {
  const vantar: Steg = { handling: 'vila', vantar: true };
  const [med, bara] = [spela(graf(), [{ handling: 'vand-kort' }, vantar]), spela(graf(), [vantar])];
  assert.deepEqual([vagen(med), med.rutor], [[`${VILAN}-30-${VILAN}`, `${VILAN}-20-${VILAN}`], 30]);
  assert.deepEqual([stegen(bara), bara.rutor], [[0], 0]);
  assert.equal(spela(graf(), [{ handling: 'vila' }]).rutor, 20);
  // En lång slinga är inte dyrare än en kort, så den kortaste vägen vidare avgör.
  const slingor = graf([film('lang', 'vila', ['X', 30, 'X']), film('bort', 'vila', ['X', 5, 'Y']), film('hem', 'fran-skon', ['Y', 10, 'X']), film('pekar', 'peka', ['X', 4, 'X'])]);
  assert.deepEqual(vagen(spela(slingor, [vantar, { handling: 'peka' }], 'X')), ['X-30-X', 'X-4-X']);
});

test('filmen som fortsätter från förra ledet spelas vidare', () => {
  assert.deepEqual(filmerna(spela(graf(), [kort(1), kort(2, { sedan: SKON })], BYTET)), ['ett-bytet:0', 'ett-bytet:1', 'tva-skon:0', 'tva-skon:1']);
  const dealern = spela(graf(), [{ handling: 'ge-kort', mal: { kort: 3 }, sedan: VILAN }], BYTET);
  assert.deepEqual(filmerna(dealern), ['dealern:0', 'dealern:1']);
  assert.deepEqual(filmerna(spela(graf(), [{ handling: 'vand-kort' }], SKON)), ['fran-skon:0', 'vander:0']);
  const still = graf([film('annan', 'titta', ['X', 5, 'Y']), film('still', 'titta', ['X', 5, 'Y', 6, 'Z'], { rutor: 13, skarvar: [[4, 7, 'Y']] })]);
  assert.deepEqual(filmerna(spela(still, [{ handling: 'titta', sedan: 'Z' }], 'X')), ['still:0', 'still:1']);
  // Samma bilder två gånger i en film är en kant, och bitens nummer säger vilken gång det är.
  const tvaGanger = graf([film('igen', 'titta', ['X', 5, 'Y', 6, 'X', 5, 'Y'])]);
  assert.deepEqual(filmerna(spela(tvaGanger, [{ handling: 'titta' }, { handling: 'titta' }], 'X')), ['igen:0', 'igen:1', 'igen:2']);
});

test('två lika långa följder ger samma svar, vilken ordning listan än har', () => {
  const lika = [
    film('a', 'till-skon', ['X', 5, 'M1']), film('b', 'till-skon', ['X', 5, 'M2']),
    film('c', 'dra-kort', ['M1', 6, 'Y']), film('d', 'dra-kort', ['M2', 6, 'Y']),
    film('e', 'dra-kort', ['X', 10, 'Y'], { segment: ['z'] }), film('f', 'titta', ['Y', 3, 'Y'], { segment: ['t2'] }), film('g', 'titta', ['Y', 3, 'Y'], { segment: ['t1'] }),
  ];
  const svar = (rader: readonly Rad[]) => vagen(spela(graf(rader), [{ handling: 'titta' }], 'X'));
  assert.deepEqual(svar(lika), ['z', 't1'], 'färst kanter först, sedan segmentets avtryck');
  assert.deepEqual(svar(lika.toReversed()), svar(lika));
  const tva = lika.filter(({ avtryck }) => avtryck !== 'e');
  assert.deepEqual(svar(tva), ['X-5-M1', 'M1-6-Y', 't1']);
  assert.deepEqual(svar(tva.toReversed()), svar(tva));
});

test('grafen läser bara typer, så att den går att köra i webbläsaren', () => {
  const kod = readFileSync(new URL('../paket/graf.ts', import.meta.url), 'utf8');
  const importer = kod.split('\n').filter((rad) => /\bimport\b|\bfrom '/.test(rad));
  assert.ok(importer.length > 0);
  assert.deepEqual(importer.filter((rad) => !rad.startsWith('import type ')), []);
});
