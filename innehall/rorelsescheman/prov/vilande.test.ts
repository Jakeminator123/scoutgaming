// Valen som följer paketet, med en påhittad lista i flera utgåvor: vad som vilar när filmen är utbytt, vad som föreslås och vad
// flytten skriver. Två samtidigt provas i flytta-over-samtidigt.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SKON } from '@scout/innehall-rorelser/paket/graf';
import { ID } from '@scout/prov-fixtur';
import type { Klippref, Schemarad } from '../format.ts';
import { aterstallKlippval, flyttaOverValen, lasDealernsRorelser, sparaKlippval, taBortKlipp } from '../lagring.ts';
import { ANNAN_DOCKA, DOCKA, egen, FILMDEALER, gor, INAKTUELL, kortet, lasFilmen, OGILTIGT, rader, skrivDirektiv, start, type Varld } from './klippval-hjalp.ts';
import { begart, flytta, kartan, klippet, laggUt, last, lasta, rad, raden, satt, type Utgava, utgava, vilande } from './utgavor.ts';

const [VILA1, VILA2, VILA3] = [rad('vila', 'vila 1'), rad('vila', 'vila 2'), rad('vila', 'vila 3')];
const [TITTA1, TITTA2, TITTA3] = [rad('titta', 'titta 1'), rad('titta', 'titta 2'), rad('titta', 'titta 3')];
const [VILAN, TITTEN] = [kortet(VILA1), kortet(TITTA1)];
const [vila1, vila2, vila3, titta1, titta2] = [VILA1, VILA2, VILA3, TITTA1, TITTA2].map(klippet) as [Klippref, Klippref, Klippref, Klippref, Klippref];
const FALTEN = { hurOfta: 'ofta', slutord: 'nick', styrs: true, beskrivning: 'Klippets', stamning: 'glad' } as const;

/** Det gamla klippets id, orsaken och klippet som föreslås. */
const kort = async (v: Varld, u: Utgava, dealerId?: string): Promise<unknown[]> =>
  (await vilande(v, u, dealerId)).map(({ rad: { klipp }, orsak, forslag }) => [klipp.id, orsak, forslag && [forslag.till.klipp.id, forslag.lage]]);
/** Raderna i en ordning som inte beror på id:na. */
const sorterade = (alla: readonly unknown[]): readonly string[] => alla.map((ett) => JSON.stringify(ett)).sort();
/** Det som kartan visar för ett klipp: valet, om det går att välja och revisionen. */
const visas = async (v: Varld, u: Utgava, { id }: Klippref): Promise<unknown> => {
  const ett = (await kartan(v, u)).find(({ klipp }) => klipp.id === id);
  return ett && [ett.val, ett.garAttValja, ett.rad?.revision ?? null];
};
const taBort = (v: Varld, { lista, paket }: Utgava, klipp: Klippref, revision: number | null, lage: 'raderad' | 'tillbakadragen' = 'raderad') =>
  gor(v.studio, (tx) => taBortKlipp(tx, { dealerId: DOCKA, klipp, revision, lage, av: ID.konton.scout },
    { film: lasFilmen(v), kartan: (db) => lasDealernsRorelser(db, { dealerId: DOCKA, lista }, paket) }, paket));

