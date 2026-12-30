// Provens gemensamma uppställning. Alla delar läser den, och ingen del ändrar den.
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import { type Databaspool, type Las, type Lasbevis, type Lasomfang, type Rad, type Roll, transaktion, type Tx } from '@scout/grund-databas';
import { utfardaLasbevis } from '@scout/grund-databas/utfarda';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur, laggInRunda } from '@scout/prov-fixtur';
import { ledgerKey } from '../nyckel.ts';
import { oppnaPlanbok } from '../planbok.ts';
import { taSpelarlas } from '../spelare.ts';
import type { Namnrymd, Planbok } from '../typer.ts';

/** Provets eget fel för en spelare eller ett bord utanför låsen. */
export class UtanforLas extends Error {
  override readonly name = 'UtanforLas';
}

/** admin ordnar data och läser facit. som(roll) kör det som provas. */
export type Provbas = { admin: Databaspool; som(roll: Roll): Databaspool };

/** PGlite med fixturen. En enda session: inne i en transaktion går det inte att fråga genom en annan pool. */
export async function rigga(t: TestContext): Promise<Provbas> {
  const { pool, som } = await nyPglite(t);
  await laggInFixtur(pool);
  return { admin: pool, som };
}

/** Riktig PostgreSQL med fixturen, för lås mellan två anslutningar. Varje anrop av som() ger en egen pool. */
export async function riggaRiktig(t: TestContext): Promise<Provbas> {
  const { admin, som } = await nyProvdatabas(t);
  await laggInFixtur(admin);
  return { admin, som: (roll) => som(roll) };
}

/** En transaktion som tar spelarnas lås och öppnar plånboken för just de spelarna och borden. Borden låses inte. */
export function medPlanbok<T>(
  pool: Databaspool,
  val: { spelare: readonly string[]; bord: readonly string[]; namnrymd?: Namnrymd },
  gor: (planbok: Planbok, tx: Tx) => Promise<T>,
): Promise<T> {
  const krav = (lasta: readonly string[], vad: string) => (id: string): void => {
    if (!lasta.includes(id)) throw new UtanforLas(`${vad} ${id} är inte låst.`);
  };
  return transaktion(pool, async (tx) => {
    await taSpelarlas(tx, val.spelare);
    const planbok = oppnaPlanbok(tx, {
      assertPlayer: krav(val.spelare, 'Spelaren'),
      assertRoom: krav(val.bord, 'Bordet'),
      namnrymd: val.namnrymd ?? 'command',
    });
    return gor(planbok, tx);
  });
}

/** Förval: ett kommando vid det öppna bordet. Två rörelser i samma prov skiljs åt med effekten eller identiteten. */
export const nyckel = (
  spelare: string,
  effekt: string,
  val: { bord?: string; identitet?: string; namnrymd?: Namnrymd } = {},
): string =>
  ledgerKey({
    namespace: val.namnrymd ?? 'command',
    roomId: val.bord ?? ID.bord.oppet,
    actorId: spelare,
    identity: val.identitet ?? 'prov-1',
    playerId: spelare,
    effect: effekt,
  });

/** Plånbokens fem tabeller, rad för rad. Jämförs före och efter ett nekat fall. Går att köra i transaktionen med tx. */
export async function bokslut(las: Las): Promise<Record<string, Rad[]>> {
  const rader = async (sql: string): Promise<Rad[]> => (await las.query(sql)).rows;
  return {
    players: await rader('SELECT * FROM play.players ORDER BY id'),
    ledger: await rader('SELECT * FROM play.ledger ORDER BY id'),
    wallet_reservations: await rader('SELECT * FROM play.wallet_reservations ORDER BY reservation_id'),
    wallet_hands: await rader('SELECT * FROM play.wallet_hands ORDER BY table_id, player_id'),
    settlements: await rader('SELECT * FROM play.settlements ORDER BY round_id, player_id'),
  };
}

/**
 * En färdig rad i settlements, för läsningens prov. Rundan läggs in om den saknas, så två spelare kan dela runda.
 * Inget bokförs i ledgern, så kontrolleraBocker() hittar raden. Svaret är rundans id.
 */
export function avraknad(
  admin: Databaspool,
  rad: { bord: string; spelare: string; insats: number; ater: number; vid: Date; rundaId?: string },
): Promise<string> {
  const rundaId = rad.rundaId ?? randomUUID();
  return transaktion(admin, async (tx) => {
    const { rows } = await tx.query('SELECT id FROM play.rounds WHERE id = $1', [rundaId]);
    if (rows.length === 0) await laggInRunda(tx, { bord: rad.bord, id: rundaId, avgjord: true });
    const svar = await tx.query(
      `INSERT INTO play.settlements (round_id, player_id, game_operator_id, player_operator_id, game_id, table_id, currency,
         staked_minor, returned_minor, settled_at)
       SELECT $1::uuid, p.id, b.operator_id, p.operator_id, b.game_id, b.id, p.currency, $4::bigint, $5::bigint, $6::timestamptz
       FROM play.tables b, play.players p WHERE b.id = $2::uuid AND p.id = $3::uuid`,
      [rundaId, rad.bord, rad.spelare, rad.insats, rad.ater, rad.vid.toISOString()],
    );
    if (svar.rowCount !== 1) throw new Error('Bordet eller spelaren finns inte i databasen.');
    return rundaId;
  });
}

/** Ett extra Scoutkonto utan inloggning. Fixturen har bara en admin. Svaret är kontots id. */
export async function scoutkonto(
  admin: Databaspool,
  roll: 'admin' | 'chief' | 'developer',
  status: 'active' | 'blocked' = 'active',
): Promise<string> {
  const id = randomUUID();
  await admin.query('INSERT INTO identity.accounts (id, role, display_name, status) VALUES ($1, $2, $3, $4)', [
    id,
    roll,
    `Scout ${roll}`,
    status,
  ]);
  return id;
}

/** Beviset som grund/konton eller grund/bolag annars utfärdar. Rätten är fri text, så att fel rätt går att prova. */
export const lasbevis = (tx: Tx, omfang: Lasomfang, ratt: string): Lasbevis => utfardaLasbevis(tx, omfang, ratt);
