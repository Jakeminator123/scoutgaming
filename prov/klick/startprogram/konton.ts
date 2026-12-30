// Provkontona. De finns bara i den egna databasen och försvinner med den.
import { randomBytes } from 'node:crypto';
import { skapaPool } from '@scout/grund-databas';
import { skapaForstaScoutkonto } from '@scout/grund-databas/installera';
import { kravEgenDator } from './databasen.ts';
import type { Databas, Provkonto } from './typer.ts';

/** Ett konto för Scout, med ett nytt lösenord varje gång. Bolagets konto kommer när bolagens kod finns. */
export async function skapaProvkonton(db: Pick<Databas, 'migrator' | 'ca'>): Promise<readonly Provkonto[]> {
  const konto: Provkonto = { namn: 'scout-prov', losenord: randomBytes(18).toString('base64url'), vad: 'Scout, chef och utvecklare' };
  const pool = skapaPool({ adress: kravEgenDator(db.migrator), ca: db.ca, max: 1, namn: 'startprogram' });
  try {
    const { skapat } = await skapaForstaScoutkonto(pool, {
      anvandarnamn: konto.namn,
      visningsnamn: 'Scout prov',
      losenord: konto.losenord,
    });
    if (!skapat) throw new Error('Databasen hade redan ett konto för Scout.');
  } finally {
    await pool.end();
  }
  return [konto];
}
