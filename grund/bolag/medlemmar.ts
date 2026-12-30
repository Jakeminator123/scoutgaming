// Medlemsraderna: läsa dem, revisionen och skyddet av den sista administratören.
import type { Las, Tx } from '@scout/grund-databas';
import { type BolagsAktor, kravOmlast } from '@scout/grund-konton';
import type { Bolagsroll } from './behorighet.ts';
import { BOLAGSKOLUMNER, kravBolagslas, tolkaId } from './bolag.ts';
import { BolagsFel } from './fel.ts';
import type { Bolag, Medlemsrad } from './typer.ts';

/** Bara aktiva medlemskap i aktiva bolag, i namnordning. Aktören ska vara läst i samma transaktion. */
export async function minaBolag(db: Las, aktor: BolagsAktor): Promise<readonly (Bolag & { roll: Bolagsroll })[]> {
  kravOmlast(db, aktor);
  if (aktor.slag !== 'operator') throw new BolagsFel('nekad');
  const { rows } = await db.query<Bolag & { roll: Bolagsroll }>(
    `SELECT ${BOLAGSKOLUMNER}, m.role AS roll
     FROM identity.operator_memberships m JOIN identity.operators o ON o.id = m.operator_id
     WHERE m.account_id = $1 AND m.status = 'active' AND o.status = 'active'
     ORDER BY lower(o.name), o.id`,
    [aktor.kontoId],
  );
  return rows;
}

// Inre -----------------------------------------------------------------------------------------------------------

const KOLUMNER = 'account_id AS "kontoId", role AS roll, status AS lage, revision';

export async function lasMedlem(db: Las, operatorId: string, kontoId: string): Promise<Medlemsrad | null> {
  const [bolag, konto] = [tolkaId(operatorId), tolkaId(kontoId)];
  if (bolag === null || konto === null) return null;
  const { rows } = await db.query<Medlemsrad>(
    `SELECT ${KOLUMNER} FROM identity.operator_memberships WHERE operator_id = $1 AND account_id = $2`,
    [bolag, konto],
  );
  return rows[0] ?? null;
}

/** Alla medlemmar, också inbjudna och avstängda, i den ordning de kom med. */
export async function lasMedlemmar(db: Las, operatorId: string): Promise<readonly Medlemsrad[]> {
  const { rows } = await db.query<Medlemsrad>(
    `SELECT ${KOLUMNER} FROM identity.operator_memberships WHERE operator_id = $1 ORDER BY created_at, account_id`,
    [tolkaId(operatorId)],
  );
  return rows;
}

/** Kräver bolagets lås ensamt. finns när kontot redan har en rad i bolaget. */
export async function laggTillMedlem(
  tx: Tx,
  ny: { operatorId: string; kontoId: string; roll: Bolagsroll; lage: 'invited' | 'active' },
): Promise<Medlemsrad> {
  kravBolagslas(tx, ny.operatorId, true);
  const { rows } = await tx.query<Medlemsrad>(
    `INSERT INTO identity.operator_memberships (operator_id, account_id, role, status) VALUES ($1, $2, $3, $4)
     ON CONFLICT (operator_id, account_id) DO NOTHING RETURNING ${KOLUMNER}`,
    [ny.operatorId, ny.kontoId, ny.roll, ny.lage],
  );
  const [rad] = rows;
  if (!rad) throw new BolagsFel('finns');
  return rad;
}

const arAktivAdmin = ({ roll, lage }: Pick<Medlemsrad, 'roll' | 'lage'>): boolean => roll === 'admin' && lage === 'active';

/** Kräver bolagets lås ensamt. inaktuell vid fel revision, sista_admin när ingen aktiv administratör blir kvar. */
export async function andraMedlem(
  tx: Tx,
  fore: Medlemsrad & { operatorId: string },
  till: { roll: Bolagsroll } | { lage: 'active' | 'suspended' },
): Promise<Medlemsrad> {
  kravBolagslas(tx, fore.operatorId, true);
  // Raderna läses här, under låset. fore säger bara vilken revision som anroparen har sett.
  const alla = await lasMedlemmar(tx, fore.operatorId);
  const nu = alla.find(({ kontoId }) => kontoId === fore.kontoId);
  if (nu?.revision !== fore.revision) throw new BolagsFel('inaktuell');
  const { roll, lage } = { ...nu, ...till };
  const andra = alla.filter((rad) => rad !== nu);
  if (alla.some(arAktivAdmin) && ![...andra, { roll, lage }].some(arAktivAdmin)) throw new BolagsFel('sista_admin');
  const { rows } = await tx.query<Medlemsrad>(
    `UPDATE identity.operator_memberships SET role = $4, status = $5, revision = revision + 1
     WHERE operator_id = $1 AND account_id = $2 AND revision = $3 RETURNING ${KOLUMNER}`,
    [fore.operatorId, nu.kontoId, nu.revision, roll, lage],
  );
  const [efter] = rows;
  if (!efter) throw new BolagsFel('inaktuell');
  return efter;
}

/**
 * Kontots inbjudningar som fortfarande gäller, i id-ordning. Ger revisionerna till journalen. Tar inget bolagslås: den
 * kan bara göra administratörerna fler.
 *
 * Kontot har en enda länk, och den kan komma från ett annat bolag. Därför räknas tiden för varje rad: från inbjudan
 * eller från den senaste länken som just det bolaget skickade. Länken gäller i 72 timmar (GILTIG i konton/lank.ts).
 * Raden får en timme till, eftersom dess tid sätts strax före länkens. Annars kunde en giltig länk missa sin egen rad.
 */
export async function aktiveraMedlemskap(
  tx: Tx,
  kontoId: string,
): Promise<readonly { operatorId: string; fore: number; efter: number }[]> {
  const { rows } = await tx.query<{ operatorId: string; fore: number; efter: number }>(
    `WITH klara AS (
       UPDATE identity.operator_memberships m SET status = 'active', revision = m.revision + 1
       WHERE m.account_id = $1 AND m.status = 'invited' AND now() - interval '73 hours' < greatest(m.created_at, (
         SELECT max(j.at) FROM identity.journal j
         WHERE j.subject_kind = 'account' AND j.subject_id = m.account_id::text
           AND j.operator_id = m.operator_id AND j.action = 'account.link_sent'))
       RETURNING m.operator_id, m.revision
     ) SELECT operator_id AS "operatorId", revision - 1 AS fore, revision AS efter FROM klara ORDER BY operator_id`,
    [kontoId],
  );
  return rows;
}
