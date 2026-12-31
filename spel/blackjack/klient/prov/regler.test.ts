import assert from 'node:assert/strict';
import test from 'node:test';
import type { Bordslage, Valor } from '@scout/spel-blackjack/kontrakt/lage';
import {
  behallRundan, forsakringsutfall, forsakringsbelopp, handtext, insatsruta, type Knappar, ledigRuta, markstapel, mojligaKnappar, platsutfall, sidoutfall, vinststapel,
} from '../regler.ts';
import { avgjortLage, korten, nyHand, nyttLage, rundlage } from './lage.ts';

const MARKER = [500, 1_000, 2_500, 5_000, 10_000, 50_000];
/** Namnen på det som går att trycka på. Dragen skrivs ut. */
const oppna = (lage: Bordslage, nu: number): string[] => {
  const { drag, ...knappar }: Knappar = mojligaKnappar(lage, nu);
  return [...drag, ...Object.entries(knappar).filter(([, oppen]) => oppen).map(([namn]) => namn)];
};

test('handens summa som text', () => {
  const fall: [Valor[], string][] = [
    [[], ''], [['9', '5'], '14'], [['A', '6'], '7/17'], [['A', 'K'], '21'], [['A', '6', '9'], '16'], [['A', 'A', '9'], '21'], [['K', 'Q', '5'], '25'],
  ];
  for (const [valorer, text] of fall) assert.equal(handtext(korten(valorer)), text, valorer.join(' '));
});

test('insatsen är en stapel med den största markern underst, och bara de översta syns', () => {
  assert.deepEqual(markstapel(3_500, MARKER), [2_500, 1_000]);
  assert.deepEqual(markstapel(125_000, MARKER), [50_000, 50_000, 10_000, 10_000, 5_000]);
  assert.deepEqual(markstapel(9_999_500, MARKER), [10_000, 5_000, 2_500, 1_000, 1_000], 'en stor insats ryms i sin stapel');
  assert.deepEqual(markstapel(200, MARKER), [500], 'ett belopp under den minsta markern är ändå en marker');
  for (const belopp of [0, -500, 12.5, Number.NaN]) assert.deepEqual(markstapel(belopp, MARKER), []);
});

test('vinsten är en egen stapel i insatsens minsta marker, och tom utan vinst', () => {
  assert.deepEqual(vinststapel(2_500, 5_000, MARKER), [2_500]);
  assert.deepEqual(vinststapel(5_000, 12_500, MARKER), [5_000, 2_500], '3:2 på en marker');
  assert.deepEqual(vinststapel(7_500, 18_750, MARKER), [2_500, 2_500, 2_500, 2_500, 1_000], 'resten under den minsta markern syns i beloppet');
  assert.equal(vinststapel(500, 500 * 41, MARKER).length, 8);
  assert.deepEqual([vinststapel(2_500, 2_500, MARKER), vinststapel(2_500, 0, MARKER), vinststapel(0, 500, MARKER)], [[], [], []]);
});

test('platsens utfall kommer vid planens slut, med delade händer ihop', () => {
  const lage = avgjortLage([
    nyHand(6, { splitFrom: 6, result: 5_000 }), nyHand(6, { splitFrom: 6, handNr: 2, result: 0 }), nyHand(1, { result: 5_000 }),
    nyHand(3, { result: 2_500 }), nyHand(5, { result: 0 }),
  ]);
  assert.deepEqual(platsutfall(lage, 4_999), []);
  assert.deepEqual(platsutfall(lage, 5_000), [
    { box: 1, insats: 2_500, ater: 5_000, utfall: 'vinst' }, { box: 3, insats: 2_500, ater: 2_500, utfall: 'lika' },
    { box: 5, insats: 2_500, ater: 0, utfall: 'forlust' }, { box: 6, insats: 5_000, ater: 5_000, utfall: 'lika' },
  ]);
  assert.deepEqual(platsutfall({ ...lage, phase: 'round' }, 9_000), [], 'dealerns sista kort delas än');
});

test('ett resultat som saknas ger ingen rad för platsen, och aldrig en förlust', () => {
  const lage = avgjortLage([nyHand(1, { result: null }), nyHand(3, { result: 5_000 }), nyHand(3, { handNr: 2, result: null }), nyHand(5, { result: 0 })]);
  assert.deepEqual(platsutfall(lage, 5_000).map(({ box, utfall }) => [box, utfall]), [[5, 'forlust']]);
});