test('samma film behåller valet, en ny gör att det vilar, och kommer filmen tillbaka gäller det igen utan en knapp', async (t) => {
  const v = await start(t);
  const ett = await utgava(v, 1, VILA1, TITTA1);
  await satt(v, ett, vila1, 'forval', { styrs: true, beskrivning: 'Klippets' });
  await satt(v, ett, titta1, 'bortvald');
  for (const det of [VILAN, TITTEN]) await skrivDirektiv(v, { kort: det, beskrivning: 'Kortets', stamning: 'lugn', lugn: true });
  const forsta = await laggUt(v, ett);
  const [valen, schemat] = [await rader(v.admin), await last(v, forsta)];
  assert.deepEqual(await vilande(v, ett), []);

  const tva = await utgava(v, 2, VILA2, TITTA1);
  const [det, ...fler] = await vilande(v, tva);
  assert.deepEqual(fler, []);
  assert.deepEqual([det!.rad, det!.orsak], [await raden(v, vila1), 'utbytt']);
  assert.deepEqual([det!.rad.kort, det!.uppgift.rutor, det!.nu.map(({ klipp }) => klipp)], [VILAN, VILA1.rutor, [vila2]]);
  assert.deepEqual(det!.forslag, { till: { klipp: vila2, revision: null }, lage: 'nytt' });
  assert.deepEqual([await visas(v, tva, vila1), await visas(v, tva, vila2), await visas(v, tva, titta1)], [['bortvald', false, 1], ['forval', true, null], ['bortvald', true, 1]]);

  const tre = await utgava(v, 3, VILA1, TITTA1);
  assert.deepEqual(await vilande(v, tre), []);
  assert.deepEqual([await visas(v, tre, vila1), await visas(v, tre, titta1)], [['forval', true, 1], ['bortvald', true, 1]]);
  assert.deepEqual(await rader(v.admin), valen, 'att ett paket läggs in skriver inget i valen eller direktiven');
  assert.deepEqual(await laggUt(v, tre), forsta, 'samma val ger samma låsta version');
  assert.deepEqual(await last(v, forsta), schemat);
});

test('flytten lägger hela valet på det nya klippet och det gamla i vila, och kommer filmen tillbaka följer valet med den', async (t) => {
  const v = await start(t);
  const ett = await utgava(v, 1, VILA1, TITTA1);
  const eget = await egen(v, 201, VILA1);
  await satt(v, ett, eget, 'forval');
  await satt(v, ett, vila1, 'variant', FALTEN);
  await satt(v, ett, titta1, 'forval', { beskrivning: 'Tittens' });
  await skrivDirektiv(v, { kort: VILAN, beskrivning: 'Kortets', lugn: true });
  await laggUt(v, ett);
  const forut = await lasta(v);

  const tva = await utgava(v, 2, VILA2, TITTA2);
  const visade = await vilande(v, tva);
  const [gamlaVila, gamlaTitta] = [(await raden(v, vila1))!, (await raden(v, titta1))!];
  const direktiven = (await rader(v.admin)).filter((text) => text.startsWith('clip_cards'));
  const svar = await flytta(v, tva, begart(visade));
  const nyaVila = { ...gamlaVila, klipp: vila2, avtryck: VILA2.kedja[0]!.avtryck, revision: 1 };
  const nyaTitta = { ...gamlaTitta, klipp: titta2, avtryck: TITTA2.kedja[0]!.avtryck, revision: 1 };
  const [vilandeVila, vilandeTitta] = [{ ...gamlaVila, vilande: true, revision: 2 }, { ...gamlaTitta, val: 'variant', vilande: true, revision: 2 }];
  assert.equal(svar.utfall, 'sparat');
  assert.deepEqual(new Map(svar.andrade.map(({ fore, efter }) => [efter.klipp.id, [fore, efter]])), new Map<string, unknown>([
    [vila2.id, [null, nyaVila]], [vila1.id, [gamlaVila, vilandeVila]], [titta2.id, [null, nyaTitta]], [titta1.id, [gamlaTitta, vilandeTitta]],
  ]));
  assert.deepEqual(new Set(svar.nya.map(({ id }) => id)), new Set([vila2.id, titta2.id]), 'klippen är nya för dealern');
  for (const klipp of [vila1, vila2, titta1, titta2]) assert.deepEqual(await raden(v, klipp), svar.andrade.find(({ efter }) => efter.klipp.id === klipp.id)!.efter);
  assert.deepEqual((await rader(v.admin)).filter((text) => text.startsWith('clip_cards')), direktiven, 'direktiven hör till kortet');
  assert.deepEqual(await vilande(v, tva), [], 'det flyttade står inte kvar i listan');

  // Samma begäran igen ändrar inget, och säger fortfarande vilka klipp som var nya.
  const fore = await rader(v.admin);
  const igen = await flytta(v, tva, begart(visade));
  assert.deepEqual([igen.utfall, igen.nya.length, igen.andrade.every(({ fore: innan, efter }) => innan === efter)], ['oforandrat', 2, true]);
  assert.deepEqual(await rader(v.admin), fore);

  const laget = await last(v, await laggUt(v, tva));
  assert.deepEqual([laget[vila2.id], laget[titta2.id], laget[vila1.id], laget[eget.id]], ['variant, Klippets', 'forval, Tittens', undefined, 'forval, Kortets']);
  const nu = new Set(await lasta(v));
  assert.deepEqual(forut.filter((text) => !nu.has(text)), [], 'det som var låst är orört');

  // Ägaren ändrar sig om det nya, och sedan kommer den första filmen tillbaka. Revisionen är de två radernas summa.
  await satt(v, tva, vila2, 'variant', { hurOfta: 'sallan' });
  const tre = await utgava(v, 3, VILA1, TITTA1);
  const innan = await rader(v.admin);
  assert.deepEqual(await vilande(v, tre), []);
  assert.deepEqual([await visas(v, tre, vila1), await visas(v, tre, titta1), await visas(v, tre, eget)], [['variant', true, 4], ['forval', true, 3], ['forval', true, 1]]);
  const igenom = await last(v, await laggUt(v, tre));
  assert.deepEqual([igenom[vila1.id], igenom[titta1.id], igenom[vila2.id]], ['variant, Klippets', 'forval, Tittens', undefined]);
  assert.deepEqual(await rader(v.admin), innan, 'läsningen skriver inget');
  // Nästa ändring skriver om raderna, och i utgåva fyra är det de nya filmerna som är tillbaka.
  await satt(v, tre, vila1, 'variant', { slutord: 'igen' });
  assert.deepEqual(await raden(v, vila1), { ...gamlaVila, hurOfta: 'sallan', slutord: 'igen', revision: 5 });
  assert.deepEqual(await raden(v, titta1), { ...gamlaTitta, revision: 3 }, 'förvalet är förval igen');
  assert.partialDeepStrictEqual(await raden(v, titta2), { val: 'variant', vilande: true });
  const fyra = await utgava(v, 4, VILA2, TITTA2);
  assert.deepEqual([await visas(v, fyra, vila2), await visas(v, fyra, titta2), await vilande(v, fyra)], [['variant', true, 8], ['forval', true, 5], []]);
});

