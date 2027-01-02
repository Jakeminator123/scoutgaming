// Hjälp till dealerworkerns prov. Jobben köas genom koa som rollen studio, precis som i studion, och facit läses som admin.
import assert from 'node:assert/strict';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { begarAvbrott, type Felkod, type Jobblage, type Jobbtyp, koa, type Koder } from '@scout/grund-jobb';
import { borjaRadera, raderingsfoljd, skapaPerson } from '@scout/innehall-personer/lagring';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import type { Offentligt } from '../typer.ts';

const SKAPARE = ID.konton.scout;

/** Typen som proven låtsas ha en jobbkod för. Den är kostnadsfri och går att avbryta. */
export const PROVTYP: Jobbtyp = 'baka-rorelser';

/** Numren 100 till 999. Samma nummer ger samma mål, och då samma jobb så länge det är köat eller pågår. */
const malet = (nr: number): string => `dealer/00000000-0000-4000-8000-000000000${nr}/1`;

/** Kontona som jobben skapas av. Kräver superanvändaren. */
export const laggInUnderlag = (admin: Databaspool): Promise<void> => laggInFixtur(admin);

/** Köar ett jobb utan person och beställning. nu är tiden då det får hämtas. Svaret är jobbets id. */
export async function koaJobb(
  studio: Databaspool,
  nr: number,
  { typ = PROVTYP, payload = {}, nu = new Date() }: { typ?: Jobbtyp; payload?: Koder; nu?: Date } = {},
): Promise<string> {
  const { jobb, ny } = await transaktion(studio, (tx) =>
    koa(tx, { typ, payload, bestallning: null, mal: malet(nr), person: null, efter: null, skapadAv: SKAPARE, nu }));
  assert.ok(ny, `ett jobb med nummer ${nr} är redan köat`);
  return jobb.id;
}

/** Filer som begärdes bort för drygt ett dygn sedan, så att städningen tar dem nu. En begäran får sin tid en gång, så den skrivs direkt. */
export async function begardaIgar(studio: Databaspool, ids: readonly string[]): Promise<void> {
  const { rowCount } = await studio.query(
    "UPDATE studio.assets SET delete_requested_at = now() - interval '25 hours' WHERE id = ANY($1::uuid[]) AND delete_requested_at IS NULL", [ids]);
  assert.equal(rowCount, ids.length);
}

/** Det publika lagret i ett prov som inte ska röra det. */
export const INGET_OFFENTLIGT: Offentligt = {
  publikt: { taBort: async () => assert.fail('det publika lagret används inte här'), spara: async () => assert.fail('det publika lagret används inte här') },
  adressenNekar: async () => assert.fail('den publika adressen används inte här'),
};

/** En påhittad person, skapad som studion gör det. */
export const nyPerson = async (studio: Databaspool, id: string, namn: string): Promise<void> =>
  void (await transaktion(studio, (tx) => skapaPerson(tx, { id, namn, kontoId: SKAPARE, nu: new Date() })));

/** Trycket på Radera, med kvittot som rutan visar just nu. Svaret är id:t på jobbet radera-person. */
export async function borjaRaderingen(studio: Databaspool, personId: string, namn: string): Promise<string> {
  const { kvitto } = await raderingsfoljd(studio, personId);
  return (await transaktion(studio, (tx) => borjaRadera(tx, { personId, namn, kvitto, kontoId: SKAPARE, nu: new Date() }))).jobbId;
}

/** Begär avbrott som studion gör. */
export async function begarAvbrottFor(studio: Databaspool, jobbId: string, nu = new Date()): Promise<void> {
  assert.equal(await transaktion(studio, (tx) => begarAvbrott(tx, { jobbId, kontoId: SKAPARE, nu })), 'begart');
}

export type Jobbfacit = {
  lage: Jobblage; forsok: number; arbetare: string | null; fel: Felkod | null; tidigast: Date; livstecken: Date | null; framsteg: unknown;
};

/** Jobbets rad som den står i databasen. */
export async function jobbraden(admin: Databaspool, id: string): Promise<Jobbfacit> {
  const { rows: [rad] } = await admin.query<Jobbfacit>(
    `SELECT status AS lage, attempts AS forsok, worker_id AS arbetare, last_error AS fel, available_at AS tidigast,
       heartbeat_at AS livstecken, progress AS framsteg FROM studio.jobs WHERE id = $1`, [id]);
  assert.ok(rad, `jobbet ${id} finns inte`);
  return rad;
}

export type Mappfacit = { jobb: string; arbetare: string; oppnad: Date; tomd: Date | null };

/** Alla rader i studio.job_workdirs, i den ordning de öppnades. tomd är null så länge filer kan ligga kvar. */
export async function mapprader(admin: Databaspool): Promise<Mappfacit[]> {
  const { rows } = await admin.query<Mappfacit>(
    `SELECT job_id AS jobb, worker_id AS arbetare, opened_at AS oppnad, cleared_at AS tomd FROM studio.job_workdirs
     ORDER BY opened_at, job_id, worker_id`);
  return rows;
}
