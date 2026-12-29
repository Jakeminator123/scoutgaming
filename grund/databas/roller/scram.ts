// Räknar om ett lösenord till det som PostgreSQL sparar (RFC 5802 och 7677). Då står klartext aldrig i en SQL-sats,
// och kan därför inte hamna i serverns logg eller i pg_stat_statements.
import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';

/** Samma antal varv som PostgreSQL använder som förval. */
const VARV = 4096;

/** SCRAM-SHA-256$4096:... så att klartext aldrig står i SQL. */
export function scramVerifierare(losenord: string): string {
  // Andra tecken normaliseras olika av olika klienter. Lösenorden är slumpade, så synlig ASCII räcker.
  if (!/^[\x21-\x7e]+$/.test(losenord)) throw new Error('Lösenordet ska bara ha synliga ASCII-tecken och inga blanksteg.');
  const salt = randomBytes(16);
  const saltat = pbkdf2Sync(losenord, salt, VARV, 32, 'sha256');
  const hmac = (text: string): Buffer => createHmac('sha256', saltat).update(text).digest();
  const sparad = createHash('sha256').update(hmac('Client Key')).digest('base64');
  return `SCRAM-SHA-256$${VARV}:${salt.toString('base64')}$${sparad}:${hmac('Server Key').toString('base64')}`;
}