test('kommer filmen tillbaka efter en flytt är ett krävt kort aldrig tomt', async (t) => {
  const v = await start(t);
  await satt(v, await utgava(v, 1, VILA1), vila1, 'forval', { beskrivning: 'Ägarens' });
  const tva = await utgava(v, 2, VILA2);
  await flytta(v, tva, begart(await vilande(v, tva)));
  for (const [version, film, klipp] of [[3, VILA1, vila1], [4, VILA2, vila2]] as const) {
    const u = await utgava(v, version, film);
    assert.equal((await last(v, await laggUt(v, u)))[klipp.id], 'forval, Ägarens');
    assert.deepEqual(await vilande(v, u), []);
  }
});

test('ett klipp som ägaren har valt bort börjar inte spelas av sig självt när det kommer tillbaka', async (t) => {
  const v = await start(t);
  await satt(v, await utgava(v, 1, VILA1, TITTA1), titta1, 'bortvald');
  const tva = await utgava(v, 2, VILA1, TITTA2);
  await flytta(v, tva, begart(await vilande(v, tva)));
  await satt(v, tva, titta2, 'forval', { beskrivning: 'Den nya duger' });
  const tre = await utgava(v, 3, VILA1, TITTA1);
  assert.deepEqual(await visas(v, tre, titta1), ['bortvald', true, 2]);
  assert.deepEqual(await kort(v, tre), [[titta2.id, 'utbytt', [titta1.id, 'vacks']]]);
  const svar = await flytta(v, tre, begart(await vilande(v, tre)));
  assert.deepEqual([svar.nya, svar.andrade.length], [[], 2], 'dealern har haft det förut');
  assert.partialDeepStrictEqual(await raden(v, titta1), { val: 'forval', beskrivning: 'Den nya duger', vilande: false, revision: 3 });
});

