import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { type LokaltBrev, skapaBrevlada } from './brevladan.ts';
import { rensadMiljo, startaProcess } from './databasen.ts';

const VAG = 'http://localhost:4440/logga-in/valj-losenord';
const BREV: LokaltBrev = { typ: 'lokalt-brev', till: 'bolag@prov.test', adress: `${VAG}?t=${'a'.repeat(43)}` };

test('ett brev läggs i lådan och visas en gång, och utan visa stannar det i minnet', (t) => {
  const utskrift = [t.mock.method(console, 'log', () => {}), t.mock.method(console, 'error', () => {})];
  const visade: LokaltBrev[] = [];
  const medVisa = skapaBrevlada((brev) => visade.push(brev));
  const utanVisa = skapaBrevlada();
  for (const lada of [medVisa, utanVisa]) {
    lada.taEmot(BREV);
    assert.deepEqual(lada.breven, [BREV]);
  }
  assert.deepEqual(visade, [BREV]);
  // Annars hade länken stått i loggen från CI.
  assert.deepEqual(utskrift.map((rad) => rad.mock.callCount()), [0, 0]);
});

test('allt som inte är exakt ett brev med länken på den egna datorn släpps, och visas aldrig', () => {
  const lada = skapaBrevlada(() => assert.fail('något annat än ett brev visades'));
  const nyckel = 'a'.repeat(43);
  const andra: unknown[] = [
    undefined, null, 4440, 'lokalt-brev', [], [BREV], {},
    { ...BREV, mer: 1 }, { ...BREV, typ: 'brev' }, { typ: BREV.typ, till: BREV.till }, { typ: BREV.typ, adress: BREV.adress },
    { ...BREV, till: '' }, { ...BREV, till: 'bolag' }, { ...BREV, till: 'bolag@prov.test\u001b[2J' }, { ...BREV, till: 'a@prov.test b@prov.test' },
    ...[
      '', VAG, `${VAG}?t=${nyckel}a`, `${VAG}?t=${nyckel}&till=/`, `${VAG}?t=${nyckel}#a`, `${VAG}?t=${nyckel}\n`, `${VAG}/?t=${nyckel}`,
      `http://localhost:4440/logga-in?t=${nyckel}`, `https://localhost:4440/logga-in/valj-losenord?t=${nyckel}`,
      `http://127.0.0.1:4440/logga-in/valj-losenord?t=${nyckel}`, `http://localhost.example/logga-in/valj-losenord?t=${nyckel}`,
      `http://localhost:4440@annan.example/logga-in/valj-losenord?t=${nyckel}`, ` ${BREV.adress}`,
    ].map((adress) => ({ ...BREV, adress })),
  ];
  for (const ra of andra) lada.taEmot(ra);
  assert.deepEqual(lada.breven, []);
});

test('processens första meddelande är beskedet, och bara de som kommer sedan når brevlådan', async (t) => {
  const mapp = await mkdtemp(join(tmpdir(), 'scout-brevladan-'));
  t.after(() => rm(mapp, { recursive: true, force: true }));
  const fil = join(mapp, 'process.mjs');
  await writeFile(fil, "for (const ett of [4440, 'ett', 'två']) process.send(ett);\nprocess.once('disconnect', () => process.exit());\n");
  const fick: unknown[] = [];
  const framme = Promise.withResolvers<void>();
  const { besked, slut, stang } = await startaProcess(fil, {
    namn: 'Provet',
    miljo: rensadMiljo(),
    efterat: (ra) => {
      if (fick.push(ra) === 2) framme.resolve();
    },
  });
  // Slutar processen först faller jämförelsen, i stället för att provet hänger.
  await Promise.race([framme.promise, slut]);
  await stang();
  assert.deepEqual([besked, fick], [4440, ['ett', 'två']]);
});
