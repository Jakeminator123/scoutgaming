// Läsrätten, samtalet, avslaget, klockan, glömskan och minnets gränser: det som når Sprites, och svaren som spelservern prövar
// innan något når en spelare.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import * as kontraktet from '../kontrakt.ts';
import {
  AVSLAGSORSAKER, FLEST_I_HISTORIKEN, KLOCKTOLERANS_MS, klockanSkiljer, LANGSTA_RESA_MS, lasJson, MINNET, type Provat, provaAvslag, provaBordsbild, provaFraga,
  provaGlomHosDealer, provaGlomSpelaren, provaKlart, provaSamtalsfraga, provaSamtalssvar, provaSvar, STAMNINGAR, STORSTA_KROPP,
} from '../kontrakt.ts';
import { FRAGA } from './hjalp.ts';
import { BILD, BILDER, BORDET, felet, FORBJUDNA, HISTORIK, medFalt, NU, SAMTAL, SPELARE, SVARET, uuid } from './former.ts';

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
  provaSamtalsfraga: [provaSamtalsfraga, SAMTAL, ['bolag', 'bord', 'dealer', 'spelare', 'text', 'version']],
  provaGlomHosDealer: [provaGlomHosDealer, HOS_DEALER, ['bolag', 'dealer', 'spelare']],
  provaGlomSpelaren: [provaGlomSpelaren, { spelare: SPELARE }, ['spelare']],
};
/** Det Sprites svarar. Filvägarna i provaSvar hör till /fraga. */
const FRAN_SPRITES: Readonly<Record<string, Prov>> = {
  provaSvar: [provaSvar, { text: 'Välkommen.' }, ['klipp', 'ljud', 'mun', 'stamning', 'text']],
  provaSamtalssvar: [provaSamtalssvar, SVARET, ['id', 'runda', 'stamning', 'text', 'version']],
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

test('Sprites läser bara: svaren bär bara ord, stämning, version, runda och svarets id, och varje form tar bara emot sina fält', () => {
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
  for (const falt of ['saldo', 'insats', 'namn', 'netto', 'utfall', 'kort', 'dealerkort', 'historik', 'spelare', 'ljud', 'mun', 'fil']) {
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

test('svaret: ett id, en rad med högst 300 tecken, en av spelets stämningar, versionen och rundan', () => {
  // Att STAMNINGAR är spelets ord prövas i kontrakt.test.ts.
  for (const stamning of STAMNINGAR) assert.equal(provaSamtalssvar({ ...SVARET, stamning }).ok, true, stamning);
  for (const stamning of ['arg', '', null, undefined, 'constructor', ['lugn']]) assert.equal(felet(provaSamtalssvar({ ...SVARET, stamning })), 'stamning ska vara en av: lugn, glad, lekfull, allvarlig.');
  assert.equal(provaSamtalssvar({ ...SVARET, runda: null, text: 'x'.repeat(300) }).ok, true);
  for (const text of [...INTE_EN_RAD, 'x'.repeat(301)]) assert.equal(felet(provaSamtalssvar({ ...SVARET, text })), 'text ska vara en rad med 1 till 300 tecken, utan styrtecken.');
  for (const version of [undefined, null, 1.5]) assert.equal(felet(provaSamtalssvar({ ...SVARET, version })), 'version ska vara ett heltal från 0.');
  for (const runda of [undefined, '', 'r-7']) assert.equal(felet(provaSamtalssvar({ ...SVARET, runda })), 'runda ska vara ett uuid med små bokstäver.');
  for (const id of [undefined, null, '', 'svar-1', SPELARE]) assert.equal(felet(provaSamtalssvar({ ...SVARET, id })), 'id ska vara ett uuid med små bokstäver.');
});

test('den största frågan ryms i 4 096 byte, och en byte över gränsen nekas', () => {
  // Inget tecken tar fler byte i JSON än de här tre per teckenplats: radens andra tecken som skrivs om är förbjudna.
  const text = JSON.stringify({ ...SAMTAL, version: Number.MAX_SAFE_INTEGER, text: '€'.repeat(500) });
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
