// Läsningarna mot databasen. Enheten och read delar dem, så att samma rad alltid tolkas lika.
import { type Databaspool, type Las, transaktion } from '@scout/grund-databas';
import { lasPlanbok } from '@scout/grund-planbok';
import { lasAktuellVersion, lasSpelversion, type Spelversion } from '@scout/grund-publicering';
import { arId, lasBord } from './bord.ts';
import { GENESIS, verifyChain } from './kedja.ts';
import type { Bordslasning, Bordsrad, Kedjerad, Kedjesvar, Klockrad, Medlem, Utkorgslasning, Utkorgsrad } from './typer.ts';

// Prövningen av ett värde före frågan. I en transaktion fäller ett fel från databasen allt, en TypeError gör det inte ---

export function kravId(varde: unknown, vad: string): asserts varde is string {
  if (!arId(varde)) throw new TypeError(`Ogiltigt id för ${vad}.`);
}
export function kravHeltal(varde: unknown, minst: 0 | 1): asserts varde is number {
  if (!Number.isSafeInteger(varde) || (varde as number) < minst) throw new TypeError(`Talet är inte ett heltal från ${minst}.`);
}
/** Årtalet 9999 är det sista som skrivs lika i Node och i databasen. */
const SISTA_TID = 253_402_300_799_999;
/** Hela millisekunder till databasens tid. */
export function tid(ms: unknown): string {
  if (!Number.isSafeInteger(ms) || (ms as number) < 0 || (ms as number) > SISTA_TID) {
    throw new TypeError('Tiden är inte hela millisekunder.');
  }
  return new Date(ms as number).toISOString();
}

// Raderna --------------------------------------------------------------------------------------------------------

export async function lasBordsrad(db: Las, bordId: string): Promise<Bordsrad | null> {
  const { rows } = await db.query<Bordsrad>(
    `SELECT t.state AS tillstand, t.phase AS fas, t.open_round_id AS "oppenRundaId", t.version, t.game_version AS spelversion,
       t.presentation_ver AS "presentationVer"
     FROM play.tables t WHERE t.id = $1`,
    [bordId],
  );
  return rows[0] ?? null;
}

const MEDLEM = 'm.player_id AS "actorId", m.generation AS "memberGen", m.active, m.joined_at AS "joinedAt" FROM play.table_members m';
type Medlemsrad = Omit<Medlem, 'joinedAt'> & { joinedAt: Date };
const tillMedlem = (rad: Medlemsrad): Medlem => ({ ...rad, joinedAt: rad.joinedAt.getTime() });

export async function lasMedlem(db: Las, bordId: string, spelarId: string): Promise<Medlem | null> {
  const { rows } = await db.query<Medlemsrad>(`SELECT ${MEDLEM} WHERE m.table_id = $1 AND m.player_id = $2`, [bordId, spelarId]);
  return rows[0] ? tillMedlem(rows[0]) : null;
}

export async function lasMedlemmar(db: Las, bordId: string, activeOnly = false): Promise<Medlem[]> {
  const { rows } = await db.query<Medlemsrad>(
    `SELECT ${MEDLEM} WHERE m.table_id = $1${activeOnly ? ' AND m.active' : ''} ORDER BY m.player_id`,
    [bordId],
  );
  return rows.map(tillMedlem);
}

export async function lasSpelarensBord(db: Las, spelarId: string): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    'SELECT m.table_id AS id FROM play.table_members m WHERE m.player_id = $1 AND m.active ORDER BY m.table_id',
    [spelarId],
  );
  return rows.map(({ id }) => id);
}

export async function lasNarvaro(db: Las, bordId: string, spelarId: string): Promise<number | null> {
  const { rows } = await db.query<{ vid: Date }>(
    'SELECT n.seen_at AS vid FROM play.table_presence n WHERE n.table_id = $1 AND n.player_id = $2',
    [bordId, spelarId],
  );
  return rows[0]?.vid.getTime() ?? null;
}

