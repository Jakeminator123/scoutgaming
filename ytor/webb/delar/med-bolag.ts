// Enda vägen in till ett bolag, i bolagets yta och för det som chefen ändrar. Bolaget står i adressen, aldrig i sessionen, och
// prövas före arbetet.
import { type Bolag, bolagBakom, type BolagsAktor, BolagsFel, type Ratt, type ScoutAktor } from '@scout/grund-bolag';
import type { Lasbevis, Tx } from '@scout/grund-databas';

/** bevis gäller bara det här bolaget, den här rätten och den här transaktionen. delar är platshållarna i adressen, som de står där. */
export type Bolagslage = { tx: Tx; aktor: BolagsAktor; bolag: Bolag; bevis: Lasbevis; delar: Readonly<Record<string, string>> };
export type Chefslage = { tx: Tx; aktor: ScoutAktor; bolag: Bolag; bevis: Lasbevis };
/** Finns både i en sida och i en rutt. */
type Med = { delar: Readonly<Record<string, string>> };

/**
 * En sida: medBolag(…) är skyddadSidas tredje argument. En rutt: ({ tx, aktor, delar }) => medBolag(…)(tx, aktor, { delar }).
 * Någon annans bolag, ett okänt, ett avstängt och ett medlemskap som inte gäller ger samma saknas. Den som är med men
 * saknar rätten får nekad. I en skrivande rutt är bolaget låst tills allt är sparat.
 */
export function medBolag<T>(ratt: Ratt, gor: (p: Bolagslage) => Promise<T>): (tx: Tx, aktor: BolagsAktor, p: Med) => Promise<T> {
  return async (tx, aktor, { delar }) => {
    // Typen säger det redan. bolagBakom släpper också in Scout, så den som kommer hit med fel konto stoppas här.
    if (aktor.slag !== 'operator') throw new BolagsFel('nekad');
    const { bolag, bevis } = await bolagBakom(tx, aktor, delar.bolag ?? '', ratt);
    return gor({ tx, aktor, bolag, bevis, delar });
  };
}

/**
 * Samma för chefens rutter under /api/chef/bolag/[bolag]. Ett okänt och ett borttaget bolag ger saknas. I ett avstängt går det
 * bara att läsa, så ett försök att ändra ger nekad.
 */
export function medBolagHosChefen<T>(ratt: Ratt, gor: (p: Chefslage) => Promise<T>): (tx: Tx, aktor: ScoutAktor, p: Med) => Promise<T> {
  return async (tx, aktor, { delar }) => {
    if (aktor.slag !== 'scout') throw new BolagsFel('nekad');
    const { bolag, bevis } = await bolagBakom(tx, aktor, delar.bolag ?? '', ratt);
    return gor({ tx, aktor, bolag, bevis });
  };
}

/**
 * Kroppen till en rutt under [bolag]. skyddad() prövar kroppen före bolaget, och då hade en främling fått ogiltigt i stället
 * för saknas. Därför godtas den alltid där, och las() prövar den först inne i medBolag.
 */
export function formSist<I>(las: (ra: unknown) => I | null): (ra: unknown) => { las(): I } {
  return (ra) => ({
    las() {
      const indata = las(ra);
      if (indata === null) throw new BolagsFel('ogiltigt');
      return indata;
    },
  });
}
