// Läsningen av filmklippen i databasen. Bara för servern, som rollen studio.
import type { Las } from '@scout/grund-databas';
import type { Klippuppgift } from '@scout/innehall-rorelsescheman/format';
import type { Filmklipp } from './format.ts';
import { somUppgift } from './uppgift.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const FALTEN = `c.action, c.seat, c.hand, c.card, c.direction, c.start_anchor, c.start_anchor_version, c.end_anchor,
    c.end_anchor_version, c.frames, c.fps, c.camera, c.table_shape, c.rights`;
/** Databasen ser inte att ett klipps beställning gäller en annan dealer, så det prövas här. Ett klipp utan beställning går igenom. */
const DEALERNS = 'c.dealer_id = $1 AND (c.order_id IS NULL OR o.dealer_id = c.dealer_id)';
type Klipprad = {
  action: string; seat: Filmklipp['plats']; hand: Filmklipp['hand']; card: number | null; direction: Filmklipp['riktning'];
  start_anchor: string; start_anchor_version: string; end_anchor: string; end_anchor_version: string;
  frames: number; fps: number; camera: string; table_shape: string; rights: Filmklipp['rattighet'];
};
const uppgiften = (rad: Klipprad): Klippuppgift => somUppgift({
  handling: rad.action, plats: rad.seat, hand: rad.hand, kort: rad.card, riktning: rad.direction,
  fran: { namn: rad.start_anchor, version: rad.start_anchor_version }, till: { namn: rad.end_anchor, version: rad.end_anchor_version },
  rutor: rad.frames, bilderPerSekund: rad.fps, kamera: rad.camera, bordsform: rad.table_shape, rattighet: rad.rights,
});

/**
 * Det som klippet är gjort för, och filmfilens SHA-256. Null när klippet saknas, hör till en annan dealer eller har en
 * beställning som gäller en annan dealer.
 */
export async function lasFilmuppgift(
  db: Las, { id, dealerId }: { readonly id: string; readonly dealerId: string },
): Promise<{ readonly uppgift: Klippuppgift; readonly avtryck: string } | null> {
  if (!UUID.test(id) || !UUID.test(dealerId)) return null;
  const { rows: [rad] } = await db.query<Klipprad & { sha256: string }>(
    `SELECT ${FALTEN}, f.sha256
    FROM studio.film_clips c JOIN studio.assets f ON f.id = c.film_asset_id LEFT JOIN studio.orders o ON o.id = c.order_id
    WHERE ${DEALERNS} AND c.id = $2`,
    [dealerId, id],
  );
  return rad ? { avtryck: rad.sha256, uppgift: uppgiften(rad) } : null;
}

/** Filmdealrarna i bruk, efter namn. En docka och en pensionerad dealer är inte med. */
export async function lasFilmdealers(db: Las): Promise<readonly { readonly id: string; readonly namn: string }[]> {
  const { rows } = await db.query<{ id: string; namn: string }>(
    "SELECT id, label AS namn FROM studio.dealers WHERE kind = 'film' AND status <> 'retired' ORDER BY label, id",
  );
  return rows;
}

/**
 * Det som en dealers klipp är gjorda för, i en fast ordning. Bara klipp som går att använda: inte underkända eller spärrade, och
 * inte dem som ägaren har raderat eller som är tillbakadragna. Ett klipp som väntar på granskning är med.
 */
export async function lasDealernsFilmer(db: Las, dealerId: string): Promise<readonly Klippuppgift[]> {
  if (!UUID.test(dealerId)) return [];
  const { rows } = await db.query<Klipprad>(
    `SELECT ${FALTEN} FROM studio.film_clips c LEFT JOIN studio.orders o ON o.id = c.order_id
    WHERE ${DEALERNS} AND c.review <> 'rejected' AND c.rights <> 'blocked' AND NOT EXISTS (
      SELECT FROM studio.clip_choices v WHERE v.clip_id = c.id AND v.dealer_id = c.dealer_id AND num_nonnulls(v.withdrawn_at, v.removed_at) > 0
    ) ORDER BY c.id`,
    [dealerId],
  );
  return rows.map(uppgiften);
}
