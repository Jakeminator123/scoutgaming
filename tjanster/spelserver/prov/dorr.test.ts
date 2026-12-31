// Paketets enda dörr: exakt skapaSpelserver, och ingen inre fil.
import assert from 'node:assert/strict';
import { globSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import * as dorr from '@scout/tjanster-spelserver';

const PAKET = '@scout/tjanster-spelserver';

test('dörren släpper ut exakt skapaSpelserver', () => {
  assert.deepEqual(Object.keys(dorr), ['skapaSpelserver']);
  assert.equal(import.meta.resolve(PAKET), new URL('../server.ts', import.meta.url).href);
});

test('ingen annan fil går att nå utifrån', () => {
  const inre = globSync(['*.ts', 'kanal/*.ts'], { cwd: fileURLToPath(new URL('..', import.meta.url)) }).map((fil) => fil.replaceAll('\\', '/'));
  assert.ok(inre.includes('server.ts') && inre.includes('kanal/tilltrade.ts'), 'paketets filer hittades inte');
  for (const vag of [...inre.flatMap((fil) => [fil, fil.replace(/\.ts$/, '')]), 'package.json', 'prov/hjalp.ts']) {
    assert.throws(() => import.meta.resolve(`${PAKET}/${vag}`), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' }, vag);
  }
});
