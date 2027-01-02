// En läsning per begäran, som flikens namn och sidan delar. Reacts cache räcker inte: den gäller en ritning, och när en sida går
// sönder på servern ritar Next en gång till och frågar efter flikens namn igen. Då hade en databas som inte svarar fått varje fråga
// två gånger, och loggen varje rad. Huvudena är samma objekt i hela begäran, och i ingen annan.
import { headers } from 'next/headers.js';

/** Svaret glöms med begäran, och en annan begäran får det aldrig. las ska inte kasta: också ett fel delas. */
export function perBegaran<V extends readonly (string | null)[], T>(
  las: (huvuden: Headers, ...val: V) => Promise<T>,
  hamta: () => Promise<Headers> = headers,
): (...val: V) => Promise<T> {
  const lasta = new WeakMap<Headers, Map<string, Promise<T>>>();
  return async (...val) => {
    const huvuden = await hamta();
    const egna = lasta.get(huvuden) ?? new Map<string, Promise<T>>();
    lasta.set(huvuden, egna);
    const nyckel = JSON.stringify(val);
    const svar = egna.get(nyckel) ?? las(huvuden, ...val);
    egna.set(nyckel, svar);
    return svar;
  };
}
