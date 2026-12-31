import assert from 'node:assert/strict';
import test from 'node:test';
import type { Handelse, Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordshand, Bordslage, HandNr, Kort, Valor } from '@scout/spel-blackjack/kontrakt/lage';
import { bordsvy, type Bordsbild, nastaAndring, type Underlag } from '../bordsvy.ts';
import { korttider } from '../klocka.ts';
import { avgjortLage, giv, korten, nyHand, nyPresentation, nyttLage, RUNDA, rundlage } from './lage.ts';

const INGET = { ruta: null };
const se = (underlag: Underlag, nu: number): Bordsbild => bordsvy(underlag, nu, INGET);
const valorer = (kort: Bordsbild['dealer']['kort']): (Valor | null)[] => kort.map((k) => k.kort?.r ?? null);
/** Handen som provet tittar på: första handen på rutan. */
const handen = (bild: Bordsbild, ruta = 3) => bild.rutor[ruta]!.hander.at(-1)!;
const tillDealern = (shoeDraw: number, r: Valor): Handelse => ({ ...giv(shoeDraw, null), card: { r, s: '♣' } }) as Handelse;
const vand = (shoeDraw: number, r: Valor): Handelse => ({ type: 'reveal', to: 'dealer', card: { r, s: '♦' }, shoeDraw });
/** Tiden då kortet eller vändningen kommer. */
const tiden = (plan: Presentation, shoeDraw: number, vandning = false): number =>
  korttider(plan).find((k) => k.shoeDraw === shoeDraw && k.vand === vandning)!.syns;

/** Given: spelaren får 10 och 6, dealern visar 9 och har ett dolt kort på plats 5. */
const given = (): Underlag => ({
  lage: rundlage([nyHand(3, { cards: [korten(['10'], 2)[0]!, korten(['6'], 4)[0]!] })], { mina: [3], runda: { dealer: [{ r: '9', s: '♣', shoeDraw: 3 }], holeDraw: 5 } }),
  plan: nyPresentation([giv(2), tillDealern(3, '9'), giv(4), giv(5, null, true)]),
});

test('varje kort och varje summa kommer på kortets tid, inte en millisekund före', () => {
  const underlag = given(), plan = underlag.plan!;
  const sett = (nu: number): unknown[] => {
    const bild = se(underlag, nu), { kort, summa } = handen(bild);
    return [valorer(kort), summa, valorer(bild.dealer.kort), bild.dealer.summa];
  };
  assert.deepEqual(sett(0), [[], '', [], '']);
  const steg: [number, unknown[]][] = [
    [2, [['10'], '10', [], '']], [3, [['10'], '10', ['9'], '9']], [4, [['10', '6'], '16', ['9'], '9']], [5, [['10', '6'], '16', ['9', null], '9']],
  ];
  let fore = sett(0);
  for (const [shoeDraw, efter] of steg) {
    const vid = tiden(plan, shoeDraw);
    assert.deepEqual(sett(vid - 1), fore, `strax före kort ${shoeDraw}`);
    assert.deepEqual(sett(vid), efter, `kort ${shoeDraw}`);
    fore = efter;
  }
});

test('turen, sekunderna och knapparna kommer vid turnAt, när alla kort ligger', () => {
  const underlag = given();
  const fore = se(underlag, 4_999), vid = se(underlag, 5_000);
  assert.deepEqual([fore.fas, handen(fore).iTur, fore.sekunder, fore.knappar.drag], ['given', false, null, []]);
  assert.deepEqual([vid.fas, handen(vid).iTur, vid.sekunder, vid.knappar.drag], ['min_tur', true, 15, ['hit', 'stand']]);
  assert.equal(valorer(handen(vid).kort).length, 2);
  assert.deepEqual([se(underlag, 5_001).sekunder, se(underlag, 6_000).sekunder, se(underlag, 19_999).sekunder], [15, 14, 1]);
  const slut = se(underlag, 20_000);
  assert.deepEqual([slut.fas, slut.sekunder, slut.knappar.drag], ['given', null, []], 'tiden är ute och servern spelar vidare');
});

