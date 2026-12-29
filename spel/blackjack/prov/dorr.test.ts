// Paketets dörr: bara kontraktet släpps ut. Kärnan känner skons ordning och får aldrig nås utifrån.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const KONTRAKT = ['granser', 'gransnivaer', 'lage', 'tider'];
const paket = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  name: string;
  exports: Record<string, string>;
};

test('paketet släpper ut de fyra kontraktsfilerna och inget annat', () => {
  assert.deepEqual(paket.exports, Object.fromEntries(KONTRAKT.map((namn) => [`./kontrakt/${namn}`, `./kontrakt/${namn}.ts`])));
  for (const namn of KONTRAKT) {
    const adress = import.meta.resolve(`${paket.name}/kontrakt/${namn}`);
    assert.equal(adress, new URL(`../kontrakt/${namn}.ts`, import.meta.url).href);
    assert.ok(existsSync(new URL(adress)), `${namn}.ts finns inte`);
  }
});

test('kärnan går inte att nå genom dörren', () => {
  for (const vag of ['', '/karna/regler', '/karna/regler.ts', '/karna/skobevis', '/kontrakt/lage.ts', '/package.json']) {
    assert.throws(() => import.meta.resolve(paket.name + vag), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' }, vag);
  }
});
