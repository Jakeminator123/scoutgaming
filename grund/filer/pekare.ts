// Filernas rader låses innan en ny rad får peka på dem. Bara servern läser den här.
import type { Tx } from '@scout/grund-databas';
import { FilFel } from './fel.ts';
import type { Slag } from './format.ts';
import { type Filrad, KOLUMNER, kravId, tillFil } from './register.ts';
import type { Fil } from './typer.ts';

/**
 * Låser raderna tills transaktionen är klar och svarar i den ordning de frågades. En radering ändrar samma rad och väntar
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
