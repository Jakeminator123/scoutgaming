// Hjälp till proven av kön. Jobb och köp läggs in som admin, förbi koden, så att varje del kan provas utan de andra.
import assert from 'node:assert/strict';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, type Fragare, type Rad, type Tidsgranser, transaktion, type Tx } from '@scout/grund-databas';
import { utfardaPersonbevis } from '@scout/grund-jobb/utfarda';
import { ID, laggInFixtur, NU } from '@scout/prov-fixtur';
import { JobbFel, type JobbFelKod } from '../fel.ts';
import { regelFor } from '../jobbtyper.ts';
import type { Andamal, Personbevis } from '../personbevis.ts';
import type { Jobblage } from '../typer.ts';

/** Numren 800 till 899 hör till de här proven. */
export const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;
export const PERSON = { a: nyttId(801), b: nyttId(802) };
export const DEALER = { utanPerson: nyttId(811), medPersonA: nyttId(812) };
/** Ett mål som koa godtar. Numret är provets eget. */
export const malet = (nr: number): string => `dealer/${nyttId(nr)}/1`;
export const SKAPARE = ID.konton.scout;
export const ARBETARE = 'arbetare-1';
export const efter = (tid: Date, sekunder: number): Date => new Date(tid.getTime() + sekunder * 1000);

/** Jämför på koden, aldrig på text. */
export const medKod = (kod: JobbFelKod) => (fel: unknown): boolean => fel instanceof JobbFel && fel.kod === kod;

async function laggIn(admin: Fragare, tabell: string, rad: Rad): Promise<void> {
  const kolumner = Object.keys(rad);
  await admin.query(`INSERT INTO ${tabell} (${kolumner.join(', ')}) VALUES (${kolumner.map((_, nr) => `$${nr + 1}`).join(', ')})`, Object.values(rad));
}

/** Fixturen, person A och B, dealer 1 utan person och dealer 2 som är person A. Kräver superanvändaren. */
export async function laggInUnderlag(admin: Databaspool): Promise<void> {
  await laggInFixtur(admin);
  await laggIn(admin, 'studio.persons', { id: PERSON.a, slug: 'person-a', label: 'Person A', created_by: SKAPARE });
  await laggIn(admin, 'studio.persons', { id: PERSON.b, slug: 'person-b', label: 'Person B', created_by: SKAPARE });
  await laggIn(admin, 'studio.dealers', { id: DEALER.utanPerson, slug: 'dealer-811', label: 'Dealer 1' });
  await laggIn(admin, 'studio.dealers', { id: DEALER.medPersonA, slug: 'dealer-812', label: 'Dealer 2', person_id: PERSON.a });
}

/** En beställning direkt i tabellen, till dealern utan person. Svaret är dess id. */
export async function laggInBestallning(admin: Fragare, nr: number, andrat: Rad = {}): Promise<string> {
  const id = nyttId(nr);
  await laggIn(admin, 'studio.orders', {
    id, request_key: id, dealer_id: DEALER.utanPerson, method: 'gor-klar', recipe: '{}', plan_hash: 'ab'.repeat(32), created_by: SKAPARE, created_at: NU, ...andrat,
  });
  return id;
}

/** Ett köat jobb direkt i tabellen, med typens försök och lease. En okänd typ får 3 försök och 300 s. Svaret är dess id. */
export async function laggInJobb(admin: Fragare, nr: number, andrat: Rad = {}): Promise<string> {
  const id = nyttId(nr);
  const kind = String(andrat.kind ?? 'baka-rorelser');
  const regel = regelFor(kind);
  await laggIn(admin, 'studio.jobs', {
    id, kind, payload: '{}', target_key: `mal-${nr}`, max_attempts: regel?.forsok ?? 3, lease_seconds: regel?.leaseS ?? 300,
    created_by: SKAPARE, created_at: NU, available_at: NU, ...andrat,
  });
  return id;
}

/** För ett jobb till ett läge, med det som databasens spärrar kräver. running räknar upp försöket. */
export async function flyttaJobb(admin: Fragare, id: string, lage: Jobblage, { nu = NU, arbetare = ARBETARE }: { nu?: Date; arbetare?: string } = {}): Promise<void> {
  const satser: Record<Jobblage, string> = {
    queued: 'worker_id = NULL, heartbeat_at = NULL, started_at = NULL, finished_at = NULL, available_at = $2',
    running: `worker_id = '${arbetare}', heartbeat_at = $2, started_at = $2, finished_at = NULL, attempts = attempts + 1`,
    succeeded: 'finished_at = $2',
    failed: `finished_at = $2, last_error = 'okant'`,
    cancelled: `finished_at = $2, last_error = 'avbruten'`,
  };
  const { rowCount } = await admin.query(`UPDATE studio.jobs SET status = '${lage}', ${satser[lage]} WHERE id = $1`, [id, nu]);
  assert.equal(rowCount, 1, `jobbet ${id} finns inte`);
}

