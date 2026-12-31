// Rutorna ryms i telefonens två ordningar och på datorns filt, och klasserna i .tsx säger samma tal som matt.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  FILT, HANDLUFT, handmatt, handsteg, KANT, KONSOL, KORTHOJD, KORTSTEG, MARK, MINSTA_RUTA, platslage, RADLUFT, RUTMITT, SUMMA_PA, SUMMA_UNDER, TELEFON,
  TVA_RADER_UNDER, UTFALL, YTA,
} from '../matt.ts';

type Yta = { namn: string; x: number; y: number; b: number; h: number };
const RUTOR = [0, 1, 2, 3, 4, 5, 6];
/** Sidans luft på telefon, 16 px på var sida. */
const LUFT = 32;
const krockar = (ytor: readonly Yta[]): string[] => ytor.flatMap((a, i) => ytor.slice(i + 1)
  .filter((c) => Math.abs(a.x - c.x) < (a.b + c.b) / 2 && Math.abs(a.y - c.y) < (a.h + c.h) / 2).map((c) => `${a.namn} och ${c.namn}`));

/** Summans bricka. Bredden är siffror på 7,8 px och 8 px luft på var sida. */
const BRICKA = { h: SUMMA_PA + SUMMA_UNDER, b: (tecken: number): number => Math.max(28, tecken * 7.8 + 16) };
/** Delade händer efter rundan: summan och tecknet på en rad, med 3 px luft på var sida. */
const delad = (tecken: number): number => tecken * 7.2 + 18;
type Bordet = Readonly<Record<number, readonly number[]>>;

/** Det som ligger på varandra på dator, i den bredd bordet har. Händerna är antalet kort, hand 1 först. Summan får bara täcka sin egen rutas kort. */
function krockarna(bredd: number, bord: Bordet, tecken = 2, avgjord = false): string[] {
  const rutor: Yta[] = [], kort: Yta[] = [], summor: Yta[] = [];
  for (const ruta of RUTOR) {
    const { x, y } = platslage(ruta), steg = handsteg(ruta), antal = bord[ruta] ?? [2];
    const mitt = { x: (x / 100) * bredd, y: ((y / 100) * bredd * YTA.h) / YTA.b };
    rutor.push({ namn: `ruta ${ruta}`, ...mitt, b: Math.max(MINSTA_RUTA, bredd * 0.045), h: Math.max(MINSTA_RUTA, bredd * 0.045) });
    const ensam = antal.length === 1, bricka = !avgjord ? { b: BRICKA.b(tecken), h: BRICKA.h, pa: SUMMA_PA } : ensam ? UTFALL : { b: delad(tecken), h: 16, pa: SUMMA_PA };
    const { kolumner, granser } = handmatt(antal), k = Math.min(...granser.map(({ cqw, px }) => (cqw * bredd) / 100 + px));
    const handbredd = (nr: number): number => k * (1 + KORTSTEG * (nr - 1));
    const kolumnerna = Array.from({ length: kolumner }, (_, kolumn) =>
      Math.max(bricka.b, ...antal.filter((_antal, i) => i % kolumner === kolumn).map(handbredd)));
    const rader = Math.ceil(antal.length / kolumner), helaBredden = kolumnerna.reduce((a, c) => a + c, k * HANDLUFT * (kolumner - 1));
    const over = mitt.y + (steg.y / 100) * bredd - (rader * k * KORTHOJD + (rader - 1) * RADLUFT) / 2;
    for (const [i, nr] of antal.entries()) {
      const kolumn = i % kolumner, rad = Math.floor(i / kolumner), namn = `${ruta}:${i + 1}`;
      const fore = kolumnerna.slice(0, kolumn).reduce((a, c) => a + c + k * HANDLUFT, 0);
      const handens = { x: mitt.x + (steg.x / 100) * bredd - helaBredden / 2 + fore + kolumnerna[kolumn]! / 2, topp: over + rad * (k * KORTHOJD + RADLUFT) };
      kort.push({ namn: `kort ${namn}`, x: handens.x, y: handens.topp + (k * KORTHOJD) / 2, b: handbredd(nr), h: k * KORTHOJD });
      summor.push({ namn: `summa ${namn}`, x: handens.x, y: handens.topp + k * KORTHOJD - bricka.pa + bricka.h / 2, b: bricka.b, h: bricka.h });
    }
  }
  const egen = (krock: string): boolean => /(\d):\d och summa \1:/.test(krock) && krock.startsWith('kort');
  return krockar([...rutor, ...kort, ...summor]).filter((krock) => !egen(krock));
}
/** Den smalaste datorn, en vanlig, och bordets största bredd. */
const BREDDER = [TELEFON + 1 - LUFT, 1024 - LUFT, 1280 - LUFT];
const alla = (hander: readonly number[]): Bordet => Object.fromEntries(RUTOR.map((ruta) => [ruta, hander]));