test('den som kommer när planen är slut ser alla kort direkt', () => {
  const { lage, plan } = given();
  const bild = se({ lage, plan }, 60_000);
  assert.deepEqual([valorer(handen(bild).kort), valorer(bild.dealer.kort)], [['10', '6'], ['9', null]]);
  assert.deepEqual(se({ lage, plan: null }, 0).dealer.kort, bild.dealer.kort, 'utan plan ligger korten redan');
});

test('en hand spricker först när kortet syns', () => {
  const cards = [...korten(['10', '6'], 2), ...korten(['K'], 8)];
  const lage = rundlage([nyHand(3, { cards, busted: true, done: true }), nyHand(1)], { mina: [3], andras: [1], runda: { active: 1, dealer: korten(['9'], 4), holeDraw: 5 } });
  const underlag = { lage, plan: nyPresentation([giv(8)]) };
  const vid = tiden(underlag.plan, 8);
  const sett = (nu: number) => { const { summa, sprucken, kort } = handen(se(underlag, nu)); return [summa, sprucken, kort.length]; };
  assert.deepEqual([sett(vid - 1), sett(vid)], [['16', false, 2], ['26', true, 3]]);
});

test('dealerns vända kort och extrakort kommer ur planen, ett i taget, och utfallet först vid endAt', () => {
  // Servern visar rundan som dealerns tur tills den är betald. Läget bär bara det öppna kortet.
  const plan = nyPresentation([giv(8), vand(5, '3'), tillDealern(9, '2'), tillDealern(10, 'K')]);
  const hander = [nyHand(3, { cards: [...korten(['10', '2'], 2), ...korten(['7'], 8)], stake: 2_500 })];
  const lage = rundlage(hander, { mina: [3], runda: { phase: 'dealer', legalActions: [], dealer: korten(['4'], 4), holeDraw: 5 }, actionDeadline: null });
  const sett = (nu: number, l: Bordslage = lage) => { const { dealer } = se({ lage: l, plan }, nu); return [valorer(dealer.kort), dealer.summa]; };
  const [vands, extra, sista] = [tiden(plan, 5, true), tiden(plan, 9), tiden(plan, 10)];
  assert.deepEqual([sett(vands - 1), sett(vands)], [[['4', null], '4'], [['4', '3'], '7']]);
  assert.deepEqual([sett(extra - 1), sett(extra)], [[['4', '3'], '7'], [['4', '3', '2'], '9']]);
  assert.deepEqual([sett(sista - 1), sett(sista)], [[['4', '3', '2'], '9'], [['4', '3', '2', 'K'], '19']]);
  assert.equal(se({ lage, plan }, 90_000).avgjord, null, 'servern har inte sagt att rundan är betald');

  const betald: Bordslage = { ...lage, phase: 'settled', me: { ...lage.me, lastSettlement: { roundId: lage.roundId!, insats: 2_500, ater: 0 } } };
  const fore = se({ lage: betald, plan }, 4_999), vid = se({ lage: betald, plan }, 5_000);
  assert.deepEqual([fore.fas, fore.avgjord, fore.knappar.nasta], ['given', null, false]);
  assert.deepEqual([vid.fas, vid.avgjord?.netto?.netto, vid.knappar.nasta], ['avgjord', -2_500, true]);
  assert.deepEqual(sett(5_000, betald), [['4', '3', '2', 'K'], '19']);
  // Kvittot har inga händer. Då står det inget, och aldrig en förlust som klienten har räknat ut.
  assert.deepEqual([vid.avgjord?.platser, vid.avgjord?.sido, handen(vid).utfall], [[], [], null]);
});

/** Efter bokföringen: läget har ingen runda, men mitt kvitto har mina händer och dealerns kort. */
const bokford = (hands: readonly Bordshand[], { dealer = korten(['10', '9'], 4), roundId = RUNDA, ...over }: { dealer?: Kort[]; roundId?: string; kvar?: Bordslage['round'] } = {}): Bordslage => {
  const lage = avgjortLage([], { mina: [3], andras: [5], me: { lastSettlement: { roundId, insats: 2_500, ater: 5_000, hands, dealer } } });
  return { ...lage, round: over.kvar ?? null };
};
const utfallen = (bild: Bordsbild): string[] => bild.rutor.flatMap(({ ruta, hander }) => hander.map(({ handNr, summa, utfall }) => `${ruta}:${handNr}:${summa}:${utfall}`));

