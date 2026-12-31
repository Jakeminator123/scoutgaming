// Texten, vägen ut och den stora handen. Bilderna kommer ur bordsvy, så ett läge som ändras prövas här också.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Handelse } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordslage, HandNr } from '@scout/spel-blackjack/kontrakt/lage';
import type { Anslutningsstatus } from '../anslutning.ts';
import { AVBROTTSKODER } from '../anslutning.ts';
import { type Bordsbild, bordsvy, type Underlag } from '../bordsvy.ts';
import { kvarTryck, lasUpp, rutinsats, rutnamn, sekunderKvar, type Skarm, skarmen, TOMMA_RUTOR, TYST, valorerna } from '../skarm.ts';
import type { Kommandolage } from '../spela.ts';
import { TEXTER } from '../texter.ts';
import type { Oppning } from '../uppstart.ts';
import { avgjortLage, giv, korten, nyHand, nyPresentation, nyttLage, RUNDA, rundlage, vandning } from './lage.ts';

const ord = TEXTER.sv;
const bilden = (lage: Bordslage, nu = 6_000): Bordsbild => bordsvy({ lage, plan: null }, nu, { ruta: null });
const LEDIG: Kommandolage = { lage: 'ledig', nej: null };
const oppning = (anslutning: Anslutningsstatus, lage: Bordslage | null = null, sen = false, kommando: Kommandolage = LEDIG): Oppning => ({ bild: lage && bilden(lage), anslutning, sen, kommando });
const se = (o: Oppning | null, tryck = 0): Skarm => skarmen({ oppning: o, tryck, ord });
const ANSLUTEN = { lage: 'ansluten' } as const, BRUTEN = { lage: 'bruten', kod: 1006 } as const;
const minTur = rundlage([nyHand(3)], { mina: [3] });

test('före det första läget: Ansluter, ingen knapp och ingen hand', () => {
  for (const o of [null, oppning({ lage: 'ansluter' })]) assert.deepEqual(se(o), { rad: 'Ansluter', orsak: null, larm: false, knapp: null, vag: null, utfall: null, stor: null });
  assert.deepEqual(TOMMA_RUTOR.map((ruta) => rutnamn(ruta, ord)), [7, 6, 5, 4, 3, 2, 1].map((nr) => `Ruta ${nr}`), 'inget sägs om vem som sitter där');
});

test('min tur ligger kvar i bilden när kontakten bryts, men raden säger anslutningens text', () => {
  assert.equal(se(oppning(ANSLUTEN, minTur)).rad, 'Din tur');
  for (const status of [{ lage: 'ansluter_igen', kod: 1012 }, BRUTEN, { lage: 'slut', skal: 'spelet_stangt' }] as const) {
    const o = oppning(status, minTur), skarm = se(o);
    assert.equal(o.bild!.fas, 'min_tur');
    assert.notEqual(skarm.rad, 'Din tur', status.lage);
    assert.equal(skarm.stor?.ruta, 3, 'handen ligger kvar');
    assert.equal(sekunderKvar(o), null, 'ingen nedräkning utan kontakt');
  }
  assert.equal(sekunderKvar(oppning(ANSLUTEN, minTur)), 14);
});

test('varje avbrott säger sin orsak', () => {
  for (const kod of AVBROTTSKODER) for (const lage of ['ansluter_igen', 'bruten'] as const) {
    const { rad, orsak } = se(oppning({ lage, kod }));
    assert.deepEqual([rad, orsak], [ord.anslutning[lage], ord.avbrott[kod]]);
  }
});

test('bruten: första trycket ansluter igen, nästa laddar om, och räkningen börjar om först vid ansluten', () => {
  const val = (tryck: number) => se(oppning(BRUTEN, minTur), tryck).knapp;
  assert.deepEqual([val(0), val(1), val(2)], [{ val: 'ateranslut', text: 'Återanslut' }, { val: 'laddaOm', text: 'Ladda om' }, { val: 'laddaOm', text: 'Ladda om' }]);
  assert.equal(kvarTryck(1, oppning({ lage: 'ansluter_igen', kod: 1006 }, minTur)), 1, 'ett nytt försök räcker inte');
  assert.equal(kvarTryck(1, oppning(BRUTEN, minTur)), 1);
  assert.equal(kvarTryck(1, null), 1);
  assert.equal(kvarTryck(1, oppning(ANSLUTEN, minTur)), 0);
});