test('på dator ligger rutor, kort och summor fria från varandra, också med långa och delade händer', () => {
  for (const bredd of BREDDER) {
    for (const [namn, bord] of [
      ['två kort på varje ruta', {}],
      ...RUTOR.slice(1, 6).map((ruta) => [`ruta ${ruta} delad mellan två grannar med tre kort`, { ...alla([3]), [ruta]: [3, 2] }] as const),
      ...[[3], [5], [8], [2, 2], [3, 2], [4, 4], [2, 2, 2], [2, 2, 2, 2], [4, 3, 2, 3]].map((hander) => [`${hander} på varje ruta`, alla(hander)] as const),
    ] as const) assert.deepEqual(krockarna(bredd, bord), [], `${namn}, bordet ${bredd} px`);
    assert.deepEqual(krockarna(bredd, alla([3]), 5), [], `en summa som 10/20, bordet ${bredd} px`);
  }
});

test('utfallet täcker inget heller, också när spelaren har alla sju rutorna', () => {
  for (const bredd of BREDDER) {
    for (const hander of [[2], [3], [5], [8], [2, 2], [3, 2], [2, 2, 2, 2]]) assert.deepEqual(krockarna(bredd, alla(hander), 2, true), [], `${hander} på varje ruta, bordet ${bredd} px`);
    assert.deepEqual(krockarna(bredd, alla([3]), 5, true), [], `10/20 med utfall, bordet ${bredd} px`);
  }
});

test('sex marker ryms på en rad på varje telefon, och ingen är mindre än en ruta', () => {
  const rad = (mark: number, luft: number): number => 6 * mark + 5 * luft;
  assert.ok(MARK.smal >= MINSTA_RUTA && MARK.vanlig >= MINSTA_RUTA);
  assert.ok(rad(MARK.smal, MARK.smalLuft) <= 320 - LUFT, 'på den smalaste telefonen');
  assert.ok(rad(MARK.vanlig, MARK.luft) <= TVA_RADER_UNDER - LUFT, 'från bredden där de blir större');
});

test('konsolens tre kolumner ryms på den smalaste datorn, och Ångra, Upprepa och Redo ligger aldrig där en annan av dem låg', () => {
  assert.ok(TELEFON + 1 - LUFT - KONSOL.marker - KONSOL.knappar - 2 * KONSOL.luft >= 140, 'Lämna bordet får plats bredvid');
  const konsolen = readFileSync(new URL('../Konsol.tsx', import.meta.url), 'utf8');
  assert.ok(konsolen.includes(` gap-${KONSOL.luft / 4}'`) && konsolen.includes(`:grid-cols-[minmax(${KONSOL.marker}px,1fr)_${KONSOL.knappar}px_minmax(0,1fr)]'`), 'kolumnerna');
  const platser = ['angra', 'upprepa', 'redo'].map((val) => new RegExp(`${val}: 'col-start-(\\d) col-span-2'`).exec(konsolen)?.[1]);
  assert.deepEqual(platser, ['1', '3', '5']);
});

