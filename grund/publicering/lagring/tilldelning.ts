// Vilka scener ett bolag får publicera. Raden i publish.operator_scenes står kvar när scenen återkallas.
import { type Aktor, lasBolagEnsam, skrivJournal } from '@scout/grund-bolag';
import type { Tx } from '@scout/grund-databas';
import { PubliceringsFel } from '../fel.ts';
import { MAX_BOLAG } from '../tak.ts';
import type { ScenBegaran, Tilldelning } from '../typer.ts';
import { kravNyckel, oppnaBolag, tolkaId } from './gemensamt.ts';

/**
 * Ett eller flera bolag i ett anrop. Bolagen låses i id-ordning, och varje bolag får sin egen journalrad. Ett bolag som
 * redan har scenen ändras inte. Ett fel för ett bolag fäller hela anropet.
 */
export async function tilldelaScen(
  tx: Tx,
  aktor: Aktor,
  begaran: { operatorIds: readonly string[]; sceneId: string; requestId: string },
): Promise<void> {
  const { operatorIds } = begaran;
  if (operatorIds.length < 1 || operatorIds.length > MAX_BOLAG) throw new PubliceringsFel('ogiltigt');
  const requestId = kravNyckel(begaran.requestId);
  const bolagen = [...new Set(operatorIds.map(kravId))].sort();

  // Alla bolagens lås före den första rätten: prövningen låser kontot, och det låset kommer alltid efter bolagens.
  for (const operatorId of bolagen) await lasBolagEnsam(tx, operatorId);
  for (const operatorId of bolagen) await oppnaBolag(tx, aktor, operatorId, 'scen.tilldela');

  const sceneId = kravId(begaran.sceneId);
  const { rows: scener } = await tx.query("SELECT s.id FROM studio.scenes s WHERE s.id = $1 AND s.status = 'active'", [sceneId]);
  if (scener.length !== 1) throw new PubliceringsFel('saknas');

  const { rows } = await tx.query<{ operatorId: string }>(
    `INSERT INTO publish.operator_scenes AS t (operator_id, scene_id, granted_by)
     SELECT b.id, $2::uuid, $3::uuid FROM unnest($1::uuid[]) AS b (id)
     ON CONFLICT ON CONSTRAINT operator_scenes_pkey
       DO UPDATE SET granted_by = excluded.granted_by, granted_at = excluded.granted_at, revoked_at = NULL
       WHERE t.revoked_at IS NOT NULL
     RETURNING t.operator_id AS "operatorId"`,
    [bolagen, sceneId, aktor.kontoId],
  );
  const andrade = new Set(rows.map((rad) => rad.operatorId));
  for (const operatorId of bolagen) {
    if (andrade.has(operatorId)) await skrivRad(tx, aktor, 'scene.assigned', { operatorId, sceneId, requestId });
  }
}

/** Stoppar bara nya val. Inget spel stängs, och en redan återkallad scen ändras inte. */
export async function aterkallaScen(tx: Tx, aktor: Aktor, begaran: ScenBegaran): Promise<void> {
  const requestId = kravNyckel(begaran.requestId);
  const { id: operatorId } = await oppnaBolag(tx, aktor, begaran.operatorId, 'scen.tilldela');
  const sceneId = kravId(begaran.sceneId);
  const { rows: [har] } = await tx.query<{ aterkallad: Date | null }>(
    'SELECT t.revoked_at AS aterkallad FROM publish.operator_scenes t WHERE t.operator_id = $1 AND t.scene_id = $2',
    [operatorId, sceneId],
  );
  if (!har) throw new PubliceringsFel('saknas');
  if (har.aterkallad !== null) return;
  await tx.query('UPDATE publish.operator_scenes SET revoked_at = now() WHERE operator_id = $1 AND scene_id = $2', [operatorId, sceneId]);
  await skrivRad(tx, aktor, 'scene.revoked', { operatorId, sceneId, requestId });
}

/** Också återkallade, i ordning efter tilldelningens tid. Namnet är scenens. */
export async function lasTilldelade(tx: Tx, aktor: Aktor, operatorId: string): Promise<readonly Tilldelning[]> {
  const bolag = await oppnaBolag(tx, aktor, operatorId, 'scen.lasa');
  const { rows } = await tx.query<Tilldelning>(
    `SELECT t.scene_id AS "sceneId", s.label AS namn, t.granted_at AS tilldelad, t.revoked_at AS aterkallad
     FROM publish.operator_scenes t JOIN studio.scenes s ON s.id = t.scene_id
     WHERE t.operator_id = $1 ORDER BY t.granted_at, t.scene_id`,
    [bolag.id],
  );
  return rows;
}

// Inre -----------------------------------------------------------------------------------------------------------

/** Ett id med fel form får samma svar som ett okänt. */
function kravId(varde: string): string {
  const id = tolkaId(varde);
  if (id === null) throw new PubliceringsFel('saknas');
  return id;
}

/** En tilldelning har ingen revision, så raden bär ingen. */
const skrivRad = (tx: Tx, aktor: Aktor, handling: 'scene.assigned' | 'scene.revoked', { operatorId, sceneId, requestId }: ScenBegaran) =>
  skrivJournal(tx, { operatorId, aktor, handling, slag: 'scene', id: sceneId, fore: null, efter: null, detalj: {}, requestId });
