// Raderna i spelklienter.ts mot speltyperna och mot mapparna i spel/. En ny speltyp ska inte gå att glömma här.
import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { SPELTYPER } from '@scout/grund-publicering/adress';
import { SPELKLIENTER } from '../spelklienter.ts';

const ROTEN = join(import.meta.dirname, '../../..');
const lasJson = (fil: string) => JSON.parse(readFileSync(join(ROTEN, fil), 'utf8')) as { name: string; exports?: Record<string, string>; dependencies?: Record<string, string> };
/** Mapparna spel/<typ>/klient, med namnet på typen. */
const klienter = globSync('spel/*/klient/package.json', { cwd: ROTEN }).map((fil) => ({
  typ: fil.split(/[\\/]/)[1]!, mapp: dirname(fil), paket: lasJson(fil),
}));

test('varje speltyp har en rad, och varje rad en speltyp', () => {
  assert.deepEqual(Object.keys(SPELKLIENTER).sort(), [...SPELTYPER].sort());
});

test('varje rad har en klientmapp, och varje klientmapp en rad som hämtar just den', () => {
  assert.deepEqual(klienter.map(({ typ }) => typ).sort(), Object.keys(SPELKLIENTER).sort());
  const kod = readFileSync(join(ROTEN, 'ytor/webb/spelklienter.ts'), 'utf8');
  const beroenden = lasJson('ytor/webb/package.json').dependencies ?? {};
  for (const { typ, mapp, paket } of klienter) {
    // Hämtas klienten direkt följer varje spel med på varje bord.
    assert.match(kod, new RegExp(`${typ}: lazy\\(\\(\\) => import\\('${paket.name}/spelbord'\\)`), typ);
    assert.ok(paket.name in beroenden, `${paket.name} saknas i webbens package.json`);
    assert.ok(existsSync(join(ROTEN, mapp, paket.exports?.['./spelbord'] ?? 'saknas')), `${paket.name} har ingen dörr ./spelbord`);
  }
});
