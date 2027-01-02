// Samtalet: frågans id, glömskan mot ett svar på väg, fönstret, avslagen, och flera bord, dealers och bolag i samma process.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import type { Replik, Samtalsdealer, Underlag } from '../chatt/samtalet.ts';
import { KLOCKTOLERANS_MS, LANGSTA_RESA_MS, provaSamtalssvar, SVARET_SPARAS_MS, type Samtalsfraga, type Samtalssvar } from '../kontrakt.ts';
import { ANNAN, BILD, BILDER, BORDET, NU, RUNDA, SAMTAL, SPELARE, uuid } from './former.ts';
import { nasta, OPPEN, prova, trog } from './hjalp.ts';

const TID = { timeout: 15_000 };
const VEM = { bolag: BORDET.bolag, dealer: BORDET.dealer, spelare: SPELARE };
const ORD: Replik = { text: 'Jag hör dig.', stamning: 'lugn' };
/** En dealer som räknar sina frågor, så att ett nytt köp syns. */
function raknad(replik: Replik = ORD) {
  const fragor: Underlag[] = [];
  const svara: Samtalsdealer = async (underlag) => (fragor.push(underlag), { ...replik, text: `${replik.text} ${fragor.length}` });
  return { svara, fragor };
}
/** Svaret, som måste vara ord och följa kontraktet. */
function ord(svar: object): Samtalssvar {
  const provat = provaSamtalssvar(svar);
  return provat.ok ? provat.varde : assert.fail(`${provat.fel} ${JSON.stringify(svar)}`);
}

test('samma fråga två gånger ger samma svar, en enda gång skrivet, utan en ny anteckning eller ett nytt besök', TID, async (t) => {
  const { svara, fragor } = raknad({ ...ORD, anteckna: 'jag gillar lugnt tempo', rakna: 'berom' });
  const { samtalet, disk } = prova(t, { svara });
  samtalet.taBild(BILD);
  const forsta = ord(await samtalet.fraga(SAMTAL, OPPEN));
  assert.deepEqual([forsta.fraga, forsta.version, forsta.runda, forsta.gallerMs], [SAMTAL.id, 7, RUNDA, SAMTAL.talaInomMs]);
  const minnet = (): string => readFileSync(join(disk.mapp('minne'), 'spelare', SPELARE, `${BORDET.bolag}_${BORDET.dealer}.json`), 'utf8');
  const fore = minnet();
  assert.match(fore, /"berom":1/);
  assert.deepEqual(await samtalet.fraga(SAMTAL, OPPEN), forsta);
  assert.equal(minnet(), fore);
  assert.equal(fragor.length, 1);
  // En ny fråga får ett eget svar.
  const andra = ord(await samtalet.fraga({ ...SAMTAL, id: uuid('9') }, OPPEN));
  assert.notEqual(andra.id, forsta.id);
  assert.equal(fragor.length, 2);
});

test('samma fråga efter en omstart ger samma svar i tio minuter, och sedan är det borta också från disken', TID, async (t) => {
  const { svara, fragor } = raknad();
  const { samtalet, omstart, tid, disk } = prova(t, { svara });
  samtalet.taBild(BILD);
  const forsta = await samtalet.fraga(SAMTAL, OPPEN);
  tid.nu += SVARET_SPARAS_MS - 1;
  // Den nya processen har ingen bild av bordet än, och svaret kommer ändå.
  assert.deepEqual(await omstart().fraga(SAMTAL, OPPEN), forsta);
  assert.equal(fragor.length, 1);
  const fil = join(disk.mapp('minne'), 'svar', `${SAMTAL.id}.json`);
  assert.ok(existsSync(fil));
  tid.nu += 1;
  assert.deepEqual(await samtalet.fraga({ ...SAMTAL, bord: uuid('9') }, OPPEN), { orsak: 'okant_bord' });
  assert.equal(existsSync(fil), false);
});

test('det sparade svaret tas bort av sig självt när tiden är ute', TID, async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { samtalet, disk } = prova(t, raknad());
  samtalet.taBild(BILD);
  await samtalet.fraga(SAMTAL, OPPEN);
  const fil = join(disk.mapp('minne'), 'svar', `${SAMTAL.id}.json`);
  t.mock.timers.tick(SVARET_SPARAS_MS - 1);
  assert.ok(existsSync(fil));
  t.mock.timers.tick(1);
  assert.equal(existsSync(fil), false);
});

