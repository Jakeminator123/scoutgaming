// Varje kod och skäl som servern kan stänga med har en text på båda språken. Typen fäller en som saknas i TEXTER.
// Koderna för stängningen är tal i serverns källtext, så de läses därifrån.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FELKODER } from '@scout/spel-blackjack/kontrakt/kommandon';
import { hittaForbjudnaOrd } from '@scout/visning-utseende/ordlista';
import { AVBROTTSKODER } from '../anslutning.ts';
import { type Bordstexter, feltext, TEXTER } from '../texter.ts';

const SPRAK = ['sv', 'en'] as const;
/** Spelets eget namn är samma på båda språken, och pausens längd är ett tal. Ingen annan text får ha en siffra. */
const NAMN = '.fler.tp', MED_TAL: ReadonlySet<string> = new Set([NAMN, '.filten.betalar', '.filten.stannar', '.mer.paus', '.paus.fraga']);
/** Orden där ett belopp, en tid eller en hand sätts in. */
const medInsatt = ({ mer, paus, forsakring, delning, sidoutfall }: Bordstexter): string[] => [
  mer.fyllPa('X'), paus.till('X'), forsakring.kostar('X'), delning.hand(2), delning.paRuta('X', 2), ...(['vinst', 'lika', 'forlust'] as const).map((utfall) => sidoutfall('X', utfall, 'Y')),
];
/** Varje text i trädet, med vägen dit. vag är ett val och ingen text. */
const allaTexter = (varde: unknown, vag = ''): [string, string][] =>
  typeof varde === 'string' ? [[vag, varde]] : Object.entries(varde as object).filter(([namn]) => namn !== 'vag').flatMap(([namn, del]) => allaTexter(del, `${vag}.${namn}`));

/** Talen som kan vara en stängningskod. Kommentarer räknas inte, och inte ett tal som koden bara jämförs med. */
function stangningskoder(fil: string): number[] {
  const kod = readFileSync(new URL(`../../../../${fil}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const skickade = kod.replace(/[=<>]=\s*1\d{3}\b|\[[\d, ]+\]\.includes/g, '');
  return [...new Set(skickade.match(/(?<![\w.])1\d{3}(?!\w)/g))].map(Number);
}

test('varje stängningskod i spelserverns och kanalens källtext har en text', () => {
  for (const [fil, minst] of [['tjanster/spelserver/kanal/anslutning.ts', [1008, 1011, 1012, 1013]], ['tjanster/realtidskanal/brygga.ts', [1001, 1008, 1011, 1012, 1013]]] as const) {
    const funna = stangningskoder(fil);
    for (const kod of minst) assert.ok(funna.includes(kod), `${kod} hittas inte längre i ${fil}. Läser provet rätt fil?`);
    assert.deepEqual(funna.filter((kod) => kod !== 1008 && !AVBROTTSKODER.some((en) => en === kod)), [], `${fil} stänger med en kod utan text`);
  }
});

test('ingen text är tom, bär en kod eller har ett ord som ingen ska behöva läsa', () => {
  for (const sprak of SPRAK) {
    const texter = allaTexter(TEXTER[sprak]);
    assert.ok(texter.length > 30);
    for (const [vag, text] of texter) {
      if (vag !== NAMN) assert.match(text, /^\p{Lu}.*\p{L}/u, `${sprak}${vag}`);
      assert.deepEqual(hittaForbjudnaOrd(text), [], `${sprak}${vag}`);
      assert.equal(/\d|_/.test(text), MED_TAL.has(vag), `${sprak}${vag} visar en kod`);
    }
    for (const text of medInsatt(TEXTER[sprak])) assert.deepEqual(hittaForbjudnaOrd(text), [], text);
    // Spelpaus är namnet på det nationella registret. Pausen här gäller bara vårt spel.
    assert.doesNotMatch(JSON.stringify([texter, medInsatt(TEXTER[sprak])]), /spelpaus/i);
  }
});

test('språken har samma texter, och ingen är glömd på svenska', () => {
  const [sv, en] = SPRAK.map((sprak) => allaTexter(TEXTER[sprak]));
  assert.deepEqual(en!.map(([vag]) => vag), sv!.map(([vag]) => vag));
  assert.deepEqual(en!.filter(([, text], i) => text === sv![i]![1]).map(([vag]) => vag), [NAMN]);
  assert.deepEqual(medInsatt(TEXTER.sv), [
    'Fyll på X', 'Du har paus till X', 'Det kostar X', 'Hand 2', 'X, hand 2', 'X: vinst Y.', 'X: lika.', 'X: förlust Y.',
  ]);
});

test('bara den utloggade skickas till inloggningen', () => {
  for (const sprak of SPRAK) assert.deepEqual(Object.entries(TEXTER[sprak].stangt).filter(([, { vag }]) => vag === 'loggaIn').map(([skal]) => skal), ['utloggad']);
});

test('varje kort har ett eget namn på båda språken', () => {
  const { sv, en } = TEXTER;
  assert.deepEqual([sv.kort.namn({ r: '7', s: '♦' }), sv.kort.namn({ r: 'Q', s: '♥' }), sv.kort.vant], ['Ruter 7', 'Hjärter dam', 'Vänt kort']);
  assert.deepEqual([en.kort.namn({ r: '7', s: '♦' }), en.kort.namn({ r: 'Q', s: '♥' }), en.kort.vant], ['7 of diamonds', 'Queen of hearts', 'Face-down card']);
  const valorer = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'] as const;
  for (const { kort } of [sv, en]) {
    const namn = (['♠', '♥', '♦', '♣'] as const).flatMap((s) => valorer.map((r) => kort.namn({ r, s })));
    assert.equal(new Set(namn).size, 52);
    assert.ok(namn.every((ett) => !/undefined|\b[AKQJ]\b/.test(ett)));
  }
});

test('varje kod i FELKODER har en egen text på båda språken, och ingen text är över', () => {
  // Typen fäller en kod som saknas. Provet fäller en som finns men är tom, eller som lånar texten för en okänd kod.
  for (const sprak of SPRAK) {
    assert.deepEqual(Object.keys(TEXTER[sprak].fel).sort(), Object.keys(FELKODER).sort());
    for (const kod of Object.keys(FELKODER)) {
      const text = feltext(kod, sprak);
      assert.match(text, /^\p{Lu}.+\.$/u, `${sprak}.${kod}`);
      assert.notEqual(text, TEXTER[sprak].okantFel, `${sprak}.${kod}`);
    }
  }
});

test('en okänd kod ger en vanlig text och visas aldrig', () => {
  for (const kod of ['NY_KOD', '', 'toString', '__proto__', 'constructor', 'limits']) {
    assert.deepEqual(SPRAK.map((sprak) => feltext(kod, sprak)), ['Något gick fel. Försök igen.', 'Something went wrong. Try again.'], kod);
  }
});