test('kvittots runda ritas från endAt och aldrig före, också för den som just har kommit', () => {
  const lage = bokford([nyHand(3, { result: 5_000 })]);
  const fore = se({ lage, plan: null }, 4_999), vid = se({ lage, plan: null }, 5_000);
  assert.deepEqual([utfallen(fore), fore.dealer, fore.avgjord, fore.fas], [[], { kort: [], summa: '' }, null, 'given']);
  assert.deepEqual([utfallen(vid), valorer(vid.dealer.kort), vid.dealer.summa], [['3:1:19:vinst'], ['10', '9'], '19']);
  assert.deepEqual([vid.avgjord?.platser, vid.avgjord?.netto?.netto], [[{ box: 3, insats: 2_500, ater: 5_000, utfall: 'vinst' }], 2_500]);
  assert.equal(nastaAndring({ lage, plan: null }, 0), 5_000, 'bordet ritas om av sig självt då');
});

test('ett kvitto från en annan runda, eller i nästa fönster, ritas inte', () => {
  const annan = se({ lage: bokford([nyHand(3, { result: 5_000 })], { roundId: 'runda-0' }), plan: null }, 9_000);
  assert.deepEqual([utfallen(annan), annan.dealer.kort, annan.avgjord], [[], [], { netto: null, platser: [], forsakring: [], sido: [] }]);
  const { me } = bokford([nyHand(3, { result: 5_000 })]);
  const fonster = se({ lage: nyttLage({ mina: [3], me: { lastSettlement: me.lastSettlement } }), plan: null }, 9_000);
  assert.deepEqual([utfallen(fonster), fonster.dealer.kort, fonster.avgjord], [[], [], null]);
});

test('den som satt med: före endAt ligger korten kvar utan utfall, sedan får mina delade händer var sitt och andras inget', () => {
  const mina = [nyHand(3, { splitFrom: 3 }), nyHand(3, { splitFrom: 3, handNr: 2, cards: korten(['10', '7'], 12) }), nyHand(3, { splitFrom: 3, handNr: 3, cards: korten(['10', '8'], 14) })];
  const andras = nyHand(5, { cards: korten(['K', 'Q'], 20) });
  // Så ligger rundan kvar i klienten: dealerns tur, utan resultat och utan dealerns vända kort.
  const kvar = rundlage([andras, ...mina], { mina: [3], andras: [5], runda: { phase: 'dealer', legalActions: [], dealer: korten(['10'], 4), holeDraw: 5 } }).round;
  const lage = bokford(mina.map((hand, i) => ({ ...hand, result: [5_000, 0, 2_500][i]! })), { dealer: korten(['10', '8'], 4), kvar });
  const plan = nyPresentation([vand(5, '8')]);
  assert.deepEqual(utfallen(se({ lage, plan }, 4_999)), ['3:3:18:null', '3:2:17:null', '3:1:19:null', '5:1:20:null']);
  const vid = se({ lage, plan }, 5_000);
  assert.deepEqual(utfallen(vid), ['3:3:18:lika', '3:2:17:forlust', '3:1:19:vinst', '5:1:20:null']);
  assert.deepEqual([valorer(vid.dealer.kort), vid.avgjord?.platser.map(({ box }) => box)], [['10', '8'], [3]]);
  assert.equal(handen(vid).iTur, false);
});

test('ett kvitto utan händer rör inte bordet, och försäkringen räknas inte in i handens utfall', () => {
  const kvar = rundlage([nyHand(3)], { runda: { phase: 'dealer', legalActions: [] } }).round;
  for (const hands of [undefined, []]) {
    const lage = bokford([], { kvar });
    const utan: Bordslage = { ...lage, me: { ...lage.me, lastSettlement: { roundId: RUNDA, insats: 2_500, ater: 5_000, ...(hands && { hands, dealer: [] }) } } };
    const bild = se({ lage: utan, plan: null }, 5_000);
    assert.deepEqual([utfallen(bild), bild.avgjord?.netto?.netto], [['3:1:19:null'], 2_500]);
  }
  const forsakrad = bokford([nyHand(3, { insured: 1_250, result: 3_750 })], { dealer: korten(['A', 'K'], 4) });
  assert.deepEqual(utfallen(se({ lage: forsakrad, plan: null }, 5_000)), ['3:1:19:forlust']);
});