test('ett använt id med en annan fråga ger tystnaden fel, aldrig den förstas svar: en annan spelare, ett annat bolag, andra ord', TID, async (t) => {
  const { svara, fragor } = raknad();
  const { samtalet, omstart } = prova(t, { svara });
  const hosAndra = { ...BILD, bolag: uuid('b') };
  for (const bild of [BILD, hosAndra]) assert.deepEqual(samtalet.taBild(bild), { klart: true });
  const pagaende = samtalet.fraga(SAMTAL, OPPEN);
  const andra: Partial<Samtalsfraga>[] = [{ spelare: ANNAN }, { bolag: hosAndra.bolag }, { text: 'Något annat.' }, { spelversion: 4 }, { talaInomMs: 11_000 }];
  for (const andring of andra) assert.deepEqual(await samtalet.fraga({ ...SAMTAL, ...andring }, OPPEN), { tyst: 'fel' }, JSON.stringify(andring));
  ord(await pagaende);
  for (const andring of andra) assert.deepEqual(await omstart().fraga({ ...SAMTAL, ...andring }, OPPEN), { tyst: 'fel' }, JSON.stringify(andring));
  assert.equal(fragor.length, 1);
});

test('medan svaret skrivs: samma fråga väntar in det, spelarens nästa fråga får inte_nu, och en annan spelare får sitt svar', TID, async (t) => {
  const { svara, slapp, signaler } = trog();
  const { samtalet } = prova(t, { svara: (u, avbrott) => (u.namn === 'Provspelare 1' && u.text === SAMTAL.text ? svara(u, avbrott) : Promise.resolve(ORD)) });
  samtalet.taBild(BILD);
  const [forsta, samma] = [samtalet.fraga(SAMTAL, OPPEN), samtalet.fraga(SAMTAL, OPPEN)];
  const nastaFraga = { ...SAMTAL, id: uuid('9'), text: 'Och sen då?' };
  assert.deepEqual(await samtalet.fraga(nastaFraga, OPPEN), { tyst: 'inte_nu' });
  ord(await samtalet.fraga({ ...SAMTAL, id: uuid('a'), spelare: ANNAN }, OPPEN));
  slapp(ORD);
  assert.deepEqual(ord(await forsta), await samma);
  assert.equal(signaler.length, 1);
  // inte_nu sparas inte: samma id får sitt svar när det är ledigt.
  ord(await samtalet.fraga(nastaFraga, OPPEN));
});

test('glömskan biter på ett svar som är på väg: det kastas, inget antecknas, och frågans id är förbrukat också efter en omstart', TID, async (t) => {
  for (const vem of [VEM, { spelare: SPELARE }]) {
    const { svara, slapp, signaler } = trog();
    const { samtalet, omstart, disk } = prova(t, { svara });
    samtalet.taBild(BILD);
    const pagaende = samtalet.fraga(SAMTAL, OPPEN);
    assert.deepEqual(samtalet.glom(vem), { klart: true });
    assert.ok(signaler[0]!.aborted);
    slapp({ ...ORD, anteckna: 'det här ska vara glömt', rakna: 'berom' });
    assert.deepEqual(await pagaende, { tyst: 'fel' });
    for (const nu of [samtalet, omstart()]) assert.deepEqual(await nu.fraga(SAMTAL, OPPEN), { tyst: 'fel' });
    // Under id:t står bara tiden kvar, och minnet är borta.
    assert.deepEqual(JSON.parse(readFileSync(join(disk.mapp('minne'), 'svar', `${SAMTAL.id}.json`), 'utf8')), { kom: NU });
    assert.equal(existsSync(join(disk.mapp('minne'), 'spelare', SPELARE)), false);
  }
});

test('ett svar som blir klart i samma ögonblick som glömskan kastas också', TID, async (t) => {
  const { svara, slapp } = trog();
  const { samtalet, disk } = prova(t, { svara });
  samtalet.taBild(BILD);
  const pagaende = samtalet.fraga(SAMTAL, OPPEN);
  // Svaret är redan framme när glömskan kommer, men har inte hunnit sparas.
  slapp({ ...ORD, anteckna: 'det här ska vara glömt' });
  samtalet.glom(VEM);
  assert.deepEqual(await pagaende, { tyst: 'fel' });
  assert.equal(existsSync(join(disk.mapp('minne'), 'spelare', SPELARE)), false);
});

