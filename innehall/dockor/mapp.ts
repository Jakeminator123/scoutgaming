// Dockmappens fil docka.json: vilken basdocka de bakade filerna är gjorda för, och raden som bakningen gav.
import { arPost, text } from '@scout/innehall-bord/kontroll';
// Bara typen: baka.ts drar in three.
import type { Bakrad } from '@scout/innehall-rigg/baka';

export const MAPPFIL = 'docka.json';

/**
 * `basdocka` är SHA-256 av dockan som rörelserna är bakade på, och `kallhojdMm` hennes egen höjd. `rad` är lika för alla
 * bakade filer i mappen. Rörelsens egna uppgifter står i varje bakad fils huvud.
 */
export type Dockmapp = { readonly form: 1; readonly basdocka: string; readonly kallhojdMm: number; readonly rad: Bakrad };

type Regler<T> = { readonly [falt in keyof T]: (v: unknown) => boolean };

/** Högsta heltalet i databasens kolumner. */
const STORST = 2_147_483_647;
const heltal = (minst: number) => (v: unknown): boolean => Number.isInteger(v) && (v as number) >= minst && (v as number) <= STORST;
const kortText = (hogst: number) => (v: unknown): boolean => text(hogst)(v) === null;

/** Alla fält i reglerna, och inga andra. */
const foljer = <T>(v: unknown, regler: Regler<T>): v is T =>
  arPost(v) && Object.keys(v).length === Object.keys(regler).length
  && Object.entries<(varde: unknown) => boolean>(regler).every(([falt, duger]) => Object.hasOwn(v, falt) && duger(v[falt]));

/** Samma gränser som kolumnerna i databasen och `sparaDockversion`. */
const RAD: Regler<Bakrad> = {
  hand_profile: kortText(40),
  hand_profile_version: heltal(1),
  scene_height_mm: heltal(1),
  footrest_mm: heltal(0),
  profile_revision: heltal(1),
  code_version: kortText(100),
};
const FIL: Regler<Dockmapp> = {
  form: (v) => v === 1,
  basdocka: (v) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v),
  kallhojdMm: heltal(1),
  rad: (v) => foljer(v, RAD),
};

/** Null när texten inte är JSON, när ett fält saknas eller är okänt, och när ett värde inte ryms i databasen. */
export function lasMappfil(innehall: string): Dockmapp | null {
  try {
    const fil: unknown = JSON.parse(innehall);
    return foljer(fil, FIL) ? fil : null;
  } catch {
    return null;
  }
}
