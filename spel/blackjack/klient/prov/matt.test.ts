// Rutorna ryms i telefonens två ordningar och på datorns filt, och klasserna i .tsx säger samma tal som matt.ts.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BORDEN } from '@scout/innehall-bord/filtar';
import {
  FILT, HANDLUFT, handmatt, handsteg, INSATSER, KANT, KONSOL, KORTHOJD, KORTSTEG, MARK, MINSTA_RUTA, platslage, PLATSER, RADLUFT, markfarg, ringlage, RUTMITT, scensteg, scenplats, SUMMA_PA,
  SUMMA_UNDER, summalagen, TELEFON, TVA_RADER_UNDER, UTFALL, YTA, YTAN,
} from '../matt.ts';
import { faltfarg } from '../utseendeval.ts';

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
/** Det platta bordet på den smalaste datorn, på en vanlig och på en stor skärm. */
const BREDDER = [TELEFON + 1 - LUFT, 1024 - LUFT, 1280 - LUFT, 1680];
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

const lasFilen = (fil: string): string => readFileSync(new URL(`../${fil}`, import.meta.url), 'utf8');

test('konsolens tre kolumner ryms på den smalaste datorn, och raderna i den lägsta höjden på telefon', () => {
  // Skivan har 12 px luft och en ram på var sida.
  assert.ok(TELEFON + 1 - 26 - KONSOL.marker - KONSOL.knappar - 2 * KONSOL.luft >= 140, 'Fler val och Mer får plats bredvid');
  assert.ok(lasFilen('Spelbord.tsx').includes('min-[861px]:px-3 '), 'luften i skivan');
  assert.equal(2 * KONSOL.knapp + KONSOL.val + 2 * KONSOL.luft, KONSOL.hojd, 'Ta kort, Dubbla och Mer på var sin rad');
  assert.ok(MARK.vanlig + KONSOL.knapp + KONSOL.val + 2 * KONSOL.luft <= KONSOL.hojd, 'markerna, Redo och Mer på var sin rad');
  const konsolen = lasFilen('Konsol.tsx'), forsakringen = lasFilen('Forsakring.tsx');
  assert.ok(konsolen.includes(` min-h-[${KONSOL.hojd}px] `) && konsolen.includes(`:min-h-[${KONSOL.knapp}px] `), 'höjden');
  assert.ok(konsolen.includes(` gap-${KONSOL.luft / 4}'`) && konsolen.includes(`:grid-cols-[minmax(${KONSOL.marker}px,1fr)_${KONSOL.knappar}px_minmax(0,1fr)]'`), 'kolumnerna');
  assert.match(forsakringen, new RegExp(`RAD_UNDER = '[^']*:col-start-1 [^']*:max-w-\\[${KONSOL.marker}px\\] `), 'den andra raden ligger i markernas kolumn');
});

