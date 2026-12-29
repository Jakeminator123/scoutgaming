// Hittar databasprogrammen i npm-paketet för plattformen. En installerad PostgreSQL används aldrig, inte heller som reserv.
import { chmodSync, existsSync, readFileSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import process from 'node:process';

export interface Binarer {
  initdb: string;
  pg_ctl: string;
  postgres: string;
}

const PAKET: Readonly<Record<string, string>> = {
  'win32-x64': 'windows-x64',
  'linux-x64': 'linux-x64',
  'linux-arm64': 'linux-arm64',
  'darwin-arm64': 'darwin-arm64',
};

/** Paketet på plattformen. Kastar när det saknas: ett prov utan databas ska bli rött. */
export function paketrot(plattform = `${process.platform}-${process.arch}`, las = createRequire(import.meta.url)): string {
  const namn = PAKET[plattform];
  if (namn === undefined) throw new Error(`Provdatabasen har ingen PostgreSQL för ${plattform}.`);
  try {
    return dirname(dirname(las.resolve(`@embedded-postgres/${namn}`)));
  } catch {
    throw new Error(`Paketet @embedded-postgres/${namn} saknas. Kör npm ci. Ingen annan PostgreSQL används.`);
  }
}

/**
 * npm bär inga länkar, så paketet har en lista över dem och ett installationsskript som skapar dem.
 * Har skriptet inte fått köra skapas länkarna här. Två processer kan göra det samtidigt.
 */
export function lankaBibliotek(rot: string, lanka: (mal: string, lank: string) => void = symlinkSync): void {
  const lista = join(rot, 'native', 'pg-symlinks.json');
  if (!existsSync(lista)) return;
  for (const { source, target } of JSON.parse(readFileSync(lista, 'utf8')) as { source: string; target: string }[]) {
    const lank = join(rot, target);
    if (existsSync(lank)) continue;
    try {
      lanka(relative(dirname(lank), join(rot, source)), lank);
    } catch (fel) {
      if ((fel as NodeJS.ErrnoException).code !== 'EEXIST') throw fel;
    }
  }
}

export function hittaBinarer(rot = paketrot()): Binarer {
  const slut = process.platform === 'win32' ? '.exe' : '';
  const program = (namn: string): string => {
    const fil = join(rot, 'native', 'bin', namn + slut);
    if (!existsSync(fil)) throw new Error(`${namn} saknas i paketet med PostgreSQL. Kör npm ci. Ingen annan används.`);
    if (slut === '') chmodSync(fil, 0o755);
    return fil;
  };
  const binarer = { initdb: program('initdb'), pg_ctl: program('pg_ctl'), postgres: program('postgres') };
  if (slut === '') lankaBibliotek(rot);
  return binarer;
}
