// Två anslutningar i samma prov: vem som väntar på vems lås, och hur det slutade. Kräver riktig PostgreSQL.
import assert from 'node:assert/strict';
import { setTimeout as vanta } from 'node:timers/promises';
import type { Databaspool, Fragare, Klient } from '../typer.ts';

/** Hur en skrivning slutade: sparad, eller databasens kod och regel. Löftet faller aldrig, så svaret kan läsas senare. */
export const utfall = (skrivning: Promise<unknown>): Promise<unknown> =>
  skrivning.then(() => 'sparad', (fel: { code?: string; constraint?: string }) => ({ code: fel.code, constraint: fel.constraint }));

/** Väntar tills någon i den här databasen står i kö på ett lås i klassen. Klustret delas med andra prov. */
export async function vantarPa(admin: Fragare, klass: number): Promise<void> {
  for (let forsok = 0; ; forsok += 1) {
    const { rows } = await admin.query(
      `SELECT FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND classid = $1::oid AND objsubid = 2
         AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`, [klass]);
    if (rows.length > 0) return;
    assert.ok(forsok < 1200, `ingen väntade på ett lås i klass ${klass}`);
    await vanta(25);
  }
}

/**
 * Väntar tills någon i den här databasen står i kö på en rad som en annan transaktion håller, eller på att den blir klar.
 * Ett sådant lås har ingen egen databas i pg_locks, så den läses ur anslutningen.
 */
export async function vantarPaRad(admin: Fragare): Promise<void> {
  for (let forsok = 0; ; forsok += 1) {
    const { rows } = await admin.query(
      `SELECT FROM pg_locks l JOIN pg_stat_activity a USING (pid)
       WHERE l.locktype IN ('transactionid', 'tuple') AND NOT l.granted AND a.datname = current_database()`);
    if (rows.length > 0) return;
    assert.ok(forsok < 1200, 'ingen väntade på en rad');
    await vanta(25);
  }
}

/** Väntar tills någon i den här databasen står i kö på en hel tabell, som den som skriver i biblioteket medan raderingen tvättar det. */
export async function vantarPaTabell(admin: Fragare): Promise<void> {
  for (let forsok = 0; ; forsok += 1) {
    const { rows } = await admin.query(
      `SELECT FROM pg_locks WHERE locktype = 'relation' AND NOT granted
         AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`);
    if (rows.length > 0) return;
    assert.ok(forsok < 1200, 'ingen väntade på en tabell');
    await vanta(25);
  }
}

/** Egna anslutningar med var sin öppna transaktion. De stängs när arbetet är slut, också om det faller. */
export async function medOppna(pooler: readonly Databaspool[], arbete: (...tx: Klient[]) => Promise<void>): Promise<void> {
  const klienter: Klient[] = [];
  try {
    for (const pool of pooler) {
      klienter.push(await pool.connect());
      await klienter.at(-1)!.query('BEGIN');
    }
    await arbete(...klienter);
  } finally {
    for (const klient of klienter) klient.release(true);
  }
}
