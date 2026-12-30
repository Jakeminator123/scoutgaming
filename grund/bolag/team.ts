// Bolagets team: lista, bjud in, byt roll, stäng av och släpp in.
// Signaturer ur förberedelsen: varje funktion kastar tills delen är skriven. Del E skriver koden.
import type { Tx } from '@scout/grund-databas';
import type { Aktor, Brev } from '@scout/grund-konton';
import type { Bolagsroll } from './behorighet.ts';
import { BolagsFel } from './fel.ts';
import type { Medlem, Medlemsval } from './typer.ts';

export function lasTeam(_tx: Tx, _aktor: Aktor, _operatorId: string): Promise<readonly Medlem[]> {
  throw new BolagsFel('lagring');
}

/** null: ett aktivt konto fanns. En öppen inbjudan får en ny länk. */
export function bjudIn(
  _tx: Tx,
  _aktor: Aktor,
  _u: { operatorId: string; epost: string; roll: Bolagsroll; requestId: string },
): Promise<Brev | null> {
  throw new BolagsFel('lagring');
}

export function bytMedlemsroll(_tx: Tx, _aktor: Aktor, _u: Medlemsval & { roll: Bolagsroll }): Promise<Medlem> {
  throw new BolagsFel('lagring');
}

export function sattMedlemslage(_tx: Tx, _aktor: Aktor, _u: Medlemsval & { lage: 'active' | 'suspended' }): Promise<Medlem> {
  throw new BolagsFel('lagring');
}