test('glömskan tar de sparade svaren för rätt spelare hos rätt dealer och bolag, och den hela tar dem överallt', TID, async (t) => {
  const { samtalet } = prova(t, raknad());
  const borden = [BORDET, { ...BORDET, bolag: uuid('b') }, { bolag: BORDET.bolag, bord: uuid('c'), dealer: uuid('d') }];
  const fragor = borden.map((bordet, nr) => ({ ...SAMTAL, ...bordet, id: uuid(String(nr)) }));
  const granne = { ...SAMTAL, id: uuid('e'), spelare: ANNAN };
  for (const bordet of borden) samtalet.taBild({ ...BILD, ...bordet });
  const svaren = [];
  for (const fraga of [...fragor, granne]) svaren.push(ord(await samtalet.fraga(fraga, OPPEN)));
  samtalet.glom(VEM);
  assert.deepEqual(await samtalet.fraga(fragor[0]!, OPPEN), { tyst: 'fel' });
  assert.deepEqual([await samtalet.fraga(fragor[1]!, OPPEN), await samtalet.fraga(fragor[2]!, OPPEN)], [svaren[1], svaren[2]]);
  samtalet.glom({ spelare: SPELARE });
  for (const fraga of fragor) assert.deepEqual(await samtalet.fraga(fraga, OPPEN), { tyst: 'fel' });
  assert.deepEqual(await samtalet.fraga(granne, OPPEN), svaren[3]);
});

test('en ny bild, och en ny runda, avbryter inte ett svar som är på väg', TID, async (t) => {
  const { svara, slapp, signaler } = trog();
  const { samtalet, tid } = prova(t, { svara });
  samtalet.taBild(BILDER.insatser);
  const pagaende = samtalet.fraga(SAMTAL, OPPEN);
  tid.nu += 1000;
  assert.deepEqual(samtalet.taBild({ ...BILDER.giv, version: 8, skickad: tid.nu, synligFran: tid.nu }), { klart: true });
  assert.equal(signaler[0]!.aborted, false);
  slapp(ORD);
  const svar = ord(await pagaende);
  assert.deepEqual([svar.version, svar.runda], [7, null]);
});

test('en fråga om en äldre bild får sitt svar med rundan som frågan ställdes i, så länge fönstret och resan varar', TID, async (t) => {
  const { samtalet, tid, omstart } = prova(t, raknad());
  const fraga = (id: string, version: number, nu = samtalet) => nu.fraga({ ...SAMTAL, id: uuid(id), version }, OPPEN);
  samtalet.taBild({ ...BILDER.insatser, version: 7 });
  // Insatserna är öppna länge. Tiden räknas från att rundan byttes, inte från bilden.
  tid.nu += 120_000;
  const nyRunda = nasta({ ...BILD, version: 7 }, tid.nu);
  samtalet.taBild(nyRunda);
  samtalet.taBild({ ...nyRunda, version: 10 });
  const gammal = ord(await fraga('1', 7));
  assert.deepEqual([gammal.version, gammal.runda], [10, null]);
  // Version 9 har aldrig kommit, men bilderna på båda sidor hörde till samma runda.
  assert.equal(ord(await fraga('2', 9)).runda, RUNDA);
  for (const version of [6, 11]) assert.deepEqual(await fraga('3', version), { orsak: 'gammal_version' }, String(version));
  // En lucka utan runda kan dölja en hel runda, så den går inte att svara på.
  samtalet.taBild({ ...BILDER.insatser, version: 11, skickad: tid.nu });
  samtalet.taBild({ ...BILDER.insatser, version: 13, skickad: tid.nu });
  assert.deepEqual(await fraga('3', 12), { orsak: 'gammal_version' });
  // Rundorna ligger på disken, så svaret är rätt också efter en omstart.
  const ny = omstart();
  ny.taBild({ ...BILDER.insatser, version: 14, skickad: tid.nu });
  assert.equal(ord(await fraga('4', 8, ny)).runda, RUNDA);
  tid.nu += 40_001;
  ny.taBild({ ...BILDER.insatser, version: 15, skickad: tid.nu });
  assert.deepEqual(await fraga('5', 8, ny), { orsak: 'gammal_version' });
});

