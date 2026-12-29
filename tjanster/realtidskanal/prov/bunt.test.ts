// Den buntade filen är reservvägen på Vercel. ws hämtar Nodes moduler med require, som inte finns i en modul utan
// raden om createRequire. Bygget går igenom ändå, så felet syns först när filen startas.
// Att den buntade start.ts svarar på hälsofrågan prövar jobbet bygg i CI.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { promisify } from 'node:util';

const PAKET = join(import.meta.dirname, '..');

/** Miljön som npm ger ett kommando: paketets och rotens program först i sökvägen. */
function miljo(): NodeJS.ProcessEnv {
  const namn = Object.keys(process.env).find((nyckel) => nyckel.toUpperCase() === 'PATH') ?? 'PATH';
  const program = [PAKET, join(PAKET, '..', '..')].map((mapp) => join(mapp, 'node_modules', '.bin'));
  return { ...process.env, [namn]: [...program, process.env[namn]].join(delimiter) };
}

/** Kör kommandot bygg ur package.json med buntprov.ts som ingång och en annan plats för filen. Resten är ordagrant. */
async function bunta(t: TestContext): Promise<string> {
  const mapp = await mkdtemp(join(tmpdir(), 'realtidskanal-bunt-'));
  t.after(() => rm(mapp, { recursive: true, force: true, maxRetries: 5 }));
  const ut = join(mapp, 'ut.mjs');
  let kommando = (JSON.parse(await readFile(join(PAKET, 'package.json'), 'utf8')) as { scripts: { bygg: string } }).scripts.bygg;
  for (const [fran, till] of [[' start.ts ', ' prov/buntprov.ts '], ['--outfile=dist/start.js', `--outfile="${ut}"`]] as const) {
    assert.equal(kommando.split(fran).length, 2, `kommandot bygg ska ha ${fran} exakt en gång`);
    kommando = kommando.replace(fran, () => till);
  }
  const bygge = spawn(kommando, { cwd: PAKET, env: miljo(), shell: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let utskrift = '';
  bygge.stderr.on('data', (bit) => (utskrift += String(bit)));
  const [kod] = await once(bygge, 'close');
  assert.equal(kod, 0, utskrift);
  return ut;
}

test('en buntad kanal öppnar en anslutning och för ramar åt båda håll', { timeout: 60_000 }, async (t) => {
  const { stdout } = await promisify(execFile)(process.execPath, [await bunta(t)], { timeout: 30_000 });
  assert.equal(stdout.trim(), 'svar på hej');
});