test('kommer två filmer på samma kort tillbaka följer valet med den som det flyttades från', async (t) => {
  const v = await start(t);
  const ett = await utgava(v, 1, VILA1, TITTA1);
  await satt(v, ett, vila1, 'variant', { beskrivning: 'Vilans' });
  await satt(v, ett, titta1, 'forval', { kort: VILAN, beskrivning: 'Tittens' });
  const tva = await utgava(v, 2, VILA2, TITTA2);
  await flytta(v, tva, begart(await vilande(v, tva)));
  assert.partialDeepStrictEqual(await raden(v, vila2), { val: 'forval', beskrivning: 'Tittens' });
  const tre = await utgava(v, 3, VILA1, TITTA1);
  const laget = await last(v, await laggUt(v, tre));
  assert.deepEqual([laget[titta1.id], laget[vila1.id]], ['forval, Tittens', undefined]);
  assert.deepEqual(await kort(v, tre), [[vila1.id, 'vilar', null]]);
});

test('bara ett klipp som är nytt på samma kort föreslås', async (t) => {
  const v = await start(t);
  const ett = await utgava(v, 1, VILA1, TITTA1);
  // Ägaren har dragit vilan till ett annat kort. Där ligger samma klipp som förut, och det nya ligger på vilans kort.
  await satt(v, ett, vila1, 'variant', { kort: TITTEN, hurOfta: 'ofta' });
  const tva = await utgava(v, 2, VILA2, TITTA1);
  assert.deepEqual(await kort(v, tva), [[vila1.id, 'utbytt', null]]);
  assert.deepEqual((await vilande(v, tva))[0]!.nu.map(({ klipp }) => klipp), [titta1]);
  const fore = await rader(v.admin);
  for (const till of [titta1, vila2]) await assert.rejects(flytta(v, tva, [{ klipp: vila1, revision: 1, till: { klipp: till, revision: null } }]), INAKTUELL);
  assert.deepEqual(await rader(v.admin), fore);
  // Får kortet en ny film finns den att flytta till. En egen rörelse är aldrig ett förslag.
  await egen(v, 201, TITTA1);
  assert.deepEqual(await kort(v, await utgava(v, 3, VILA2, TITTA2)), [[vila1.id, 'utbytt', [titta2.id, 'nytt']]]);
});

test('byter kortet film och listans val samtidigt följer valet ändå med, men kortet blir aldrig utan förval', async (t) => {
  const bort = (ett: Schemarad): Schemarad => ({ ...ett, val: 'bortvald' });
  for (const [vad, forut, nu, val, forslag] of [
    ['från bortvalt till förval', [bort(TITTA1)], [TITTA2], 'forval', titta2],
    ['från förval till bortvalt', [TITTA1], [bort(TITTA2)], 'forval', titta2],
    ['ett bortval till ett som listan har valt bort', [TITTA1], [bort(TITTA2)], 'bortvald', titta2],
    ['samma plats i listan går före', [TITTA1], [bort(TITTA3), TITTA2], 'forval', titta2],
    // Det nya förvalet kom i stället för listans andra klipp, som dealern inte har något eget val på.
    ['en variant tar inte förvalets plats', [TITTA3, bort(TITTA1)], [TITTA2], 'variant', null],
    ['ett bortval tar inte bort förvalet', [TITTA3, bort(TITTA1)], [TITTA2], 'bortvald', null],
  ] as const) {
    await t.test(vad, async (t2) => {
      const v = await start(t2);
      await satt(v, await utgava(v, 1, VILA1, ...forut), titta1, val, { beskrivning: 'Ägarens' });
      const tva = await utgava(v, 2, VILA1, ...nu);
      assert.deepEqual(await kort(v, tva), [[titta1.id, 'utbytt', forslag && [forslag.id, 'nytt']]]);
      if (!forslag) return assert.deepEqual(await visas(v, tva, titta2), ['forval', true, null]);
      await flytta(v, tva, begart(await vilande(v, tva)));
      assert.partialDeepStrictEqual(await raden(v, forslag), { val, beskrivning: 'Ägarens', kort: TITTEN });
    });
  }
});