test('avslagen: ett okänt bord, en gammal version och klockor som skiljer mer än kontraktet tillåter', TID, async (t) => {
  const { samtalet, tid, omstart } = prova(t, raknad());
  assert.deepEqual(await samtalet.fraga(SAMTAL, OPPEN), { orsak: 'okant_bord' });
  for (const skickad of [NU + KLOCKTOLERANS_MS + 1, NU - LANGSTA_RESA_MS - 1]) {
    assert.deepEqual(samtalet.taBild({ ...BILD, skickad, synligFran: skickad - 50 }), { orsak: 'klockan_skiljer' }, String(skickad - NU));
  }
  for (const [version, skickad] of [[7, NU + KLOCKTOLERANS_MS], [8, NU - LANGSTA_RESA_MS]] as const) assert.deepEqual(samtalet.taBild({ ...BILD, version, skickad }), { klart: true });
  for (const version of [8, 7, 0]) assert.deepEqual(samtalet.taBild({ ...BILD, version }), { orsak: 'gammal_version' }, String(version));
  for (const andring of [{ bolag: uuid('b') }, { bord: uuid('c') }, { dealer: uuid('d') }]) {
    assert.deepEqual(await samtalet.fraga({ ...SAMTAL, ...andring }, OPPEN), { orsak: 'okant_bord' }, JSON.stringify(andring));
  }
  // Ett avslag förbrukar inte id:t.
  ord(await samtalet.fraga(SAMTAL, OPPEN));
  // Versionen måste öka också efter en omstart. Räknaren får alltså aldrig börja om.
  const ny = omstart();
  for (const version of [1, 8]) assert.deepEqual(ny.taBild({ ...BILD, version }), { orsak: 'gammal_version' });
  assert.deepEqual(await ny.fraga({ ...SAMTAL, id: uuid('9') }, OPPEN), { orsak: 'okant_bord' });
  assert.deepEqual(ny.taBild({ ...BILD, version: 9 }), { klart: true });
  // Byter bordet dealer är den förra dealern okänd där.
  ny.taBild({ ...BILD, version: 10, dealer: uuid('d') });
  assert.deepEqual(await ny.fraga({ ...SAMTAL, id: uuid('9') }, OPPEN), { orsak: 'okant_bord' });
  tid.nu += 3_600_001;
  await ny.stada();
  assert.deepEqual(await ny.fraga({ ...SAMTAL, id: uuid('9'), dealer: uuid('d'), version: 10 }, OPPEN), { orsak: 'okant_bord' });
  assert.deepEqual(ny.taBild({ ...BILD, version: 10, skickad: tid.nu }), { orsak: 'gammal_version' });
});

test('den som inte sitter vid bordet får tystnad, och ingen text når dealern', TID, async (t) => {
  const { svara, fragor } = raknad();
  const { samtalet } = prova(t, { svara });
  samtalet.taBild(BILD);
  const fraga = { ...SAMTAL, spelare: 'c3'.repeat(32) };
  assert.deepEqual([await samtalet.fraga(fraga, OPPEN), await samtalet.fraga(fraga, OPPEN)], [{ tyst: 'fel' }, { tyst: 'fel' }]);
  assert.deepEqual(fragor, []);
});

test('två bolag, två dealers och två bord samtidigt: var och en får sin egen bild och sitt eget minne', TID, async (t) => {
  const { svara, fragor } = raknad();
  const { samtalet } = prova(t, { svara });
  const borden = [BORDET, { ...BORDET, bolag: uuid('b') }, { ...BORDET, bord: uuid('c'), dealer: uuid('d') }, { ...BORDET, bord: uuid('e') }];
  borden.forEach((bordet, nr) => {
    const platser = BILD.platser.map((plats) => ({ ...plats, namn: `Provspelare ${nr}${plats.plats}`, historik: nr === 0 ? plats.historik : { senaste: [], sittning: { hander: 0, netto: 0 } } }));
    assert.deepEqual(samtalet.taBild({ ...BILD, ...bordet, version: nr, platser }), { klart: true });
  });
  const svaren = await Promise.all(borden.slice(0, 3).map((bordet, nr) => samtalet.fraga({ ...SAMTAL, ...bordet, id: uuid(String(nr)), version: nr }, OPPEN)));
  assert.deepEqual(svaren.map((svar) => ord(svar).version), [0, 1, 2]);
  // Bara den första dealern i det första bolaget har händerna. Namnet där är det senaste, från dealerns andra bord.
  assert.deepEqual(fragor.map(({ namn, minne }) => [namn, minne?.namn, minne?.hander.length]), [
    ['Provspelare 02', 'Provspelare 32', 2], ['Provspelare 12', 'Provspelare 12', 0], ['Provspelare 22', 'Provspelare 22', 0],
  ]);
});

