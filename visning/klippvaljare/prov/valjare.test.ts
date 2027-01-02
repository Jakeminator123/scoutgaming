// Klippvalet mot små påhittade scheman. En väg skrivs GE P1 A2M>A3, och ankarets version är 1 när inget annat står.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Klippmal, Moment } from '@scout/innehall-rorelsescheman/format';
import { type Klipprad, type Slump, uppgift, valjKlipp } from '../valjare.ts';

type Rad = Klipprad & { readonly namn: string };
const ORD = { ge: 'ge-kort', dra: 'dra-kort', hem: 'hand-hem', till: 'till-skon', fran: 'fran-skon', titt: 'titta' } as const;
type Ord = keyof typeof ORD;

const malet = (plats: string | undefined): Klippmal => (plats ? { plats: Number(plats[1]), hand: 1, kort: 1 } : {});
/** `ge P1 A2M>A2.3`. Ett `@2` efter ett ankare är dess version. */
function rad(vag: string, mer: Partial<Klipprad> = {}): Rad {
  const delar = vag.split(' ');
  const [fran, till] = delar.at(-1)!.split('>').map((ett) => ({ namn: ett.split('@')[0]!, version: ett.split('@')[1] ?? '1' }));
  return {
    namn: vag + (mer.slutord ? ` ${mer.slutord}` : ''), handling: ORD[delar[0] as Ord], mal: malet(delar.length > 2 ? delar[1] : undefined), kravs: true,
    fran: fran!, till: till!, rutor: 30, val: 'forval', hurOfta: null, slutord: null, stamning: null, styrs: false, ...mer,
  };
}
const variant = (vag: string, slutord: string, hurOfta: Klipprad['hurOfta'] = 'ofta', mer: Partial<Klipprad> = {}): Rad =>
  rad(vag, { val: 'variant', slutord, hurOfta, ...mer });

function moment(...vagar: readonly string[]): readonly Moment[] {
  return vagar.map((vag, nr) => {
    const { handling, mal, fran, till } = rad(vag);
    return { nr, handling, mal, fran: fran.namn, till: till.namn, tidigast: 0, klar: 0 };
  });
}
/** Korten i följd, med vägen till skon före och hem efter. Bara det första dras för sig. */
const giv = (...platser: readonly string[]): readonly Moment[] => moment(
  'till A1>A2.3', 'dra A2.3>A2M',
  ...platser.flatMap((plats, i) => [`ge ${plats} A2M>A3`, `hem ${plats} A3>${i < platser.length - 1 ? 'A2M' : 'A2.3'}`]),
  'fran A2.3>A1',
);
const VAGAR = [rad('till A1>A2.3'), rad('dra A2.3>A2M'), rad('fran A2.3>A1')];
const hel = (plats: string): Rad => rad(`ge ${plats} A2.3>A2.3`);
const overlapp = (plats: string): Rad => rad(`ge ${plats} A2M>A2M`);
const sista = (plats: string): Rad => rad(`ge ${plats} A2M>A2.3`);

const ALLTID_FORST: Slump = () => 0;
const valda = (plan: readonly Moment[], rader: readonly Rad[], slump = ALLTID_FORST, vikt?: (rad: Rad) => number): string[] =>
  valjKlipp(plan, rader, slump, vikt).map(({ klipp }) => klipp?.namn ?? '-');

test('ett klipp täcker momenten från sitt första ankare till sitt sista, och varje moment hamnar i precis ett svar', () => {
  const plan = giv('P1');
  const svar = valjKlipp(plan, [...VAGAR, hel('P1')], ALLTID_FORST);
  assert.deepEqual(svar.map(({ klipp, moment: tackta }) => [klipp?.namn, tackta.map(({ nr }) => nr)]), [
    ['till A1>A2.3', [0]], ['ge P1 A2.3>A2.3', [1, 2, 3]], ['fran A2.3>A1', [4]],
  ]);
  assert.deepEqual(svar.flatMap(({ moment: tackta }) => tackta), plan);
  // Från handbytet till vilan täcker klippet också vägen från skon, och spelas före ett klipp till skon.
  const tva = giv('P1', 'P2');
  assert.deepEqual(valda(tva, [...VAGAR, overlapp('P1'), sista('P2'), rad('ge P2 A2M>A1')]), ['till A1>A2.3', 'dra A2.3>A2M', 'ge P1 A2M>A2M', 'ge P2 A2M>A1']);
});

