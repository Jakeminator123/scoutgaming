// Texten, vägen ut och den stora handen. Bilderna kommer ur bordsvy, så ett läge som ändras prövas här också.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Anslutningsstatus } from '../anslutning.ts';
import { AVBROTTSKODER } from '../anslutning.ts';
import { type Bordsbild, bordsvy } from '../bordsvy.ts';
import { kvarTryck, rutinsats, rutnamn, sekunderKvar, type Skarm, skarmen, TOMMA_RUTOR } from '../skarm.ts';
import { TEXTER } from '../texter.ts';
import type { Oppning } from '../uppstart.ts';
import { avgjortLage, korten, nyHand, nyttLage, rundlage } from './lage.ts';

const ord = TEXTER.sv;
const bilden = (lage: Bordslage, nu = 6_000): Bordsbild => bordsvy({ lage, plan: null }, nu, { ruta: null });
const oppning = (anslutning: Anslutningsstatus, lage: Bordslage | null = null, sen = false): Oppning => ({ bild: lage && bilden(lage), anslutning, sen });
const se = (o: Oppning | null, tryck = 0): Skarm => skarmen({ oppning: o, tryck, ord });
const ANSLUTEN = { lage: 'ansluten' } as const, BRUTEN = { lage: 'bruten', kod: 1006 } as const;
const minTur = rundlage([nyHand(3)], { mina: [3] });

test('före det första läget: Ansluter, ingen knapp och ingen hand', () => {
  for (const o of [null, oppning({ lage: 'ansluter' })]) assert.deepEqual(se(o), { rad: 'Ansluter', orsak: null, larm: false, knapp: null, stor: null });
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

test('den som tittar lovas varken ett tryck, en plats eller en tur', () => {
  const alla = [0, 1, 2, 3, 4, 5, 6];
  const fullt = nyttLage({ andras: alla, insatser: Object.fromEntries(alla.map((ruta) => [ruta, { main: 500 }])) });
  const andras = rundlage([nyHand(1)], { andras: [1] });
  for (const [lage, fas] of [[nyttLage(), 'utan_plats'], [fullt, 'fullt'], [andras, 'annans_tur']] as const) {
    const o = oppning(ANSLUTEN, lage);
    assert.equal(o.bild!.fas, fas);
    assert.equal(se(o).rad, 'Du tittar på', fas);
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
