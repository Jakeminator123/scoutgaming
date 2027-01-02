// Bordsbilden: vilka som spelar och vad som har visats, och allt som aldrig får följa med.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  type Bordsbild, FARGER, FASER, FLEST_I_HISTORIKEN, LANGSTA_NAMN, lasJson, liknarEpost, type Plats, provaBordsbild, SPRAK, STORSTA_BILD, UTFALL, VALORER,
} from '../kontrakt.ts';
import { ANNAN, BILD, BILDER, felet, FORBJUDNA, FORRA_HANDEN, HISTORIK, INGEN_HISTORIK, medFalt, NU, RUNDA, SPELARE, uuid } from './former.ts';

const [PLATS, ANDRA] = BILD.platser as [Plats, Plats];
const HAND = PLATS.hander[0]!;
/** Bilden med en ändring i den första platsen, i dess hand eller i dess historik. */
const medPlats = (andring: object, bild: Bordsbild = BILD) => ({ ...bild, platser: [{ ...bild.platser[0], ...andring }, ...bild.platser.slice(1)] });
const medHand = (andring: object, bild: Bordsbild = BILD) => medPlats({ hander: [{ ...bild.platser[0]!.hander[0], ...andring }] }, bild);
const medHistorik = (andring: object, bild: Bordsbild = BILD) => medPlats({ historik: { ...HISTORIK, ...andring } }, bild);
const spelets = (fil: string, form: RegExp): string => form.exec(readFileSync(fil, 'utf8'))?.[1] ?? assert.fail(`Hittas inte i ${fil}.`);
const orden = (lista: string): (string | undefined)[] => [...lista.matchAll(/'([^']+)'/g)].map(([, ord]) => ord);

test('en hel bild godtas i varje fas, på båda språken, och ger tillbaka precis kontraktets fält', () => {
  for (const fas of FASER) assert.deepEqual(provaBordsbild(BILDER[fas]), { ok: true, varde: BILDER[fas] }, fas);
  for (const sprak of SPRAK) assert.equal(provaBordsbild({ ...BILD, sprak }).ok, true, sprak);
  assert.deepEqual(lasJson(JSON.stringify(BILD), STORSTA_BILD, provaBordsbild), { ok: true, varde: BILD });
  // Ett objekt utan arv, och ett tomt bord.
  assert.deepEqual(provaBordsbild(Object.assign(Object.create(null), BILD)), { ok: true, varde: BILD });
  assert.equal(provaBordsbild({ ...BILDER.insatser, platser: [] }).ok, true);
});

test('språken, valörerna och färgerna är spelets', () => {
  const kontraktet = join(import.meta.dirname, '../../../spel/blackjack/kontrakt');
  assert.deepEqual(orden(spelets(join(kontraktet, 'granser.ts'), /export type Sprak = ([^;]*);/)).sort(), [...SPRAK].sort());
  assert.deepEqual(orden(spelets(join(kontraktet, 'lage.ts'), /export type Valor = ([^;]*);/)), [...VALORER]);
  assert.deepEqual(orden(spelets(join(kontraktet, 'lage.ts'), /export type Farg = ([^;]*);/)), [...FARGER]);
});

test('sko, dolt och kommande kort, konto, e-post, betalning och mätdata nekas på varje nivå, i varje fas, och meningen säger var', () => {
  for (const falt of FORBJUDNA) {
    for (const fas of FASER) assert.equal(felet(provaBordsbild(medFalt(BILDER[fas], falt))), `Okänt fält: ${falt}.`, fas);
    assert.equal(felet(provaBordsbild({ ...BILD, platser: [PLATS, medFalt(ANDRA, falt)] })), `Okänt fält: platser[1].${falt}.`);
    assert.equal(felet(provaBordsbild(medPlats({ hander: [medFalt(HAND, falt)] }))), `Okänt fält: platser[0].hander[0].${falt}.`);
    assert.equal(felet(provaBordsbild(medPlats({ historik: medFalt(HISTORIK, falt) }))), `Okänt fält: platser[0].historik.${falt}.`);
    assert.equal(felet(provaBordsbild(medHistorik({ senaste: [medFalt(FORRA_HANDEN, falt)] }))), `Okänt fält: platser[0].historik.senaste[0].${falt}.`);
    assert.equal(felet(provaBordsbild(medHistorik({ sittning: medFalt(HISTORIK.sittning, falt) }))), `Okänt fält: platser[0].historik.sittning.${falt}.`);
  }
});

