// Paketets dörr: bara kontraktet släpps ut. Kärnan känner skons ordning och får aldrig nås utifrån.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

// Steg 6 lägger till kontraktsfilerna ateranslutning, handelser, kommandon och skoredovisning, och dörren ./spelbord för
// spelservern. Raderna i exports och i listan ändras då i samma commit. Kärnan får aldrig en rad.
const KONTRAKT = ['granser', 'gransnivaer', 'lage', 'tider', 'hand', 'handlingar'];
const paket = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  name: string;
  exports: Record<string, string>;
};

test('paketet släpper ut kontraktsfilerna och inget annat', () => {
  assert.deepEqual(paket.exports, Object.fromEntries(KONTRAKT.map((namn) => [`./kontrakt/${namn}`, `./kontrakt/${namn}.ts`])));
  for (const namn of KONTRAKT) {
    const adress = import.meta.resolve(`${paket.name}/kontrakt/${namn}`);
    assert.equal(adress, new URL(`../kontrakt/${namn}.ts`, import.meta.url).href);
    assert.ok(existsSync(new URL(adress)), `${namn}.ts finns inte`);
  }
});

const nekas = (vag: string): void =>
  assert.throws(() => import.meta.resolve(paket.name + vag), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' }, vag);

test('ingen fil i kärnan går att nå genom dörren', () => {
  const filer = readdirSync(new URL('../karna/', import.meta.url)).filter((namn) => namn.endsWith('.ts'));
  assert.ok(filer.includes('regler.ts') && filer.includes('skobevis.ts'), 'kärnan hittades inte');
  for (const fil of filer) for (const vag of [`/karna/${fil}`, `/karna/${fil.replace(/\.ts$/, '')}`]) nekas(vag);
  nekas('/karna');
});

test('dörren har ingen huvudingång, inga filslut och ingen package.json', () => {
  for (const vag of ['', '/kontrakt/lage.ts', '/package.json']) nekas(vag);
});
