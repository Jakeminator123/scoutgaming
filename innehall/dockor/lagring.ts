// Dealern i databasen. Bara för servern, och bara rollen studio skriver.
import { randomUUID } from 'node:crypto';
import { SakertFel, type Tx } from '@scout/grund-databas';
import type { Dealer } from './format.ts';
import { provaDealer } from './kontroll.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** Går aldrig att ändra och står kvar efter en radering. Den räknas därför ur id:t och aldrig ur namnet. */
const slugen = (id: string): string => `dealer-${id.slice(-12)}`;

/**
 * Lägger in dealern som ett utkast. Utan id får den ett nytt. Samma id och slag en gång till ger `fanns`, också när studion
 * har bytt namnet. Ett annat slag på samma id ger felet inaktuell, och en brist ger ogiltigt.
 */
export async function skapaDealer(tx: Tx, ny: Dealer & { id?: string }): Promise<{ id: string; utfall: 'ny' | 'fanns' }> {
  const { id = randomUUID(), ...dealer } = ny;
  // Prövas före första frågan, eftersom ett fel i en fråga fäller hela transaktionen.
  if (!UUID.test(id) || provaDealer(dealer).length > 0) throw new SakertFel('ogiltigt', 422);
  const { rows: nya } = await tx.query(
    'INSERT INTO studio.dealers (id, slug, label, kind) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING id',
    [id, slugen(id), dealer.namn, dealer.slag],
  );
  if (nya.length > 0) return { id, utfall: 'ny' };
  const { rows } = await tx.query<{ kind: string }>('SELECT kind FROM studio.dealers WHERE id = $1', [id]);
  if (rows[0]?.kind !== dealer.slag) throw new SakertFel('inaktuell', 409);
  return { id, utfall: 'fanns' };
}