test('försäkringen räknas inte in i huvudinsatsen', () => {
  const hander = [nyHand(2, { stake: 5_000, insured: 2_500, result: 7_500 })];
  const blackjack = avgjortLage(hander, { runda: { dealer: korten(['A', 'K'], 6) } });
  assert.deepEqual(platsutfall(blackjack, 5_000), [{ box: 2, insats: 5_000, ater: 0, utfall: 'forlust' }]);
  const vanlig = avgjortLage([nyHand(2, { stake: 5_000, insured: 2_500, result: 10_000 })], { runda: { dealer: korten(['A', '7'], 6) } });
  assert.deepEqual(platsutfall(vanlig, 5_000), [{ box: 2, insats: 5_000, ater: 10_000, utfall: 'vinst' }]);
  // Försäkringens egen del av samma belopp, och aldrig före utfallet.
  assert.deepEqual(forsakringsutfall(blackjack, 5_000), [{ box: 2, insats: 2_500, ater: 7_500, utfall: 'vinst' }]);
  assert.deepEqual(forsakringsutfall(vanlig, 5_000), [{ box: 2, insats: 2_500, ater: 0, utfall: 'forlust' }]);
  assert.deepEqual(forsakringsutfall(blackjack, 4_999), []);
});

test('försäkringen får ingen rad utan att servern har sagt hur det gick', () => {
  const rader = (over: Parameters<typeof nyHand>[1], dealer = korten(['A', '7'], 6)) => forsakringsutfall(avgjortLage([nyHand(2, over)], { runda: { dealer } }), 5_000);
  assert.deepEqual(rader({ result: 5_000 }), [], 'ingen försäkring');
  assert.deepEqual(rader({ insured: 1_250, result: null }), [], 'inget resultat');
  assert.deepEqual(rader({ insured: 1_250, result: 3_750 }, korten(['A'], 6)), [], 'bara dealerns öppna kort: då vet vi inte om det blev blackjack');
});

test('serverns belopp för försäkringen går före regeln om tre gånger', () => {
  const delar = (hander: Parameters<typeof avgjortLage>[0], dealer: Valor[]) => {
    const lage = avgjortLage(hander, { runda: { dealer: korten(dealer, 6) } });
    return [platsutfall(lage, 5_000), forsakringsutfall(lage, 5_000)].map((rader) => rader.map(({ insats, ater, utfall }) => [insats, ater, utfall]));
  };
  // Inget av beloppen är tre gånger försäkringen, eller inget, så regeln kan inte ge dem.
  const hand = (insuranceReturn: number, result: number) => nyHand(2, { stake: 5_000, insured: 2_500, insuranceReturn, result });
  assert.deepEqual(delar([hand(6_000, 6_000)], ['A', 'K']), [[[5_000, 0, 'forlust']], [[2_500, 6_000, 'vinst']]]);
  assert.deepEqual(delar([hand(0, 5_000)], ['A', 'K']), [[[5_000, 5_000, 'lika']], [[2_500, 0, 'forlust']]], '0 är också ett svar');
  assert.deepEqual(delar([hand(1_000, 11_000)], ['A', '7']), [[[5_000, 10_000, 'vinst']], [[2_500, 1_000, 'forlust']]]);
  assert.deepEqual(delar([hand(6_000, 6_000)], ['A']), [[[5_000, 0, 'forlust']], [[2_500, 6_000, 'vinst']]], 'dealerns kort behövs inte');
  const delad = [{ ...hand(1_000, 11_000), splitFrom: 2 }, nyHand(2, { stake: 5_000, splitFrom: 2, handNr: 2, insuranceReturn: 0, result: 0 })];
  assert.deepEqual(delar(delad, ['A', '7']), [[[10_000, 10_000, 'lika']], [[2_500, 1_000, 'forlust']]], 'en delad ruta har en försäkring');
});

