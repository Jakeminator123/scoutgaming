// Dörren @scout/grund-bolag/behorighet. Ren kod: bolagsrollernas rätter, vyernas rätt och vem som får ändra vem.
// En roll har aldrig en rätt som den inte kan använda. Okänd roll, rätt eller handling ger alltid nej.
import type { Ratt } from '@scout/grund-konton/regler';

export type Bolagsroll = 'admin' | 'member';
export type Bolagsvy = 'oversikt' | 'spel' | 'scener' | 'rapport' | 'team';
export type Teamhandling = 'bjud_in' | 'roll' | 'avstang' | 'slapp_in';

/** Rätten som varje vy i bolagets portal kräver. */
export const VYNS_RATT: Readonly<Record<Bolagsvy, Ratt>> = Object.freeze({
  oversikt: 'oversikt.lasa',
  spel: 'spel.lasa',
  scener: 'scen.lasa',
  rapport: 'rapport.lasa',
  team: 'team.lasa',
});

/** Bara Scout. */
const INGEN: readonly Bolagsroll[] = Object.freeze([]);
const ADMIN: readonly Bolagsroll[] = Object.freeze(['admin']);
const BADA: readonly Bolagsroll[] = Object.freeze(['admin', 'member']);

/** Rätterna i det egna bolaget. En ny rätt utan rad är ett typfel. */
const ROLLER_MED_RATT: Readonly<Record<Ratt, readonly Bolagsroll[]>> = {
  'oversikt.lasa': BADA,
  'rapport.lasa': BADA,
  'rapport.lasa_alla': INGEN,
  'journal.lasa': ADMIN,
  'publiceringar.lasa': BADA,
  'team.lasa': BADA,
  'team.bjud_in': ADMIN,
  // Administratören har inget rollbyte att göra: en läsare höjs bara av Scout, och en annan administratör rörs inte.
  'team.roll': INGEN,
  'team.lage': ADMIN,
  'team.administrator': INGEN,
  'bolag.lasa': BADA,
  'bolag.skapa': INGEN,
  'bolag.andra': INGEN,
  'bolag.lage': INGEN,
  'bolag.tabort': INGEN,
  'spel.lasa': BADA,
  'spel.lasa_alla': INGEN,
  'spel.skapa': ADMIN,
  'spel.publicera': ADMIN,
  'spel.lage': ADMIN,
  'spel.adress': ADMIN,
  'spel.tabort': INGEN,
  'scen.lasa': BADA,
  'scen.tilldela': INGEN,
  'innehall.lasa': INGEN,
  'innehall.skriva': INGEN,
  'jobb.kopa': INGEN,
  'person.radera': INGEN,
  'konto.lasa': INGEN,
  'konto.bjud_in': INGEN,
  'konto.roll': INGEN,
  'konto.tabort': INGEN,
  'spelare.lasa': BADA,
  'spelare.losenord': INGEN,
  'spelare.sparra': INGEN,
  'skobevis.lasa': BADA,
};

const HANDLINGAR: readonly Teamhandling[] = ['bjud_in', 'roll', 'avstang', 'slapp_in'];

// Bara egna nycklar räknas, så att ett ord som toString aldrig träffar något.
const arRatt = (varde: unknown): varde is Ratt => typeof varde === 'string' && Object.hasOwn(ROLLER_MED_RATT, varde);
const arRoll = (varde: unknown): varde is Bolagsroll => BADA.some((roll) => roll === varde);

export function bolagsrollHarRatt(roll: unknown, ratt: unknown): boolean {
  return arRoll(roll) && arRatt(ratt) && ROLLER_MED_RATT[ratt].includes(roll);
}

/**
 * vem är den som handlar, efter prövningen. I bjud_in är mal.roll rollen som delas ut. roll kräver nyRoll, och den ska
 * skilja sig från dagens. Ingen ändrar sig själv.
 */
export function farAndraMedlem(
  vem: { roll: Bolagsroll } | 'scout',
  mal: { roll: Bolagsroll; sigSjalv: boolean },
  handling: Teamhandling,
  nyRoll?: Bolagsroll,
): boolean {
  if (mal.sigSjalv !== false || !arRoll(mal.roll) || !HANDLINGAR.includes(handling)) return false;
  if (nyRoll !== undefined && !arRoll(nyRoll)) return false;
  if (handling === 'roll' && (nyRoll === undefined || nyRoll === mal.roll)) return false;
  if (vem === 'scout') return true;
  // Bolagets administratör bjuder in, stänger av och släpper in läsare. Administratörer och roller är Scouts.
  return vem.roll === 'admin' && mal.roll === 'member' && handling !== 'roll';
}