test('varje slut har sin text och en väg ut', () => {
  for (const [skal, val] of [['utloggad', 'loggaIn'], ['spelet_stangt', 'lobby'], ['spelaren_stangd', 'lobby'], ['nekad', 'lobby']] as const) {
    for (const lage of [null, minTur]) {
      const { rad, larm, knapp } = se(oppning({ lage: 'slut', skal }, lage), 1);
      assert.deepEqual([rad, larm, knapp], [ord.stangt[skal].text, true, { val, text: ord.vagar[val] }]);
    }
  }
});

test('spelet stängs: bara den som har en hand får veta att den avgörs, och ingen skickas till en sida som inte finns', () => {
  const stangt = (lage: Bordslage | null, nu?: number) => {
    const { rad, orsak } = se({ ...oppning({ lage: 'slut', skal: 'spelet_stangt' }), bild: lage && bilden(lage, nu) });
    return [rad, orsak];
  };
  const andras = rundlage([nyHand(1)], { andras: [1] });
  for (const lage of [null, nyttLage(), andras, nyttLage({ mina: [3] }), avgjortLage([nyHand(3)], { mina: [3] })]) {
    assert.deepEqual(stangt(lage), ['Spelet är stängt.', null]);
  }
  for (const nu of [0, 6_000]) assert.deepEqual(stangt(minTur, nu), ['Spelet är stängt.', 'Din hand avgörs ändå.']);
  assert.equal(se(oppning({ lage: 'slut', skal: 'utloggad' }, minTur)).orsak, null, 'bara när spelet är stängt');
  for (const { stangt: texter, dinHand } of Object.values(TEXTER)) assert.doesNotMatch(JSON.stringify([texter, dinHand]), /Histor/i);
});

test('dröjer det första läget finns Ladda om, men ett brutet bord får först försöka igen', () => {
  const { rad, knapp } = se(oppning({ lage: 'ansluter' }, null, true));
  assert.deepEqual([rad, knapp?.val], ['Det tar längre tid än vanligt', 'laddaOm']);
  assert.equal(se(oppning({ lage: 'ansluter_igen', kod: 1013 }, null, true)).orsak, ord.avbrott[1013]);
  assert.equal(se(oppning(BRUTEN, null, true)).knapp?.val, 'ateranslut');
});

test('den som tittar lovas aldrig en tur, och ett tryck bara när en ruta går att trycka på', () => {
  const alla = [0, 1, 2, 3, 4, 5, 6];
  const fullt = nyttLage({ andras: alla, insatser: Object.fromEntries(alla.map((ruta) => [ruta, { main: 500 }])) });
  const andras = rundlage([nyHand(1)], { andras: [1] });
  const paus = nyttLage({ me: { pausedUntil: 90_000 } });
  for (const [lage, fas, rad] of [
    [nyttLage(), 'utan_plats', 'Tryck på en ruta'], [paus, 'utan_plats', 'Du har paus till'], [andras, 'annans_tur', 'Du tittar på'],
    [fullt, 'fullt', 'Bordet är fullt. Vi säger till när en ruta blir ledig'],
  ] as const) {
    const o = oppning(ANSLUTEN, lage);
    assert.equal(o.bild!.fas, fas);
    assert.ok(se(o).rad.startsWith(rad), `${fas}: ${se(o).rad}`);
  }
  assert.equal(se(oppning(ANSLUTEN, rundlage([nyHand(1), nyHand(3)], { mina: [3], andras: [1] }))).rad, 'Vänta på din tur', 'med en egen ruta');
  assert.equal(se(oppning(ANSLUTEN, avgjortLage([nyHand(1)], { andras: [1] }))).rad, 'Rundan är klar');
  assert.equal(se({ ...oppning(ANSLUTEN), bild: bilden(andras, 0) }).rad, 'Korten delas ut');
});

