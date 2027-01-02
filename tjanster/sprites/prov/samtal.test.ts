// Läsrätten, samtalet, tystnaden, avslaget, klockan, glömskan och minnets gränser: det som når Sprites, och svaren som spelservern
// prövar innan något når en spelare.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import * as kontraktet from '../kontrakt.ts';
import {
  AVSLAGSORSAKER, FLEST_I_HISTORIKEN, KLOCKTOLERANS_MS, klockanSkiljer, LANGSTA_RESA_MS, LANGSTA_TALFONSTER_MS, lasJson, MINNET, type Provat, provaAvslag,
  provaBordsbild, provaFraga, provaGlomHosDealer, provaGlomSpelaren, provaKlart, provaSamtalsfraga, provaSamtalssvar, provaSvar, provaTystnad, STAMNINGAR,
  STORSTA_KROPP, SVARET_SPARAS_MS, svaretGaller, TYSTNAD,
} from '../kontrakt.ts';
import { FRAGA } from './hjalp.ts';
import { BILD, BILDER, BORDET, felet, FORBJUDNA, FORRA_RUNDAN, HISTORIK, medFalt, NU, RUNDA, SAMTAL, SPELARE, SVARET, uuid } from './former.ts';

const HOS_DEALER = { bolag: BORDET.bolag, dealer: BORDET.dealer, spelare: SPELARE };
/** Rader som inte går att visa rakt av: radbrytare, styrtecken, ett halvt tecken och ett som vänder textens riktning. */
const INTE_EN_RAD = ['', '   ', 'ett\ntvå', 'ett\r', 'ett\u0000', 'ett\u001b[31m', 'ett\u0085två', 'ett\u2028två', 'ett\u2029två', 'ett\ud800', 'ett\u202etvå', 'ett\u2066två', 7, null, undefined, ['Hej']];

type Prov = readonly [prova: (varde: unknown) => Provat<unknown>, hel: object, falt: readonly string[]];
/** Det spelservern skickar. */
const TILL_SPRITES: Readonly<Record<string, Prov>> = {
  provaFraga: [provaFraga, FRAGA, ['bord', 'dealer', 'handelse', 'plats', 'text']],
  provaBordsbild: [
    provaBordsbild, BILD,
    ['bolag', 'bord', 'dealer', 'dealerkort', 'fas', 'platser', 'runda', 'skickad', 'slut', 'sprak', 'synligFran', 'tur', 'valuta', 'version'],
  ],
  provaSamtalsfraga: [provaSamtalsfraga, SAMTAL, ['bolag', 'bord', 'dealer', 'id', 'spelare', 'spelversion', 'talaInomMs', 'text', 'version']],
  provaGlomHosDealer: [provaGlomHosDealer, HOS_DEALER, ['bolag', 'dealer', 'spelare']],
  provaGlomSpelaren: [provaGlomSpelaren, { spelare: SPELARE }, ['spelare']],
};
/**
 * Det Sprites svarar, med skälet till att formen får finnas. Ingen av dem kan ändra något i spelet.
 * provaSvar: svaret på /fraga, och filvägarna hör dit. provaSamtalssvar: orden, och det som spelservern behöver för att kasta dem.
 * provaTystnad: varför det inte blev några ord, ur en sluten lista. provaAvslag: varför en bild eller en fråga inte togs emot.
 * provaKlart: att det är gjort.
 */
const FRAN_SPRITES: Readonly<Record<string, Prov>> = {
  provaSvar: [provaSvar, { text: 'Välkommen.' }, ['klipp', 'ljud', 'mun', 'stamning', 'text']],
  provaSamtalssvar: [provaSamtalssvar, SVARET, ['fraga', 'gallerMs', 'id', 'runda', 'stamning', 'text', 'version']],
  provaTystnad: [provaTystnad, { tyst: 'for_sent' }, ['tyst']],
  provaAvslag: [provaAvslag, { orsak: 'okant_bord' }, ['orsak']],
  provaKlart: [provaKlart, { klart: true }, ['klart']],
};