test('dealern får aldrig se saldot, insatsen eller något om en annan spelare', TID, async (t) => {
  const { svara, fragor } = raknad();
  const { samtalet } = prova(t, { svara });
  samtalet.taBild(BILD);
  await samtalet.fraga(SAMTAL, OPPEN);
  const [underlag] = fragor;
  assert.deepEqual(Object.keys(underlag!).sort(), ['dealerkort', 'fas', 'hander', 'historik', 'id', 'kvarMs', 'minTur', 'minne', 'namn', 'sprak', 'text']);
  assert.doesNotMatch(JSON.stringify(underlag), /97500|saldo|Provspelare 2|10♥|a1a1|b2b2/);
});

test('fönstret: ett svar som dröjer blir för_sent, arbetet avbryts, och samma id ger samma tystnad', TID, async (t) => {
  const { svara, signaler, slapp } = trog();
  const { samtalet, omstart } = prova(t, { svara });
  samtalet.taBild(BILD);
  const fraga = { ...SAMTAL, talaInomMs: 30 };
  assert.deepEqual(await samtalet.fraga(fraga, OPPEN), { tyst: 'for_sent' });
  assert.ok(signaler[0]!.aborted);
  slapp(ORD);
  for (const nu of [samtalet, omstart()]) assert.deepEqual(await nu.fraga(fraga, OPPEN), { tyst: 'for_sent' });
  assert.equal(signaler.length, 1);
});

test('när den som frågade lägger på avbryts arbetet, men inte medan samma fråga väntar på en annan anslutning', TID, async (t) => {
  const { svara, signaler } = trog();
  let hangs = true;
  const { samtalet, tid } = prova(t, { svara: (u, avbrott) => (hangs ? svara(u, avbrott) : Promise.resolve(ORD)) });
  samtalet.taBild(BILD);
  const [en, tva] = [new AbortController(), new AbortController()];
  const svaren = [samtalet.fraga(SAMTAL, en.signal), samtalet.fraga(SAMTAL, tva.signal)];
  en.abort();
  await vanta(5);
  assert.equal(signaler[0]!.aborted, false);
  tva.abort();
  assert.deepEqual(await Promise.all(svaren), [{ tyst: 'inte_nu' }, { tyst: 'inte_nu' }]);
  assert.ok(signaler[0]!.aborted);
  // Inget var klart, så samma fråga får komma igen. Fönstret räknas från första gången.
  const sen = { ...SAMTAL, id: uuid('9') };
  assert.deepEqual(await samtalet.fraga(sen, AbortSignal.abort()), { tyst: 'inte_nu' });
  hangs = false;
  tid.nu += SAMTAL.talaInomMs;
  ord(await samtalet.fraga(SAMTAL, OPPEN));
  tid.nu += 1;
  assert.deepEqual(await samtalet.fraga(sen, OPPEN), { tyst: 'for_sent' });
});

test('en dealer som går sönder, bryter kontraktet eller själv är tyst ger tystnad med orsak, och bara inte_nu får frågas igen', TID, async (t) => {
  const trasiga: [Samtalsdealer, string, antal: number][] = [
    [async () => Promise.reject(new Error('prov')), 'fel', 1],
    [() => { throw new Error('prov'); }, 'fel', 1],
    [async () => ({ text: 'x'.repeat(301), stamning: 'lugn' }), 'fel', 1],
    [async () => ({ text: 'Hej.', stamning: 'arg' }) as never, 'fel', 1],
    [async () => ({ tyst: 'sparrat' }), 'sparrat', 1],
    [async () => ({ tyst: 'taket' }), 'taket', 1],
    [async () => ({ tyst: 'inte_nu' }), 'inte_nu', 2],
  ];
  for (const [dealern, tyst, antal] of trasiga) {
    let fragor = 0;
    const { samtalet } = prova(t, { svara: (...allt) => (fragor++, dealern(...allt)) });
    samtalet.taBild(BILD);
    for (const _ of [1, 2]) assert.deepEqual(await samtalet.fraga(SAMTAL, OPPEN), { tyst });
    assert.equal(fragor, antal, tyst);
  }
});

test('svaret gäller aldrig längre än fönstret, och kortare när dealern säger det', TID, async (t) => {
  for (const [gallerMs, galler] of [[undefined, 12_000], [30_000, 12_000], [4000.7, 4000], [-5, 1]] as const) {
    const { samtalet } = prova(t, { svara: async () => ({ ...ORD, ...(gallerMs === undefined ? {} : { gallerMs }) }) });
    samtalet.taBild(BILD);
    assert.equal(ord(await samtalet.fraga(SAMTAL, OPPEN)).gallerMs, galler);
  }
});