/** Slaget, svaret och det som blockerade ligger i body. Resten har egna kolumner. */
export async function lasKlockrad(db: Las, tickId: string): Promise<Klockrad | null> {
  const { rows } = await db.query<{ room: string; outcome: Klockrad['outcome']; body: Pick<Klockrad, 'kind' | 'result' | 'blockedOn'>; vid: Date }>(
    'SELECT k.table_id AS room, k.outcome, k.body, k.at AS vid FROM play.table_ticks k WHERE k.tick_id = $1',
    [tickId],
  );
  const [rad] = rows;
  return rad ? { tickId, room: rad.room, ...rad.body, outcome: rad.outcome, committedAt: rad.vid.getTime() } : null;
}

export async function lasPaus(db: Las, spelarId: string): Promise<number | null> {
  const { rows } = await db.query<{ till: Date }>('SELECT b.until_at AS till FROM play.player_breaks b WHERE b.player_id = $1', [spelarId]);
  return rows[0]?.till.getTime() ?? null;
}

// Spelversionen, genom publiceringens läsningar --------------------------------------------------------------------

export function skapaVersionslasning() {
  const spelet = async (db: Las, bordId: string): Promise<string> => {
    const bord = await lasBord(db, bordId);
    if (!bord) throw new Error('Bordet finns inte.');
    return bord.spelId;
  };
  return {
    fryst: async (db: Las, bordId: string, version: number): Promise<Spelversion> =>
      lasSpelversion(db, await spelet(db, bordId), version),
    async aktuell(db: Las, bordId: string): Promise<{ version: Spelversion; oppet: boolean }> {
      const svar = await lasAktuellVersion(db, await spelet(db, bordId));
      if (!svar) throw new Error('Spelet saknar version.');
      return { version: svar.version, oppet: svar.oppet };
    },
  };
}

// Läsningen utanför enheten: en fråga var, direkt på poolen, utom lägets underlag. Rollen bär tidsgränserna -------------

export function skapaLasning(pool: Databaspool): Bordslasning {
  const version = skapaVersionslasning();
  return {
    ...lasPlanbok(pool),
    async room(bordId) {
      kravId(bordId, 'bordet');
      return lasBordsrad(pool, bordId);
    },
    async lagesunderlag(bordId, spelarId) {
      kravId(bordId, 'bordet');
      if (spelarId !== null) kravId(spelarId, 'spelaren');
      // En skrivskyddad ögonblicksbild: den låser ingen rad, så en insats väntar aldrig på den. Den håller en av poolens
      // anslutningar hela tiden, så här står bara det som måste höra ihop.
      return transaktion(pool, async (tx) => {
        const rad = await lasBordsrad(tx, bordId);
        if (!rad) return null;
        const medlemmar = rad.tillstand === null ? [] : await lasMedlemmar(tx, bordId);
        const konto = spelarId === null ? null : { ...(await lasPlanbok(tx).funds(spelarId)), pausedUntil: await lasPaus(tx, spelarId) };
        return { rad, medlemmar, konto };
      }, { lage: 'las' });
    },
    async version(bordId, nr) {
      kravId(bordId, 'bordet');
      return nr === undefined ? (await version.aktuell(pool, bordId)).version : version.fryst(pool, bordId, nr);
    },
    async oppet(bordId) {
      kravId(bordId, 'bordet');
      return (await version.aktuell(pool, bordId)).oppet;
    },
    async members(bordId, { activeOnly } = {}) {
      kravId(bordId, 'bordet');
      return lasMedlemmar(pool, bordId, activeOnly);
    },
    async memberRooms(spelarId) {
      kravId(spelarId, 'spelaren');
      return lasSpelarensBord(pool, spelarId);
    },
    async presence(bordId, spelarId) {
      kravId(bordId, 'bordet');
      kravId(spelarId, 'spelaren');
      return lasNarvaro(pool, bordId, spelarId);
    },
    async schedulingRooms() {
      // xmin byts varje gång raden skrivs, också av en annan process. Medlemskapet ändras för sig och läses i samma sats.
      const { rows } = await pool.query<{ bordId: string; stamp: string; occupied: boolean }>(
        `SELECT t.id AS "bordId", t.xmin::text AS stamp,
           EXISTS (SELECT FROM play.table_members m WHERE m.table_id = t.id AND m.active) AS occupied
         FROM play.tables t ORDER BY t.id`,
      );
      return rows;
    },
    tick: (tickId) => lasKlockrad(pool, tickId),
    async pausedUntil(spelarId) {
      kravId(spelarId, 'spelaren');
      return lasPaus(pool, spelarId);
    },
  };
}