/** Varje ord i kontraktets kod. Ett fält som en prövare tar emot måste stå där. */
const ORD = [...new Set([...(readFileSync(join(import.meta.dirname, '../kontrakt.ts'), 'utf8').match(/[\p{L}_$][\p{L}\p{N}_$]*/gu) ?? []), ...FORBJUDNA])];
/** Orden som formen tar emot som fält, på den nivå som `bygg` lägger dem. */
const tarEmot = (prova: Prov[0], bygg: (falt: string) => unknown): string[] =>
  ORD.filter((falt) => {
    const provat = prova(bygg(falt));
    return provat.ok || !(provat.fel.startsWith('Okänt fält: ') && provat.fel.endsWith(`${falt}.`));
  }).sort();

test('Sprites läser bara: svaren bär bara ord, stämning, giltighet, version, runda, de två id:na och en orsak, och varje form tar bara emot sina fält', () => {
  // En ny prövare måste läggas i en av listorna, annars faller provet.
  const provare = Object.keys(kontraktet).filter((namn) => /^prova[A-Z]/.test(namn));
  assert.deepEqual(provare.sort(), [...Object.keys(TILL_SPRITES), ...Object.keys(FRAN_SPRITES)].sort());
  for (const [namn, [prova, hel, falt]] of Object.entries({ ...TILL_SPRITES, ...FRAN_SPRITES })) {
    assert.deepEqual(prova(hel), { ok: true, varde: hel }, namn);
    assert.deepEqual(tarEmot(prova, (ord) => medFalt(hel, ord)), falt, namn);
  }
});

test('bordsbildens delar tar bara emot sina fält: plats, hand och historik', () => {
  const [plats] = BILDER.avgjord.platser;
  const delar: [string[], (falt: string) => unknown][] = [
    [['hander', 'historik', 'insats', 'namn', 'plats', 'saldo', 'spelare'], (falt) => medFalt(plats!, falt)],
    [['kort', 'nr', 'utfall'], (falt) => ({ ...plats, hander: [medFalt(plats!.hander[0]!, falt)] })],
    [['senaste', 'sittning'], (falt) => ({ ...plats, historik: medFalt(HISTORIK, falt) })],
    [['insats', 'netto', 'runda', 'utfall'], (falt) => ({ ...plats, historik: { ...HISTORIK, senaste: [medFalt(HISTORIK.senaste[0]!, falt)] } })],
    [['hander', 'netto'], (falt) => ({ ...plats, historik: { ...HISTORIK, sittning: medFalt(HISTORIK.sittning, falt) } })],
  ];
  for (const [falt, bygg] of delar) assert.deepEqual(tarEmot(provaBordsbild, (ord) => ({ ...BILDER.avgjord, platser: [bygg(ord)] })), falt);
});

test('ett förbjudet fält nekas i varje form, och meningen säger vilket', () => {
  for (const [namn, [prova, hel, falten]] of Object.entries({ ...TILL_SPRITES, ...FRAN_SPRITES })) {
    for (const falt of FORBJUDNA.filter((ord) => !falten.includes(ord))) assert.equal(felet(prova(medFalt(hel, falt))), `Okänt fält: ${falt}.`, namn);
    for (const inte of [null, undefined, 'text', 7, [], [hel]]) assert.equal(felet(prova(inte)), 'Inte ett objekt.', namn);
  }
  // Det bilden visar kommer aldrig tillbaka i ett svar.
  for (const falt of ['saldo', 'insats', 'namn', 'netto', 'utfall', 'kort', 'dealerkort', 'historik', 'spelare']) {
    assert.equal(felet(provaSamtalssvar({ ...SVARET, [falt]: 'x' })), `Okänt fält: ${falt}.`);
  }
  // Texten väntar aldrig på de senare delarna, så inget om dem står i den.
  for (const falt of ['ljud', 'mun', 'fil', 'langdMs', 'delar']) {
    assert.equal(felet(provaSamtalssvar({ ...SVARET, [falt]: 'x' })), `Okänt fält: ${falt}.`);
  }
});

