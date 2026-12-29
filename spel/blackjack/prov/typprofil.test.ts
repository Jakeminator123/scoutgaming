// Typprofilen för ren kod, tsconfig.ren.json. Klockan och Math.random hör till språket och fälls av verktyg/granser.ts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const PAKETET = join(import.meta.dirname, '..');
const TSC = join(createRequire(import.meta.url).resolve('typescript/package.json'), '../bin/tsc');
const tsc = (cwd: string, ...argument: string[]) => {
  const svar = spawnSync(process.execPath, [TSC, '--pretty', 'false', ...argument], { cwd, encoding: 'utf8' });
  return { kod: svar.status, text: svar.stdout + svar.stderr };
};
const skript = (fil: string): string => (JSON.parse(readFileSync(fil, 'utf8')) as { scripts: { typer: string } }).scripts.typer;

test('npm run typer i roten kör profilen på varje fil i karna och kontrakt', () => {
  assert.match(skript(join(PAKETET, '../../package.json')), /&& npm run typer --workspaces --if-present$/);
  const [program, ...argument] = skript(join(PAKETET, 'package.json')).split(' ');
  assert.equal(program, 'tsc');
  const svar = tsc(PAKETET, ...argument, '--listFilesOnly');
  assert.equal(svar.kod, 0, svar.text);
  const lasta = svar.text.replaceAll('\\', '/').split(/\r?\n/);
  for (const mapp of ['karna', 'kontrakt']) {
    for (const fil of readdirSync(join(PAKETET, mapp), { recursive: true, encoding: 'utf8' }).filter((namn) => namn.endsWith('.ts'))) {
      assert.ok(lasta.some((rad) => rad.endsWith(`spel/blackjack/${mapp}/${fil.replaceAll('\\', '/')}`)), `${mapp}/${fil} prövas inte`);
    }
  }
  assert.deepEqual(lasta.filter((rad) => /@types\/|\/lib\.dom/.test(rad)), [], 'typer för Node eller webbläsaren följer med');
});

test('profilen fäller Nodes moduler, miljön, klockans timer, nätet och webbläsaren, men inte ren kod', () => {
  const mapp = mkdtempSync(join(tmpdir(), 'typprofil-'));
  const fel = {
    modul: "import { readFileSync } from 'node:fs';\nexport const a = readFileSync;\n",
    slump: "import { randomInt } from 'node:crypto';\nexport const a = randomInt;\n",
    miljo: 'export const a = process.env;\n',
    buffert: "export const a = Buffer.from('a');\n",
    timer: 'export const a = setTimeout(() => {}, 1);\n',
    nat: "export const a = fetch('/x');\n",
    sidan: 'export const a = document.title;\n',
    fonstret: 'export const a = window.innerWidth;\n',
    lagret: "export const a = localStorage.getItem('a');\n",
  };
  try {
    writeFileSync(join(mapp, 'package.json'), '{ "type": "module" }');
    writeFileSync(join(mapp, 'tsconfig.json'), JSON.stringify({ extends: join(PAKETET, 'tsconfig.ren.json'), include: ['*.ts'] }));
    writeFileSync(join(mapp, 'ren.ts'), "import { createHash } from 'node:crypto';\nexport const a = (n: number) => createHash('sha256').update(String(Math.floor(n))).digest('hex');\n");
    assert.deepEqual(tsc(mapp, '-p', '.'), { kod: 0, text: '' });
    for (const [namn, kod] of Object.entries(fel)) writeFileSync(join(mapp, `${namn}.ts`), kod);
    const svar = tsc(mapp, '-p', '.');
    assert.notEqual(svar.kod, 0);
    const fallda = new Set([...svar.text.matchAll(/^(\w+)\.ts\(\d+,\d+\): error TS/gm)].map((traff) => traff[1]));
    assert.deepEqual([...fallda].sort(), Object.keys(fel).sort(), svar.text);
  } finally {
    rmSync(mapp, { recursive: true, force: true });
  }
});
