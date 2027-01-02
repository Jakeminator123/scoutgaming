import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

const mapp = new URL('../', import.meta.url);
const stil = readFileSync(new URL('stil.css', mapp), 'utf8');
const { dependencies } = JSON.parse(readFileSync(new URL('package.json', mapp), 'utf8')) as { dependencies: Record<string, string> };
const hitta = createRequire(import.meta.url);

/** Typsnitten som stilfilen lämnar ut: namnet, paketet och filen. */
const UTLAMNADE = [...stil.matchAll(/@font-face \{\s*font-family: '([^']+)';[^}]*?src: url\('(@[a-z-]+\/[a-z-]+)\/(files\/[a-z-]+\.woff2)'\)/g)].map(
  ([, namn = '', paket = '', fil = '']) => ({ namn, paket, fil }),
);

test('varje typsnitt är ett paket med en låst version, och bara den latinska delen läses', () => {
  assert.equal(UTLAMNADE.length, stil.split('@font-face').length - 1, 'ett @font-face har en annan form än de andra');
  assert.ok(UTLAMNADE.length > 0, 'stil.css lämnar inte ut något typsnitt');
  for (const { namn, paket, fil } of UTLAMNADE) {
    assert.match(dependencies[paket] ?? '', /^\d+\.\d+\.\d+$/, `${namn}: ${paket} saknas i package.json eller har ingen låst version`);
    assert.match(fil, /^files\/[a-z-]+-latin-wght-normal\.woff2$/, `${namn}: ${fil} är inte den latinska delen`);
    assert.ok(existsSync(join(dirname(hitta.resolve(`${paket}/package.json`)), fil)), `${namn}: ${paket} har ingen fil ${fil}`);
  }
});

test('varje typsnittsklass börjar på ett typsnitt som stilfilen lämnar ut', () => {
  const klasser = new Map([...stil.matchAll(/^ {2}--font-([a-z]+): '([^']+)'/gm)].map(([, klass = '', forst = '']) => [klass, forst]));
  assert.deepEqual([...klasser.keys()], ['rubrik', 'text', 'tal', 'tryck']);
  const namn = new Set(UTLAMNADE.map((ett) => ett.namn));
  for (const [klass, forst] of klasser) assert.ok(namn.has(forst), `font-${klass} börjar på ${forst}, som stil.css inte lämnar ut`);
  // Scenen ritar bordets tryck med samma namn, i visning/scen3d/tryck.ts. Byts det här ska det bytas där.
  assert.equal(klasser.get('tryck'), 'Big Shoulders Variable');
});
