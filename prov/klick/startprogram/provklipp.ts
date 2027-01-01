// Två påhittade rörelser som ingen har granskat, för Standarddealern på ett enda kort, så att kartan i studion har något att godkänna
// på den egna datorn. De är kopior av listans rad och har ingen fil att spela: kartan och steg 4 säger det.
import { createHash } from 'node:crypto';
import { transaktion } from '@scout/grund-databas';
import { type Fil, filsokvag, registreraFil } from '@scout/grund-filer';
import { SKON } from '@scout/innehall-rorelser/paket/graf';
import { lasDockansLista } from '@scout/innehall-scener/lagring';
import { medPool } from './konton.ts';
import type { Igang } from './spelen.ts';

/** Kort 1 till plats 2, som en hel giv. Kortet finns i listan som läggs in, och i provhanden Dealern har blackjack. */
export const PROVKORTET = { handling: 'ge-kort', plats: 2, hand: 1, kort: 1 } as const;

/** Id:n är fasta, så att en körning till hittar samma klipp. De är olika långa, så att de går att skilja åt. */
const KLIPPEN = [
  { id: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f921', fil: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f922', slug: 'provklipp-1', namn: 'Provklipp 1', kortare: 0 },
  { id: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f923', fil: '5d1c7a52-90f3-4b6e-8a27-3e64c0b1f924', slug: 'provklipp-2', namn: 'Provklipp 2', kortare: 6 },
] as const;

/** Raden om en fil som aldrig har funnits. Den ligger i studions eget lager, så ingen spelare kan fråga efter den. */
function filraden(id: string, namn: string): Fil {
  const innehall = Buffer.from(`${namn}, utan rörelse`);
  const [sha256, contentType] = [createHash('sha256').update(innehall).digest('hex'), 'application/json'];
  return { id, slag: 'rorelser', store: 'blob', path: filsokvag('rorelser', id, sha256, contentType), sha256, bytes: innehall.length, contentType, personId: null };
}

/** Kräver startinnehållet med dockan. Går att köra om, och ett val som redan är sparat ligger kvar. */
export async function laggInProvklipp({ databas }: Pick<Igang, 'databas'>): Promise<void> {
  await medPool(databas.studio, databas.ca, (pool) => transaktion(pool, async (tx) => {
    const dockans = await lasDockansLista(tx);
    if (!dockans) throw new Error('Dockans lista är inte inlagd, så provklippen har inget kort.');
    const { dealerId, lista } = dockans;
    const { handling, plats, hand, kort } = PROVKORTET;
    for (const { id, fil, slug, namn, kortare } of KLIPPEN) {
      await registreraFil(tx, filraden(fil, namn));
      await tx.query(
        `INSERT INTO studio.motions (id, slug, label, action, seat, hand, card, dealer_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (id) DO NOTHING`,
        [id, slug, namn, handling, plats, hand, kort, dealerId],
      );
      await tx.query(
        `INSERT INTO studio.motion_versions (motion_id, version, asset_id, frames, fps, start_anchor, start_anchor_version, end_anchor, end_anchor_version,
           handover_frame, table_shape, source, rights)
         SELECT $1, 1, $2, v.frames - $3::int, v.fps, v.start_anchor, v.start_anchor_version, v.end_anchor, v.end_anchor_version,
           v.handover_frame, v.table_shape, 'drawn', 'cleared'
         FROM studio.motion_schedule_items i JOIN studio.motion_versions v ON v.motion_id = i.motion_id AND v.version = i.motion_version
         WHERE i.schedule_id = $4 AND i.schedule_version = $5 AND i.choice = 'forval'
           AND i.action = $6 AND i.seat = $7 AND i.hand = $8 AND i.card = $9 AND v.start_anchor = $10 AND v.end_anchor = $10
         ON CONFLICT DO NOTHING`,
        [id, fil, kortare, lista.id, lista.version, handling, plats, hand, kort, SKON],
      );
    }
    const { rows } = await tx.query('SELECT FROM studio.motion_versions WHERE motion_id = ANY($1)', [KLIPPEN.map(({ id }) => id)]);
    if (rows.length !== KLIPPEN.length) throw new Error('Listan har inte kortet som provklippen hör till.');
  }));
}
