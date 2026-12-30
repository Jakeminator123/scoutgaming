// Välj lösenord med länk och aktivera medlemskapen, i en transaktion.
// Signaturer ur förberedelsen: varje funktion kastar tills delen är skriven. Del E skriver koden.
import type { App, Svar } from '@scout/grund-konton';
import { BolagsFel } from './fel.ts';

/** Den enda vägen att välja lösenord med länk, för alla konton. */
export function valjLosenord(_app: App, _u: { nyckel: string; losenord: string; begaran: Request }): Promise<Svar> {
  throw new BolagsFel('lagring');
}