test('ett läge som redan bär dealerns alla kort visar dem ändå inte före planen', () => {
  const plan = nyPresentation([vand(7, '9'), tillDealern(8, '5')]);
  const lage = avgjortLage([nyHand(3, { result: 5_000 })], { mina: [3], runda: { dealer: korten(['2', '9', '5'], 6), holeDraw: 7 } });
  const sett = (nu: number) => valorer(se({ lage, plan }, nu).dealer.kort);
  const vands = tiden(plan, 7, true);
  assert.deepEqual([sett(vands - 1), sett(vands), sett(4_999), sett(5_000)], [['2', null], ['2', '9'], ['2', '9'], ['2', '9', '5']]);
  assert.deepEqual([se({ lage, plan }, 4_999).avgjord, se({ lage, plan }, 5_000).avgjord?.platser[0]?.utfall], [null, 'vinst']);
});

test('ges och vänds det dolda kortet i samma plan syns det inte förrän det är vänt', () => {
  // Dealern har blackjack på given: planen bär det vända kortet redan från start.
  const plan = nyPresentation([giv(2), tillDealern(3, 'K'), giv(4), giv(5, null, true), vand(5, 'A')]);
  const lage = rundlage([nyHand(3)], { mina: [3], runda: { phase: 'dealer', legalActions: [], dealer: korten(['K'], 3), holeDraw: 5 }, actionDeadline: null });
  const sett = (nu: number) => valorer(se({ lage, plan }, nu).dealer.kort);
  assert.deepEqual([0, tiden(plan, 3), 4_999, 5_000].map(sett), [[], ['K'], ['K'], ['K', 'A']]);
});

test('försäkringen frågas vid turnAt, och bara den som inte har svarat', () => {
  const lage = rundlage([nyHand(3)], { mina: [3], me: { insuranceDue: true }, runda: { phase: 'insurance', legalActions: [] } });
  const sett = (l: Bordslage, nu: number) => { const { fas, sekunder, knappar } = se({ lage: l, plan: null }, nu); return [fas, sekunder, knappar.forsakraNej]; };
  assert.deepEqual([sett(lage, 1_000), sett(lage, 4_999), sett(lage, 5_000)], [['given', null, false], ['given', null, false], ['forsakring', 15, true]]);
  const svarat = { ...lage, me: { ...lage.me, insuranceDue: false } };
  assert.deepEqual([sett(svarat, 4_999), sett(svarat, 9_000)], [['given', null, false], ['forsakring_andra', 11, false]], 'jag har svarat, och de andra väljer');
  assert.deepEqual(sett(rundlage([nyHand(4)], { andras: [4], runda: { phase: 'insurance', legalActions: [] } }), 9_000), ['annans_tur', 11, false], 'den som tittar har inget att svara på');
  assert.equal(handen(se({ lage, plan: null }, 9_000)).iTur, false, 'ingen enskild hand är i tur');
});

test('mitt svar om försäkring syns på min hand direkt, aldrig på en annans och aldrig dubbelt', () => {
  const FRAGAN = { runda: { phase: 'insurance' as const, legalActions: [] } };
  const svar = [{ box: 3, insats: 2_500 }, { box: 2, insats: 1_250 }];
  const hander = [nyHand(5), nyHand(3, { stake: 5_000 }), nyHand(2)];
  const sett = (hands: readonly Bordshand[], insurance?: Bordslage['me']['insurance'], over: Parameters<typeof rundlage>[1] = FRAGAN) => {
    const bild = se({ lage: rundlage(hands, { mina: [2, 3], andras: [5], me: { available: 73_250, ...(insurance && { insurance }) }, ...over }), plan: null }, 6_000);
    return [bild.fas, bild.saldo, ...bild.rutor.flatMap(({ ruta, hander: h }) => h.map(({ handNr, forsakring }) => `${ruta}:${handNr}:${forsakring}`))];
  };
  assert.deepEqual(sett(hander, svar), ['forsakring_andra', 73_250, '2:1:1250', '3:1:2500', '5:1:0'], 'medan de andra väljer, och saldot är lägets');
  const inget = ['forsakring_andra', 73_250, '2:1:0', '3:1:0', '5:1:0'];
  assert.deepEqual([sett(hander, []), sett(hander)], [inget, inget], 'ett nej, och en äldre spelserver');
  // Alla har svarat: handen har beloppet själv. Också om svaret låg kvar vore det samma pengar.
  const alla = [nyHand(5, { insured: 1_250 }), nyHand(3, { stake: 5_000, insured: 2_500, splitFrom: 3 }), nyHand(3, { stake: 5_000, splitFrom: 3, handNr: 2 }), nyHand(2, { insured: 1_250 })];
  const efter = ['annans_tur', 73_250, '2:1:1250', '3:2:0', '3:1:2500', '5:1:1250'];
  assert.deepEqual([sett(alla, undefined, {}), sett(alla, svar, {})], [efter, efter]);
});

