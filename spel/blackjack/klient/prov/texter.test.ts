// Varje kod och skäl som servern kan stänga med har en text på båda språken. Typen fäller en som saknas i TEXTER.
// Koderna för stängningen är tal i serverns källtext, så de läses därifrån.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { hittaForbjudnaOrd } from '@scout/visning-utseende/ordlista';
import { AVBROTTSKODER } from '../anslutning.ts';
import { TEXTER } from '../texter.ts';

const SPRAK = ['sv', 'en'] as const;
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
      assert.match(text, /^\p{Lu}.*\p{L}/u, `${sprak}${vag}`);
      assert.deepEqual(hittaForbjudnaOrd(text), [], `${sprak}${vag}`);
      assert.ok(!/\d|_/.test(text), `${sprak}${vag} visar en kod`);
    }
  }
});

test('språken har samma texter, och ingen är glömd på svenska', () => {
  const [sv, en] = SPRAK.map((sprak) => allaTexter(TEXTER[sprak]));
  assert.deepEqual(en!.map(([vag]) => vag), sv!.map(([vag]) => vag));
  assert.deepEqual(en!.filter(([, text], i) => text === sv![i]![1]), []);
});

test('bara den utloggade skickas till inloggningen', () => {
  for (const sprak of SPRAK) assert.deepEqual(Object.entries(TEXTER[sprak].stangt).filter(([, { vag }]) => vag === 'loggaIn').map(([skal]) => skal), ['utloggad']);
});
