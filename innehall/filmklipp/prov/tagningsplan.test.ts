// Planeringen av tagningarna, som avgör hur många sekunder film som betalas. Allt är påhittade uppgifter. Med få ska planen vara
// den billigaste som finns, och med många ska varje tagning hålla villkoren. Provet räknar själv, utan kodens hjälp.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planeraTagningar, type Filmregler, type Filmuppgift } from '../tagningsplan.ts';

const REGLER: Filmregler = {
  bilderPerSekund: 30, filmtakt: 24, minstSekunder: 3, hogstSekunder: 28, hogstBilder: 8, stilla: ['vila', 'sko'], forsok: 20_000,
};
const uppgift = (id: string, fran: string, till: string, rutor: number, bilder = 0): Filmuppgift => ({ id, fran, till, rutor, bilder, bitar: [id] });
type Plan = ReturnType<typeof planeraTagningar>;
const summan = ({ tagningar }: Plan): number => tagningar.reduce((summa, { sekunder }) => summa + sekunder, 0);
const leden = ({ tagningar }: Plan): string[][] => tagningar.map(({ led }) => led.map(({ id, bara }) => (bara === 'vag' ? `(${id})` : id)));
/** Det som betalas: filmen har en ruta mer än stegen och betalas i hela sekunder. */
const betalas = (steg: number, { bilderPerSekund, filmtakt, minstSekunder }: Filmregler): number =>
  Math.max(minstSekunder, Math.ceil((Math.round((steg * filmtakt) / bilderPerSekund) + 1) / filmtakt));
const slump = (fro: number) => (under: number): number => (fro = (fro * 48_271) % 2_147_483_647) % under;

/** Prövar planen mot villkoren, led för led. */
function provad(uppgifter: readonly Filmuppgift[], regler: Filmregler, vagar: readonly Filmuppgift[] = []): Plan {
  const plan = planeraTagningar(uppgifter, regler, vagar);
  const alla = new Map([...vagar, ...uppgifter].map((en) => [en.id, en]));
  for (const { led, sekunder } of plan.tagningar) {
    const filmade = led.map(({ id }) => alla.get(id)!);
    assert.ok(regler.stilla.includes(filmade[0]!.fran) && regler.stilla.includes(filmade.at(-1)!.till), 'En tagning börjar eller slutar inte stilla.');
    for (const [i, en] of filmade.slice(1).entries()) assert.equal(en.fran, filmade[i]!.till, 'Två led möts inte.');
    assert.equal(sekunder, betalas(filmade.reduce((summa, { rutor }) => summa + rutor - 1, 0), regler));
    assert.ok(sekunder <= regler.hogstSekunder, 'En tagning är för lång.');
    assert.ok(filmade.reduce((summa, { bilder }) => summa + bilder + 1, -1) <= regler.hogstBilder, 'En tagning har för många bilder.');
  }
  const gjorda = plan.tagningar.flatMap(({ led }) => led.filter(({ bara }) => bara === 'uppgift').map(({ id }) => id));
  assert.deepEqual([...gjorda, ...plan.onadda].sort(), uppgifter.map(({ id }) => id).sort(), 'Varje uppgift ska filmas en gång eller vara onådd.');
  return plan;
}

/** Den billigaste planen som finns, som [sekunder, tagningar]: varje möjlig tagning, och varje sätt att täcka allt med dem. */
function billigast(uppgifter: readonly Filmuppgift[], regler: Filmregler): number[] {
  const tagningar = new Map<number, number>();
  const ga = (har: string, steg: number, bilder: number, filmat: number): void => {
    const sekunder = betalas(steg, regler);
    if (bilder > regler.hogstBilder || sekunder > regler.hogstSekunder) return;
    if (filmat && regler.stilla.includes(har)) tagningar.set(filmat, Math.min(tagningar.get(filmat) ?? Infinity, sekunder * 1000 + 1));
    for (const [i, en] of uppgifter.entries()) if (en.fran === har) ga(en.till, steg + en.rutor - 1, bilder + en.bilder + 1, filmat | (1 << i));
  };
  for (const ankare of regler.stilla) ga(ankare, 0, -1, 0);
  const bast: number[] = Array(1 << uppgifter.length).fill(Infinity);
  bast[0] = 0;
  for (const har of bast.keys()) for (const [filmat, pris] of tagningar) bast[har | filmat] = Math.min(bast[har | filmat]!, bast[har]! + pris);
  return [Math.floor(bast.at(-1)! / 1000), bast.at(-1)! % 1000];
}

test('med få uppgifter är planen den billigaste som finns', () => {
  const tal = slump(7);
  const ankare = ['vila', 'sko', 'norr', 'soder'];
  let provade = 0;
  while (provade < 30) {
    const regler = { ...REGLER, hogstSekunder: 6 + tal(6), hogstBilder: 2 + tal(3) };
    const alla = Array.from({ length: 5 + tal(3) }, (_, i) => uppgift(`u${i}`, ankare[tal(4)]!, ankare[tal(4)]!, 5 + tal(80), tal(4) === 0 ? 1 : 0));
    const { onadda } = planeraTagningar(alla, { ...regler, forsok: 0 });
    const uppgifter = alla.filter(({ id }) => !onadda.includes(id));
    if (uppgifter.length < 4) continue;
    const plan = provad(uppgifter, regler);
    assert.deepEqual([summan(plan), plan.tagningar.length], billigast(uppgifter, regler), JSON.stringify({ uppgifter, regler }));
    provade += 1;
  }
});

