// Enhetens skrivningar. Varje port prövar först låset och värdena, och sedan skriver den en rad.
import type { Las, Svar } from '@scout/grund-databas';
import { hamtaSpelare, type Planbok } from '@scout/grund-planbok';
import { chainRow, GENESIS } from './kedja.ts';
import {
  kravHeltal, kravId, lasBordsrad, lasKlockrad, lasMedlem, lasMedlemmar, lasNarvaro, lasPaus, lasSpelarensBord, tid,
} from './las.ts';
import type { Kedjeport, Klockenhet, Kvittoport, Medlemsport, Pausport } from './typer.ts';

/** Prövar id:t och sedan att raden är låst. Annars LockSetExceeded. */
export type Lasprov = { bord(bordId: string): void; spelare(spelarId: string): void };

/** En rad som skulle ha funnits saknas. Databasen säger inget om det, så enheten fälls här, även om felet fångas. */
export class Radfel extends Error {
  override readonly name = 'Radfel';
}
export function enRad(svar: Svar, text: string): void {
  if (svar.rowCount !== 1) throw new Radfel(text);
}

/** Texten som sparas. Fältens ordning är kvar, och undefined är inget värde. */
export function somJson(varde: unknown): string {
  const text = JSON.stringify(varde) as string | undefined;
  if (text === undefined) throw new TypeError('Värdet går inte att spara som JSON.');
  return text;
}

export function skapaBordsport(db: Las, last: Lasprov, wallet: Planbok): Klockenhet['rooms'] {
  return {
    async read(bordId) {
      last.bord(bordId);
      return lasBordsrad(db, bordId);
    },
    async write(bordId, { iSpel, tillstand, fas, oppenRundaId, version, spelversion, presentationVer }) {
      last.bord(bordId);
      const state = somJson(tillstand);
      if (oppenRundaId !== null) kravId(oppenRundaId, 'rundan');
      for (const tal of [version, spelversion, presentationVer]) kravHeltal(tal, 0);
      // Händerna före raden: kontot vaktas så länge en dragen insats ligger i en öppen hand.
      await wallet.syncHands(bordId, iSpel);
      const svar = await db.query(
        `UPDATE play.tables SET state = $2::json, phase = $3, open_round_id = $4, version = $5, game_version = $6,
           presentation_ver = $7, updated_at = now() WHERE id = $1`,
        [bordId, state, fas, oppenRundaId, version, spelversion, presentationVer],
      );
      enRad(svar, 'Bordet finns inte.');
    },
  };
}

export function skapaMedlemsport(db: Las, last: Lasprov): Medlemsport {
  return {
    async get(bordId, spelarId) {
      last.bord(bordId);
      kravId(spelarId, 'spelaren');
      return lasMedlem(db, bordId, spelarId);
    },
    async list(bordId, { activeOnly } = {}) {
      last.bord(bordId);
      return lasMedlemmar(db, bordId, activeOnly);
    },
    async put(bordId, { actorId, memberGen, active, joinedAt }) {
      last.bord(bordId);
      last.spelare(actorId);
      kravHeltal(memberGen, 0);
      const vid = tid(joinedAt);
      // Bolagen läses ur bordets och spelarens rad: Scouts spelare får sitta vid ett annat bolags bord.
      const spelaren = await hamtaSpelare(db, actorId);
      const svar = await db.query(
        `INSERT INTO play.table_members
           (table_id, player_id, table_operator_id, player_operator_id, generation, active, joined_at, left_at)
         SELECT t.id, $2, t.operator_id, $6, $3, $4::boolean, $5, CASE WHEN NOT $4::boolean THEN now() END
         FROM play.tables t WHERE t.id = $1
         ON CONFLICT (table_id, player_id) DO UPDATE SET generation = EXCLUDED.generation, active = EXCLUDED.active,
           joined_at = EXCLUDED.joined_at, left_at = CASE WHEN NOT EXCLUDED.active THEN coalesce(table_members.left_at, EXCLUDED.left_at) END`,
        [bordId, actorId, memberGen, active, vid, spelaren?.bolagId],
      );
      enRad(svar, 'Bordet finns inte.');
    },
    async roomsOf(spelarId) {
      last.spelare(spelarId);
      return lasSpelarensBord(db, spelarId);
    },
  };
}

