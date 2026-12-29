// En adress för prov som behöver en giltig adress men ingen databas. Ingenting läses ur miljön och inget ansluts.
import { randomUUID } from 'node:crypto';

/** En adress som aldrig bär en riktig inloggning. Grundadressen får inte ha en användare eller ett lösenord. */
export function provadress(bas = 'postgresql://prov.invalid/prov?sslmode=verify-full', roll = 'prov'): string {
  const adress = new URL(bas);
  if (!['postgres:', 'postgresql:'].includes(adress.protocol) || adress.username || adress.password) {
    throw new Error('provadress() tar bara en PostgreSQL-adress utan inloggning.');
  }
  adress.username = roll;
  adress.password = randomUUID();
  return adress.href;
}