test('frågan: en rad med högst 500 tecken, från en spelare vid ett bord', () => {
  for (const text of ['x'.repeat(500), 'Hej 👩‍👧! Går det bra?']) assert.equal(provaSamtalsfraga({ ...SAMTAL, text }).ok, true);
  for (const text of [...INTE_EN_RAD, 'x'.repeat(501)]) assert.equal(felet(provaSamtalsfraga({ ...SAMTAL, text })), 'text ska vara en rad med 1 till 500 tecken, utan styrtecken.');
  for (const falt of ['bolag', 'bord', 'dealer']) {
    for (const varde of [undefined, 'provdealer', 'Provspelare 1']) assert.equal(felet(provaSamtalsfraga({ ...SAMTAL, [falt]: varde })), `${falt} ska vara ett uuid med små bokstäver.`);
  }
  for (const spelare of [undefined, 'Provspelare 1', uuid('a')]) assert.match(felet(provaSamtalsfraga({ ...SAMTAL, spelare })), /^spelare ska vara spelarens referens/);
  for (const version of [undefined, null, -1, '7']) assert.equal(felet(provaSamtalsfraga({ ...SAMTAL, version })), 'version ska vara ett heltal från 0.');
});

test('frågan har ett eget id, den utlagda versionen och ett talfönster i ms, men varken språket eller ett klockslag', () => {
  for (const id of [undefined, null, '', 'fraga-1', 8, SPELARE, uuid('a').toUpperCase()]) assert.equal(felet(provaSamtalsfraga({ ...SAMTAL, id })), 'id ska vara ett uuid med små bokstäver.');
  for (const spelversion of [1, Number.MAX_SAFE_INTEGER]) assert.equal(provaSamtalsfraga({ ...SAMTAL, spelversion }).ok, true);
  for (const spelversion of [undefined, null, 0, 1.5, '3']) assert.equal(felet(provaSamtalsfraga({ ...SAMTAL, spelversion })), 'spelversion ska vara ett heltal från 1.');
  assert.equal(LANGSTA_TALFONSTER_MS, 30_000);
  for (const talaInomMs of [1, 30_000]) assert.equal(provaSamtalsfraga({ ...SAMTAL, talaInomMs }).ok, true);
  for (const talaInomMs of [undefined, null, 0, -1, 30_001, 0.5, '12000', NU]) assert.equal(felet(provaSamtalsfraga({ ...SAMTAL, talaInomMs })), 'talaInomMs ska vara ett heltal från 1 till 30000.');
  // Språket står i bordsbilden, och bara där.
  assert.equal(BILD.sprak, 'sv');
  for (const falt of ['sprak', 'skickad', 'talaTill']) assert.equal(felet(provaSamtalsfraga({ ...SAMTAL, [falt]: falt === 'sprak' ? 'sv' : NU })), `Okänt fält: ${falt}.`);
});

test('svaret: ett id, en rad med högst 300 tecken, en av spelets stämningar, versionen och rundan', () => {
  // Att STAMNINGAR är spelets ord prövas i kontrakt.test.ts.
  for (const stamning of STAMNINGAR) assert.equal(provaSamtalssvar({ ...SVARET, stamning }).ok, true, stamning);
  for (const stamning of ['arg', '', null, undefined, 'constructor', ['lugn']]) assert.equal(felet(provaSamtalssvar({ ...SVARET, stamning })), 'stamning ska vara en av: lugn, glad, lekfull, allvarlig.');
  assert.equal(provaSamtalssvar({ ...SVARET, runda: null, text: 'x'.repeat(300) }).ok, true);
  for (const text of [...INTE_EN_RAD, 'x'.repeat(301)]) assert.equal(felet(provaSamtalssvar({ ...SVARET, text })), 'text ska vara en rad med 1 till 300 tecken, utan styrtecken.');
  for (const version of [undefined, null, 1.5]) assert.equal(felet(provaSamtalssvar({ ...SVARET, version })), 'version ska vara ett heltal från 0.');
  for (const runda of [undefined, '', 'r-7']) assert.equal(felet(provaSamtalssvar({ ...SVARET, runda })), 'runda ska vara ett uuid med små bokstäver.');
  for (const id of [undefined, null, '', 'svar-1', SPELARE]) {
    assert.equal(felet(provaSamtalssvar({ ...SVARET, id })), 'id ska vara ett uuid med små bokstäver.');
    assert.equal(felet(provaSamtalssvar({ ...SVARET, fraga: id })), 'fraga ska vara ett uuid med små bokstäver.');
  }
  for (const gallerMs of [1, 30_000]) assert.equal(provaSamtalssvar({ ...SVARET, gallerMs }).ok, true);
  for (const gallerMs of [undefined, null, 0, 30_001, 0.5, NU]) assert.equal(felet(provaSamtalssvar({ ...SVARET, gallerMs })), 'gallerMs ska vara ett heltal från 1 till 30000.');
});