test('det som inte syns i JSON följer inte heller med', () => {
  const bild = Object.create({ sko: 5 }, Object.getOwnPropertyDescriptors({ ...BILD, platser: Object.assign([PLATS], { sko: 5 }) })) as object;
  const provad = provaBordsbild(Object.defineProperty(bild, 'kontoId', { value: uuid('a'), enumerable: false }));
  assert.ok(provad.ok);
  assert.deepEqual(provad.varde, { ...BILD, platser: [PLATS] });
  assert.equal('sko' in provad.varde || 'kontoId' in provad.varde || 'sko' in provad.varde.platser, false);
});

test('ett dolt kort kommer inte med: högst ett dealerkort före dealerns tur, och bara öppna kort', () => {
  for (const fas of ['giv', 'forsakring', 'spelarens_tur'] as const) {
    assert.equal(provaBordsbild({ ...BILDER[fas], dealerkort: ['A♣'] }).ok, true, fas);
    assert.equal(felet(provaBordsbild({ ...BILDER[fas], dealerkort: ['A♣', 'K♦'] })), 'dealerkort har högst ett kort före dealerns tur.', fas);
  }
  const inteKort = [null, undefined, '', '?', 'dolt', '8', '♠', '1♠', '11♠', '8x', '8♠ ', '8♠\n', '8♠8♠', 'k♠', 8, ['8♠'], { r: '8', s: '♠' }, { r: '8', s: '♠', serial: 1, shoeDraw: 4 }];
  for (const kort of inteKort) {
    assert.equal(felet(provaBordsbild({ ...BILDER.dealerns_tur, dealerkort: ['A♣', kort] })), 'dealerkort[1] ska vara ett öppet kort, till exempel 10♥.');
    assert.equal(felet(provaBordsbild(medHand({ kort: ['8♠', kort] }))), 'platser[0].hander[0].kort[1] ska vara ett öppet kort, till exempel 10♥.');
  }
});

test('en bild med ett kort som inte har visats än nekas', () => {
  assert.equal(provaBordsbild({ ...BILD, synligFran: NU }).ok, true);
  assert.equal(felet(provaBordsbild({ ...BILD, synligFran: NU + 1 })), 'synligFran får inte vara efter skickad: ett kort som inte har visats skickas aldrig.');
});

test('utfallet finns på varje hand när rundan är avgjord, och aldrig före', () => {
  for (const fas of FASER.filter((namn) => namn !== 'avgjord' && namn !== 'insatser')) {
    assert.equal(felet(provaBordsbild(medHand({ utfall: 'vann' }, BILDER[fas]))), 'platser[0].hander[0].utfall finns bara när rundan är avgjord.', fas);
  }
  for (const utfall of UTFALL) assert.equal(provaBordsbild(medHand({ utfall }, BILDER.avgjord)).ok, true, utfall);
  for (const utfall of [undefined, null, 'win', 'constructor', 1, ['vann']]) {
    assert.equal(felet(provaBordsbild(medHand({ utfall }, BILDER.avgjord))), 'platser[0].hander[0].utfall ska vara en av: vann, forlorade, lika, blackjack.');
  }
});

test('visningsnamnet är en rad med högst 40 tecken, med samma förbjudna tecken som kontots', () => {
  const regeln = spelets(join(import.meta.dirname, '../../../grund/konton/visningsnamn.ts'), /const FORBJUDET = \/(.*)\/u;/);
  const kontraktets = spelets(join(import.meta.dirname, '../kontrakt.ts'), /const FORBJUDET_I_NAMN = \/(.*)\/u;/);
  assert.equal(kontraktets, regeln);
  for (const namn of ['P', 'Provspelare 1', 'Ärlig Östen', 'x'.repeat(LANGSTA_NAMN), '🂡'.repeat(LANGSTA_NAMN)]) assert.equal(provaBordsbild(medPlats({ namn })).ok, true, namn);
  const nekas = ['', '  ', 'x'.repeat(41), '🂡'.repeat(41), 'ett\ntvå', 'ett\u0000', 'ett\u2028två', 'ett\u202etvå', 'ett\u200btvå', 'ett\ud800', 7, null, undefined, ['Provspelare 1']];
  for (const namn of nekas) assert.equal(felet(provaBordsbild(medPlats({ namn }))), 'platser[0].namn ska vara en rad med 1 till 40 tecken, utan styrtecken.');
});

