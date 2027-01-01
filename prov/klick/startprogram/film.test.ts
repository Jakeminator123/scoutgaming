// Flaggan --film: den kräver spelen, och mappen prövas före bygget. Att filmdealern hamnar i databasen prövas i dealerworkern.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { lasFlaggor, startaAllt } from '../start.ts';

test('--film går bara ihop med --med-spel', async () => {
  assert.deepEqual(lasFlaggor(['--film', 'filmen', '--med-spel']), { bygg: true, medSpel: true, film: 'filmen' });
  assert.throws(() => lasFlaggor(['--film', 'filmen']), /--film går bara ihop med --med-spel/);
  assert.throws(() => lasFlaggor(['--med-spel', '--film']), /--film ska ha en mapp efter sig/);
  await assert.rejects(startaAllt({ film: 'filmen' }), /--film går bara ihop med --med-spel/);
});

test('en mapp utan en hel film stoppar starten före bygget, och felet säger inte vad mappen heter', async (t) => {
  const mapp = await mkdtemp(join(tmpdir(), 'scout-film-'));
  t.after(() => rm(mapp, { recursive: true, force: true }));
  // Bygget är det första som ser avbrottet. Kommer starten dit är mappen godtagen.
  const starta = (film: string) => startaAllt({ medSpel: true, film, avbryt: AbortSignal.abort() });
  for (const [film, mening] of [[mapp, /En fil saknas i mappen med filmen/], [join(mapp, 'saknas'), /Mappen i --film finns inte/]] as const) {
    await assert.rejects(starta(film), (fel: Error) => mening.test(fel.message) && !fel.message.includes(basename(mapp)));
  }
});
