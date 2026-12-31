// Startinnehållet till demospelet: dealerworkerns eget kommando som egen process, mot databasen på den egna datorn.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { kravEgenDator, rensadMiljo } from '../startprogram/databasen.ts';
import type { Adresser } from '../startprogram/typer.ts';
import { Demostopp } from './utlaggning.ts';

const KOMMANDOT = join(import.meta.dirname, '../../../tjanster/dealerworker/jobb/startinnehall.ts');
const LANGSTA_TID = 120_000;

/** Nekar en annan värd än den egna datorn. kontoId är Scouts konto. */
export async function laggInStartinnehallet({ databas, kontoId }: {
  databas: Pick<Adresser, 'studio' | 'ca'>;
  kontoId: string;
}): Promise<void> {
  const adress = kravEgen(databas.studio);
  // Certifikatet och filerna. Utan en mapp med bilder läggs inga rum in, så databasen pekar aldrig på en fil som försvinner.
  const mapp = await mkdtemp(join(tmpdir(), 'scout-startinnehall-'));
  try {
    const cafil = join(mapp, 'ca.crt');
    await writeFile(cafil, databas.ca);
    const barn = spawn(process.execPath, [KOMMANDOT, '--filer', join(mapp, 'filer'), '--konto', kontoId], {
      env: { ...rensadMiljo(), SCOUT_STUDIO_ADRESS: adress, NODE_EXTRA_CA_CERTS: cafil },
      // Raderna om vad som lades in visas inte. Felen är kommandots egna meningar och bär aldrig adressen.
      stdio: ['ignore', 'ignore', 'inherit'],
      timeout: LANGSTA_TID,
      windowsHide: true,
    });
    const [kod] = (await once(barn, 'exit')) as [number | null];
    if (kod !== 0) throw new Demostopp(`Startinnehållet gick inte att lägga in (slutkod ${kod ?? 'saknas'}).`);
  } finally {
    await rm(mapp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
}

/** Texten i felen säger aldrig adressen. */
function kravEgen(adress: string): string {
  try {
    return kravEgenDator(adress);
  } catch (fel) {
    throw new Demostopp(fel instanceof Error ? fel.message : 'Adressen till databasen duger inte.');
  }
}
