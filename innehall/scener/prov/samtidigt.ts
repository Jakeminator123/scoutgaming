// Två transaktioner samtidigt, mot en riktig PostgreSQL. Den ena hålls osparad, och att den andra väntar läses i databasens
// låskö. Ingen väntan är en fast paus.
import assert from 'node:assert/strict';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';

/** En transaktion som får vänta länge på ett lås, så att en lastad dator aldrig hinner före den som ska släppa det. */
export const utfor = <T>(pool: Databaspool, arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(pool, arbete, { granser: { satsMs: 60_000, lasMs: 60_000 } });

/** Arbetet är gjort men sparas först när slapp() anropas. */
export async function osparad(pool: Databaspool, arbete: (tx: Tx) => Promise<unknown>): Promise<{ klar: Promise<void>; slapp(): void }> {
  const [gjort, grind] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const klar = utfor(pool, async (tx) => {
    await arbete(tx);
    gjort.resolve();
    await grind.promise;
  });
  await Promise.race([gjort.promise, klar]);
  return { klar, slapp: grind.resolve };
}

/** Väntar tills så många anslutningar står i kö på ett lås. */
export async function iKo(admin: Databaspool, antal: number): Promise<void> {
  const sql = "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'";
  for (const slut = Date.now() + 30_000; (await admin.query(sql)).rows.length !== antal; await vanta(10)) {
    assert.ok(Date.now() < slut, `${antal} skulle vänta på ett lås`);
  }
}
