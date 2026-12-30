// Rundans och skons rader. Var och en skrivs en gång och avslutas en gång. Databasen vaktar det, och här prövas låset.
import type { Las } from '@scout/grund-databas';
import { kravHeltal, kravId, tid } from './las.ts';
import { enRad, Radfel, somJson, type Lasprov } from './skriv.ts';
import type { Kedjeport, Klockenhet, Skorad } from './typer.ts';

export function skapaRundport(db: Las, last: Lasprov): Klockenhet['rundor'] {
  return {
    async oppna({ rundaId, bordId, spelversion, skoId, vid }) {
      last.bord(bordId);
      kravId(rundaId, 'rundan');
      kravId(skoId, 'skon');
      kravHeltal(spelversion, 1);
      // Spelet läses ur bordets rad, så att rundan aldrig hamnar på ett annat spel.
      const svar = await db.query(
        `INSERT INTO play.rounds (id, table_id, game_id, game_version, shoe_id, started_at)
         SELECT $1, t.id, t.game_id, $3, $4, $5 FROM play.tables t WHERE t.id = $2`,
        [rundaId, bordId, spelversion, skoId, tid(vid)],
      );
      enRad(svar, 'Bordet finns inte.');
    },
    async avgjord({ rundaId, vid }) {
      kravId(rundaId, 'rundan');
      const nar = tid(vid);
      const { rows } = await db.query<{ bordId: string }>('SELECT r.table_id AS "bordId" FROM play.rounds r WHERE r.id = $1', [rundaId]);
      if (!rows[0]) throw new Radfel('Rundan finns inte.');
      last.bord(rows[0].bordId);
      await db.query('UPDATE play.rounds SET settled_at = $2 WHERE id = $1', [rundaId, nar]);
    },
  };
}

export function skapaSkoport(db: Las, last: Lasprov): Pick<Kedjeport, 'openShoe' | 'closeShoe' | 'shoe' | 'engineDraws'> {
  return {
    async openShoe({ shoeId, room, commitment, openedAt }) {
      last.bord(room);
      kravId(shoeId, 'skon');
      await db.query('INSERT INTO play.shoes (id, table_id, commitment, opened_at) VALUES ($1, $2, $3, $4)', [
        shoeId, room, commitment, tid(openedAt),
      ]);
    },
    async closeShoe({ shoeId, room, proof, closedAt }) {
      last.bord(room);
      kravId(shoeId, 'skon');
      const svar = await db.query('UPDATE play.shoes SET closed_at = $3, proof = $4::json WHERE id = $1 AND table_id = $2', [
        // Utan bevis blir det SQL:s NULL, och då nekar databasen. Texten null hade gått igenom som ett bevis.
        shoeId, room, tid(closedAt), proof === null || proof === undefined ? null : somJson(proof),
      ]);
      enRad(svar, 'Skon finns inte vid bordet.');
    },
    async shoe(skoId) {
      kravId(skoId, 'skon');
      const { rows } = await db.query<Omit<Skorad, 'openedAt' | 'closedAt'> & { openedAt: Date; closedAt: Date | null }>(
        `SELECT s.id AS "shoeId", s.table_id AS room, s.commitment, s.opened_at AS "openedAt", s.closed_at AS "closedAt", s.proof
         FROM play.shoes s WHERE s.id = $1`,
        [skoId],
      );
      const [sko] = rows;
      if (!sko) return null;
      last.bord(sko.room);
      return { ...sko, openedAt: sko.openedAt.getTime(), closedAt: sko.closedAt?.getTime() ?? null };
    },
    async engineDraws(bordId, skoId) {
      last.bord(bordId);
      kravId(skoId, 'skon');
      const { rows } = await db.query<{ payload: string }>(
        `SELECT a.payload FROM play.table_audit a WHERE a.table_id = $1 AND a.shoe_id = $2 AND a.type LIKE 'engine.%' ORDER BY a.seq`,
        [bordId, skoId],
      );
      return rows.flatMap(({ payload }) => (JSON.parse(payload) as { draws?: unknown[] }).draws ?? []);
    },
  };
}