test('ett visningsnamn som är en e-postadress nekas, också en halvt maskerad', () => {
  const adresser = ['provspelare@provbolag.test', 'a***@provbolag.test', 'Provspelare 1 @provbolag.test', 'provspelare @ provbolag.test', 'provspelare＠provbolag．test', '@prov.provbolag.test hej'];
  for (const namn of adresser) {
    assert.equal(liknarEpost(namn), true, namn);
    assert.equal(felet(provaBordsbild(medPlats({ namn }))), 'platser[0].namn är en e-postadress och ska maskeras först.', namn);
  }
  for (const namn of ['Provspelare 1', 'Prov @ hemma', 'Prov@hemma', 'prov***', 'prov.spelare', '@prov', 'Prov @ St. Erik']) {
    assert.equal(liknarEpost(namn), false, namn);
    assert.equal(provaBordsbild(medPlats({ namn })).ok, true, namn);
  }
});

test('saldo och insats är hela tal i minsta enheten, och en spelare på två platser har samma uppgifter på båda', () => {
  for (const falt of ['saldo', 'insats']) {
    for (const varde of [0, 1, Number.MAX_SAFE_INTEGER]) assert.equal(provaBordsbild(medPlats({ [falt]: varde })).ok, true, falt);
    for (const varde of [undefined, null, -1, 12.5, '100', Number.NaN, 2 ** 53]) assert.equal(felet(provaBordsbild(medPlats({ [falt]: varde }))), `platser[0].${falt} ska vara ett heltal från 0.`);
  }
  const pa = (andring: object) => provaBordsbild({ ...BILD, platser: [PLATS, { ...PLATS, plats: 5, insats: 100, ...andring }] });
  assert.equal(pa({}).ok, true);
  for (const andring of [{ saldo: 1 }, { namn: 'Provspelare 2' }, { historik: INGEN_HISTORIK }]) {
    assert.equal(felet(pa(andring)), 'platser har olika namn, saldo eller historik för samma spelare.');
    // Två olika spelare får heta likadant.
    assert.equal(pa({ ...andring, spelare: ANNAN }).ok, true);
  }
});

test('historiken har högst tio avgjorda händer och en summering', () => {
  assert.equal(FLEST_I_HISTORIKEN, 10);
  assert.equal(provaBordsbild(medHistorik({ senaste: Array(10).fill(FORRA_HANDEN) })).ok, true);
  assert.equal(felet(provaBordsbild(medHistorik({ senaste: Array(11).fill(FORRA_HANDEN) }))), 'platser[0].historik.senaste ska vara en lista med högst 10.');
  const medRad = (andring: object) => provaBordsbild(medHistorik({ ...INGEN_HISTORIK, senaste: [{ ...FORRA_HANDEN, ...andring }] }));
  for (const utfall of UTFALL) assert.equal(medRad({ utfall }).ok, true, utfall);
  assert.equal(medRad({ insats: 100, netto: -100 }).ok, true);
  const rader: [string, object][] = [
    ['runda ska vara ett uuid', { runda: 'r-7' }], ['utfall ska vara en av', { utfall: undefined }], ['utfall ska vara en av', { utfall: 'dolt' }],
    ['insats ska vara ett heltal från 0.', { insats: -1 }], ['netto får inte vara en större förlust än insatsen.', { insats: 100, netto: -101 }], ['netto ska vara ett heltal', { netto: 0.5 }],
  ];
  for (const [borjan, andring] of rader) assert.ok(felet(medRad(andring)).startsWith(`platser[0].historik.senaste[0].${borjan}`), JSON.stringify(andring));
  for (const sittning of [{ hander: -1, netto: 0 }, { hander: 1, netto: 1.5 }, { hander: 1 }, null]) assert.match(felet(provaBordsbild(medHistorik({ sittning }))), /^platser\[0\]\.historik\.sittning/);
  assert.match(felet(provaBordsbild(medPlats({ historik: undefined }))), /^platser\[0\]\.historik ska vara ett objekt/);
});

