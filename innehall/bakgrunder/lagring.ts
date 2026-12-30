// Bakgrunderna i databasen. Bara för servern. Rollen studio skriver, och en sparad bakgrund ändras aldrig.
import { type Las, SakertFel, type Tx } from '@scout/grund-databas';
import { type Fil, FilFel, lasFil } from '@scout/grund-filer';
import { lasFilerForPekare } from '@scout/grund-filer/pekare';
import type { Bakgrund, Bakgrundsvisning, UtanFiler } from './format.ts';
import { provaBakgrund } from './kontroll.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** `filer` är id:n i studio.assets. En färg och studion har inga filer. */
export type NyBakgrund = Omit<Bakgrund, 'visning'> & {
  readonly visning: UtanFiler<Bakgrundsvisning>;
  readonly filer: { readonly bild: string; readonly telefonbild: string | null } | null;
};

/** Fälten som kontrollen läser. Adresserna finns inte än, så filernas id:n står i deras ställe. */
function somBakgrund({ filer, ...bakgrund }: NyBakgrund): unknown {
  if (filer === null) return bakgrund;
  const telefonbild = filer.telefonbild === null ? null : `/${filer.telefonbild}`;
  return { ...bakgrund, visning: { ...bakgrund.visning, bild: `/${filer.bild}`, telefonbild } };
}

/**
 * Samma bakgrund en gång till ger `fanns`. En brist ger felet ogiltigt, annat innehåll på samma id ger inaktuell, och en
 * raderad fil ger FilFel saknas.
 */
export async function sparaBakgrund(tx: Tx, bakgrund: NyBakgrund): Promise<'ny' | 'fanns'> {
  // Databasens id är ett uuid. Prövas här, eftersom ett fel i en fråga fäller hela transaktionen.
  if (provaBakgrund(somBakgrund(bakgrund)).length > 0 || !UUID.test(bakgrund.id)) throw new SakertFel('ogiltigt', 422);
  const { id, namn, visning, ursprung, filer } = bakgrund;
  const filid = filer === null ? [] : [filer.bild, filer.telefonbild].filter((en) => en !== null);
  await lasFilerForPekare(tx, filid.map((en) => ({ id: en, slag: 'bakgrunder' })));

  const bild = 'horisont' in visning ? visning : null;
  const rum = visning.slag === 'rum' ? visning : null;
  const varden = [
    id, visning.slag, namn, visning.slag === 'farg' ? visning.farg : null, filer?.bild ?? null, filer?.telefonbild ?? null,
    ursprung?.licens ?? null, ursprung?.kalla ?? null, bild?.ljus ? JSON.stringify(bild.ljus) : null, bild?.horisont ?? null,
    rum?.vridning ?? null, rum?.speglad ?? null, bild?.oskarpa ?? null, bild?.ljusstyrka ?? null,
  ];
  const { rows: nya } = await tx.query(
    `INSERT INTO studio.backgrounds
      (id, kind, label, colour, asset_id, mobile_asset_id, licence, source, light, horizon, rotation, mirrored, blur, brightness)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) ON CONFLICT DO NOTHING RETURNING id`,
    varden,
  );
  if (nya.length > 0) return 'ny';

  // Databasen jämför, så att talen är avrundade på samma sätt på båda sidor.
  const { rows } = await tx.query<{ samma: boolean }>(
    `SELECT (kind, label, colour, asset_id, mobile_asset_id, licence, source, light, horizon, rotation, mirrored, blur, brightness)
      IS NOT DISTINCT FROM ROW($2::text, $3::text, $4::text, $5::uuid, $6::uuid, $7::text, $8::text, $9::jsonb, $10::real,
        $11::real, $12::boolean, $13::real, $14::real) AS samma
    FROM studio.backgrounds WHERE id = $1`,
    varden,
  );
  if (!rows[0]?.samma) throw new SakertFel('inaktuell', 409);
  return 'fanns';
}

/** `borttagen` är en fil som raden pekar på men som är raderad eller på väg bort. Null är ingen fil alls. */
export type Bakgrundsfil = Fil | 'borttagen' | null;

async function filen(db: Las, id: string | null): Promise<Bakgrundsfil> {
  if (id === null) return null;
  try {
    return await lasFil(db, id);
  } catch (fel) {
    if (fel instanceof FilFel && fel.kod === 'saknas') return 'borttagen';
    throw fel;
  }
}

/** Bakgrundens filer. Null i stället för svaret: raden finns inte. */
export async function lasBakgrundsfiler(db: Las, id: string): Promise<{ bild: Bakgrundsfil; telefonbild: Bakgrundsfil } | null> {
  if (!UUID.test(id)) return null;
  const { rows } = await db.query<{ asset_id: string | null; mobile_asset_id: string | null }>(
    'SELECT asset_id, mobile_asset_id FROM studio.backgrounds WHERE id = $1',
    [id],
  );
  const [rad] = rows;
  if (!rad) return null;
  return { bild: await filen(db, rad.asset_id), telefonbild: await filen(db, rad.mobile_asset_id) };
}