test('en sidoinsats visas när alla kort den lästes ur syns, också på en delad hand', () => {
  const sideResults = {
    pp: { stake: 500, returned: 3_500, profit: 3_000, label: 'Mixed pair', draws: [2, 5] },
    tp: { stake: 500, returned: 0, profit: -500, label: '21+3 lost', draws: [2, 5, 4] },
  };
  const lage = rundlage([nyHand(4, { pp: 500, tp: 500, splitFrom: 4, sideResults }), nyHand(4, { splitFrom: 4, handNr: 2 })]);
  const falten = (...synliga: number[]) => sidoutfall(lage, new Set(synliga)).map(({ box, falt, utfall }) => [box, falt, utfall]);
  assert.deepEqual(falten(2), []);
  assert.deepEqual(falten(2, 5), [[4, 'pp', 'vinst']]);
  assert.deepEqual(falten(2, 5, 4), [[4, 'pp', 'vinst'], [4, 'tp', 'forlust']]);
  const utanKort = rundlage([nyHand(4, { sideResults: { pp: { ...sideResults.pp, draws: [undefined, 5] }, tp: { ...sideResults.tp, draws: [] } } })]);
  assert.deepEqual(sidoutfall(utanKort, new Set([2, 5])), []);
});

test('händerna är kvar när servern tar bort den betalda rundan, men bara för samma runda', () => {
  const forra = rundlage([nyHand(3, { result: 5_000 })], { mina: [3], runda: { phase: 'settled' }, actionDeadline: null });
  const nytt = { ...avgjortLage([], { mina: [3], version: 2 }), round: null };
  assert.deepEqual(platsutfall(nytt, 5_000), []);
  const kvar = behallRundan(forra, nytt);
  assert.deepEqual([kvar.version, kvar.phase, platsutfall(kvar, 5_000)], [2, 'settled', [{ box: 3, insats: 2_500, ater: 5_000, utfall: 'vinst' }]]);
  assert.equal(behallRundan(kvar, { ...nytt, version: 3 }).round, forra.round, 'också när läget kommer en gång till');
  const andra: (Bordslage | null)[] = [null, { ...forra, roundId: 'runda-0' }, { ...forra, roomId: 'ett-annat-bord' }, rundlage([nyHand(3)])];
  for (const fel of andra) assert.equal(behallRundan(fel, nytt), nytt);
  const fonster = nyttLage({ mina: [3] });
  assert.equal(behallRundan(forra, fonster), fonster, 'nästa fönster har inga händer');
});

test('servern visar en avgjord men obetald runda som dealerns tur, och den behålls. En runda där någon väljer behålls inte', () => {
  const nytt = { ...avgjortLage([], { mina: [3], version: 2 }), round: null };
  const dealern = rundlage([nyHand(3)], { mina: [3], runda: { phase: 'dealer', legalActions: [] }, actionDeadline: null });
  const kvar = behallRundan(dealern, nytt);
  assert.deepEqual([kvar.version, kvar.phase, kvar.round], [2, 'settled', dealern.round]);
  assert.equal(behallRundan(kvar, { ...nytt, version: 3 }).round, dealern.round, 'också när läget kommer en gång till');
  for (const phase of ['dealing', 'insurance', 'decisions'] as const) {
    assert.equal(behallRundan(rundlage([nyHand(3)], { mina: [3], runda: { phase } }), nytt), nytt, `${phase}: då saknas kort`);
  }
});

test('en ledig ruta är utan ägare, eller vald av någon som inte har satsat', () => {
  const lage = nyttLage({ mina: [0], andras: [1, 2], insatser: { 2: { main: 500 } } });
  assert.deepEqual([0, 1, 2, 3, 7, -1].map((box) => ledigRuta(lage, box)), [false, true, false, true, false, false]);
  const runda: Bordslage = { ...lage, phase: 'round' };
  assert.deepEqual([1, 3].map((box) => ledigRuta(runda, box)), [false, true], 'under rundan behåller den andra sin ruta');
});

test('insatsrutan är den valda om den går, annars en egen, annars den första lediga', () => {
  const lage = nyttLage({ mina: [2, 5], andras: [0], insatser: { 0: { main: 500 } } });
  assert.deepEqual([5, 3, 0, null].map((vald) => insatsruta(lage, vald)), [5, 3, 2, 2]);
  assert.equal(insatsruta(nyttLage({ andras: [0], insatser: { 0: { main: 500 } }, me: { active: true } }), null), 1);
  assert.equal(insatsruta(nyttLage(), 3), null, 'den som inte är med vid bordet lägger ingen marker');
  const alla = [0, 1, 2, 3, 4, 5, 6];
  const fullt = nyttLage({ andras: alla, insatser: Object.fromEntries(alla.map((i) => [i, { main: 500 }])), me: { active: true } });
  assert.equal(insatsruta(fullt, 3), null);
  assert.deepEqual(oppna(fullt, 1_000), ['lamna', 'pafyllning', 'paus']);
});