test('historiken nämner inte den pågående rundan innan den är avgjord', () => {
  const med = { senaste: [{ runda: RUNDA, utfall: 'vann', insats: 2500, netto: 2500 }], sittning: { hander: 1, netto: 2500 } };
  for (const fas of ['giv', 'forsakring', 'spelarens_tur', 'dealerns_tur'] as const) {
    assert.equal(felet(provaBordsbild(medHistorik(med, BILDER[fas]))), 'historik har den pågående rundan innan den är avgjord: utfallet avslöjar det dolda kortet.', fas);
  }
  assert.equal(provaBordsbild(medHistorik(med, BILDER.avgjord)).ok, true);
  assert.equal(provaBordsbild(medHistorik(med, BILDER.insatser)).ok, true);
});

test('sittningen räknar bara händer som står i historiken, så den pågående handen syns om den räknas in för tidigt', () => {
  const saknas = 'platser[0].historik.sittning har en hand som saknas i senaste.';
  const felSumma = 'platser[0].historik.sittning.netto är inte summan av sittningens händer i senaste.';
  const rader = (antal: number) => Array(antal).fill(FORRA_HANDEN) as unknown[];
  for (const fas of ['spelarens_tur', 'dealerns_tur'] as const) {
    const med = (senaste: unknown[], hander: number, netto: number) => provaBordsbild(medHistorik({ senaste, sittning: { hander, netto } }, BILDER[fas]));
    for (const [antal, hander] of [[0, 0], [3, 0], [3, 2], [3, 3], [10, 10]] as const) assert.equal(med(rader(antal), hander, hander * 5000).ok, true, fas);
    // Den pågående handen är inräknad: hos en ny spelare, efter tre händer, och med en äldre sittning i historiken.
    assert.equal(felet(med([], 1, 2500)), saknas, fas);
    assert.equal(felet(med(rader(3), 4, 17_500)), saknas, fas);
    assert.equal(felet(med(rader(10), 4, 17_500)), felSumma, fas);
    // Bara nettot är inräknat.
    assert.equal(felet(med([], 0, 2500)), felSumma, fas);
    assert.equal(felet(med(rader(3), 3, 17_500)), felSumma, fas);
    // Fler händer än historiken rymmer går inte att räkna efter här. Det provas hos spelservern.
    assert.equal(med(rader(10), 11, 1).ok, true, fas);
  }
});

test('ett namn, en adress eller kontots eget id ryms varken i ett id eller i referensen', () => {
  const inteId = [undefined, null, '', 'Provspelare 1', 'provspelare-1', 'provdealer', 'a@provbolag.test', uuid('a').toUpperCase(), `${uuid('a')}\n`, uuid('a').slice(1), SPELARE, 7];
  for (const falt of ['bolag', 'bord', 'dealer', 'runda']) {
    for (const varde of inteId.filter((id) => falt !== 'runda' || id !== null)) assert.equal(felet(provaBordsbild({ ...BILD, [falt]: varde })), `${falt} ska vara ett uuid med små bokstäver.`);
  }
  const inteReferens = [undefined, null, '', 'Provspelare 1', uuid('a'), uuid('a').replaceAll('-', ''), SPELARE.toUpperCase(), SPELARE.slice(1), `${SPELARE}a`, 7];
  for (const spelare of inteReferens) {
    assert.equal(felet(provaBordsbild(medPlats({ spelare }))), 'platser[0].spelare ska vara spelarens referens: 64 tecken, 0 till 9 och a till f.');
  }
});

