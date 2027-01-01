// Flaggan --film: den kräver spelen, mappen prövas före bygget, och bara med den nämns Filmbordet. Att filmdealern hamnar i databasen
// prövas i dealerworkern, och Filmbordet i startat/sidan/spelaren.test.ts.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { besked, lasFlaggor, startaAllt } from '../start.ts';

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

test('utskriften säger var Filmbordet är bara när dockan är filmad', () => {
  const text = (film?: boolean): string =>
    besked({ adress: 'http://localhost:4440', konton: [], filer: { provbord: true, provrum: true, provdocka: true } }, true, true, film);
  const filmbordet = 'http://localhost:4440/provbolaget/blackjack/filmbordet';
  assert.deepEqual([text(), text(false), text(true)].map((en) => en.includes(filmbordet)), [false, false, true]);
});