test('den stora handen är min, annars den i tur, annars den första med kort', () => {
  const stor = (lage: Bordslage, nu?: number) => {
    const vald = se({ ...oppning(ANSLUTEN), bild: bilden(lage, nu) }).stor;
    return vald && [vald.ruta, vald.hand.handNr];
  };
  const tva = [nyHand(1), nyHand(5)];
  assert.deepEqual(stor(rundlage(tva, { mina: [5], andras: [1] })), [5, 1], 'min, också när en annan är i tur');
  assert.deepEqual(stor(rundlage([nyHand(1), nyHand(5, { cards: [] })], { mina: [5], andras: [1] })), [5, 1], 'min, också innan den har kort');
  assert.deepEqual(stor(rundlage(tva, { andras: [1, 5], runda: { active: 1 } })), [5, 1], 'den i tur');
  assert.deepEqual(stor(rundlage([nyHand(1, { cards: [] }), nyHand(5)], { andras: [1, 5] }), 0), [5, 1], 'den första med kort');
  assert.deepEqual(stor(rundlage(tva, { andras: [1, 5] }), 0), [5, 1], 'från höger, som given: den byts inte när nästa får kort');
  const delad = [nyHand(3), nyHand(3, { handNr: 2, cards: korten(['8', '3'], 9) })];
  assert.deepEqual(stor(rundlage(delad, { mina: [3], runda: { active: 1 } })), [3, 2], 'min hand i tur');
  assert.deepEqual(stor(rundlage(delad, { mina: [3], runda: { active: 1 } }), 0), [3, 1], 'hand 1 när ingen plan säger vem som får kort');
  assert.equal(stor(nyttLage({ mina: [3] })), null);
});

test('den stora handen är den som får kort, och den byts inte medan ett kort är på väg', () => {
  const till = (shoeDraw: number, handNr: HandNr, box = 3) => ({ ...giv(shoeDraw, box), handNr }) as Handelse;
  const hander = [nyHand(3, { cards: korten(['8', '3'], 2) }), nyHand(3, { handNr: 2, cards: korten(['8', '4'], 9) }), nyHand(5, { cards: korten(['9', '9'], 14) })];
  const stor = (active: number, events: Handelse[], nu: number, phase: 'decisions' | 'dealer' = 'decisions') => {
    const lage = rundlage(hander, { mina: [3, 5], runda: { active, phase } });
    const vald = se({ ...oppning(ANSLUTEN), bild: bordsvy({ lage, plan: nyPresentation(events) }, nu, { ruta: null }) }).stor;
    return vald && [vald.ruta, vald.hand.handNr];
  };
  for (const nu of [0, 4_999, 6_000]) assert.deepEqual(stor(1, [till(3, 1), till(10, 2)], nu), [3, 2], `delningen vid ${nu}: den nya handen spelas först`);
  for (const nu of [0, 4_999, 6_000]) assert.deepEqual(stor(1, [till(10, 2)], nu), [3, 2], `Ta kort på hand 2 vid ${nu}`);
  assert.deepEqual([0, 6_000].map((nu) => stor(0, [till(10, 2)], nu)), [[3, 2], [3, 1]], 'hand 2 sprack: kortet syns innan turen går till hand 1');
  assert.deepEqual(stor(0, [], 0), [3, 1], 'Stanna på hand 2: inget kort att vänta på');
  assert.deepEqual(stor(-1, [till(3, 1)], 0, 'dealer'), [3, 1], 'det sista kortet, när dealern är nästa');
  assert.deepEqual(stor(2, [till(2, 1), till(14, 1, 5)], 0), [5, 1], 'given: den första från höger, inte den som fick det sista kortet');
});

test('en delad hands sista kort går att läsa i raden också när den stora handen har bytts', () => {
  const till: Handelse = { ...giv(11), handNr: 2 } as Handelse;
  const hander = [nyHand(3, { cards: korten(['8', '3'], 2) }), nyHand(3, { handNr: 2, busted: true, cards: korten(['8', '6', 'K'], 9) })];
  const o = (nu: number) => ({ ...oppning(ANSLUTEN), bild: bordsvy({ lage: rundlage(hander, { mina: [3], runda: { active: 0 } }), plan: nyPresentation([till]) }, nu, { ruta: null }) });
  const sett = (nu: number) => { const oppnat = o(nu); return [se(oppnat).stor!.hand.handNr, ...oppnat.bild.rutor[3]!.hander.map((hand) => `${valorerna(hand)} = ${hand.summa}`)]; };
  assert.deepEqual(sett(4_999), [2, '8 6 = 14', '8 3 = 11'], 'aldrig före kortet');
  assert.deepEqual(sett(5_000), [1, '8 6 K = 24', '8 3 = 11'], 'kungen och bytet kommer samtidigt');
});