test('knappar som syns samtidigt delar aldrig plats, och Ja och Nej ligger där Ta kort och Stanna ligger', () => {
  type Knapp = keyof typeof PLATSER;
  const tackt = (val: Knapp): string[] => Array.from({ length: PLATSER[val].antal }, (_, i) => `${PLATSER[val].rad}:${PLATSER[val].fran + i}`);
  for (const samtidigt of [['hit', 'stand', 'double', 'split'], ['ja', 'nej'], ['angra', 'upprepa', 'redo'], ['nasta']] as const satisfies readonly (readonly Knapp[])[]) {
    const platser = samtidigt.flatMap(tackt);
    assert.equal(new Set(platser).size, platser.length, samtidigt.join(', '));
    assert.ok(platser.every((plats) => /^[12]:[1-6]$/.test(plats)), samtidigt.join(', '));
  }
  assert.deepEqual([PLATSER.ja, PLATSER.nej], [PLATSER.hit, PLATSER.stand]);
  for (const val of ['double', 'split'] as const) assert.ok(tackt(val).every((plats) => !(['hit', 'stand', 'ja', 'nej', 'nasta'] as const).flatMap(tackt).includes(plats)), val);
  // Klasserna säger samma platser, och Ta kort och Stanna har sin också när den andra saknas.
  const konsolen = lasFilen('Konsol.tsx'), forsakringen = lasFilen('Forsakring.tsx');
  for (const [val, { rad, fran, antal }] of Object.entries(PLATSER)) {
    const klass = `'col-start-${fran} col-span-${antal}`;
    if (val === 'ja' || val === 'nej') assert.ok(forsakringen.includes(`knapp(${val === 'ja'}, ${klass}'`), val);
    else assert.ok(konsolen.includes(` ${val}: ${klass}`), val);
    if (val === 'double' || val === 'split') assert.equal(rad, 2);
  }
  const [, forsta = '', andra = ''] = konsolen.split(/<div className=\{RAD(?:_UNDER)?\}>/);
  assert.deepEqual([forsta, andra].map((del) => [...del.split('</div>')[0]!.matchAll(/(?<!\w)knapp\('(\w+)'/g)].map((traff) => traff[1])), [
    ['hit', 'stand', 'angra', 'upprepa', 'redo', 'nasta'], ['double', 'split'],
  ]);
});

test('insatserna, sidoinsatserna och försäkringen ryms under rutan på dator, fria från grannarna och på bordet', () => {
  for (const bredd of BREDDER) {
    const [halva, ytor] = [Math.max(MINSTA_RUTA, bredd * 0.045) / 2, [] as Yta[]];
    for (const ruta of RUTOR) {
      const { x, y } = platslage(ruta), mitt = { x: (x / 100) * bredd, y: ((y / 100) * bredd * YTA.h) / YTA.b };
      ytor.push({ namn: `ruta ${ruta}`, ...mitt, b: 2 * halva, h: 2 * halva }, { namn: `insats ${ruta}`, x: mitt.x, y: mitt.y + halva + INSATSER.h / 2, b: INSATSER.b, h: INSATSER.h });
      assert.ok(mitt.y + halva + INSATSER.h <= (bredd * YTA.h) / YTA.b + KONSOL.luft, `ruta ${ruta} når inte konsolen, bordet ${bredd} px`);
    }
    // Rutan och dess egna insatser ligger kant mot kant.
    assert.deepEqual(krockar(ytor).filter((krock) => !/^ruta (\d) och insats \1$/.test(krock)), [], `bordet ${bredd} px`);
  }
});

test('texten på bordets gröna och på varje filts fält når 4,5:1, och rutornas och händernas kanter 3:1', () => {
  const stil = readFileSync(new URL(import.meta.resolve('@scout/visning-utseende/stil.css')), 'utf8');
  const farger = new Map([...stil.matchAll(/--color-([a-z-]+):\s*#([0-9a-f]{6});/g)].map(([, namn, hex]) => [namn!, [0, 2, 4].map((i) => Number.parseInt(hex!.slice(i, i + 2), 16))]));
  const kanaler = (hex: string): number[] => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  // Ett bolags eget bord kan ha vilken färg som helst. De fyra som finns behåller sin nyans.
  const falt = new Map([['bordsgron', farger.get('bordsgron')!], ...[...BORDEN.map(({ filt }) => filt), '#ffffff', '#ffe600', '#00ff00', '#ff0000', '#0000ff', '#000000']
    .map((filt) => [filt, kanaler(faltfarg(filt))] as const)]);
  assert.deepEqual(['#2c2b29', '#1a3266', '#000000'].map(faltfarg), ['#2c2b29', '#1a3266', '#000000'], 'en mörk filt är sig själv');
  const ljushet = (farg: readonly number[]): number => {
    const [r = 0, g = 0, b = 0] = farg.map((del) => (del / 255 <= 0.04045 ? del / 255 / 12.92 : ((del / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const kontrast = (under: readonly number[], namn: string, tackning: number): number => {
    const farg = farger.get(namn)!.map((del, i) => del * tackning + under[i]! * (1 - tackning)), [mork = 0, ljus = 0] = [ljushet(farg), ljushet(under)].sort((a, b) => a - b);
    return (ljus + 0.05) / (mork + 0.05);
  };
  const klasser = `${lasFilen('PlattBord.tsx')}${lasFilen('Delning.tsx')}`.matchAll(/(?<![\w-])(text|border)-([a-z-]+)(?:\/(\d+))?(?![\w-])/g);
  // pa-accent ligger på en ljus knapp, aldrig på det gröna.
  const anvanda = [...klasser].filter(([, , namn]) => farger.has(namn!) && namn !== 'pa-accent');
  assert.ok(anvanda.length >= 10, `hittade bara ${anvanda.length} färger`);
  assert.deepEqual([...falt].flatMap(([filten, under]) => anvanda.map(([klass, slag, namn, tackning = '100']) => [`${klass} på ${filten}`, kontrast(under, namn!, Number(tackning) / 100), slag === 'text' ? 4.5 : 3] as const))
    .filter(([, fick, minst]) => fick < minst).map(([klass, fick, minst]) => `${klass}: ${fick.toFixed(2)}:1, minst ${minst}:1`), []);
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

test('raden med delade händer visar valörerna, och ryms med två rader insatser och den stora handen i samma höjd', () => {
  const [bordet, raden] = [lasFilen('PlattBord.tsx'), lasFilen('Delning.tsx')];
  assert.match(raden, /<span aria-hidden className="min-h-\[1lh\] [^"]*">\{valorerna\(\{ kort \}\)\}<\/span>/);
  const [, hojd, kort] = / min-h-\[(\d+)px\] w-full flex-col items-center justify-center gap-1\.5 [^\n]*delad && '\[--kort:(\d+)px\]'/.exec(bordet) ?? [];
  // Numret, valörerna och utfallet i 11 px, summan i 13 px och ramen. Sedan två mellanrum och korten.
  // Orden står bredvid korten: handens nummer, insatsen, sidoinsatserna och försäkringen. Det högsta av dem bestämmer.
  const raderna = 3 * 11 * 1.4 + 13 * 1.25 + 4 + 2, orden = 2 * 13 * 1.5 + 2 + 3 * 12 * 1.25;
  const inne = raderna + 6 + Math.max(orden, Number(kort) * KORTHOJD);
  assert.ok(inne <= Number(hojd), `${inne} px i ${hojd} px`);
});

test('raden ovanför bordet har plats för två rader på telefon, så att bordet ligger still när det blir fullt', () => {
  assert.match(lasFilen('Spelbord.tsx'), new RegExp(`<div className="flex min-h-\\[2lh\\] [^"]* text-lg min-\\[${TELEFON + 1}px\\]:min-h-11">\\s*<output `));
});

test('inget i Fler val ligger fast över valen: dialogens fasta knappar är högre än luften den lämnar för fokus', () => {
  assert.doesNotMatch(lasFilen('Mer.tsx'), /\sknappar=\{/);
});

test('klasserna har samma tal som matt.ts, och inga andra brytpunkter', () => {
  const [bordet, sidan, kortet, markerna] = ['PlattBord.tsx', 'Spelbord.tsx', 'Kortbild.tsx', 'Mer.tsx'].map(lasFilen) as [string, string, string, string];
  const villkor = new Set([bordet, sidan, markerna, ...['Konsol.tsx', 'Forsakring.tsx', 'Delning.tsx'].map(lasFilen)].join('').match(/(?:(?:min|max)-\[\d+px\]|(?<![\w-])(?:sm|md|lg|xl|2xl)|max-(?:sm|md|lg|xl)):/g));
  assert.deepEqual([...villkor].toSorted(), [`max-[${TVA_RADER_UNDER}px]:`, `min-[${TELEFON + 1}px]:`]);
  assert.ok(bordet.includes(`'grid size-[${MINSTA_RUTA}px] `) && bordet.includes(`size-[max(${MINSTA_RUTA}px,calc(var(--steg)*4.5))]`), 'knappens storlek');
  assert.ok(bordet.includes(` w-[${MINSTA_RUTA}px] `) && bordet.includes(` max-w-[${6 * RUTMITT + MINSTA_RUTA}px] `), 'rutans och radens bredd');
  assert.ok(bordet.includes(`gap-x-[calc(var(--kort)*${HANDLUFT})]`) && bordet.includes(`gap-y-[${RADLUFT}px]`), 'luften mellan händerna');
  assert.ok(bordet.includes(`-translate-y-[${SUMMA_PA}px]`), 'summan på kortens nederkant');
  assert.ok(kortet.includes(`var(--kort)*${KORTHOJD})`) && kortet.includes(`var(--kort)*${KORTSTEG})`), 'kortens steg och höjd');
  assert.ok(bordet.includes(`&& 'min-[${TELEFON + 1}px]:-translate-y-[${UTFALL.pa}px]'`), 'utfallet under en ensam hand');
  assert.ok(markerna.includes(`size-[${MARK.vanlig}px] `) && markerna.includes(`:size-[${MARK.smal}px]'`), 'markernas storlek');
  assert.ok(markerna.includes(` gap-[${MARK.luft}px] `) && markerna.includes(`:gap-[${MARK.smalLuft}px]'`), 'luften mellan markerna');
  assert.ok(sidan.includes(' px-4 ') && bordet.includes(' px-4 ') && bordet.includes(`min-[${TELEFON + 1}px]:inset-x-4 `), 'luften som gränserna räknar med');
});

/** Händerna 1 till och med den sista, med antalet kort i var och en. */
const scenhander = (antal: readonly number[]) => antal.map((kort, i) => ({ handNr: (i + 1) as 1 | 2 | 3 | 4, antal: kort }));

test('i scenen ligger varje summa vid sin egen hands kort: över ringen, på dealerns sida, och fri från andras ringar', () => {
  // Ytan är två gånger så bred som hög. Avstånden mäts i procent av bredden.
  const avstand = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, (a.y - b.y) / 2);
  const summalage = (ruta: number, antal: number) => summalagen(ruta, scenhander([antal])).get(1)!;
  const ringar = RUTOR.map(ringlage);
  assert.deepEqual(ringar.map(({ x }) => x), ringar.map(({ x }) => x).toSorted((a, b) => a - b), 'ruta 6 längst till höger, som på det platta bordet');
  for (const ruta of RUTOR) {
    const ring = ringlage(ruta);
    assert.ok([ring.x, ring.y].every((del) => del > 0 && del < 100), `ring ${ruta}`);
    for (const antal of [1, 2, 3, 5]) {
      const summa = summalage(ruta, antal);
      assert.ok(summa.y > 0 && summa.y < ring.y, `ruta ${ruta}, ${antal} kort: ovanför ringen`);
      if (antal < 5) assert.equal(RUTOR.toSorted((a, b) => avstand(ringlage(a), summa) - avstand(ringlage(b), summa))[0], ruta, `ruta ${ruta}, ${antal} kort: närmast sin egen ring`);
      // Brickan är halva 44 px bred på den smalaste datorn, och ringen lika stor.
      for (const annan of RUTOR) if (annan !== ruta && antal < 5) assert.ok(avstand(ringlage(annan), summa) * 8.29 > 22, `ruta ${ruta}, ${antal} kort, mot ring ${annan}`);
    }
    // Fler kort flyttar summan, så att den följer handen.
    assert.notDeepEqual(summalage(ruta, 2), summalage(ruta, 5));
  }
});

test('i scenen täcker inga två summor i samma ruta varandra, med två till fyra händer i alla sju rutor', () => {
  for (const bredd of BREDDER) {
    for (const hander of [[2, 2], [3, 2], [5, 4], [1, 2, 2], [2, 2, 2], [4, 3, 2], [2, 2, 2, 2], [4, 3, 2, 3], [5, 5, 5, 5]]) {
      for (const ruta of RUTOR) {
        const lagen = summalagen(ruta, scenhander(hander));
        assert.equal(lagen.size, hander.length);
        // Den bredaste summan är som 10/20. Brickorna flyttas lika mycket åt sidan och uppåt, så bara avstånden räknas.
        const ytor = [...lagen].map(([handNr, { x, y }]): Yta => ({ namn: `summa ${ruta}:${handNr}`, x: (x / 100) * bredd, y: (y / 200) * bredd, b: BRICKA.b(5), h: BRICKA.h }));
        assert.deepEqual(krockar(ytor), [], `${hander} kort, bordet ${bredd} px`);
        assert.ok(ytor.every(({ y }) => y > 0), 'på bordet');
        // Handen närmast spelaren har sin summa kvar på korten, som när den är ensam.
        const narmast = [...lagen.values()].reduce((a, b) => (b.y > a.y ? b : a));
        assert.ok(hander.some((antal, i) => summalagen(ruta, [{ handNr: (i + 1) as 1, antal }]).get((i + 1) as 1)!.y === narmast.y));
      }
    }
  }
});

test('medan scenen syns går dealerns kort och den stora handen att läsa i båda bredderna', () => {
  const bordet = lasFilen('PlattBord.tsx');
  // Dealerns kortrad är aldrig gömd, och den stora handen är gömd på dator bara utan scen.
  assert.match(bordet, /<Kortrad kort=\{bild\?\.dealer\.kort \?\? \[\]\} ord=\{ord\} isar=\{syns\} \/>/);
  assert.ok(bordet.includes(`syns ? klassnamn(SKIVAN, STOR_I_SCENEN) : 'min-[${TELEFON + 1}px]:hidden',`));
  const kortbredd = (namn: string): string[] => [...new RegExp(`const ${namn} = '([^']*)'`).exec(bordet)![1]!.matchAll(/--kort:(?:clamp\()?([\d.]+)px/g)].map(([, bredd]) => bredd!);
  const [pa, dator] = kortbredd('DEALERN_I_SCENEN'), [stor] = kortbredd('STOR_I_SCENEN');
  // Valören är en tredjedel av kortets bredd: minst 11 px, som bordets minsta text. På dator är talet det minsta kortet.
  for (const bredd of [pa!, dator!, stor!]) assert.ok((Number(bredd) * 23) / 64 >= 11, bredd);
  // Raden med saldot, summan, luften och korten ryms i dealerns del också på den lägsta skärmen, i scenen och på det platta bordet.
  const [platt] = kortbredd('DEALERN');
  for (const [topp, bredd] of [[58, pa!], [58, platt!]] as const) assert.ok(topp + 24 + 6 + Number(bredd) * KORTHOJD <= YTAN.lagst, bredd);
});

test('ytans höjd och luften under den är desamma vad scenen än gör, så att knapparna ligger still', () => {
  const bordet = lasFilen('PlattBord.tsx'), sidan = lasFilen('Spelbord.tsx'), { minst, huvud, skivan, under, resten, lagst, hogst } = YTAN;
  assert.ok(bordet.includes(`const DELEN = 'h-[clamp(${lagst}px,calc(100svh-${resten}rem),${hogst}px)]'`), 'dealerns del på telefon');
  const yta = ` min-[${TELEFON + 1}px]:h-[max(${minst}px,calc(100svh-${skivan}rem))] `;
  // Höjden står före det som beror på scenen.
  assert.ok(bordet.includes(yta) && bordet.indexOf(yta) < bordet.indexOf("syns ? 'bg-(--falt)'"), 'ytan på dator');
  assert.ok(bordet.includes(`min-[${TELEFON + 1}px]:top-[${huvud}px] `) && bordet.includes(`:max-w-[max(${TELEFON + 1 - LUFT}px,calc((100svh-${skivan}rem-${huvud}px)*2))]`), 'det platta bordet under raden med saldot');
  assert.ok((minst - huvud) * 2 >= TELEFON + 1 - LUFT, 'det minsta bordet ryms i den lägsta ytan');
  assert.ok(sidan.includes(` min-[${TELEFON + 1}px]:mt-[${under}px] `), 'luften under ytan');
  // Insatserna under den lägsta ringen når inte skivans knappar.
  for (const hojd of [minst, 604, 704, 884]) {
    const bredd = 2 * hojd, halva = Math.max(MINSTA_RUTA, bredd * 0.045) / 2, lagst = Math.max(...RUTOR.map((ruta) => ringlage(ruta).y));
    assert.ok((lagst / 100) * hojd + halva + 2 + INSATSER.h <= hojd + under + KONSOL.luft, `ytan ${hojd} px`);
  }
});

test('ett steg i scenen är en procent av bordets bredd där, ur de yttersta ringarna', () => {
  assert.equal(scensteg([]), null);
  const px = (ruta: number): number => 40 + ringlage(ruta).x * 13.5;
  const ringar = RUTOR.map((ruta) => ({ plats: scenplats(ruta), x: px(ruta) }));
  assert.ok(Math.abs(scensteg(ringar)! - 13.5) < 1e-9);
  assert.equal(scensteg(ringar.slice(1)), null, 'utan den ena ringen vet ingen');
});

test('varje mark har en färg, och den ljusa texten på den når 4,5:1', () => {
  const ljushet = (hex: string): number => {
    const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255).map((del) => (del <= 0.04045 ? del / 12.92 : ((del + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const kronor = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 5000];
  for (const mark of kronor) assert.ok((ljushet('#f2f1ed') + 0.05) / (ljushet(markfarg(mark * 100)) + 0.05) >= 4.5, `${mark} kr, ${markfarg(mark * 100)}`);
  assert.equal(new Set([1, 5, 10, 25, 50, 100, 500, 1000].map((mark) => markfarg(mark * 100))).size, 8, 'de vanliga markerna skiljer sig åt');
});
