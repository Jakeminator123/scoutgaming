// Prövar ett lösenord mot det sparade avtrycket.
import { type Losenordshash, stammerLosenord } from '@scout/grund-databas';

/** Har rätt form, så att beräkningen görs. Svaret räknas aldrig. */
const INGET: Losenordshash = { salt: '0'.repeat(32), hash: '0'.repeat(128) };

/** null räknar ändå och är alltid nej, så att ett konto som saknas kostar lika lång tid. */
export async function provaLosenord(losenord: string, sparat: Losenordshash | null): Promise<boolean> {
  const stammer = await stammerLosenord(losenord, sparat ?? INGET);
  return stammer && sparat !== null;
}
