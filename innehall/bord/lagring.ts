// Borden och tillbehören i databasen. Bara för servern. Rollen studio skriver, och en sparad rad ändras aldrig.
import { SakertFel, type Tx } from '@scout/grund-databas';
import { lasFilerForPekare } from '@scout/grund-filer/pekare';
import type { Bord, Tillbehor } from './format.ts';
import { provaBord, provaTillbehor, text } from './kontroll.ts';
import { MATT } from './matt.ts';

export type Sparat = 'ny' | 'fanns';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const kameranamn = text(120);

/** Prövas före första frågan, eftersom ett fel i en fråga fäller hela transaktionen. Databasens id är ett uuid. */
function krav(id: string, brister: readonly string[], ok: boolean): void {
  if (brister.length > 0 || !UUID.test(id) || !ok) throw new SakertFel('ogiltigt', 422);
}

/** Filen låses tills raden är sparad. En raderad fil ger FilFel saknas. */
async function lasFilen(tx: Tx, fil: string | null): Promise<void> {
  if (fil !== null) await lasFilerForPekare(tx, [{ id: fil, slag: 'bord' }]);
}

/** Raden som redan finns på id:t. Databasen jämför, och allt annat än samma innehåll nekas. */
function fanns([rad]: readonly { samma: boolean }[]): Sparat {
  if (!rad?.samma) throw new SakertFel('inaktuell', 409);
  return 'fanns';
}

/**
 * Sparar bordet med måtten ur MATT. `fil` är bordets 3D-fil i studio.assets, och utan den ritar koden bordet.
 * Samma bord en gång till ger `fanns`. En brist ger felet ogiltigt, och annat innehåll på samma id ger inaktuell.
 */
export async function sparaBord(tx: Tx, bord: Bord, { fil = null }: { fil?: string | null } = {}): Promise<Sparat> {
  // Ett bord med en annan form har andra mått, och dem finns det inga tal för.
  krav(bord.id, provaBord(bord), bord.form === MATT.form);
  await lasFilen(tx, fil);
  const varden = [bord.id, bord.namn, bord.form, bord.filt, bord.tryck, bord.tra, JSON.stringify(MATT), fil];
  const { rows: nya } = await tx.query(
    `INSERT INTO studio.table_designs (id, label, table_shape, felt, print, surface, measures, asset_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING RETURNING id`,
    varden,
  );
  if (nya.length > 0) return 'ny';
  const { rows } = await tx.query<{ samma: boolean }>(
    `SELECT (label, table_shape, felt, print, surface, measures, asset_id)
      IS NOT DISTINCT FROM ROW($2::text, $3::text, $4::text, $5::text, $6::text, $7::jsonb, $8::uuid) AS samma
    FROM studio.table_designs WHERE id = $1`,
    varden,
  );
  return fanns(rows);
}

/** Som `sparaBord`. `kameror` är namnen på de kameror som tillbehöret är gjort för, 1 till 12. Utan fil ritar koden det. */
export async function sparaTillbehor(
  tx: Tx,
  tillbehor: Tillbehor,
  { kameror, fil = null }: { kameror: readonly string[]; fil?: string | null },
): Promise<Sparat> {
  const kamerorna = kameror.length >= 1 && kameror.length <= 12 && kameror.every((en) => kameranamn(en) === null);
  krav(tillbehor.id, provaTillbehor(tillbehor), kamerorna);
  await lasFilen(tx, fil);
  const varden = [tillbehor.id, tillbehor.slag, tillbehor.namn, tillbehor.form, kameror, fil];
  const { rows: nya } = await tx.query(
    `INSERT INTO studio.table_props (id, kind, label, table_shape, cameras, asset_id)
    VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING RETURNING id`,
    varden,
  );
  if (nya.length > 0) return 'ny';
  const { rows } = await tx.query<{ samma: boolean }>(
    `SELECT (kind, label, table_shape, cameras, asset_id)
      IS NOT DISTINCT FROM ROW($2::text, $3::text, $4::text, $5::text[], $6::uuid) AS samma
    FROM studio.table_props WHERE id = $1`,
    varden,
  );
  return fanns(rows);
}
