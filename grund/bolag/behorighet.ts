// Dörren @scout/grund-bolag/behorighet. Ren kod: bolagsrollernas rätter, vyernas rätt och vem som får ändra vem.
// Signaturer ur förberedelsen: funktionerna kastar tills del D har skrivit dem.
import type { Ratt } from '@scout/grund-konton/regler';

export type Bolagsroll = 'admin' | 'member';
export type Bolagsvy = 'oversikt' | 'spel' | 'scener' | 'rapport' | 'team';
export type Teamhandling = 'bjud_in' | 'roll' | 'avstang' | 'slapp_in';

/** Rätten som varje vy i bolagets portal kräver. */
export const VYNS_RATT: Readonly<Record<Bolagsvy, Ratt>> = {
  oversikt: 'oversikt.lasa',
  spel: 'spel.lasa',
  scener: 'scen.lasa',
  rapport: 'rapport.lasa',
  team: 'team.lasa',
};

export function bolagsrollHarRatt(_roll: unknown, _ratt: unknown): boolean {
  throw new Error('bolagsrollHarRatt är inte skriven än.');
}

export function farAndraMedlem(
  _vem: { roll: Bolagsroll } | 'scout',
  _mal: { roll: Bolagsroll; sigSjalv: boolean },
  _handling: Teamhandling,
  _nyRoll?: Bolagsroll,
): boolean {
  throw new Error('farAndraMedlem är inte skriven än.');
}