test('överlapp väljs bara när det här och nästa kort båda har film för det, annars en hel giv', () => {
  const plan = giv('P1', 'P2', 'P3');
  const alla = ['P1', 'P2', 'P3'].flatMap((plats) => [hel(plats), overlapp(plats), sista(plats)]);
  const mitt = (rader: readonly Rad[]): string[] => valda(plan, [...VAGAR, ...rader]).slice(1, -1);
  assert.deepEqual(mitt(alla), ['dra A2.3>A2M', 'ge P1 A2M>A2M', 'ge P2 A2M>A2M', 'ge P3 A2M>A2.3']);
  const utan = (...bort: readonly string[]): string[] => mitt(alla.filter(({ namn }) => !bort.includes(namn)));
  // Det tredje kortet kan inte ta över i handbytet, så det andra går hem till skon.
  assert.deepEqual(utan('ge P3 A2M>A2.3'), ['dra A2.3>A2M', 'ge P1 A2M>A2M', 'ge P2 A2M>A2.3', 'ge P3 A2.3>A2.3']);
  // Det andra kortet har bara en hel giv: inget av de två första får överlapp.
  assert.deepEqual(utan('ge P2 A2M>A2M', 'ge P2 A2M>A2.3'), ['ge P1 A2.3>A2.3', 'ge P2 A2.3>A2.3', 'ge P3 A2.3>A2.3']);
  // Det första kortet har bara en hel giv. Då dras det andra för sig, och de två sista får överlapp.
  assert.deepEqual(utan('ge P1 A2M>A2M', 'ge P1 A2M>A2.3'), ['ge P1 A2.3>A2.3', 'dra A2.3>A2M', 'ge P2 A2M>A2M', 'ge P3 A2M>A2.3']);
  // Det andra kortet saknar film helt. Då är det aldrig draget när det kastas.
  assert.deepEqual(utan('ge P1 A2.3>A2.3', 'ge P1 A2M>A2.3', 'ge P2 A2.3>A2.3', 'ge P2 A2M>A2M', 'ge P2 A2M>A2.3'), ['-', '-', 'ge P3 A2.3>A2.3']);
});

test('utan hel giv spelas kedjan dra, ge och hem, och utan den blir kortet ett enda svar utan klipp', () => {
  const kedja = [rad('dra A2.3>A2M'), rad('ge P1 A2M>A3@P1'), rad('hem P1 A3@P1>A2.3')];
  const resten = [rad('till A1>A2.3'), rad('fran A2.3>A1')];
  assert.deepEqual(valda(giv('P1'), [...resten, ...kedja]), ['till A1>A2.3', 'dra A2.3>A2M', 'ge P1 A2M>A3@P1', 'hem P1 A3@P1>A2.3', 'fran A2.3>A1']);
  assert.deepEqual(valda(giv('P1'), [...resten, ...kedja, hel('P1')])[1], 'ge P1 A2.3>A2.3');
  // Ett kort som bara har kedjan från handbytet räcker inte för överlapp när båda har en hel giv.
  const tva = [...VAGAR, hel('P1'), overlapp('P1'), hel('P2'), rad('ge P2 A2M>A3@P2'), rad('hem P2 A3@P2>A2.3')];
  assert.deepEqual(valda(giv('P1', 'P2'), tva).slice(1, -1), ['ge P1 A2.3>A2.3', 'ge P2 A2.3>A2.3']);
  const utan = valjKlipp(giv('P1'), [...resten, hel('P2')], ALLTID_FORST);
  assert.deepEqual(utan.map(({ klipp, moment: tackta }) => [klipp !== null, tackta.length]), [[true, 1], [false, 3], [true, 1]]);
  assert.deepEqual(valda(giv('P1', 'P2'), []).length, 4);
});

test('två klipp i följd möts i både namn och version', () => {
  const plan = giv('P1');
  // Den nyare given finns bara från en annan version av ställningen vid skon.
  const nyare = rad('ge P1 A2.3@2>A2.3@2');
  assert.deepEqual(valda(plan, [...VAGAR, nyare, hel('P1')])[1], 'ge P1 A2.3>A2.3');
  assert.deepEqual(valda(plan, [...VAGAR, nyare]), ['till A1>A2.3', '-', 'fran A2.3>A1']);
  // Med vägar till och från den versionen spelas den.
  assert.deepEqual(valda(plan, [...VAGAR, nyare, rad('till A1>A2.3@2'), rad('fran A2.3@2>A1')]), ['till A1>A2.3@2', 'ge P1 A2.3@2>A2.3@2', 'fran A2.3@2>A1']);
});

test('en väg utan film hindrar inte klippet efter, och handen går aldrig från skon när den inte är där', () => {
  assert.deepEqual(valda(giv('P1'), [hel('P1'), rad('fran A2.3>A1')]), ['-', 'ge P1 A2.3>A2.3', 'fran A2.3>A1']);
  // Det som skulle ha fört handen till skon saknar film, och inget kort har heller gjort det.
  assert.deepEqual(valda(moment('titt P1 A1>A2.3', 'fran A2.3>A1', 'titt A1>A1'), [rad('fran A2.3>A1'), rad('titt A1>A1')]), ['-', '-', 'titt A1>A1']);
});