test('insatsens knappar syns bara när de gör något', () => {
  const alltid = ['lamna', 'pafyllning', 'paus'];
  assert.deepEqual(oppna(nyttLage(), 1_000), ['paus'], 'den som bara tittar');
  assert.deepEqual(oppna(nyttLage({ mina: [3] }), 1_000), ['satsa', 'angra', ...alltid]);
  assert.deepEqual(oppna(nyttLage({ mina: [2, 3] }), 1_000), ['satsa', 'angra', 'allaRutor', ...alltid]);
  const satsat = nyttLage({ mina: [3], insatser: { 3: { main: 500 } }, deadline: 21_000 });
  assert.deepEqual(oppna(satsat, 20_999), ['satsa', 'angra', 'rensa', 'dubbla', 'redo', ...alltid]);
  assert.deepEqual(oppna(satsat, 21_000), ['rensa', ...alltid], 'efter tiden går insatsen bara att ta tillbaka');
  assert.deepEqual(oppna({ ...satsat, players: [{ ...satsat.players[0]!, ready: true }] }, 1_000), ['rensa', ...alltid]);
  assert.deepEqual(oppna({ ...satsat, players: [{ ...satsat.players[0]!, leaving: true }] }, 1_000), ['paus'], 'den som lämnar kan bara ta en paus');
  const andras = nyttLage({ mina: [3], andras: [4], insatser: { 4: { main: 500 } } });
  assert.deepEqual(oppna(andras, 1_000), ['satsa', 'angra', ...alltid], 'en annans insats är inte min');
  assert.equal(mojligaKnappar(nyttLage({ mina: [3], insatser: { 3: { pp: 500 } } }), 1_000).redo, false, 'redo kräver huvudinsats');
  assert.equal(mojligaKnappar(nyttLage({ mina: [3], settings: { refill: 0 } }), 1_000).pafyllning, false);
});

test('ångra gäller i hela det öppna insatsfönstret, också när rensa har tagit bort insatsen', () => {
  const angra = (lage: Bordslage, nu = 1_000): boolean => mojligaKnappar(lage, nu).angra;
  const satsat = nyttLage({ mina: [3], insatser: { 3: { main: 500 } }, deadline: 21_000 });
  // Efter Rensa är rutan kvar och insatsen noll. Bordet har sparat insatsen, så Ångra lägger tillbaka den.
  const rensat = nyttLage({ mina: [3], version: 2 });
  assert.equal(rensat.windowId, satsat.windowId);
  assert.deepEqual([angra(satsat), angra(rensat)], [true, true]);
  // En annans insats håller tiden igång. Ångra gäller till fönstret stänger, och inte efter.
  const medTid = nyttLage({ mina: [3], andras: [4], insatser: { 4: { main: 500 } }, deadline: 21_000, version: 2 });
  assert.deepEqual([20_999, 21_000].map((nu) => angra(medTid, nu)), [true, false]);
  const utanfor: [string, Bordslage][] = [
    ['under rundan', rundlage([nyHand(3)], { mina: [3] })],
    ['efter rundan', avgjortLage([nyHand(3, { result: 0 })], { mina: [3] })],
    ['klar för rundan', nyttLage({ mina: [3], jag: { ready: true } })],
    ['pausad', nyttLage({ mina: [3], me: { pausedUntil: 10_000 } })],
    ['utan egen ruta', nyttLage({ me: { active: true } })],
  ];
  for (const [namn, lage] of utanfor) assert.equal(angra(lage, 6_000), false, namn);
});

test('upprepa kräver en egen ruta, inget satsat och en avgjord runda', () => {
  const me = { lastSettlement: { roundId: 'runda-0', insats: 500, ater: 0 } };
  const upprepa = (lage: Bordslage): boolean => mojligaKnappar(lage, 1_000).upprepa;
  assert.equal(upprepa(nyttLage({ mina: [3], me })), true);
  assert.equal(upprepa(nyttLage({ mina: [3] })), false);
  assert.equal(upprepa(nyttLage({ me: { ...me, active: true } })), false);
  assert.equal(upprepa(nyttLage({ mina: [3], me, insatser: { 3: { main: 500 } } })), false);
});

