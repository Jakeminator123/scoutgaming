// Visar att korSteg, dörren som varje steg går genom, stänger nätet: node tjanster/dealerworker/python/prov/dorrprov.ts <mapp>
//
// Körs i avbilden av kedjan.ts. natprov.py prövar spärren i sig. Här startas ett steg som dealerworkern gör det, i byggets Python
// och i den som mäter personens bilder, och sedan samma fil utan dörren: går det inte då säger ett nej inget. Svaret är en rad JSON.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { textUr } from '../../steg.ts';
import { korSteg, PLATSER, stegetsStart } from '../kor.ts';

const [mapp] = process.argv.slice(2);
assert.ok(mapp, 'Skriv: node tjanster/dealerworker/python/prov/dorrprov.ts <mapp>');
// Från bygge/, som alla steg.
const steget = { skript: '../prov/dorrprov.py', argument: [], mapp, tid: 120_000 };
const { miljo } = stegetsStart(steget);
const miljoer = ['rigg', 'matning'] as const;
for (const python of miljoer) {
  const genomDorren: unknown = JSON.parse(await korSteg({ ...steget, python }));
  const utan: unknown = JSON.parse(await textUr({ program: PLATSER[python], argument: ['-I', '-B', join(import.meta.dirname, 'dorrprov.py')], miljo, mapp, tid: steget.tid }));
  assert.deepEqual(utan, { egen: 'gick', matning: 'gick' }, `${python}: en socket går inte att skapa utan spärren, så provet säger inget.`);
  assert.deepEqual(genomDorren, { egen: 'nekat', matning: 'nekat' }, `${python}: korSteg startade steget med nätet öppet.`);
}
console.log(JSON.stringify({ nekade: miljoer.length }));
