// Startinnehållet till demospelet: dealerworkerns eget kommando som egen process, mot databasen på den egna datorn.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import process from 'node:process';
import { text } from 'node:stream/consumers';
import { kravEgenDator, rensadMiljo } from '../startprogram/databasen.ts';
import type { Adresser } from '../startprogram/typer.ts';
import { Demostopp } from './utlaggning.ts';

const KOMMANDOT = join(import.meta.dirname, '../../../tjanster/dealerworker/jobb/startinnehall.ts');
const LANGSTA_TID = 120_000;

/** De publika filerna som kommandot skrev, efter sin sökväg i lagret. Tom utan en docka och en film. */
export type Publika = ReadonlyMap<string, Uint8Array>;

/**
 * Nekar en annan värd än den egna datorn. kontoId är Scouts konto. docka är en mapp med dockan, och film en som filma-dockan.ts
 * har skrivit. De godkänns också, och en film som inte går att lägga in är ett stopp. Filerna ligger bara i svaret: den som ropar
 * lämnar ut dem, annars pekar databasen på filer som är borta.
 */
export async function laggInStartinnehallet({ databas, kontoId, docka, film }: {
  databas: Pick<Adresser, 'studio' | 'ca'>;
  kontoId: string;
  docka?: string | undefined;
  film?: string | undefined;
}): Promise<Publika> {
  const adress = kravEgen(databas.studio);
  // Certifikatet och filerna. Utan en mapp med bilder läggs inga rum in, så databasen pekar aldrig på en fil som försvinner.
  const mapp = await mkdtemp(join(tmpdir(), 'scout-startinnehall-'));
  try {
    const cafil = join(mapp, 'ca.crt');
    await writeFile(cafil, databas.ca);
    const medDocka = docka === undefined ? [] : ['--docka', docka, '--godkann-dockan'];
    const medFilm = film === undefined ? [] : ['--film', film, '--godkann-filmen'];
    const barn = spawn(process.execPath, [KOMMANDOT, '--filer', join(mapp, 'filer'), '--konto', kontoId, ...medDocka, ...medFilm], {
      env: { ...rensadMiljo(), SCOUT_STUDIO_ADRESS: adress, NODE_EXTRA_CA_CERTS: cafil },
      // Raderna om vad som lades in visas inte. Felen är kommandots egna meningar och bär aldrig adressen.
      stdio: ['ignore', 'pipe', 'inherit'],
      timeout: LANGSTA_TID,
      windowsHide: true,
    });
    const [rader, [kod]] = await Promise.all([text(barn.stdout), once(barn, 'exit') as Promise<[number | null]>]);
    if (kod !== 0) throw new Demostopp(`Startinnehållet gick inte att lägga in (slutkod ${kod ?? 'saknas'}).`);
    const vantar = film === undefined ? undefined : rader.split(/\r?\n/).find((rad) => /^[^:]*film[^:]*: väntar, /i.test(rad));
    if (vantar !== undefined) throw new Demostopp(`Filmen gick inte att lägga in. ${vantar}.`);
    return docka === undefined && film === undefined ? new Map() : await lasPublika(join(mapp, 'filer', 'public'));
  } finally {
    await rm(mapp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
}

async function lasPublika(rot: string): Promise<Publika> {
  const filer = (await readdir(rot, { recursive: true, withFileTypes: true })).filter((post) => post.isFile());
  return new Map(await Promise.all(filer.map(async ({ parentPath, name }) => {
    const fil = join(parentPath, name);
    return [relative(rot, fil).replaceAll('\\', '/'), await readFile(fil)] as const;
  })));
}

/** Texten i felen säger aldrig adressen. */
function kravEgen(adress: string): string {
  try {
    return kravEgenDator(adress);
  } catch (fel) {
    throw new Demostopp(fel instanceof Error ? fel.message : 'Adressen till databasen duger inte.');
  }
}
