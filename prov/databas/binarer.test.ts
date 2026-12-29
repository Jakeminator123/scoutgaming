import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import process from 'node:process';
import test, { type TestContext } from 'node:test';
import { hittaBinarer, lankaBibliotek, paketrot } from './binarer.ts';

function tomMapp(t: TestContext): string {
  const mapp = mkdtempSync(join(tmpdir(), 'scout-binarer-'));
  t.after(() => rmSync(mapp, { recursive: true, force: true }));
  return mapp;
}

test('programmen kommer ur npm-paketet för plattformen', () => {
  for (const fil of Object.values(hittaBinarer())) {
    assert.ok(existsSync(fil), fil);
    assert.ok(fil.includes(`node_modules${sep}@embedded-postgres${sep}`), fil);
  }
});

test('ett databasprogram gissas aldrig: okänd plattform, saknat paket och saknat program kastar', (t) => {
  assert.throws(() => paketrot('sunos-x64'), /ingen PostgreSQL för sunos-x64/);
  const mapp = tomMapp(t);
  assert.throws(() => paketrot('linux-x64', createRequire(join(mapp, 'x.js'))), /linux-x64 saknas\. Kör npm ci/);
  // En installerad PostgreSQL i PATH är ingen reserv.
  const fore = process.env.PATH;
  t.after(() => { process.env.PATH = fore; });
  mkdirSync(join(mapp, 'bin'));
  for (const namn of ['initdb', 'pg_ctl', 'postgres']) {
    writeFileSync(join(mapp, 'bin', namn), '', { mode: 0o755 });
    writeFileSync(join(mapp, 'bin', `${namn}.exe`), '');
  }
  process.env.PATH = join(mapp, 'bin');
  assert.throws(() => hittaBinarer(mapp), /initdb saknas i paketet/);
});

test('saknade länkar till biblioteken skapas ur paketets egen lista, också när en annan process hinner före', (t) => {
  const mapp = tomMapp(t);
  const lib = join(mapp, 'native', 'lib');
  mkdirSync(lib, { recursive: true });
  // Windows kräver en särskild rätt för länkar, så här skrivs bara ned vad som skulle länkas.
  const lankar: string[][] = [];
  const skriv = (mal: string, lank: string): void => void lankar.push([mal, lank]);
  lankaBibliotek(mapp, skriv); // utan lista finns inget att göra
  assert.deepEqual(lankar, []);
  writeFileSync(join(lib, 'libx.so.6.1'), '');
  writeFileSync(join(lib, 'libx.so'), '');
  writeFileSync(join(mapp, 'native', 'pg-symlinks.json'), JSON.stringify(
    ['libx.so', 'libx.so.6'].map((lank) => ({ source: 'native/lib/libx.so.6.1', target: `native/lib/${lank}` }))));
  lankaBibliotek(mapp, skriv);
  assert.deepEqual(lankar, [['libx.so.6.1', join(lib, 'libx.so.6')]]);
  const faller = (code: string) => () => { throw Object.assign(new Error(code), { code }); };
  lankaBibliotek(mapp, faller('EEXIST'));
  assert.throws(() => lankaBibliotek(mapp, faller('EPERM')), /EPERM/);
});
