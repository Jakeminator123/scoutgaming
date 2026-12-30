// Medlemsraderna: läsa dem, revisionen och skyddet av den sista administratören.
// Signaturer ur förberedelsen: varje funktion kastar tills delen är skriven. Del D skriver koden.
import type { Las } from '@scout/grund-databas';
import type { BolagsAktor } from '@scout/grund-konton';
import type { Bolagsroll } from './behorighet.ts';
import { BolagsFel } from './fel.ts';
import type { Bolag } from './typer.ts';

export function minaBolag(_db: Las, _aktor: BolagsAktor): Promise<readonly (Bolag & { roll: Bolagsroll })[]> {
  throw new BolagsFel('lagring');
}