test('fel form avvisas, med fältets namn först', () => {
  for (const inte of [null, undefined, 'bild', 7, [], [BILD]]) assert.equal(felet(provaBordsbild(inte)), 'Inte ett objekt.');
  const fel: [string, object][] = [
    ['version', { version: undefined }], ['version', { version: -1 }], ['version', { version: 1.5 }], ['version', { version: '7' }], ['version', { version: 2 ** 53 }],
    ['fas', { fas: undefined }], ['fas', { fas: 'dealer' }], ['fas', { fas: 'constructor' }], ['sprak', { sprak: undefined }], ['sprak', { sprak: 'de' }],
    ['valuta', { valuta: undefined }], ['valuta', { valuta: 'sek' }], ['valuta', { valuta: 'kronor' }], ['valuta', { valuta: ['SEK'] }],
    ['skickad', { skickad: undefined }], ['skickad', { skickad: Number.NaN }], ['skickad', { skickad: '2027-01-02' }], ['synligFran', { synligFran: undefined }],
    ['slut', { slut: undefined }], ['slut', { slut: 0 }], ['slut får inte vara före synligFran', { slut: NU - 51 }],
    ['runda är null medan insatserna är öppna', { runda: null }], ['runda är null medan insatserna är öppna', { ...BILDER.insatser, runda: RUNDA }],
    ['tur', { tur: undefined }], ['tur', { tur: 7 }], ['tur ska vara en plats med en hand', { tur: 3 }], ['tur ska vara en plats med en hand', { tur: 5, platser: [PLATS, { ...ANDRA, hander: [] }] }],
    ['tur finns bara i spelarens tur', { ...BILDER.dealerns_tur, tur: 2 }], ['tur finns bara i spelarens tur', { ...BILDER.insatser, tur: 2 }],
    ['Inga kort finns medan insatserna är öppna', { ...BILDER.insatser, dealerkort: ['A♣'] }], ['Inga kort finns medan insatserna är öppna', { ...BILDER.insatser, platser: BILD.platser }],
    ['dealerkort', { dealerkort: undefined }], ['dealerkort', { dealerkort: 'A♣' }], ['dealerkort', { ...BILDER.dealerns_tur, dealerkort: Array(22).fill('2♠') }],
    ['platser', { platser: undefined }], ['platser', { platser: {} }], ['platser', { platser: Array(8).fill(PLATS) }], ['platser[0]', { platser: [null] }],
    ['platser har samma plats två gånger', { platser: [PLATS, { ...PLATS, spelare: ANNAN }] }],
    ['platser[0].plats', medPlats({ plats: -1 })], ['platser[0].plats', medPlats({ plats: 7 })], ['platser[0].hander', medPlats({ hander: undefined })],
    ['platser[0].hander', medPlats({ hander: Array(5).fill(HAND) })], ['platser[0].hander har samma nr två gånger', medPlats({ hander: [HAND, HAND] })],
    ['platser[0].hander[0].nr', medHand({ nr: 0 })], ['platser[0].hander[0].nr', medHand({ nr: 5 })], ['platser[0].hander[0].kort är tom', medHand({ kort: [] })],
    ['platser[0].hander[0].kort', medHand({ kort: Array(22).fill('A♠') })],
  ];
  for (const [borjan, andring] of fel) assert.ok(felet(provaBordsbild({ ...BILD, ...andring })).startsWith(borjan), `${borjan}: ${JSON.stringify(andring)}`);
});

test('den största bilden som går att skicka ryms, och en byte över gränsen nekas', () => {
  const mest = Number.MAX_SAFE_INTEGER;
  const hander = [1, 2, 3, 4].map((nr) => ({ nr, kort: Array(21).fill('10♥'), utfall: 'forlorade' }));
  const historik = { senaste: Array(10).fill({ runda: RUNDA, utfall: 'forlorade', insats: mest, netto: -mest }), sittning: { hander: mest, netto: -mest } };
  // Fyra byte per tecken är det mesta ett namn kan ta.
  const stora = [0, 1, 2, 3, 4, 5, 6].map((plats) => ({ plats, spelare: SPELARE, namn: '🂡'.repeat(40), saldo: mest, insats: mest, hander, historik }));
  const bild = { ...BILDER.avgjord, version: mest, skickad: mest, synligFran: mest, slut: mest, dealerkort: Array(21).fill('10♥'), platser: stora };
  const text = JSON.stringify(bild);
  assert.equal(lasJson(text, STORSTA_BILD, provaBordsbild).ok, true, `${Buffer.byteLength(text)} byte`);
  // Gränsen räknas i byte: fylld med blanksteg blir kroppen större, men formen är densamma.
  const fylld = text + ' '.repeat(32_768 - Buffer.byteLength(text));
  assert.equal(lasJson(fylld, STORSTA_BILD, provaBordsbild).ok, true);
  assert.equal(felet(lasJson(`${fylld} `, STORSTA_BILD, provaBordsbild)), 'Större än 32768 byte.');
  assert.ok(fylld.length < 32_768, 'Färgerna tar fler byte än tecken, annars prövar fallet inte byte.');
  assert.equal(felet(lasJson('{"version":', STORSTA_BILD, provaBordsbild)), 'Inte JSON.');
});
