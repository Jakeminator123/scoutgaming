// Filernas rader låses innan en ny rad får peka på dem. Bara servern läser den här.
import type { Tx } from '@scout/grund-databas';
import { FilFel } from './fel.ts';
import type { Slag } from './format.ts';
import { type Filrad, KOLUMNER, kravId, tillFil } from './register.ts';
import type { Fil } from './typer.ts';

/**
 * Låser raderna tills transaktionen är klar och svarar i den ordning de frågades. begarRadering låser samma rad och väntar
 * alltså på den som sparar. Okänd, raderad eller av fel slag ger saknas. En läsande transaktion ger ogiltigt.
 */
export async function lasFilerForPekare(tx: Tx, filer: readonly { id: string; slag: Slag }[]): Promise<readonly Fil[]> {
  if (tx.lage !== 'skriv') throw new FilFel('ogiltigt');
  for (const { id } of filer) kravId(id);
  if (filer.length === 0) return [];
  // I id-ordning, så att två som sparar samma filer aldrig väntar på varandra. Raden läses om efter väntan.
  const { rows } = await tx.query<Filrad & { borttagen: boolean }>(
    `SELECT ${KOLUMNER}, delete_requested_at IS NOT NULL AS borttagen FROM studio.assets WHERE id = ANY($1::uuid[]) ORDER BY id FOR SHARE`,
    [filer.map(({ id }) => id)],
  );
  return filer.map(({ id, slag }) => {
    const rad = rows.find((en) => en.id === id);
    if (!rad || rad.borttagen || rad.kind !== slag) throw new FilFel('saknas');
    return tillFil(rad);
  });
}

/**
 * Låser filerna i en låst scen, åt den som skriver scenversionen: efter att raden är skriven och i samma transaktion. Det
 * är samma filer som begarRadering söker bland, också de som är underlag. En fil som just begärs bort ger saknas. Var den
 * redan begärd när frågan ställdes hoppas den över, så den som anropar prövar efteråt att scenen har alla sina filer. En
 * scen utan filer ger en tom lista.
 */
export async function lasScenensFiler(tx: Tx, { sceneId, version }: { sceneId: string; version: number }): Promise<readonly Fil[]> {
  if (tx.lage !== 'skriv') throw new FilFel('ogiltigt');
  kravId(sceneId);
  const { rows } = await tx.query<{ id: string; slag: Slag }>(
    `SELECT DISTINCT a.id, a.kind AS slag FROM studio.locked_scene_assets s JOIN studio.assets a ON a.id = s.asset_id
     WHERE s.scene_id = $1 AND s.scene_version = $2 AND a.delete_requested_at IS NULL ORDER BY 1`,
    [sceneId, version],
  );
  return lasFilerForPekare(tx, rows);
}
