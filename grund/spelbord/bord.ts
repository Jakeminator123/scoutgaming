// Från bordets id till spelet, och från spelet till bordet.
import type { Las } from '@scout/grund-databas';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Samma form överallt: små bokstäver. Annars hade databasen fallit på texten, och i en transaktion fällt allt. */
export const arId = (varde: unknown): varde is string => typeof varde === 'string' && UUID.test(varde);

/** null: bordet finns inte. Ett ogiltigt id finns inte heller. */
export async function lasBord(db: Las, bordId: string): Promise<{ bordId: string; spelId: string; bolagId: string } | null> {
  if (!arId(bordId)) return null;
  const { rows } = await db.query<{ bordId: string; spelId: string; bolagId: string }>(
    'SELECT t.id AS "bordId", t.game_id AS "spelId", t.operator_id AS "bolagId" FROM play.tables t WHERE t.id = $1',
    [bordId],
  );
  return rows[0] ?? null;
}

/** nr är bordets nummer i spelet, 1 om inget sägs. null: spelet har inget sådant bord. */
export async function lasBordForSpel(db: Las, spelId: string, nr = 1): Promise<{ bordId: string } | null> {
  if (!arId(spelId)) return null;
  const { rows } = await db.query<{ bordId: string }>(
    'SELECT t.id AS "bordId" FROM play.tables t WHERE t.game_id = $1 AND t.table_no = $2',
    [spelId, nr],
  );
  return rows[0] ?? null;
}