test('spelservern kastar ett svar på en annan fråga, till en annan utlagd version eller efter tiden, och svaret förlänger aldrig fönstret', () => {
  const nu = { spelversion: SAMTAL.spelversion, msSedanFragan: 4000 };
  assert.equal(svaretGaller(SAMTAL, SVARET, nu), true);
  assert.equal(svaretGaller(SAMTAL, { ...SVARET, fraga: uuid('9') }, nu), false);
  for (const spelversion of [SAMTAL.spelversion - 1, SAMTAL.spelversion + 1]) assert.equal(svaretGaller(SAMTAL, SVARET, { ...nu, spelversion }), false);
  // Den kortaste av de två tiderna gäller, den sista millisekunden också.
  for (const [gallerMs, sista] of [[9000, 9000], [12_000, 12_000], [30_000, 12_000]] as const) {
    for (const [msSedanFragan, galler] of [[0, true], [sista, true], [sista + 1, false], [Number.NaN, false]] as const) {
      assert.equal(svaretGaller(SAMTAL, { ...SVARET, gallerMs }, { ...nu, msSedanFragan }), galler, `${gallerMs}: ${msSedanFragan}`);
    }
  }
});

test('en ny runda kastar inte svaret: en fråga i insatsfönstret får sitt svar också när given har börjat', () => {
  // Spelservern lämnar hela sitt läge, med rundan och bilden som bordet har nu. Bara tiden och den utlagda versionen räknas.
  const bordet = { ...BILDER.giv, version: SAMTAL.version + 5, spelversion: SAMTAL.spelversion, msSedanFragan: 4000 };
  assert.equal(bordet.runda, RUNDA);
  for (const runda of [null, FORRA_RUNDAN, RUNDA]) {
    const svar = { ...SVARET, runda };
    assert.deepEqual(provaSamtalssvar(svar), { ok: true, varde: svar });
    assert.equal(svaretGaller(SAMTAL, svar, bordet), true, String(runda));
    // Också åt andra hållet: rundan tog slut, och insatserna är öppna igen.
    assert.equal(svaretGaller(SAMTAL, svar, { ...bordet, ...BILDER.insatser }), true, String(runda));
    assert.equal(svaretGaller(SAMTAL, svar, { ...bordet, msSedanFragan: SVARET.gallerMs + 1 }), false, String(runda));
    assert.equal(svaretGaller(SAMTAL, svar, { ...bordet, spelversion: SAMTAL.spelversion + 1 }), false, String(runda));
  }
});

test('svaret sparas under frågans id längre än en omsänd fråga kan vara på väg', () => {
  assert.equal(SVARET_SPARAS_MS, 600_000);
  assert.ok(SVARET_SPARAS_MS > LANGSTA_TALFONSTER_MS + LANGSTA_RESA_MS);
});

test('tystnaden har en av precis sex orsaker, och varje orsak säger om spelservern får fråga igen', () => {
  assert.deepEqual(TYSTNAD, {
    inte_nu: 'samma_fraga', for_sent: 'nasta_fraga', sparrat: 'nasta_fraga', fel: 'nasta_fraga', taket: 'ingen_fraga', avstangt: 'ingen_fraga',
  });
  for (const tyst of Object.keys(TYSTNAD)) assert.deepEqual(provaTystnad({ tyst }), { ok: true, varde: { tyst } });
  for (const tyst of [undefined, null, '', 'annat', 'samma_fraga', 'constructor', '__proto__', ['fel'], ...AVSLAGSORSAKER]) {
    assert.equal(felet(provaTystnad({ tyst })), 'tyst ska vara en av: inte_nu, for_sent, sparrat, fel, taket, avstangt.');
  }
  // Inget om en annan spelare eller om driften följer med orsaken, och den går inte att ta för ett avslag.
  for (const falt of ['spelare', 'text', 'leverantor', 'kvar', 'vilketTak', 'forsokIgenOm', 'orsak']) assert.equal(felet(provaTystnad({ tyst: 'taket', [falt]: 1 })), `Okänt fält: ${falt}.`);
  assert.equal(felet(provaAvslag({ tyst: 'fel' })), 'Okänt fält: tyst.');
});