test('beloppen på varje hand är lägets, i hela ören, och valutan är spelarens', () => {
  const hander = [
    nyHand(2, { stake: 5_000, doubled: true }), nyHand(3, { stake: 2_500, insured: 1_250 }),
    nyHand(5, { stake: 1_500, splitFrom: 5 }), nyHand(5, { stake: 3_000, splitFrom: 5, handNr: 2, doubled: true }),
  ];
  const lage = rundlage(hander, { mina: [2, 3, 5], insatser: { 2: { main: 2_500 }, 3: { main: 2_500 }, 5: { main: 1_500 } }, me: { currency: 'EUR', available: 73_250 } });
  const bild = se({ lage, plan: null }, 6_000);
  const belopp = bild.rutor.flatMap(({ ruta, hander: h }) => h.map(({ handNr, insats, forsakring, dubblad }) => [ruta, handNr, insats, forsakring, dubblad]));
  assert.deepEqual(belopp, [[2, 1, 5_000, 0, true], [3, 1, 2_500, 1_250, false], [5, 2, 3_000, 0, true], [5, 1, 1_500, 0, false]]);
  assert.deepEqual([bild.rutor[2]!.insats.main, bild.rutor[5]!.insats.main], [2_500, 1_500], 'rutans insats är den som lades i fönstret');
  assert.deepEqual([bild.valuta, bild.saldo], ['EUR', 73_250]);
});

test('sidoinsatsernas utfall kommer vid endAt, med serverns belopp', () => {
  const sideResults = {
    pp: { stake: 500, returned: 6_000, profit: 5_500, label: 'mixed', draws: [2, 3] },
    tp: { stake: 1_000, returned: 0, profit: -1_000, label: '', draws: [2, 3, 6] },
  };
  const underlag = { lage: avgjortLage([nyHand(3, { pp: 500, tp: 1_000, result: 0, sideReturn: 6_000, sideResults })], { mina: [3] }), plan: null };
  assert.equal(se(underlag, 4_999).avgjord, null);
  assert.deepEqual(se(underlag, 5_000).avgjord?.sido, [
    { box: 3, falt: 'pp', insats: 500, ater: 6_000, utfall: 'vinst' }, { box: 3, falt: 'tp', insats: 1_000, ater: 0, utfall: 'forlust' },
  ]);
});

test('fasen säger vad spelaren ska göra', () => {
  const alla = [0, 1, 2, 3, 4, 5, 6];
  const fall: [string, Bordslage, string][] = [
    ['utan plats', nyttLage(), 'utan_plats'], ['med plats', nyttLage({ mina: [3] }), 'insats'],
    ['fullt', nyttLage({ andras: alla, insatser: Object.fromEntries(alla.map((i) => [i, { main: 500 }])) }), 'fullt'],
    ['alla valda men en har inte satsat', nyttLage({ andras: alla, insatser: Object.fromEntries(alla.slice(1).map((i) => [i, { main: 500 }])) }), 'utan_plats'],
    ['en annans tur', rundlage([nyHand(4)], { mina: [3], andras: [4] }), 'annans_tur'], ['den som tittar', rundlage([nyHand(4)], { andras: [4] }), 'annans_tur'],
    ['dealerns tur', rundlage([nyHand(3)], { mina: [3], runda: { phase: 'dealer' } }), 'given'],
  ];
  for (const [namn, lage, fas] of fall) assert.equal(se({ lage, plan: null }, 6_000).fas, fas, namn);
});

