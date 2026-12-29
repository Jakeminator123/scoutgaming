// Lösenordets hash: scrypt med Nodes förval och 64 byte, samma som i den gamla koden.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { Losenordshash } from './typer.ts';

const LANGST = 256;
const SALT = /^[0-9a-f]{32}$/;
const HASH = /^[0-9a-f]{128}$/;

/** Saltet går in som text, inte som byte. Så räknade den gamla koden också. */
function rakna(losenord: string, salt: string): Promise<Buffer> {
  return new Promise((klar, fel) => {
    scrypt(losenord, salt, 64, (orsak, nyckel) => (orsak ? fel(orsak) : klar(nyckel)));
  });
}

/** scrypt med 64 byte och Nodes förval. Utan salt slumpas ett. Lösenordets styrka prövas av den som anropar. */
export async function hashaLosenord(losenord: string, salt: string = randomBytes(16).toString('hex')): Promise<Losenordshash> {
  if (losenord === '' || losenord.length > LANGST) throw new RangeError(`Lösenordet ska ha 1 till ${LANGST} tecken.`);
  if (!SALT.test(salt)) throw new RangeError('Saltet ska vara 32 hextecken.');
  return { salt, hash: (await rakna(losenord, salt)).toString('hex') };
}

/** Jämför med timingSafeEqual. En trasig rad eller ett orimligt lösenord är nej, inte ett fel. */
export async function stammerLosenord(losenord: string, sparat: Losenordshash): Promise<boolean> {
  if (losenord === '' || losenord.length > LANGST || !SALT.test(sparat.salt) || !HASH.test(sparat.hash)) return false;
  return timingSafeEqual(await rakna(losenord, sparat.salt), Buffer.from(sparat.hash, 'hex'));
}