export function skapaNarvaroport(db: Las, last: Lasprov): Klockenhet['presence'] {
  return {
    async get(bordId, spelarId) {
      last.bord(bordId);
      kravId(spelarId, 'spelaren');
      return lasNarvaro(db, bordId, spelarId);
    },
  };
}

export function skapaKvittoport(db: Las, last: Lasprov): Kvittoport {
  return {
    async get({ roomId, actorId, commandId }) {
      last.bord(roomId);
      kravId(actorId, 'spelaren');
      kravId(commandId, 'kommandot');
      const { rows } = await db.query<{ fingerprint: string; result: unknown }>(
        `SELECT k.input_fingerprint AS fingerprint, k.response AS result FROM play.table_receipts k
         WHERE k.table_id = $1 AND k.player_id = $2 AND k.command_id = $3`,
        [roomId, actorId, commandId],
      );
      return rows[0] ?? null;
    },
    async put({ roomId, actorId, commandId }, { fingerprint, result }) {
      last.bord(roomId);
      last.spelare(actorId);
      kravId(commandId, 'kommandot');
      await db.query(
        `INSERT INTO play.table_receipts (table_id, player_id, command_id, input_fingerprint, response, at)
         VALUES ($1, $2, $3, $4, $5::json, now())`,
        [roomId, actorId, commandId, fingerprint, somJson(result)],
      );
    },
  };
}

export function skapaKlockport(db: Las, last: Lasprov): Klockenhet['ticks'] {
  return {
    async get(tickId) {
      const rad = await lasKlockrad(db, tickId);
      if (rad) last.bord(rad.room);
      return rad;
    },
    async put({ tickId, room, kind, outcome, result, blockedOn, committedAt }) {
      last.bord(room);
      await db.query('INSERT INTO play.table_ticks (tick_id, table_id, outcome, body, at) VALUES ($1, $2, $3, $4::jsonb, $5)', [
        tickId, room, outcome, somJson({ kind, result, blockedOn }), tid(committedAt),
      ]);
    },
  };
}

export function skapaPausport(db: Las, last: Lasprov): Pausport {
  return {
    async get(spelarId) {
      last.spelare(spelarId);
      return lasPaus(db, spelarId);
    },
    async extend(spelarId, till) {
      last.spelare(spelarId);
      const { rows } = await db.query<{ till: Date }>(
        `INSERT INTO play.player_breaks (player_id, until_at) VALUES ($1, $2)
         ON CONFLICT (player_id) DO UPDATE SET until_at = greatest(player_breaks.until_at, EXCLUDED.until_at)
         RETURNING until_at AS till`,
        [spelarId, tid(till)],
      );
      return rows[0]!.till.getTime();
    },
  };
}

/** Kedjans lås är redan taget, så numret och hashen före hör ihop. */
export function skapaKedjeskrivning(db: Las, last: Lasprov): Pick<Kedjeport, 'append'> {
  return {
    async append({ room, roundId, shoeId, at, parent, type, payload }) {
      last.bord(room);
      if (roundId !== null) kravId(roundId, 'rundan');
      if (shoeId !== null) kravId(shoeId, 'skon');
      tid(at);
      if (parent !== null) kravHeltal(parent, 1);
      somJson(payload);
      const { rows } = await db.query<{ seq: number; hash: string }>('SELECT a.seq, a.hash FROM play.table_audit a ORDER BY a.seq DESC LIMIT 1');
      const seq = (rows[0]?.seq ?? 0) + 1;
      const rad = chainRow(rows[0]?.hash ?? GENESIS, { room, roundId, at, parent, type, payload });
      await db.query(
        `INSERT INTO play.table_audit (table_id, seq, round_id, shoe_id, at_ms, parent_seq, type, payload, previous_hash, hash)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [room, seq, roundId, shoeId, at, parent, type, rad.payload, rad.previousHash, rad.hash],
      );
      return { seq, hash: rad.hash };
    },
  };
}

export function skapaUtkorgsport(db: Las, last: Lasprov): Klockenhet['outbox'] {
  return {
    async put({ roomId, auditSeq, talkId, ver, payload }) {
      last.bord(roomId);
      kravHeltal(ver, 1);
      await db.query('INSERT INTO play.presentation_outbox (table_id, ver, body) VALUES ($1, $2, $3)', [
        roomId, ver, somJson({ auditSeq, talkId, payload }),
      ]);
    },
  };
}
