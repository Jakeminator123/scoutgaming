// Prövar rätten till ett bolag och lämnar läsbeviset.
// Signaturer ur förberedelsen: varje funktion kastar tills delen är skriven. Del E skriver koden.
import type { Lasbevis, Tx } from '@scout/grund-databas';
import type { Aktor, Ratt } from '@scout/grund-konton';
import { BolagsFel } from './fel.ts';
import type { Bolag } from './typer.ts';

/**
 * Läser om aktören, medlemskapet och bolagets läge. I en skrivning ska bolagets lås redan vara taget.
 * operatorId null betyder alla bolag och går bara för Scout.
 */
export function kravBehorighet(_tx: Tx, _aktor: Aktor, _operatorId: string | null, _ratt: Ratt): Promise<Lasbevis> {
  throw new BolagsFel('lagring');
}

export function bolagBakom(_tx: Tx, _aktor: Aktor, _slug: string, _ratt: Ratt): Promise<{ bolag: Bolag; bevis: Lasbevis }> {
  throw new BolagsFel('lagring');
}
