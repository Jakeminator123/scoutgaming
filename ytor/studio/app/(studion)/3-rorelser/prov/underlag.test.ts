// Det som kartan skickar till webbläsaren, och vem som läser listan.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { STADIER } from '../karta.ts';
import { kartunderlag } from '../underlag.ts';

const STUDION = join(import.meta.dirname, '../../../..');

/** Alla texter och alla fältnamn, var de än ligger. */
function samla(varde: unknown): { texter: string[]; falt: string[] } {
  if (typeof varde === 'string') return { texter: [varde], falt: [] };
  if (typeof varde !== 'object' || varde === null) return { texter: [], falt: [] };
  const under = Object.values(varde).map(samla);
  return { texter: under.flatMap(({ texter }) => texter), falt: [...(Array.isArray(varde) ? [] : Object.keys(varde)), ...under.flatMap(({ falt }) => falt)] };
}

test('inget avtryck, segment, kategori eller mapp skickas, och varje film utan handling är med', () => {
  const underlag = kartunderlag();
  const { texter, falt } = samla(underlag);
  const [skickat, namnen] = [new Set(texter), new Set(falt)];
  // En kategori heter som ett stadium, så det ordet säger inget. Fältnamnet prövas nedanför.
  const stadier: readonly string[] = STADIER;
  const hemligt = LISTA.rader.flatMap(({ avtryck, segment, kategori, mapp, ur }) => [avtryck, ...segment, kategori, mapp, ...(ur ? [ur] : [])])
    .filter((text) => !stadier.includes(text));
  assert.ok(hemligt.length > 0);
  // Felet säger bara hur många, aldrig vad.
  assert.equal(hemligt.filter((text) => skickat.has(text)).length, 0);
  assert.deepEqual(['avtryck', 'segment', 'kategori', 'mapp', 'kedja', 'version'].filter((namn) => namnen.has(namn)), []);
  assert.doesNotMatch(JSON.stringify(underlag), /[0-9a-f]{12}/);
  assert.ok(underlag.utanRuta.length === LISTA.rader.filter(({ handling }) => handling === undefined).length);
  assert.ok(underlag.utanRuta.every(({ ms }) => ms > 0));
});

test('bara page.tsx läser underlaget, och ingen annan fil i studion läser listan eller standard-1', () => {
  const filer = ['app', 'delar', 'texter'].flatMap((mapp) =>
    readdirSync(join(STUDION, mapp), { recursive: true, encoding: 'utf8' }).map((fil) => join(mapp, fil).replaceAll('\\', '/')))
    .filter((fil) => /\.tsx?$/.test(fil) && !fil.includes('/prov/'));
  const laser = (monster: RegExp) => filer.filter((fil) => monster.test(readFileSync(join(STUDION, fil), 'utf8')));
  const har = 'app/(studion)/3-rorelser';
  assert.deepEqual(laser(/^import (?!type )[^;]*(?:rorelser\/paket\/lista|blackjack\/standard-1)'/m), [`${har}/underlag.ts`]);
  assert.deepEqual(laser(/^import (?!type )[^;]*\/underlag\.ts'/m).filter((fil) => ![`${har}/page.tsx`, 'app/(studion)/4-gra-studio/page.tsx'].includes(fil)), []);
});