test('kön: fullt bord också mitt i en runda, sedan ledig för den som har väntat, och inget med en ruta eller en paus', () => {
  const alla = [0, 1, 2, 3, 4, 5, 6], sex = alla.slice(1);
  const satsat = (rutor: number[], over: Parameters<typeof nyttLage>[0] = {}) => nyttLage({ andras: rutor, insatser: Object.fromEntries(rutor.map((i) => [i, { main: 500 }])), ...over });
  const mittI = (rutor: number[], over: Parameters<typeof nyttLage>[0] = {}) => rundlage(alla.map((box) => nyHand(box)), { andras: rutor, ...over });
  const ko = (lage: Bordslage, koat: boolean) => bordsvy({ lage, plan: null }, 6_000, { ruta: null, koat }).ko;
  const fall: [string, Bordslage, (string | null)[]][] = [
    ['fullt', satsat(alla), ['vantar', 'vantar']], ['fullt mitt i en runda', mittI(alla), ['vantar', 'vantar']],
    ['en ledig', satsat(sex), [null, 'ledig']], ['en ledig mitt i en runda', mittI(sex), [null, 'ledig']],
    ['fullt med paus', satsat(alla, { me: { pausedUntil: 90_000 } }), [null, null]], ['en ledig med paus', satsat(sex, { me: { pausedUntil: 90_000 } }), [null, null]],
    ['jag har en ruta', satsat(sex, { mina: [0] }), [null, null]],
  ];
  for (const [namn, lage, vantat] of fall) assert.deepEqual([false, true].map((koat) => ko(lage, koat)), vantat, namn);
});

test('rutorna säger vems de är, vad som ligger där och var nästa marker hamnar', () => {
  const lage = nyttLage({ mina: [2, 5], andras: [0], insatser: { 0: { main: 3_500, pp: 500 } }, jag: { ready: true }, deadline: 21_000 });
  const borta: Bordslage = { ...lage, players: lage.players.map((p) => (p.id === lage.me.id ? p : { ...p, online: false })) };
  const bild = bordsvy({ lage: borta, plan: null }, 1_000, { ruta: 5 });
  assert.deepEqual(bild.rutor.map(({ agare }) => agare), ['annan', null, 'jag', null, null, 'jag', null]);
  assert.deepEqual(bild.rutor.map(({ ledig }) => ledig), [false, true, false, true, true, false, true]);
  const rutan = (falt: 'vald' | 'redo' | 'borta', b = bild) => b.rutor.filter((ruta) => ruta[falt]).map(({ ruta }) => ruta);
  assert.deepEqual([rutan('vald'), rutan('redo'), rutan('borta')], [[5], [2, 5], [0]]);
  assert.deepEqual([bild.rutor[0]!.insats, bild.rutor[0]!.marker], [{ main: 3_500, pp: 500, tp: 0 }, [2_500, 1_000]]);
  assert.deepEqual([bild.sekunder, bild.saldo, bild.valuta, bild.sprak, bild.pausadTill], [20, 100_000, 'SEK', 'sv', null]);
  assert.deepEqual(rutan('vald', bordsvy({ lage, plan: null }, 1_000, { ruta: 0 })), [2], 'en upptagen ruta går inte att välja');
  assert.deepEqual(rutan('vald', se({ lage: rundlage([nyHand(2)], { mina: [2] }), plan: null }, 0)), [], 'under rundan väljs ingen ruta åt spelaren');
  assert.deepEqual([9_999, 10_000].map((nu) => se({ lage: nyttLage({ me: { pausedUntil: 10_000 } }), plan: null }, nu).pausadTill), [10_000, null]);
});

