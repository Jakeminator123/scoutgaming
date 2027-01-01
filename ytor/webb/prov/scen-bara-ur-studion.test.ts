// En scen når ett bolag bara genom studions Lägg ut. Rutten som tar bort prövas mot en databas i prov/klick/startat/sidan/bolagsskrivning.test.ts.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const WEBBEN = join(import.meta.dirname, '..');

test('ingen fil i webben utom proven kan ge ett bolag en scen', () => {
  const kod = readdirSync(WEBBEN, { recursive: true, encoding: 'utf8' })
    .map((fil) => fil.replaceAll('\\', '/'))
    .filter((fil) => /\.tsx?$/.test(fil) && !/(?:^|\/)(?:node_modules|\.next|prov)\//.test(fil))
    .map((fil) => ({ fil, text: readFileSync(join(WEBBEN, fil), 'utf8') }));
  const namner = (ord: RegExp): string[] => kod.filter(({ text }) => ord.test(text)).map(({ fil }) => fil);
  // Den som tar bort finns, så sökningen läser rätt filer.
  assert.deepEqual(namner(/\baterkallaScen\b/), ['app/api/chef/bolag/[bolag]/scener/route.ts']);
  assert.deepEqual(namner(/\btilldelaScen\b|\boperator_scenes\b/), []);
});
