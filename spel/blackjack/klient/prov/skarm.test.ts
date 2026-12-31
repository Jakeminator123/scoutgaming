// Texten, vägen ut och den stora handen. Bilderna kommer ur bordsvy, så ett läge som ändras prövas här också.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Anslutningsstatus } from '../anslutning.ts';
import { AVBROTTSKODER } from '../anslutning.ts';
import { type Bordsbild, bordsvy, type Underlag } from '../bordsvy.ts';
import { kvarTryck, lasUpp, rutinsats, rutnamn, sekunderKvar, type Skarm, skarmen, TOMMA_RUTOR, TYST } from '../skarm.ts';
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
    [nyttLage(), 'utan_plats', 'Tryck på en ruta'], [paus, 'utan_plats', 'Du tittar på'], [fullt, 'fullt', 'Du tittar på'], [andras, 'annans_tur', 'Du tittar på'],
  ] as const) {
    const o = oppning(ANSLUTEN, lage);
    assert.equal(o.bild!.fas, fas);
    assert.equal(se(o).rad, rad, fas);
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
  assert.deepEqual(stor(rundlage(delad, { mina: [3], runda: { active: 1 } }), 0), [3, 1], 'hand 1 före turen');
  assert.equal(stor(nyttLage({ mina: [3] })), null);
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

test('vid dealerns ess står det att rundan fortsätter, och ingen fråga ställs', () => {
  const o = oppning(ANSLUTEN, rundlage([nyHand(3)], { mina: [3], me: { insuranceDue: true }, runda: { phase: 'insurance', legalActions: [] } }));
  assert.deepEqual([se(o).rad, se(o).knapp, sekunderKvar(o)], ['Dealern har ett ess. Rundan fortsätter strax', null, 14]);
});

const kvittot = (insats: number, ater: number) => ({ mina: [3], me: { lastSettlement: { roundId: RUNDA, insats, ater } } });
test('raden säger resultatet med serverns belopp, och aldrig före utfallet', () => {
  const rad = (insats: number, ater: number, nu?: number) => {
    const skarm = se({ ...oppning(ANSLUTEN), bild: bilden(avgjortLage([nyHand(3)], kvittot(insats, ater)), nu) });
    return [skarm.rad.replace(/\s/g, ' '), skarm.utfall];
  };
  assert.deepEqual(rad(2_500, 6_250), ['Du vann 37,50 kr', 'vinst']);
  assert.deepEqual(rad(2_500, 0), ['Du förlorade 25,00 kr', 'forlust']);
  assert.deepEqual(rad(2_500, 2_500), ['Lika. Du får tillbaka insatsen', 'lika']);
  assert.deepEqual(rad(2_500, 6_250, 4_999), ['Korten delas ut', null]);
  assert.deepEqual(rad(2_500, 6_250, 5_000), ['Du vann 37,50 kr', 'vinst']);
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
