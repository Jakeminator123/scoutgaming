// Dörren @scout/grund-databas/roller: rättigheterna som data, jämförelsen med databasen och rollernas SQL-filer.
import { readFile } from 'node:fs/promises';
import type { Rollfil } from '../typer.ts';

export type { Funktionsratter, Matris, Ratt, Rollfil, Tabellratt, Tjansteroll } from '../typer.ts';
export { jamforRattigheter } from './jamfor.ts';
export { FUNKTIONER, MATRIS, MED_AGARENS_RATT, ROLLER } from './matris.ts';
export { scramVerifierare } from './scram.ts';

/** Innehållet i en av rollernas SQL-filer, med samma radslut på Windows och Linux. */
export async function lasRollfil(namn: Rollfil): Promise<string> {
  return (await readFile(new URL(`./${namn}.sql`, import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
}