test('rutan läses upp med ägare och läge, och insatsen är serverns belopp', () => {
  const lage = nyttLage({ mina: [3], andras: [1], insatser: { 1: { main: 2_500 }, 3: { main: 1_000, pp: 500 } }, jag: { ready: true } });
  const { rutor } = bilden(lage);
  assert.deepEqual([0, 1, 3].map((nr) => rutnamn(rutor[nr]!, ord)), ['Ruta 7, Ledig', 'Ruta 6, Upptagen', 'Ruta 4, Din ruta, Vald, Redo']);
  assert.deepEqual([0, 1, 3].map((nr) => rutinsats(rutor[nr]!)), [0, 2_500, 1_000]);
  const delad = rundlage([nyHand(3, { stake: 5_000, doubled: true }), nyHand(3, { handNr: 2 })], { mina: [3], insatser: { 3: { main: 2_500 } } });
  assert.equal(rutinsats(bilden(delad).rutor[3]!), 7_500, 'dubblingen och delningen räknas med');
});

test('den som har tryckt på Redo väntar på de andra, och den som lämnar lovas ingen tur', () => {
  const satsat = { mina: [3], insatser: { 3: { main: 500 } } };
  assert.deepEqual([false, true].map((ready) => se(oppning(ANSLUTEN, nyttLage({ ...satsat, jag: { ready } }))).rad), ['Lägg din insats', 'Vänta på de andra']);
  const lamnar = oppning(ANSLUTEN, rundlage([nyHand(3)], { mina: [3], jag: { leaving: true } }));
  assert.deepEqual([lamnar.bild!.fas, lamnar.bild!.lamnar, se(lamnar).rad], ['min_tur', true, 'Du tittar på']);
});

test('den som väntar vid ett fullt bord får veta när en ruta blir ledig, också mitt i en runda', () => {
  const alla = [0, 1, 2, 3, 4, 5, 6], hander = alla.map((ruta) => nyHand(ruta));
  const rad = (lage: Bordslage, koat: boolean) => se({ ...oppning(ANSLUTEN), bild: bordsvy({ lage, plan: null }, 6_000, { ruta: null, koat }) }).rad;
  assert.equal(rad(rundlage(hander, { andras: alla }), true), 'Bordet är fullt. Vi säger till när en ruta blir ledig');
  const ledig = rundlage(hander, { andras: alla.slice(1) });
  assert.deepEqual([rad(ledig, true), rad(ledig, false)], ['En ruta är ledig. Tryck på den', 'Du tittar på'], 'den som bara tittar har inte väntat');
  assert.equal(rad(avgjortLage(hander, { andras: alla }), true), 'Bordet är fullt. Vi säger till när en ruta blir ledig', 'också när rundan är klar');
});

test('vid dealerns ess frågar raden om försäkring, sedan väntar den som har svarat på de andra', () => {
  const lage = (over: Parameters<typeof rundlage>[1] = {}) => rundlage([nyHand(3)], { mina: [3], me: { insuranceDue: true }, runda: { phase: 'insurance', legalActions: [] }, ...over });
  const o = oppning(ANSLUTEN, lage());
  assert.deepEqual([se(o).rad, se(o).knapp, sekunderKvar(o)], ['Vill du försäkra handen?', null, 14]);
  assert.equal(se(oppning(ANSLUTEN, lage({ me: {} }))).rad, 'Vänta på de andra');
  assert.equal(se(oppning(ANSLUTEN, lage({ jag: { leaving: true } }))).rad, 'Du tittar på', 'den som lämnar får ingen fråga');
});

test('pausen säger när den är slut: på raden, eller under en hand som spelas och ett resultat', () => {
  const till = new Date(2027, 0, 2, 14, 30).getTime(), nu = till - 60_000, me = { pausedUntil: till };
  const klart = { deadline: null, actionDeadline: till, plan: { id: 'plan-1', startAt: 0, endAt: 0, turnAt: 0 } };
  const sett = (lage: Bordslage) => { const { rad, orsak } = se({ ...oppning(ANSLUTEN), bild: bilden(lage, nu) }); return [rad, orsak].map((text) => text?.replace(/\s/g, ' ')); };
  const PAUSEN = /^Du har paus till lördag 2 januari\D* 14:30\.?$/;
  for (const lage of [nyttLage({ me }), nyttLage({ mina: [3], me })]) {
    const [rad, orsak] = sett(lage);
    assert.match(rad!, PAUSEN);
    assert.equal(orsak, undefined);
  }
  const [tur, under] = sett(rundlage([nyHand(3)], { mina: [3], me, ...klart }));
  assert.equal(tur, 'Din tur');
  assert.match(under!, PAUSEN);
  const [resultat, sedan] = sett(avgjortLage([nyHand(3)], { mina: [3], me: { ...me, lastSettlement: { roundId: RUNDA, insats: 2_500, ater: 0 } }, plan: klart.plan }));
  assert.equal(resultat, 'Du förlorade 25,00 kr');
  assert.match(sedan!, PAUSEN);
});