test('den största frågan ryms i 4 096 byte, och en byte över gränsen nekas', () => {
  // Inget tecken tar fler byte i JSON än de här tre per teckenplats: radens andra tecken som skrivs om är förbjudna.
  const text = JSON.stringify({ ...SAMTAL, version: Number.MAX_SAFE_INTEGER, spelversion: Number.MAX_SAFE_INTEGER, talaInomMs: LANGSTA_TALFONSTER_MS, text: '€'.repeat(500) });
  assert.equal(lasJson(text, STORSTA_KROPP, provaSamtalsfraga).ok, true);
  const fylld = text + ' '.repeat(4096 - Buffer.byteLength(text));
  assert.equal(lasJson(fylld, STORSTA_KROPP, provaSamtalsfraga).ok, true);
  assert.equal(felet(lasJson(`${fylld} `, STORSTA_KROPP, provaSamtalsfraga)), 'Större än 4096 byte.');
});

test('avslaget har en av precis tre orsaker', () => {
  assert.deepEqual(AVSLAGSORSAKER, ['gammal_version', 'okant_bord', 'klockan_skiljer']);
  for (const orsak of AVSLAGSORSAKER) assert.deepEqual(provaAvslag({ orsak }), { ok: true, varde: { orsak } });
  for (const orsak of [undefined, null, 'annat', 'constructor', ['okant_bord']]) assert.match(felet(provaAvslag({ orsak })), /^orsak ska vara en av: gammal_version, okant_bord, klockan_skiljer/);
});

test('klockorna får skilja två sekunder framåt, och en bild får vara tio sekunder gammal', () => {
  assert.deepEqual([KLOCKTOLERANS_MS, LANGSTA_RESA_MS], [2000, 10_000]);
  for (const [skickad, skiljer] of [[NU, false], [NU + 2000, false], [NU + 2001, true], [NU - 10_000, false], [NU - 10_001, true]] as const) {
    assert.equal(klockanSkiljer(skickad, NU), skiljer, String(skickad - NU));
  }
});

test('glömskan: hos en dealer eller helt, och den ena formen tas aldrig för den andra', () => {
  assert.equal(felet(provaGlomSpelaren(HOS_DEALER)), 'Okänt fält: bolag.');
  assert.equal(felet(provaGlomHosDealer({ spelare: SPELARE })), 'bolag ska vara ett uuid med små bokstäver.');
  assert.equal(felet(provaGlomHosDealer({ ...HOS_DEALER, dealer: undefined })), 'dealer ska vara ett uuid med små bokstäver.');
  for (const spelare of [undefined, null, '', '*', 'Provspelare 1', uuid('a')]) {
    assert.match(felet(provaGlomSpelaren({ spelare })), /^spelare ska vara spelarens referens/);
    assert.match(felet(provaGlomHosDealer({ ...HOS_DEALER, spelare })), /^spelare ska vara spelarens referens/);
  }
  // Svaret säger bara att det är gjort.
  for (const klart of [false, undefined, 1, 'true']) assert.equal(felet(provaKlart({ klart })), 'klart ska vara true.');
  for (const falt of ['antal', 'fanns']) assert.equal(felet(provaKlart({ klart: true, [falt]: 1 })), `Okänt fält: ${falt}.`);
});

test('minnet lever i 30 dagar och är litet: namnet, räknare, tre korta anteckningar och tio händer, aldrig saldot', () => {
  assert.deepEqual(MINNET, { nyckel: ['bolag', 'dealer', 'spelare'], falt: ['namn', 'raknare', 'anteckningar', 'hander'], hogstDagar: 30, flestAnteckningar: 3, langstaAnteckning: 140, flestHander: 10 });
  // Ett minne per bolag, dealer och spelare: precis det som en glömska pekar ut.
  assert.deepEqual([...MINNET.nyckel].sort(), TILL_SPRITES.provaGlomHosDealer![2]);
  // Historiken i bilden är inte längre än det som får sparas.
  assert.equal(MINNET.flestHander, FLEST_I_HISTORIKEN);
});