test('ett val som ägaren redan har gjort på det nya klippet vinner, och av två gamla vinner det senaste', async (t) => {
  const v = await start(t);
  const ett = await utgava(v, 1, VILA1, TITTA1);
  await satt(v, ett, await egen(v, 201, VILA1), 'forval');
  await satt(v, ett, vila1, 'variant', { slutord: 'aldst' });
  await satt(v, ett, titta1, 'forval', { beskrivning: 'Den gamla' });
  const tva = await utgava(v, 2, VILA2, TITTA2);
  await satt(v, tva, vila2, 'variant', { slutord: 'senast' });
  const valt = await satt(v, tva, titta2, 'bortvald', { beskrivning: 'Min egen' });
  assert.deepEqual(sorterade(await kort(v, tva)), sorterade([[vila1.id, 'utbytt', [vila2.id, 'valt']], [titta1.id, 'utbytt', [titta2.id, 'valt']]]));

  const tre = await utgava(v, 3, VILA3, TITTA2);
  assert.deepEqual(sorterade(await kort(v, tre)), sorterade([
    [vila1.id, 'utbytt', [vila3.id, 'valt']], [vila2.id, 'utbytt', [vila3.id, 'nytt']], [titta1.id, 'utbytt', [titta2.id, 'valt']],
  ]));
  const svar = await flytta(v, tre, begart(await vilande(v, tre)));
  assert.deepEqual(svar.nya, [vila3]);
  assert.equal((await raden(v, vila3))!.slutord, 'senast');
  assert.deepEqual(await raden(v, titta2), valt);
  assert.deepEqual(await vilande(v, tre), []);
  const forvalen = (await kartan(v, tre)).filter(({ val, kort: det }) => val === 'forval' && det?.handling === 'vila');
  assert.equal(forvalen.length, 1);
});

test('en raderad film kommer inte tillbaka, varken som val eller förslag, också under ett nytt id', async (t) => {
  for (const lage of ['raderad', 'tillbakadragen'] as const) {
    await t.test(lage, async (t2) => {
      const v = await start(t2);
      const ett = await utgava(v, 1, VILA1, TITTA1);
      await satt(v, ett, titta1, 'variant', { kort: VILAN });
      await satt(v, ett, titta1, 'bortvald', { kort: TITTEN });
      await taBort(v, ett, vila1, null, lage);
      // Den raderade filmen är tolkad som en annan handling, så rörelsen har ett nytt id.
      const SOM_TITTA: Schemarad = { ...VILA1, handling: 'titta', kravs: TITTA1.kravs };
      const tva = await utgava(v, 2, VILA2, SOM_TITTA);
      const nytt = klippet(SOM_TITTA);
      assert.notEqual(nytt.id, vila1.id);
      const fore = await rader(v.admin);
      assert.deepEqual(await visas(v, tva, nytt), ['bortvald', false, 1]);
      assert.deepEqual(await kort(v, tva), [[titta1.id, 'utbytt', null]]);
      assert.ok(!(nytt.id in await last(v, await laggUt(v, tva))));
      for (const revision of [null, 1]) {
        await assert.rejects(gor(v.studio, (tx) => sparaKlippval(tx, { dealerId: DOCKA, klipp: nytt, revision, val: 'forval' }, lasFilmen(v), tva.paket)), INAKTUELL);
      }
      await assert.rejects(gor(v.studio, (tx) => aterstallKlippval(tx, {
        dealerId: DOCKA, rader: [{ klipp: nytt, revision: 1, kort: TITTEN, val: 'forval', hurOfta: null, slutord: null, styrs: false, beskrivning: null, stamning: null }],
      }, lasFilmen(v), tva.paket)), INAKTUELL);
      assert.equal((await taBort(v, tva, nytt, 1, lage)).utfall, 'oforandrat');
      if (lage === 'tillbakadragen') await assert.rejects(taBort(v, tva, nytt, 1), INAKTUELL);
      assert.deepEqual(await visas(v, await utgava(v, 3, VILA1, TITTA2), vila1), ['bortvald', false, 1], 'samma id');
      assert.deepEqual(await rader(v.admin), fore);
    });
  }
});

