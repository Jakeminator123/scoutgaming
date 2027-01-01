// Paketets dörr: kontraktet och spelbordet släpps ut. Kärnan känner skons ordning och får aldrig nås utifrån.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const KONTRAKT = ['ateranslutning', 'granser', 'gransnivaer', 'hand', 'handelser', 'handlingar', 'kommandon', 'lage', 'skoredovisning', 'tider', 'onskan'];
/**
 * Aldrig för webbläsaren: granser.json vaktar det. Bordet är för spelservern och publiceringen, provhanden för studion och provsidan.
 * Spelversionen är för den som bara prövar talen, som studion: den når aldrig plånboken.
 */
const SPELBORD = {
  './spelbord': './spelbord/index.ts', './spelbord/provhand': './spelbord/provhand.ts', './spelbord/spelversion': './spelbord/spelversion.ts',
};
const paket = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  name: string;
  exports: Record<string, string>;
};

test('paketet släpper ut kontraktsfilerna, spelbordet och inget annat', () => {
  const kontrakt = Object.fromEntries(KONTRAKT.map((namn) => [`./kontrakt/${namn}`, `./kontrakt/${namn}.ts`]));
  assert.deepEqual(paket.exports, { ...kontrakt, ...SPELBORD });
  for (const [dorr, fil] of Object.entries(SPELBORD)) {
    const adress = import.meta.resolve(paket.name + dorr.slice(1));
    assert.equal(adress, new URL(`.${fil}`, import.meta.url).href);
    assert.ok(existsSync(new URL(adress)), `${fil} finns inte`);
  }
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

test('ingen av spelbordets andra filer går att nå genom dörren', () => {
  const filer = readdirSync(new URL('../spelbord/', import.meta.url)).filter((namn) => namn.endsWith('.ts'));
  assert.ok(filer.includes('koordinator.ts') && filer.includes('typer.ts'), 'spelbordet hittades inte');
  for (const fil of filer) {
    for (const vag of [`/spelbord/${fil}`, `/spelbord/${fil.replace(/\.ts$/, '')}`]) if (!Object.hasOwn(SPELBORD, `.${vag}`)) nekas(vag);
  }
});