/** En liten dealer: vägarna mellan vilan, skon och insamlingen, och något att göra på varje plats. */
function dealern(platser: number, fro: number): Filmuppgift[] {
  const tal = slump(fro);
  return [
    uppgift('till-sko', 'vila', 'sko', 26), uppgift('hem', 'sko', 'vila', 26), uppgift('borja', 'vila', 'filt', 11), uppgift('sluta', 'filt', 'vila', 55),
    uppgift('vand', 'vila', 'vila', 115),
    ...Array.from({ length: platser }, (_, i) => [uppgift(`kort-${i}`, 'sko', 'sko', 60 + tal(16), 1), uppgift(`samla-${i}`, 'filt', 'filt', 20 + tal(16))]).flat(),
  ];
}

test('med många uppgifter håller varje tagning villkoren, och varje uppgift filmas en gång', () => {
  for (const [platser, fro] of [[3, 1], [7, 42], [12, 5]] as const) {
    for (const hogstSekunder of [8, 28]) {
      const uppgifter = dealern(platser, fro);
      const plan = provad(uppgifter, { ...REGLER, hogstSekunder });
      assert.deepEqual(plan.onadda, []);
      const utanSokning = provad(uppgifter, { ...REGLER, hogstSekunder, forsok: 0 });
      assert.ok(summan(plan) < summan(utanSokning), 'Sökningen gör inte planen billigare.');
    }
  }
});

test('en längre väg med färre bilder tas när den kortaste har för många', () => {
  const uppgifter = [uppgift('ut', 'vila', 'norr', 31), uppgift('in', 'soder', 'vila', 31)];
  const vagar = [uppgift('kort-1', 'norr', 'mitt', 7), uppgift('kort-2', 'mitt', 'soder', 7), uppgift('lang', 'norr', 'soder', 19)];
  const regler = { ...REGLER, stilla: ['vila'] };
  assert.deepEqual(leden(provad(uppgifter, { ...regler, hogstBilder: 2 }, vagar)), [['ut', '(lang)', 'in']]);
  assert.deepEqual(leden(provad(uppgifter, { ...regler, hogstBilder: 3 }, vagar)), [['ut', '(kort-1)', '(kort-2)', 'in']]);
});

test('samma uppgifter ger samma plan, utan klocka och slump', (t) => {
  const laser = (): never => assert.fail('Planeringen läser en klocka eller slumpen.');
  t.mock.method(Math, 'random', laser);
  t.mock.method(Date, 'now', laser);
  t.mock.method(performance, 'now', laser);
  assert.deepEqual(planeraTagningar(dealern(6, 3), REGLER), planeraTagningar(dealern(6, 3), REGLER));
});

test('en uppgift som ändå är vägen filmas där, inte för sig', () => {
  const plan = provad([uppgift('till-sko', 'vila', 'sko', 26), uppgift('kort', 'sko', 'sko', 60), uppgift('hem', 'sko', 'vila', 26)], { ...REGLER, stilla: ['vila'] });
  assert.deepEqual(leden(plan), [['till-sko', 'kort', 'hem']]);
});

test('en tagning betalas i hela sekunder, minst tre, och det som inte går att filma sägs', () => {
  // Precis åtta sekunder har en ruta för mycket och betalas som nio. En ruta kortare betalas som åtta.
  for (const [rutor, sekunder] of [[20, 3], [240, 8], [241, 9]] as const) assert.equal(provad([uppgift('en', 'sko', 'vila', rutor)], REGLER).tagningar[0]!.sekunder, sekunder);
  const { tagningar, onadda } = provad([
    uppgift('gar', 'vila', 'vila', 42), uppgift('ensam', 'ute', 'ute', 20), uppgift('utan-hem', 'vila', 'borta', 20),
    uppgift('for-lang', 'vila', 'vila', 30 * 28 + 1), uppgift('for-manga-bilder', 'vila', 'vila', 42, 9), uppgift('precis', 'vila', 'vila', 42, 8),
  ], REGLER);
  assert.deepEqual([tagningar.length, onadda], [2, ['ensam', 'utan-hem', 'for-lang', 'for-manga-bilder']]);
  assert.deepEqual(planeraTagningar([], REGLER), { tagningar: [], onadda: [] });
});

test('det som redan är filmat får vara väg, men blir aldrig en uppgift', () => {
  const uppgifter = [uppgift('samla', 'filt', 'filt', 30)];
  const vagar = [uppgift('borja', 'vila', 'filt', 11), uppgift('sluta', 'filt', 'vila', 55)];
  assert.deepEqual(provad(uppgifter, REGLER).onadda, ['samla']);
  assert.deepEqual(leden(provad(uppgifter, REGLER, vagar)), [['(borja)', 'samla', '(sluta)']]);
  assert.deepEqual(planeraTagningar([], REGLER, vagar), { tagningar: [], onadda: [] });
});