test('räcker saldot inte till någon mark pekar raden på påfyllningen, men bara när den finns och inget är satsat', () => {
  const rad = (over: Parameters<typeof nyttLage>[0]) => se(oppning(ANSLUTEN, nyttLage({ mina: [3], me: { available: 499 }, ...over }))).rad;
  assert.equal(rad({}), 'Saldot räcker inte. Tryck på Mer och fyll på');
  assert.deepEqual([rad({ me: { available: 500 } }), rad({ settings: { refill: 0 } }), rad({ insatser: { 3: { main: 500 } } })], Array(3).fill('Lägg din insats'));
});

const kvittot = (insats: number, ater: number) => ({ mina: [3], me: { lastSettlement: { roundId: RUNDA, insats, ater } } });
test('raden säger resultatet med serverns belopp, och aldrig före utfallet', () => {
  const rad = (insats: number, ater: number, nu?: number) => {
    const skarm = se({ ...oppning(ANSLUTEN), bild: bilden(avgjortLage([nyHand(3)], kvittot(insats, ater)), nu) });
    return [skarm.rad.replace(/\s/g, ' '), skarm.utfall];
  };
  assert.deepEqual(rad(2_500, 6_250), ['Du vann 37,50 kr', 'vinst']);
  assert.deepEqual(rad(2_500, 0), ['Du förlorade 25,00 kr', 'forlust']);
  assert.deepEqual(rad(2_500, 2_500), ['Rundan gick jämnt upp', 'lika'], 'utan handens utfall lovas inte att den blev lika');
  assert.deepEqual(rad(2_500, 6_250, 4_999), ['Korten delas ut', null]);
  assert.deepEqual(rad(2_500, 6_250, 5_000), ['Du vann 37,50 kr', 'vinst']);
});

/** Raden, det som står under och utfallet, ur kvittot som servern skickar efter rundan. insats och ater är hela rundans. */
function efterRundan(insats: number, ater: number, hands: ReturnType<typeof nyHand>[], sprak: 'sv' | 'en' = 'sv', dealer = korten(['10', '7'], 20)) {
  const mina = [...new Set(hands.map(({ box }) => box))];
  const lage = avgjortLage([], { mina, settings: { language: sprak }, me: { lastSettlement: { roundId: RUNDA, insats, ater, hands, dealer } } });
  const { rad, orsak, utfall } = skarmen({ oppning: oppning(ANSLUTEN, { ...lage, round: null }), tryck: 0, ord: TEXTER[sprak] });
  return [rad, orsak, utfall].map((del) => del?.replace(/\s/g, ' '));
}
const sida = (stake: number, returned: number) => ({ stake, returned, profit: returned - stake, label: '', draws: [2, 3] });

test('raden är hela rundans netto: en vunnen hand med en större förlorad sidoinsats är ingen vinst', () => {
  const rad = efterRundan;
  const forlorad = nyHand(3, { stake: 500, pp: 2_500, result: 1_000, sideResults: { pp: sida(2_500, 0) } });
  assert.deepEqual(rad(3_000, 1_000, [forlorad]), ['Du förlorade 20,00 kr', 'Perfekta par: förlust 25,00 kr.', 'forlust']);
  const vunnen = nyHand(3, { stake: 500, pp: 500, tp: 500, result: 0, sideResults: { pp: sida(500, 6_000), tp: sida(500, 0) } });
  assert.deepEqual(rad(1_500, 6_000, [vunnen]), ['Du vann 45,00 kr', 'Perfekta par: vinst 55,00 kr. 21+3: förlust 5,00 kr.', 'vinst']);
  assert.deepEqual(rad(1_500, 6_000, [vunnen], 'en').slice(0, 2), ['You won SEK 45.00', 'Perfect Pairs: win SEK 55.00. 21+3: loss SEK 5.00.']);
  const tva = [nyHand(5, { pp: 500, result: 0, sideResults: { pp: sida(500, 0) } }), nyHand(3, { tp: 500, result: 0, sideResults: { tp: sida(500, 0) } })];
  assert.equal(rad(6_000, 0, tva)[1], 'Ruta 2, Perfekta par: förlust 5,00 kr. Ruta 4, 21+3: förlust 5,00 kr.', 'med flera rutor sägs vilken');
});