test('källhanden står sist i nyckeln och bara när den finns: alla andra nycklar är ordagrant som förut', () => {
  const nycklarna: readonly (readonly [string, Klippmal, string])[] = [
    ['till-skon', {}, '["till-skon",null,null,null,null]'], ['ge-kort', { kort: 2 }, '["ge-kort",null,null,2,null]'],
    ['ge-kort', { plats: 2, hand: 4, kort: 3 }, '["ge-kort",2,4,3,null]'], ['marker', { plats: 5, riktning: 'ut' }, '["marker",5,null,null,"ut"]'],
    ['dela', { plats: 4, hand: 3 }, '["dela",4,3,null,null]'], ['dela', { plats: 4, hand: 3, franHand: 1 }, '["dela",4,3,null,null,1]'],
  ];
  for (const [handling, mal, nyckel] of nycklarna) assert.equal(uppgift(handling, mal), nyckel);
});

test('en delning från en annan hand får aldrig den vanliga delningens klipp, och tvärtom', () => {
  const dela = (namn: string, mal: Klippmal): Rad => ({ ...rad('titt A1>A2.3', { handling: 'dela', mal }), namn });
  const vanlig = dela('ur tvåan', { plats: 4, hand: 3 }), annan = dela('ur ettan', { plats: 4, hand: 3, franHand: 1 });
  const vid = ({ mal }: Rad): readonly Moment[] => [{ nr: 0, handling: 'dela', mal, fran: 'A1', till: 'A2.3', tidigast: 0, klar: 0 }];
  // Ordningen i schemat spelar ingen roll, och saknas den rätta blir det en lucka.
  for (const rader of [[vanlig, annan], [annan, vanlig]]) assert.deepEqual([valda(vid(vanlig), rader), valda(vid(annan), rader)], [['ur tvåan'], ['ur ettan']]);
  assert.deepEqual([valda(vid(annan), [vanlig]), valda(vid(vanlig), [annan])], [['-'], ['-']]);
});

test('slumpen väger förval och varianter, ger lika svar för samma tal, och tar aldrig en bortvald', () => {
  const vag = 'titt A1>A1';
  const rader = [
    rad(vag, { val: 'bortvald', slutord: 'bort' }), rad(vag), variant(vag, 'ofta', 'ofta'), variant(vag, 'ibland', 'ibland'), variant(vag, 'sallan', 'sallan'),
  ];
  const antal = new Map<string, number>();
  for (let i = 0; i < 2200; i++) {
    const [namn] = valda(moment(vag), rader, () => i / 2200);
    antal.set(namn!, (antal.get(namn!) ?? 0) + 1);
  }
  assert.deepEqual([...antal].map(([namn, n]) => [namn, Math.round(n / 100)]), [[vag, 12], [`${vag} ofta`, 6], [`${vag} ibland`, 3], [`${vag} sallan`, 1]]);
  // Numret är momentets, så svaret är detsamma vad som än händer före det.
  const sett: number[] = [];
  valda(giv('P1'), [...VAGAR, hel('P1')], (nr) => (sett.push(nr), 0));
  assert.deepEqual(sett, [0, 1, 4]);
  // En regissör gör en variant vanligare, och ett trasigt svar räknas som aldrig.
  assert.deepEqual(valda(moment(vag), rader, () => 0.5, ({ slutord }) => (slutord === 'sallan' ? 1000 : 1)), [`${vag} sallan`]);
  assert.deepEqual(valda(moment(vag), rader, () => 0.5, () => Number.NaN), [vag]);
});

test('en variant kommer aldrig två gånger i rad, men förvalet får upprepas', () => {
  const vag = 'titt A1>A1';
  const tre = moment(vag, vag, vag);
  const nastan: Slump = () => 0.999;
  assert.deepEqual(valda(tre, [rad(vag), variant(vag, 'a')], nastan), [`${vag} a`, vag, `${vag} a`]);
  assert.deepEqual(valda(tre, [rad(vag), variant(vag, 'a')]), [vag, vag, vag]);
  // Samma gest till två platser är också samma variant.
  const gest = (plats: string): Rad => variant(`ge ${plats} A2.3>A2.3`, 'tappa-kort');
  assert.deepEqual(valda(giv('P1', 'P2'), [...VAGAR, hel('P1'), gest('P1'), hel('P2'), gest('P2')], nastan).slice(1, 3), ['ge P1 A2.3>A2.3 tappa-kort', 'ge P2 A2.3>A2.3']);
});
