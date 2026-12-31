// Riggen i databasen: raden som varje dockversion pekar på, och filen med ledlistan. Bara för servern, och bara rollen
// studio skriver. En sparad rigg ändras aldrig: en ny ledlista får ett nytt nummer, och då ett nytt namn och en ny sökväg.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { SakertFel, type Tx } from '@scout/grund-databas';
import { registreraFil } from '@scout/grund-filer';
import { LEDLISTA, MIMIK, RIGGNAMN } from './format.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Halsens led har två namn, men en docka har bara en av dem. */
const LEDER = LEDLISTA.leder.length + 1;
const FORMER = MIMIK.gemensam.length;

/**
 * Sparar riggen som ligger i repot. `filId` är ledlistans id i studio.assets. Samma rigg en gång till ger `fanns`. Annat
 * innehåll på samma version, eller ett annat id för den, ger felet inaktuell. Ett id med fel form ger ogiltigt.
 */
export async function sparaRigg(tx: Tx, { id, filId }: { id: string; filId: string }): Promise<'ny' | 'fanns'> {
  if (![id, filId].every((en) => UUID.test(en))) throw new SakertFel('ogiltigt', 422);
  const ledlistan = await readFile(new URL('leder.json', import.meta.url));
  await registreraFil(tx, {
    id: filId,
    slag: 'rigg',
    store: 'repo',
    path: `innehall/rigg/leder.json@${LEDLISTA.version}`,
    sha256: createHash('sha256').update(ledlistan).digest('hex'),
    bytes: ledlistan.byteLength,
    contentType: 'application/json',
    personId: null,
  });
  const varden = [id, RIGGNAMN, LEDER, FORMER, filId];
  const { rows: nya } = await tx.query(
    `INSERT INTO studio.rigs (id, name, joints, morphs, definition_asset_id) VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT DO NOTHING RETURNING id`,
    varden,
  );
  if (nya.length > 0) return 'ny';
  const { rows } = await tx.query<{ samma: boolean }>(
    `SELECT (name, joints, morphs, definition_asset_id) IS NOT DISTINCT FROM ROW($2::text, $3::integer, $4::integer, $5::uuid) AS samma
    FROM studio.rigs WHERE id = $1`,
    varden,
  );
  if (!rows[0]?.samma) throw new SakertFel('inaktuell', 409);
  return 'fanns';
}
