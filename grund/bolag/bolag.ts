// Bolagslåset, och att skapa, läsa, ändra och byta läge på bolag.
// Signaturer ur förberedelsen: varje funktion kastar tills delen är skriven. Del D skriver koden.
import type { Las, Tx } from '@scout/grund-databas';
import type { ScoutAktor } from '@scout/grund-konton';
import { BolagsFel } from './fel.ts';
import type { Bolag } from './typer.ts';

/** Låset hålls till commit. */
export function lasBolagEnsam(_tx: Tx, _operatorId: string): Promise<Bolag | null> {
  throw new BolagsFel('lagring');
}

/** Sorterar själv, så att två anrop aldrig låser i olika ordning. */
export function lasBolagDelat(_tx: Tx, _operatorIds: readonly string[]): Promise<readonly Bolag[]> {
  throw new BolagsFel('lagring');
}

/** Tar inget bevis: namn, adress och läge på ett bolag är inte hemligt. */
export function hittaBolag(_db: Las, _sok: { id: string } | { slug: string } | { hus: true }): Promise<Bolag | null> {
  throw new BolagsFel('lagring');
}

export function lasBolag(_db: Las, _ids: readonly string[]): Promise<ReadonlyMap<string, Bolag>> {
  throw new BolagsFel('lagring');
}

export function lasBolagen(_db: Las, _aktor: ScoutAktor): Promise<readonly Bolag[]> {
  throw new BolagsFel('lagring');
}

export function skapaBolag(
  _tx: Tx,
  _aktor: ScoutAktor,
  _u: { slug: string; namn: string; valuta: string; requestId: string },
): Promise<Bolag> {
  throw new BolagsFel('lagring');
}

export function andraBolag(
  _tx: Tx,
  _aktor: ScoutAktor,
  _u: { operatorId: string; namn: string; expectedRevision: number; requestId: string },
): Promise<Bolag> {
  throw new BolagsFel('lagring');
}

export function sattBolagslage(
  _tx: Tx,
  _aktor: ScoutAktor,
  _u: { operatorId: string; lage: 'active' | 'suspended'; expectedRevision: number; requestId: string },
): Promise<Bolag> {
  throw new BolagsFel('lagring');
}
