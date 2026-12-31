import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { SAMTYCKESTEXT } from '@scout/innehall-personer/samtyckestext';
import { hittaForbjudnaOrd } from '@scout/visning-utseende/ordlista';
import { STEG } from '../steg.ts';
import { studio } from '../texter/studio.ts';

const TEXTER = join(import.meta.dirname, '../texter');

/** Varje text i en textfil, med sin plats. En text som byggs av en funktion läses ur funktionens kod. */
function samlaTexter(varde: unknown, plats: string): { plats: string; text: string }[] {
  if (typeof varde === 'string') return [{ plats, text: varde }];
  if (typeof varde === 'function') return [{ plats, text: String(varde) }];
  if (typeof varde !== 'object' || varde === null) return [];
  return Object.entries(varde).flatMap(([namn, del]) => samlaTexter(del, `${plats}.${namn}`));
}

const brott = (texter: { plats: string; text: string }[]) =>
  texter.flatMap(({ plats, text }) => hittaForbjudnaOrd(text, 'studio').map((ord) => `${plats}: ${ord}`));

const filer = readdirSync(TEXTER, { recursive: true, encoding: 'utf8' }).filter((fil) => fil.endsWith('.ts'));
const texter = (await Promise.all(filer.map(async (fil) => samlaTexter({ ...(await import(pathToFileURL(join(TEXTER, fil)).href)) }, fil)))).flat();

test('ingen text i studion har ett tekniskt ord', () => {
  assert.ok(texter.length > STEG.length, 'hittade nästan inga texter');
  assert.deepEqual(brott(texter), []);
  // Personen läser den på steg 1, men den ligger i innehall/personer. Koden för den är inget ord på skärmen.
  assert.deepEqual(brott(samlaTexter(SAMTYCKESTEXT.stycken, 'samtyckestexten')), []);
});

test('varje steg säger vad man gör, lämnar in och får ut, och när det byggs', () => {
  for (const { id } of STEG) {
    const { gor, lamnar, ut, byggs } = studio.steg[id];
    for (const text of [gor, lamnar, ut]) assert.match(text, /^\p{Lu}.+\.$/u, id);
    // Vad som kommer står först, och planens egen beteckning sist.
    assert.match(byggs, /^Kommer (?:i nästa del av|senare i) bygget: [\p{L} ]+ \((?:\d[a-z]|etapp 6)\)\./u, id);
  }
});

test('ett tekniskt ord hittas i listor, i djupet och i funktioner, men studions egna ord går', () => {
  const exempel = samlaTexter({ rader: ['Välj tagning och ankare', 'Din session är slut'], antal: (tal: number) => `${tal} kommandon` }, 'exempel');
  assert.deepEqual(brott(exempel).map((rad) => rad.split(':')[0]), ['exempel.rader.1', 'exempel.antal']);
});
