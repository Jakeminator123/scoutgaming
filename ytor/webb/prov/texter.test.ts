import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { hittaForbjudnaOrd } from '@scout/visning-utseende/ordlista';

const TEXTER = join(import.meta.dirname, '../texter');

/** Varje text i en textfil, med sin plats. En text som byggs av en funktion läses ur funktionens kod. */
function samlaTexter(varde: unknown, plats: string): { plats: string; text: string }[] {
  if (typeof varde === 'string') return [{ plats, text: varde }];
  if (typeof varde === 'function') return [{ plats, text: String(varde) }];
  if (typeof varde !== 'object' || varde === null) return [];
  return Object.entries(varde).flatMap(([namn, del]) => samlaTexter(del, `${plats}.${namn}`));
}

const brott = (texter: { plats: string; text: string }[]) =>
  texter.flatMap(({ plats, text }) => hittaForbjudnaOrd(text).map((ord) => `${plats}: ${ord}`));

test('ingen text på sidorna har ett tekniskt ord', async () => {
  const filer = readdirSync(TEXTER, { recursive: true, encoding: 'utf8' }).filter((fil) => fil.endsWith('.ts'));
  assert.ok(filer.length > 0, 'hittade inga textfiler');
  for (const fil of filer) {
    const texter = samlaTexter({ ...(await import(pathToFileURL(join(TEXTER, fil)).href)) }, fil);
    assert.ok(texter.length > 0, `${fil} har ingen text`);
    assert.deepEqual(brott(texter), []);
  }
});

test('ett tekniskt ord hittas i listor, i djupet och i funktioner', () => {
  const texter = samlaTexter(
    { sv: { rader: ['Spela', 'Din session är slut'] }, antal: (tal: number) => `${tal} kommandon`, nr: 3 },
    'exempel',
  );
  assert.deepEqual(
    brott(texter).map((rad) => rad.split(':')[0]),
    ['exempel.sv.rader.1', 'exempel.antal'],
  );
});