test('samma film under ett nytt id på samma kort behåller valet, och raden skrivs om vid nästa ändring', async (t) => {
  const v = await start(t);
  const ett = await utgava(v, 1, VILA1, TITTA1);
  await satt(v, ett, vila1, 'forval', { kort: TITTEN, beskrivning: 'Dragen hit' });
  // Nu står filmen i listan på kortet dit ägaren drog den.
  const SOM_TITTA: Schemarad = { ...VILA1, handling: 'titta', kravs: TITTA1.kravs };
  const nytt = klippet(SOM_TITTA);
  const tva = await utgava(v, 2, VILA2, SOM_TITTA);
  const fore = await rader(v.admin);
  assert.deepEqual(await vilande(v, tva), []);
  assert.deepEqual(await visas(v, tva, nytt), ['forval', true, 1]);
  assert.equal((await last(v, await laggUt(v, tva)))[nytt.id], 'forval, Dragen hit');
  assert.deepEqual(await rader(v.admin), fore);

  // Ett annat förval på kortet gör det till variant, på det nya id:t.
  await satt(v, tva, await egen(v, 201, TITTA1), 'forval');
  assert.partialDeepStrictEqual(await raden(v, nytt), { val: 'variant', vilande: false, beskrivning: 'Dragen hit', revision: 2 });
  assert.partialDeepStrictEqual(await raden(v, vila1), { val: 'variant', vilande: true });
  assert.deepEqual(await vilande(v, tva), []);
  // Raderas det är filmen borta också under det gamla id:t.
  await taBort(v, tva, nytt, 2);
  assert.deepEqual(await visas(v, await utgava(v, 3, VILA1, TITTA2), vila1), ['bortvald', false, 5]);
});

test('får filmen tillbaka sitt första id följer valet med dit, med det som har ändrats sedan dess', async (t) => {
  const TILL_SKON = kortet(rad('till-skon', 'till', VILA1.fran.namn, SKON));
  // I utgåva två har filmen ett annat id, och ägaren låter den ligga, drar tillbaka den eller väljer bort den på ett tredje kort.
  for (const [vad, val, dit, visad] of [
    ['samma kort', 'forval', TITTEN, 'variant'], ['filmens eget kort', 'variant', VILAN, 'forval'], ['ett tredje kort', 'bortvald', TILL_SKON, 'forval'],
  ] as const) {
    await t.test(vad, async (t2) => {
      const v = await start(t2);
      const ett = await utgava(v, 1, VILA1, TITTA1);
      await satt(v, ett, await egen(v, 201, VILA1), 'forval');
      await satt(v, ett, vila1, 'forval', { kort: TITTEN, beskrivning: 'Dragen hit' });
      const SOM_TITTA: Schemarad = { ...VILA1, handling: 'titta', kravs: TITTA1.kravs };
      const nytt = klippet(SOM_TITTA);
      await satt(v, await utgava(v, 2, VILA2, SOM_TITTA), nytt, val, { kort: dit, beskrivning: 'Ändrad' });
      const tre = await utgava(v, 3, VILA1, TITTA2);
      const fore = await rader(v.admin);
      assert.deepEqual([await visas(v, tre, vila1), await visas(v, tre, titta2), await vilande(v, tre)], [[val, true, 4], [visad, true, null], []]);
      assert.equal((await last(v, await laggUt(v, tre)))[vila1.id], val === 'bortvald' ? undefined : `${val}, Ändrad`);
      assert.deepEqual(await rader(v.admin), fore);
      await satt(v, tre, vila1, 'bortvald', { beskrivning: 'Sist' });
      assert.partialDeepStrictEqual(await raden(v, vila1), { val: 'bortvald', kort: dit, beskrivning: 'Sist', vilande: false, revision: 5 });
      assert.partialDeepStrictEqual(await raden(v, nytt), { vilande: true, revision: 3 });
    });
  }
});