test('upprepa kräver att en av förra rundans händer låg på en ruta som är min nu', () => {
  const upprepa = (mina: number[], hander: number[]): boolean => {
    const hands = hander.map((box) => nyHand(box, { result: 0 }));
    return mojligaKnappar(nyttLage({ mina, me: { lastSettlement: { roundId: 'runda-0', insats: 500, ater: 0, hands } } }), 1_000).upprepa;
  };
  assert.deepEqual([upprepa([3], [3]), upprepa([3], [5]), upprepa([3, 5], [5]), upprepa([3], [2, 3])], [true, false, true, true]);
  assert.equal(upprepa([3], []), true, 'ett äldre kvitto utan händer: servern avgör');
});

test('dragen är serverns, bara i min tur och bara medan turen är öppen', () => {
  const lage = rundlage([nyHand(3), nyHand(4)], { mina: [3], andras: [4], runda: { legalActions: ['hit', 'stand', 'double'] } });
  const drag = (l: Bordslage, nu: number) => mojligaKnappar(l, nu).drag;
  assert.deepEqual([4_999, 5_000, 19_999, 20_000].map((nu) => drag(lage, nu).length), [0, 3, 3, 0]);
  assert.deepEqual(drag({ ...lage, round: { ...lage.round!, active: 1 } }, 6_000), [], 'en annans tur');
  assert.deepEqual(oppna(lage, 6_000), ['hit', 'stand', 'double', 'lamna', 'pafyllning', 'paus'], 'inga insatser under rundan');
});

test('försäkringens belopp är halva insatsen på varje egen hand, och inget när det inte går jämnt ut', () => {
  const belopp = (...insatser: number[]) => forsakringsbelopp(rundlage([nyHand(6, { stake: 9_900 }), ...insatser.map((stake, i) => nyHand(i + 1, { stake }))], { mina: [1, 2], andras: [6] }));
  assert.deepEqual([belopp(2_500), belopp(2_500, 10_000), belopp(500, 100)], [1_250, 6_250, 300]);
  assert.deepEqual([belopp(501), belopp(2_500, 501), belopp()], [null, null, null], 'aldrig ett avrundat belopp, och aldrig 0 utan hand');
  assert.equal(forsakringsbelopp(nyttLage({ mina: [1] })), null, 'ingen runda');
});

test('försäkringen går att svara på en gång, medan tiden går', () => {
  const lage = rundlage([nyHand(3)], { mina: [3], me: { insuranceDue: true }, runda: { phase: 'insurance', legalActions: [] } });
  const svar = (l: Bordslage, nu: number) => { const { forsakraJa, forsakraNej } = mojligaKnappar(l, nu); return [forsakraJa, forsakraNej]; };
  assert.deepEqual([svar(lage, 4_999), svar(lage, 5_000), svar(lage, 20_000)], [[false, false], [true, true], [false, false]]);
  assert.deepEqual(svar({ ...lage, me: { ...lage.me, insuranceDue: false } }, 6_000), [false, false]);
});

test('en paus lämnar kvar Stanna, Nej och Rensa, och släpper när den är slut', () => {
  const me = { pausedUntil: 10_000 };
  const tur = rundlage([nyHand(3)], { mina: [3], me });
  assert.deepEqual([mojligaKnappar(tur, 9_999).drag, mojligaKnappar(tur, 10_000).drag], [['stand'], ['hit', 'stand']]);
  const forsakring = rundlage([nyHand(3)], { mina: [3], me: { ...me, insuranceDue: true }, runda: { phase: 'insurance', legalActions: [] } });
  assert.deepEqual(oppna(forsakring, 6_000), ['forsakraNej', 'lamna']);
  assert.deepEqual(oppna(nyttLage({ mina: [3], insatser: { 3: { main: 500 } }, me }), 1_000), ['rensa', 'lamna']);
});

test('nästa runda öppnar när utfallet syns, också för den som bara tittar', () => {
  const lage = avgjortLage([nyHand(3, { result: 0 })], { andras: [3] });
  assert.deepEqual([oppna(lage, 4_999), oppna(lage, 5_000)], [['paus'], ['nasta', 'paus']]);
});