test('hand och försäkring redovisas var för sig, och en förlorad hand är aldrig lika', () => {
  const blackjack = korten(['A', 'K'], 20);
  // Dealern har blackjack: handen förlorar, försäkringen ger tre gånger sitt belopp, och rundan går jämnt upp.
  const forlorad = [nyHand(3, { insured: 1_250, result: 3_750 })];
  assert.deepEqual(efterRundan(3_750, 3_750, forlorad, 'sv', blackjack), ['Rundan gick jämnt upp', 'Handen: förlust 25,00 kr. Försäkring: vinst 25,00 kr.', 'lika']);
  assert.deepEqual(efterRundan(3_750, 3_750, forlorad, 'en', blackjack), ['The round broke even', 'Your hand: loss SEK 25.00. Insurance: win SEK 25.00.', 'lika']);
  assert.deepEqual(efterRundan(3_750, 5_000, [nyHand(3, { insured: 1_250, result: 5_000 })]), ['Du vann 12,50 kr', 'Handen: vinst 25,00 kr. Försäkring: förlust 12,50 kr.', 'vinst']);
  assert.deepEqual(efterRundan(3_750, 2_500, [nyHand(3, { insured: 1_250, result: 2_500 })]), ['Du förlorade 12,50 kr', 'Handen: lika. Försäkring: förlust 12,50 kr.', 'forlust']);
  // Två rutor, den ena delad. Rutorna sägs från höger, som de spelas.
  const flera = [nyHand(5, { insured: 1_250, result: 0 }), nyHand(3, { insured: 1_250, splitFrom: 3, result: 5_000 }), nyHand(3, { handNr: 2, splitFrom: 3, result: 5_000 })];
  assert.equal(efterRundan(10_000, 10_000, flera)[1], [
    'Ruta 2, Handen: förlust 25,00 kr.', 'Ruta 2, Försäkring: förlust 12,50 kr.', 'Ruta 4, Dina händer: vinst 50,00 kr.', 'Ruta 4, Försäkring: förlust 12,50 kr.',
  ].join(' '));
});

test('raden säger Lika bara när varje hand blev lika', () => {
  const lika = 'Lika. Du får tillbaka insatsen', jamnt = 'Rundan gick jämnt upp';
  assert.deepEqual(efterRundan(2_500, 2_500, [nyHand(3, { result: 2_500 })]), [lika, undefined, 'lika']);
  assert.equal(efterRundan(5_000, 5_000, [nyHand(5, { result: 2_500 }), nyHand(3, { result: 2_500 })])[0], lika);
  const delad = [nyHand(3, { splitFrom: 3, result: 5_000 }), nyHand(3, { handNr: 2, splitFrom: 3, result: 0 })];
  assert.equal(efterRundan(5_000, 5_000, delad)[0], jamnt, 'en delad hand vann och en förlorade');
  const sidan = nyHand(3, { pp: 500, result: 0, sideResults: { pp: sida(500, 3_000) } });
  assert.deepEqual(efterRundan(3_000, 3_000, [sidan]), [jamnt, 'Perfekta par: vinst 25,00 kr.', 'lika'], 'sidoinsatsen betalade handen');
  assert.equal(efterRundan(5_500, 5_500, [nyHand(5, { result: 2_500 }), sidan])[0], jamnt, 'en hand blev lika men inte den andra');
});

test('radens ordning är stängt, bruten, osäkert, nej, resultat, fas', () => {
  const lage = avgjortLage([nyHand(3)], kvittot(2_500, 5_000));
  const osakert: Kommandolage = { lage: 'osakert', vag: null }, nej: Kommandolage = { lage: 'ledig', nej: { kod: 'LIMITS', vag: null } };
  const rad = (status: Anslutningsstatus, kommando: Kommandolage, l = lage) => se(oppning(status, l, false, kommando)).rad.replace(/\s/g, ' ');
  for (const kommando of [osakert, nej, LEDIG]) {
    assert.equal(rad({ lage: 'slut', skal: 'spelet_stangt' }, kommando), 'Spelet är stängt.');
    assert.equal(rad(BRUTEN, kommando), 'Ingen kontakt med bordet');
  }
  assert.deepEqual([osakert, nej, LEDIG].map((k) => rad(ANSLUTEN, k)), ['Vi vet inte om det gick fram', 'Insatsen är utanför bordets gränser.', 'Du vann 25,00 kr']);
  assert.equal(rad(ANSLUTEN, { lage: 'skickar', tryck: { slag: 'nasta' } }), 'Du vann 25,00 kr', 'ett tryck på väg byter inte raden');
  assert.equal(rad(ANSLUTEN, LEDIG, nyttLage({ mina: [3] })), 'Lägg din insats');
  assert.equal(rad({ lage: 'ansluter_igen', kod: 1006 }, nej), 'Ansluter igen', 'ett vanligt nej väntar på bordet');
});