/** Den enda skrivningen vid sidan av enheten, utom utkorgens kvittens. En äldre tid ändrar inget. */
export async function skrivNarvaro(pool: Databaspool, bordId: string, spelarId: string, vid: number): Promise<void> {
  kravId(bordId, 'bordet');
  kravId(spelarId, 'spelaren');
  await pool.query(
    `INSERT INTO play.table_presence (table_id, player_id, seen_at) VALUES ($1, $2, $3)
     ON CONFLICT (table_id, player_id) DO UPDATE SET seen_at = EXCLUDED.seen_at WHERE table_presence.seen_at < EXCLUDED.seen_at`,
    [bordId, spelarId, tid(vid)],
  );
}

// Utkorgen, bort i steg 8 ----------------------------------------------------------------------------------------

export function skapaUtkorg(pool: Databaspool): Utkorgslasning {
  return {
    async pending() {
      const { rows } = await pool.query<{ roomId: string; ver: number; body: string }>(
        `SELECT u.table_id AS "roomId", u.ver, u.body FROM play.presentation_outbox u WHERE u.status = 'pending' ORDER BY u.table_id, u.ver`,
      );
      return rows.map(({ roomId, ver, body }) => ({ roomId, ver, ...(JSON.parse(body) as Omit<Utkorgsrad, 'roomId' | 'ver'>) }));
    },
    async deliveredVer(bordId) {
      kravId(bordId, 'bordet');
      const { rows } = await pool.query<{ ver: number }>('SELECT d.ver FROM play.presentation_delivery d WHERE d.table_id = $1', [bordId]);
      return rows[0]?.ver ?? 0;
    },
    async ack({ roomId, ver }, status) {
      kravId(roomId, 'bordet');
      if (!['delivered', 'superseded'].includes(status)) throw new TypeError('Okänt läge i utkorgen.');
      // En sats: raden kvitteras och bordets senaste version flyttas fram tillsammans.
      await pool.query(
        `WITH klar AS (
           UPDATE play.presentation_outbox SET status = $3 WHERE table_id = $1 AND ver = $2 AND status = 'pending' RETURNING table_id, ver
         )
         INSERT INTO play.presentation_delivery (table_id, ver) SELECT k.table_id, k.ver FROM klar k WHERE $3 = 'delivered'
         ON CONFLICT (table_id) DO UPDATE SET ver = greatest(presentation_delivery.ver, EXCLUDED.ver)`,
        [roomId, ver, status],
      );
    },
  };
}

// Kedjan ---------------------------------------------------------------------------------------------------------

const KEDJERADER = 1000;

/** Hela kedjan, i omgångar. Raderna är fasta och får sina nummer i ordning, så omgångarna hör ihop utan transaktion. */
export async function provaKedjan(pool: Las): Promise<Kedjesvar> {
  let head: { seq: number; hash: string } | null = null;
  for (;;) {
    const { rows } = await pool.query<Kedjerad>(
      `SELECT a.seq, a.table_id AS room, a.round_id AS "roundId", a.at_ms AS at, a.parent_seq AS parent, a.type, a.payload,
         a.previous_hash AS "previousHash", a.hash
       FROM play.table_audit a WHERE a.seq > $1 ORDER BY a.seq LIMIT $2`,
      [head?.seq ?? 0, KEDJERADER],
    );
    const [forsta] = rows;
    if (!forsta) return { ok: true, head };
    // Numret ingår inte i hashen, så hoppet mellan två omgångar prövas här.
    if (forsta.seq !== (head?.seq ?? 0) + 1) return { ok: false, seq: forsta.seq, reason: 'sequence gap' };
    const svar: Kedjesvar = verifyChain(rows, head?.hash ?? GENESIS);
    if (!svar.ok || rows.length < KEDJERADER) return svar;
    head = svar.head;
  }
}
