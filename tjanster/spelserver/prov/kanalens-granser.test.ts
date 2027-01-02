// Gränserna inne i spelservern, prövade på koden: kanalen känner ingen speltyp, varje rutt är skyddad() eller oppen(), och
// bara server.ts öppnar en server. Första provet visar att reglerna faller på det de ska fånga.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { test } from 'node:test';
import { rutter } from '../rutter.ts';
import { latsadKanaltjanst } from './hjalp.ts';

const ROT = new URL('../', import.meta.url);
/** Tjänstens egna filer, utan proven. Vägen räknas från tjänstens mapp. */
const FILER = readdirSync(ROT, { recursive: true, encoding: 'utf8' })
  .map((vag) => vag.replaceAll('\\', '/'))
  .filter((vag) => vag.endsWith('.ts') && !/^(?:prov|node_modules)\//.test(vag))
  .sort();
const kallan = (vag: string): string => readFileSync(new URL(vag, ROT), 'utf8');

/** Det som körs: rena typimporter är borta, precis som när Node läser filen. */
const koden = (kalla: string): string => stripTypeScriptTypes(kalla).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
/** Modulerna som koden läser, också med export och import(). */
const laser = (kalla: string): string[] => {
  const kod = koden(kalla);
  return [/\bfrom\s*(['"])(.+?)\1/g, /\bimport\s*\(?\s*(['"`])(.+?)\1/g].flatMap((form) => [...kod.matchAll(form)].map((traff) => traff[2]!));
};
const speltyper = (kalla: string): string[] => laser(kalla).filter((modul) => /^@scout\/spel-|(?:^|\/)spel\//.test(modul));
/** Raderna i rutter.ts som inte går genom någon av de två dörrarna. */
const oskyddade = (kalla: string): string[] =>
  [...koden(kalla).matchAll(/\bverk\s*(?::\s*(\w*\(?)|[,}])/g)].map(([, dorr]) => dorr ?? '').filter((dorr) => dorr !== 'skyddad(' && dorr !== 'oppen(');
const oppnarServer = (kalla: string): boolean => /\bcreate(?:Secure)?Server\s*\(/.test(koden(kalla));

test('reglerna faller på det de ska fånga', () => {
  assert.deepEqual(speltyper("import type { Felkod } from '@scout/spel-blackjack/kontrakt/kommandon';\n// import { x } from '@scout/spel-a';"), []);
  for (const rad of [
    "import { tolkaKommando } from '@scout/spel-blackjack/kontrakt/kommandon';", "import { type Felkod, FELKODER } from '@scout/spel-blackjack/x';",
    "import '@scout/spel-blackjack';", "export { synligtLage } from '@scout/spel-blackjack/kontrakt/lage';", "const a = await import('@scout/spel-roulette');",
    "import { skapaKoordinator } from '../../../spel/blackjack/spelbord/index.ts';",
  ]) assert.equal(speltyper(rad).length, 1, rad);
  assert.deepEqual(oskyddade('const a = { verk: skyddad(kanal, krav, gor) }; const b = { verk: oppen(gor) };'), []);
  for (const rad of ['({ verk: svara(tjanst) })', '({ verk: async () => svar })', '({ slag, verk })', '({ verk: skyddade })']) {
    assert.equal(oskyddade(rad).length, 1, rad);
  }
  assert.ok(oppnarServer('http.createServer((fraga, ut) => {});') && !oppnarServer('// createServer(\n/** createServer( */'));
});

test('bara spellista.ts läser kod ur en speltyp, och kanalen når den bara genom värdet', () => {
  assert.ok(FILER.includes('kanal/tjanst.ts') && FILER.includes('rutter.ts'), 'provet läser rätt mapp');
  assert.deepEqual(FILER.filter((vag) => speltyper(kallan(vag)).length > 0), ['spellista.ts']);
  const kanalen = FILER.filter((vag) => vag.startsWith('kanal/') || ['typer.ts', 'skobevis.ts'].includes(vag));
  assert.deepEqual(kanalen.filter((vag) => laser(kallan(vag)).some((modul) => modul.endsWith('/spellista.ts'))), []);
});

test('varje rutt är skapad med skyddad() eller oppen(), och bara hälsan och versionen är öppna', () => {
  const kalla = kallan('rutter.ts');
  assert.deepEqual(oskyddade(kalla), []);
  // Varje rad står i filen, så att ingen byggs på ett annat sätt.
  const rader = [...koden(kalla).matchAll(/slag:\s*'(\w+)',\s*verk:\s*(\w+)\(/g)].map(([, slag, dorr]) => [slag, dorr]);
  assert.deepEqual(rader, [['halsa', 'oppen'], ['version', 'oppen'], ['kommando', 'skyddad'], ['skobevis', 'skyddad'], ['bolagsbevis', 'skyddad'], ['bocker', 'skyddad']]);
  assert.deepEqual(rutter(latsadKanaltjanst()).map(({ slag }) => slag), rader.map(([slag]) => slag));
});

test('bara server.ts öppnar en server', () => {
  assert.deepEqual(FILER.filter((vag) => oppnarServer(kallan(vag))), ['server.ts']);
});