test('osäkert ger Försök igen, också medan bordet ansluter igen', () => {
  const o = (status: Anslutningsstatus) => se(oppning(status, minTur, false, { lage: 'osakert', vag: null }));
  const { rad, orsak, larm, knapp, vag } = o(ANSLUTEN);
  assert.deepEqual([rad, orsak, larm, knapp, vag], ['Vi vet inte om det gick fram', null, true, { val: 'forsokIgen', text: 'Försök igen' }, null]);
  const utan = o({ lage: 'ansluter_igen', kod: 1006 });
  assert.deepEqual([utan.rad, utan.orsak, utan.knapp?.val], ['Vi vet inte om det gick fram', 'Ansluter igen', 'forsokIgen']);
  assert.equal(o(BRUTEN).knapp?.val, 'ateranslut', 'först måste bordet tillbaka');
});

test('ett nej som behöver en annan sida har alltid vägen dit, vad anslutningen än gör', () => {
  for (const vag of ['loggaIn', 'lobby'] as const) {
    const lagen: Kommandolage[] = [{ lage: 'osakert', vag }, { lage: 'ledig', nej: { kod: 'AUTHORITY_REJECTED', vag } }];
    for (const kommando of lagen) for (const status of [ANSLUTEN, BRUTEN, { lage: 'ansluter_igen', kod: 1006 }] as const) {
      assert.deepEqual(se(oppning(status, minTur, false, kommando)).vag, { val: vag, text: ord.vagar[vag] }, `${kommando.lage} ${status.lage}`);
    }
    assert.equal(se(oppning({ lage: 'slut', skal: 'utloggad' }, minTur, false, lagen[0])).vag, null, 'då är knappen redan vägen ut');
  }
  const utan = se(oppning({ lage: 'ansluter_igen', kod: 1006 }, minTur, false, { lage: 'ledig', nej: { kod: 'ej_inloggad', vag: 'loggaIn' } }));
  assert.equal(utan.rad, 'Du behöver logga in igen.');
  assert.equal(se(oppning(ANSLUTEN, minTur, false, { lage: 'ledig', nej: { kod: '__proto__', vag: null } })).rad, ord.okantFel);
});

/** Det som sägs, med tiden, när bilden ritas om vid var och en av tiderna. */
function upplast(steg: readonly (Underlag & { nu: readonly number[] })[], sprak: 'sv' | 'en' = 'sv'): [number, string][] {
  let forra = TYST;
  const sagt: [number, string][] = [];
  for (const { lage, plan, nu: tider } of steg) for (const nu of tider) {
    const nasta = lasUpp(forra, bordsvy({ lage, plan }, nu, { ruta: null }), TEXTER[sprak]);
    if (nasta.nr !== forra.nr) sagt.push([nu, nasta.text]);
    assert.equal(lasUpp(nasta, bordsvy({ lage, plan }, nu, { ruta: null }), TEXTER[sprak]), nasta, `${nu}: samma bild sägs en gång`);
    forra = nasta;
  }
  return sagt;
}

