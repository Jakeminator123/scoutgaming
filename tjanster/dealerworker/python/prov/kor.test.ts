// Dörren till byggkedjan, utan avbilden: hur ett steg startas, och vad som nekas. Att korSteg verkligen stänger nätet
// (dorrprov.ts) och att steget bygger en docka prövar kedjan.ts i avbilden.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { byggKroppen, korSteg, lasKroppen, PLATSER, stegetsStart } from '../kor.ts';
import { DELAR } from '../regler.ts';

const PYTHON = join(import.meta.dirname, '..');
const mappen = (t: TestContext): string => {
  const mapp = mkdtempSync(join(tmpdir(), 'scout-kor-'));
  t.after(() => rmSync(mapp, { recursive: true, force: true, maxRetries: 5 }));
  return mapp;
};

test('varje steg startas av programmet som stänger nätet, och inget annat startas först', () => {
  for (const { till } of Object.values(DELAR).flat().filter(({ till: fil }) => fil.startsWith('bygge/'))) {
    const skript = till.slice('bygge/'.length);
    const { program, argument, miljo } = stegetsStart({ skript, argument: ['--ett', 'två'] });
    assert.equal(program, PLATSER.rigg);
    const nat = argument.findIndex((en) => !en.startsWith('-') && en !== 'utf8');
    assert.equal(argument[nat], join(PYTHON, 'utan_nat.py'));
    assert.ok(existsSync(argument[nat]!));
    // Efter spärren kommer hela kommandot som ska köras, med samma flaggor: -I läser varken miljön eller mappen, och -B skriver inget bredvid koden.
    assert.deepEqual(argument.slice(nat + 1), [PLATSER.rigg, ...argument.slice(0, nat), join(PYTHON, 'bygge', skript), '--ett', 'två']);
    for (const flagga of ['-I', '-B']) assert.ok(argument.slice(0, nat).includes(flagga), flagga);
    assert.ok(existsSync(join(PYTHON, 'bygge', skript)), skript);
    assert.deepEqual(Object.keys(miljo).sort(), ['BLENDER_EXE', 'MATMODELLER', 'MATNINGENS_PYTHON', 'OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS', 'PYTHONDONTWRITEBYTECODE', 'PYTHONUTF8']);
    assert.equal(miljo['MATNINGENS_PYTHON'], PLATSER.matning);
    assert.ok(Number(miljo['OMP_NUM_THREADS']) >= 1 && Number(miljo['OMP_NUM_THREADS']) <= 2);
  }
});

test('en beteckning som inte är ett id nekas innan något startas', async (t) => {
  const mapp = mappen(t);
  for (const beteckning of ['', 'Med Mellanslag', 'åäö', '../ut', '-a', 'a--b', 'a'.repeat(65)]) {
    await assert.rejects(byggKroppen({ yta: join(mapp, 'yta.glb'), ut: join(mapp, 'ut'), beteckning, mapp }), /Beteckningen ska vara ett id/, beteckning);
  }
});

test('ett redan avbrutet steg startar inte, också genom byggKroppen', async (t) => {
  const mapp = mappen(t);
  const avbryt = AbortSignal.abort();
  // Skälet ska stå med: utan avbilden saknas programmet, så ett steg som aldrig fick signalen faller också.
  const avbrutet = { name: 'Stegfel', skal: 'avbrutet' };
  await assert.rejects(korSteg({ skript: 'lokalt.py', argument: [], mapp, avbryt }), avbrutet);
  await assert.rejects(byggKroppen({ yta: join(mapp, 'yta.glb'), ut: join(mapp, 'ut'), beteckning: 'provdocka', mapp, avbryt }), avbrutet);
});

test('ett kvitto som inte stämmer med sin modell nekas', async (t) => {
  const mapp = mappen(t);
  const modell = Buffer.from('en påhittad modell');
  const kvitto = { modell: 'grundperson.glb', sha256: createHash('sha256').update(modell).digest('hex'), leder: 3, ansiktsformer: 2 };
  const skriv = (mer: object = {}, oga: unknown = [0, 1.6, 0.1]): void => {
    writeFileSync(join(mapp, 'grundperson.glb'), modell);
    writeFileSync(join(mapp, 'grundperson.json'), JSON.stringify({ ...kvitto, ...mer }));
    writeFileSync(join(mapp, 'ogonpunkt.json'), JSON.stringify({ eye_pivot_mesh: oga }));
  };
  skriv();
  assert.deepEqual(await lasKroppen(mapp), { modell: join(mapp, 'grundperson.glb'), sha256: kvitto.sha256, leder: 3, ansiktsformer: 2, oga: [0, 1.6, 0.1] });
  const nekas = (): Promise<void> => assert.rejects(lasKroppen(mapp), /kvitto som inte stämmer/);
  for (const mer of [{ modell: 'annan.glb' }, { sha256: 'a'.repeat(64) }, { sha256: null }, { leder: 0 }, { ansiktsformer: '2' }]) {
    skriv(mer);
    await nekas();
  }
  for (const oga of [null, [0, 1], [0, 1, null]]) {
    skriv({}, oga);
    await nekas();
  }
  skriv();
  writeFileSync(join(mapp, 'grundperson.glb'), 'en halv modell');
  await nekas();
});