test('sju platser där två grannar delar till fyra: hand 1 ligger sist och inget liggande kort byter hand eller ordning', () => {
  // Varje steg delar den senaste handen på rutan. Kortet som flyttas är delningens, och de nya kommer på sin tid.
  let drag = 100;
  const nytt = (r: Valor): Kort => ({ r, s: '♠', shoeDraw: drag++ });
  let hander: Bordshand[] = [0, 1, 2, 3, 4, 5, 6].map((box) => nyHand(box, { cards: [nytt('8'), nytt('8')] }));
  const plats = (bild: Bordsbild) => new Map(bild.rutor.flatMap(({ ruta, hander: h }) => h.flatMap(({ handNr, kort }) => kort.map(({ nyckel }, i) => [nyckel, `${ruta}:${handNr}:${i}`] as const))));
  let liggande = plats(se({ lage: rundlage(hander, { mina: [2, 3], andras: [0, 1, 4, 5, 6] }), plan: null }, 0));
  for (const box of [2, 3]) {
    for (const nr of [2, 3, 4] as HandNr[]) {
      const [behallen, flyttat] = hander.find((h) => h.box === box && h.handNr === nr - 1)!.cards;
      const [forsta, andra] = [nytt('8'), nytt('8')];
      hander = hander.flatMap((h) => (h.box !== box || h.handNr !== nr - 1 ? h
        : [{ ...h, cards: [behallen!, forsta], splitFrom: box }, { ...h, cards: [flyttat!, andra], splitFrom: box, handNr: nr }]));
      const lage = rundlage(hander, { mina: [2, 3], andras: [0, 1, 4, 5, 6] });
      const underlag = { lage, plan: nyPresentation([giv(forsta.shoeDraw!, box), giv(andra.shoeDraw!, box)]) };
      for (const nu of [0, tiden(underlag.plan, forsta.shoeDraw!), 5_000]) {
        const bild = se(underlag, nu), nu_ = plats(bild);
        for (const [nyckel, var_] of liggande) if (nyckel !== flyttat!.shoeDraw) assert.equal(nu_.get(nyckel), var_, `kort ${nyckel} vid ${nu}`);
        assert.deepEqual(bild.rutor[box]!.hander.map(({ handNr }) => handNr), Array.from({ length: nr }, (_, i) => nr - i));
        assert.equal(nu_.has(andra.shoeDraw!), nu === 5_000);
      }
      liggande = plats(se(underlag, 5_000));
    }
  }
  const slut = se({ lage: rundlage(hander), plan: null }, 0);
  assert.deepEqual(slut.rutor.map(({ hander: h }) => h.length), [1, 1, 4, 4, 1, 1, 1]);
  assert.equal(liggande.size, 26);
});

test('varje kort syns i en lång hand och hos en dealer med tolv kort', () => {
  const hand: Valor[] = ['A', '2', 'A', '2', 'A', '2', 'A', '3', 'A', '4'];
  const dealern: Valor[] = ['A', 'A', 'A', 'A', 'A', '2', '2', '2', 'A', 'A', 'A', '3'];
  const lage = rundlage([nyHand(3, { cards: korten(hand, 20) })], { runda: { phase: 'dealer', dealer: korten(['A'], 1), holeDraw: 2 } });
  const plan = nyPresentation([vand(2, dealern[1]!), ...dealern.slice(2).map((r, i) => tillDealern(40 + i, r))]);
  const bild = se({ lage, plan }, 5_000);
  assert.deepEqual([valorer(handen(bild).kort), handen(bild).summa], [hand, '18']);
  assert.deepEqual([valorer(bild.dealer.kort), bild.dealer.summa], [dealern, '17']);
});

test('bilden ändras aldrig mellan två tider som nastaAndring säger', () => {
  const satsar = nyttLage({ mina: [3], insatser: { 3: { main: 500 } }, deadline: 4_300, me: { pausedUntil: 2_500 } });
  for (const underlag of [given(), { lage: satsar, plan: null }]) {
    const tider: number[] = [];
    let nu = 0;
    for (let nasta = nastaAndring(underlag, nu); nasta !== null; nasta = nastaAndring(underlag, nu)) {
      assert.ok(nasta > nu && tider.length < 100, `${nasta} efter ${nu}`);
      assert.deepEqual(se(underlag, nasta - 1), se(underlag, nu), `mellan ${nu} och ${nasta}`);
      assert.notDeepEqual(se(underlag, nasta), se(underlag, nu), `inget nytt vid ${nasta}`);
      tider.push(nasta);
      nu = nasta;
    }
    assert.deepEqual(se(underlag, nu + 1_000_000), se(underlag, nu));
  }
  assert.equal(nastaAndring({ lage: satsar, plan: null }, 3_000), 3_300, 'nedräkningens nästa hela sekund');
});