/** Begär avbrott förbi koden. */
export async function begarForbi(admin: Fragare, id: string, nu: Date = NU): Promise<void> {
  await admin.query('UPDATE studio.jobs SET cancel_requested_at = $2, cancel_requested_by = $3 WHERE id = $1', [id, nu, SKAPARE]);
}

export type Koplage = 'approved' | 'submitted' | 'unknown' | 'succeeded' | 'failed';

/** En köprad i det valda läget, till jobbets dealer eller dealern utan person. */
export async function laggInKop(admin: Fragare, nr: number, jobbId: string, lage: Koplage = 'approved', andrat: Rad = {}): Promise<void> {
  const { rows } = await admin.query(
    `SELECT d.id, d.person_id FROM studio.jobs j LEFT JOIN studio.orders o ON o.id = j.order_id
       JOIN studio.dealers d ON d.id = coalesce(o.dealer_id, $2::uuid) WHERE j.id = $1`, [jobbId, DEALER.utanPerson]);
  await laggIn(admin, 'studio.purchases', {
    id: nyttId(nr), job_id: jobbId, step: `steg-${nr}`, dealer_id: rows[0]?.id, person_id: rows[0]?.person_id, provider: 'leverantor-1', credits_max: 30,
    approved_by: SKAPARE, approved_at: NU, state: lage, ...(lage === 'succeeded' && { credits_charged: 30 }),
    ...((lage === 'succeeded' || lage === 'failed') && { finished_at: NU }), ...andrat,
  });
}

/** Jobbets rad som den står i databasen. */
export async function radenFor(admin: Fragare, id: string): Promise<Rad> {
  const { rows } = await admin.query('SELECT * FROM studio.jobs WHERE id = $1', [id]);
  assert.ok(rows[0], `jobbet ${id} finns inte`);
  return rows[0];
}

/** Det som innehall/personer gör när personens ja är prövat (6.3-F3). */
export const bevis = (tx: Tx, personId: string = PERSON.a, andamal: Andamal = 'bygga'): Personbevis => utfardaPersonbevis(tx, { personId, andamal });

// Två anslutningar ------------------------------------------------------------------------------------------------

/** Långa gränser, så att en lastad dator inte får ett prov av köandet att falla på väntan. */
export const TALIG: Tidsgranser = { satsMs: 60_000, lasMs: 60_000 };

/** Väntar tills någon i den här databasen står i kö på låset som villkoret beskriver. Kräver riktig PostgreSQL. */
async function vantarPa(admin: Fragare, villkor: string, vad: string): Promise<void> {
  for (let forsok = 0; ; forsok += 1) {
    const { rows } = await admin.query(
      `SELECT FROM pg_locks l JOIN pg_stat_activity a USING (pid)
       WHERE ${villkor} AND NOT l.granted AND a.datname = current_database()`);
    if (rows.length > 0) return;
    assert.ok(forsok < 1200, `ingen väntade på ${vad}`);
    await vanta(25);
  }
}
/** En rad som en annan transaktion håller. */
export const vantarPaRad = (admin: Fragare): Promise<void> => vantarPa(admin, "l.locktype IN ('transactionid', 'tuple')", 'en rad');
/** En persons lås, klass 10 i databasen. Raderingen håller det medan den byter personens läge. */
export const vantarPaPerson = (admin: Fragare): Promise<void> => vantarPa(admin, "l.locktype = 'advisory' AND l.classid = 10", 'en person');

/**
 * Gör arbetet i en transaktion och håller den öppen medan resten av provet körs. slut('spara') eller slut('angra') stänger
 * den. Stängs den inte ångras den, också när provet faller. Den andra anslutningen är en vanlig transaktion bredvid.
 */
export async function medHallen<T>(
  pool: Databaspool,
  arbete: (tx: Tx) => Promise<T>,
  medan: (svar: T, slut: (hur: 'spara' | 'angra') => Promise<void>) => Promise<void>,
): Promise<void> {
  const angrat = new Error('provet ångrade transaktionen');
  const klar = Promise.withResolvers<T>();
  const besked = Promise.withResolvers<'spara' | 'angra'>();
  const hela = transaktion(
    pool,
    async (tx) => {
      klar.resolve(await arbete(tx));
      if ((await besked.promise) === 'angra') throw angrat;
    },
    { granser: TALIG },
  ).catch((fel: unknown) => {
    klar.reject(fel);
    if (fel !== angrat) throw fel;
  });
  // Faller arbetet kommer felet ut genom klar. Utan det här hade det också räknats som ett fel som ingen tog hand om.
  hela.catch(() => {});
  const slut = (hur: 'spara' | 'angra'): Promise<void> => {
    besked.resolve(hur);
    return hela;
  };
  const svar = await klar.promise;
  try {
    await medan(svar, slut);
  } finally {
    await slut('angra');
  }
}
