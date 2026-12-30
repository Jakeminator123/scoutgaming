// Enda vägen in till ett bolag i bolagets yta. Bolaget står i adressen, aldrig i sessionen, och prövas före arbetet.
import { type Bolag, bolagBakom, type BolagsAktor, BolagsFel, type Ratt } from '@scout/grund-bolag';
import type { Lasbevis, Tx } from '@scout/grund-databas';

/** bevis gäller bara det här bolaget, den här rätten och den här transaktionen. */
export type Bolagslage = { tx: Tx; aktor: BolagsAktor; bolag: Bolag; bevis: Lasbevis };
/** Finns både i en sida och i en rutt. */
type Med = { delar: Readonly<Record<string, string>> };

/**
 * En sida: medBolag(…) är skyddadSidas tredje argument. En rutt: ({ tx, aktor, delar }) => medBolag(…)(tx, aktor, { delar }).
 * Någon annans bolag, ett okänt, ett avstängt och ett medlemskap som inte gäller ger samma saknas. Den som är med men
 * saknar rätten får nekad.
 */
export function medBolag<T>(ratt: Ratt, gor: (p: Bolagslage) => Promise<T>): (tx: Tx, aktor: BolagsAktor, p: Med) => Promise<T> {
  return async (tx, aktor, { delar }) => {
    // Typen säger det redan. bolagBakom släpper också in Scout, så den som kommer hit med fel konto stoppas här.
    if (aktor.slag !== 'operator') throw new BolagsFel('nekad');
    const { bolag, bevis } = await bolagBakom(tx, aktor, delar.bolag ?? '', ratt);
    return gor({ tx, aktor, bolag, bevis });
  };
}