test('ett förslag som inte är det skärmen visade nekas, och inget sparas', async (t) => {
  const v = await start(t);
  const ett = await utgava(v, 1, VILA1, TITTA1);
  await satt(v, ett, vila1, 'forval');
  await satt(v, ett, titta1, 'bortvald');
  await satt(v, ett, vila1, 'variant', { dealerId: ANNAN_DOCKA });
  const tva = await utgava(v, 2, VILA2, TITTA2);
  const ratt = begart(await vilande(v, tva));
  const [forsta, andra] = ratt as [typeof ratt[number], typeof ratt[number]];
  const fore = await rader(v.admin);
  for (const [vad, forslag] of Object.entries({
    'bara ett av två': [forsta], 'ett till': [...ratt, { ...forsta, klipp: vila3 }], 'samma två gånger': [forsta, forsta],
    'en gammal revision': [{ ...forsta, revision: 2 }, andra], 'det nya har fått en rad': [{ ...forsta, till: { ...forsta.till, revision: 1 } }, andra],
    'ett annat klipp': [{ ...forsta, till: andra.till }, andra], 'ett filmklipp': [{ ...forsta, klipp: { slag: 'film' as const, id: vila1.id } }, andra],
  })) await assert.rejects(flytta(v, tva, forslag), INAKTUELL, vad);
  for (const dealerId of [ANNAN_DOCKA, FILMDEALER]) await assert.rejects(flytta(v, tva, ratt, dealerId), INAKTUELL, 'en annan dealers');
  for (const forslag of [[], [{ ...forsta, revision: 0 }], [{ ...forsta, klipp: { ...vila1, id: 'x' } }]]) await assert.rejects(flytta(v, tva, forslag), OGILTIGT);
  await assert.rejects(gor(v.studio, (tx) => flyttaOverValen(tx, { dealerId: 'x', lista: tva.lista, forslag: ratt }, tva.paket)), OGILTIGT);
  assert.deepEqual(await rader(v.admin), fore);
  // Dealrarna har var sina val på paketets klipp, och flytten gäller bara den ena.
  const grannens = await raden(v, vila1, ANNAN_DOCKA);
  assert.equal((await flytta(v, tva, ratt)).utfall, 'sparat');
  assert.deepEqual(await raden(v, vila1, ANNAN_DOCKA), grannens);
  assert.deepEqual(await kort(v, tva, ANNAN_DOCKA), [[vila1.id, 'utbytt', [vila2.id, 'nytt']]]);
  assert.deepEqual(await vilande(v, tva, FILMDEALER), []);
});

test('ett val som någon annan har lagt i vila kommer ut ur samma läsning, utan förslag', async (t) => {
  const v = await start(t);
  const ett = await utgava(v, 1, VILA1, TITTA1);
  const eget = await egen(v, 201, VILA1);
  await satt(v, ett, eget, 'variant');
  await v.admin.query('UPDATE studio.clip_choices SET resting = true WHERE motion_id = $1', [eget.id]);
  const tva = await utgava(v, 2, VILA2, TITTA1);
  for (const u of [ett, tva]) assert.deepEqual(await kort(v, u), [[eget.id, 'vilar', null]]);
  await satt(v, tva, eget, 'variant');
  assert.deepEqual(await vilande(v, tva), [], 'ett nytt val väcker det');
});