test('skärmläsaren får höra summorna när kortet syns och när turen öppnar, aldrig före kortet', () => {
  // Kort 2 och 4 är mina, 3 är dealerns åtta och 5 ligger vänt. Given är slut och turen öppnar vid 5 000.
  const [ess, sex] = [korten(['A'], 2), korten(['6'], 4)], runda = { dealer: korten(['8'], 3), holeDraw: 5 };
  const given = { lage: rundlage([nyHand(3, { cards: [...ess, ...sex] })], { mina: [3], runda }), plan: nyPresentation([giv(2), giv(3, null), giv(4), giv(5, null, true)]) };
  // Ta kort vid 7 000: kungen är dragen men syns först vid 9 000, och då öppnar turen igen.
  const plan = { id: 'plan-2', startAt: 7_000, endAt: 9_000, turnAt: 9_000 }, trekort = [nyHand(3, { cards: [...ess, ...sex, ...korten(['K'], 6)] })];
  const draget = { lage: rundlage(trekort, { mina: [3], turnSeq: 2, plan, runda }), plan: nyPresentation([giv(6)], { startAt: 7_000, endAt: 9_000 }) };
  // Dealern vänder nian. Läget bär redan facit när rundan är avgjord.
  const facit = { dealer: [...korten(['8'], 3), ...korten(['9'], 5)], holeDraw: 5 };
  const slut = { lage: avgjortLage(trekort, { mina: [3], plan: { ...plan, startAt: 12_000, endAt: 14_000, turnAt: 14_000 }, runda: facit }), plan: nyPresentation([vandning(5)], { startAt: 12_000, endAt: 14_000 }) };
  assert.deepEqual(upplast([
    { ...given, nu: [0, 2_448, 2_449, 3_299, 3_300, 4_149, 4_150, 4_999, 5_000, 6_000] }, { ...draget, nu: [7_000, 8_999, 9_000, 10_000] }, { ...slut, nu: [12_000, 13_999, 14_000] },
    { lage: nyttLage({ mina: [3] }), plan: null, nu: [20_000] },
  ]), [
    [2_449, 'Du har 1 eller 11.'], [3_300, 'Du har 1 eller 11. Dealern har 8.'], [4_150, 'Du har 7 eller 17. Dealern har 8.'],
    [5_000, 'Du har 7 eller 17. Dealern har 8.'], [9_000, 'Du har 17. Dealern har 8.'], [14_000, 'Du har 17. Dealern har 17.'], [20_000, ''],
  ]);
});

test('med två rutor får skärmläsaren höra vilken som är i tur, och den som bara tittar hör inget', () => {
  const hander = [nyHand(5, { cards: korten(['10', '6', 'K'], 10) }), nyHand(3)];
  const tva = rundlage(hander, { mina: [3, 5], runda: { active: 1 } });
  assert.deepEqual(upplast([{ lage: tva, plan: null, nu: [0, 6_000] }]), [
    [0, 'Ruta 2 har 26. Ruta 4 har 19. Dealern har 10.'], [6_000, 'Ruta 2 har 26. Ruta 4 har 19. Dealern har 10. Ruta 4 är i tur.'],
  ]);
  assert.deepEqual(upplast([{ lage: tva, plan: null, nu: [6_000] }], 'en'), [[6_000, 'Spot 2 has 26. Spot 4 has 19. Dealer has 10. Spot 4 is up.']]);
  assert.deepEqual(upplast([{ lage: rundlage(hander, { andras: [3, 5] }), plan: null, nu: [0, 6_000] }]), []);
});

test('delade händer läses upp var för sig, med handens nummer, och med rutan när jag har flera', () => {
  const delad = (ruta: number, forsta: number) => [
    nyHand(ruta, { splitFrom: ruta, cards: korten(['8', '4'], forsta) }), nyHand(ruta, { splitFrom: ruta, handNr: 2, cards: korten(['8', '10'], forsta + 2) }),
  ];
  const en = rundlage(delad(3, 10), { mina: [3], runda: { active: 1 } });
  assert.deepEqual(upplast([{ lage: en, plan: null, nu: [0, 6_000] }]), [
    [0, 'Hand 1 har 12. Hand 2 har 18. Dealern har 10.'], [6_000, 'Hand 1 har 12. Hand 2 har 18. Dealern har 10. Hand 2 är i tur.'],
  ]);
  assert.deepEqual(upplast([{ lage: en, plan: null, nu: [6_000] }], 'en'), [[6_000, 'Hand 1 has 12. Hand 2 has 18. Dealer has 10. Hand 2 is up.']]);
  const tva = rundlage([nyHand(5, { cards: korten(['10', '6'], 30) }), ...delad(3, 10)], { mina: [3, 5], runda: { active: 1 } });
  assert.deepEqual(upplast([{ lage: tva, plan: null, nu: [6_000] }]), [
    [6_000, 'Ruta 2 har 16. Ruta 4, hand 1 har 12. Ruta 4, hand 2 har 18. Dealern har 10. Ruta 4, hand 1 är i tur.'],
  ]);
});