test('korten är 4 procent av bordet tills de inte ryms, och två händer ligger bredvid varandra', () => {
  const minst = (antal: readonly number[], bredd = 1248): number => Math.min(...handmatt(antal).granser.map(({ cqw, px }) => (cqw * bredd) / 100 + px));
  for (const antal of [[], [0], [2], [4]]) assert.equal(minst(antal), 1248 * 0.04, String(antal));
  assert.ok(minst([5]) < minst([4]) && minst([3, 2]) < minst([2, 2]) && minst([2, 2, 2]) < minst([2, 2]));
  assert.deepEqual([[2], [2, 2], [2, 2, 2], [2, 2, 2, 2]].map((antal) => handmatt(antal).kolumner), [1, 2, 2, 2]);
});

test('ruta 6 ligger längst till höger, närmast skon, för där börjar given och turen, och alla ligger på filten', () => {
  const x = RUTOR.map((ruta) => platslage(ruta).x);
  assert.deepEqual(x, x.toSorted((a, b) => a - b));
  for (const ruta of RUTOR) {
    const lage = platslage(ruta);
    const dx = ((lage.x / 100) * YTA.b - YTA.b / 2) / FILT.rx, dy = ((lage.y / 100) * YTA.h - KANT) / FILT.ry;
    assert.ok(dy > 0 && dx * dx + dy * dy < 1, `ruta ${ruta} ligger utanför filten`);
  }
});

test('sju på rad ryms från 376 px, och fyra och tre på den smalaste telefonen', () => {
  assert.equal(6 * RUTMITT + MINSTA_RUTA, 344);
  assert.equal(TVA_RADER_UNDER, 344 + LUFT, 'gränsen är precis där sju på rad ryms');
  assert.ok((320 - LUFT) / 4 >= RUTMITT, 'fyra på rad på 320 px');
  assert.ok(RUTMITT > MINSTA_RUTA);
});

test('klasserna har samma tal som matt.ts, och inga andra brytpunkter', () => {
  const [bordet, sidan, kortet, konsolen] = ['PlattBord.tsx', 'Spelbord.tsx', 'Kortbild.tsx', 'Konsol.tsx']
    .map((fil) => readFileSync(new URL(`../${fil}`, import.meta.url), 'utf8')) as [string, string, string, string];
  const villkor = new Set(`${bordet}${sidan}${konsolen}`.match(/(?:(?:min|max)-\[\d+px\]|(?<![\w-])(?:sm|md|lg|xl|2xl)|max-(?:sm|md|lg|xl)):/g));
  assert.deepEqual([...villkor].toSorted(), [`max-[${TVA_RADER_UNDER}px]:`, `min-[${TELEFON + 1}px]:`]);
  assert.ok(bordet.includes(`'grid size-[${MINSTA_RUTA}px] `) && bordet.includes(`size-[max(${MINSTA_RUTA}px,`), 'knappens storlek');
  assert.ok(bordet.includes(` w-[${MINSTA_RUTA}px] `) && bordet.includes(` max-w-[${6 * RUTMITT + MINSTA_RUTA}px] `), 'rutans och radens bredd');
  assert.ok(bordet.includes(`gap-x-[calc(var(--kort)*${HANDLUFT})]`) && bordet.includes(`gap-y-[${RADLUFT}px]`), 'luften mellan händerna');
  assert.ok(bordet.includes(`-translate-y-[${SUMMA_PA}px]`), 'summan på kortens nederkant');
  assert.ok(kortet.includes(`var(--kort)*${KORTHOJD})`) && kortet.includes(`var(--kort)*${KORTSTEG})`), 'kortens steg och höjd');
  assert.ok(bordet.includes(`&& 'min-[${TELEFON + 1}px]:-translate-y-[${UTFALL.pa}px]'`), 'utfallet under en ensam hand');
  assert.ok(konsolen.includes(`size-[${MARK.vanlig}px] `) && konsolen.includes(`:size-[${MARK.smal}px]'`), 'markernas storlek');
  assert.ok(konsolen.includes(` gap-[${MARK.luft}px] `) && konsolen.includes(`:gap-[${MARK.smalLuft}px]"`), 'luften mellan markerna');
  assert.match(sidan, / px-4 /, 'luften som gränsen räknar med');
});
