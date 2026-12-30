// Utkorgens mottagare: den senaste presentationen per bord. Bort i steg 8.
// Den skriver bara i sin egen tabell och når varken bordets tillstånd, plånboken, skon eller kedjan.
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { fingerprint } from './nycklar.ts';
import type { Mottag, Utkorgsrad } from './typer.ts';

export type Mottagare = {
  /** Kastar vid samma version med annat innehåll, och när översättaren faller. Raden ligger då kvar i utkorgen. */
  mottag: Mottag;
  /** Den senast mottagna versionen, 0 om ingen finns. */
  senaste(bordId: string): Promise<number>;
  aktuell(bordId: string): Promise<unknown>;
};

export function skapaMottagare({ pool, oversatt }: { pool: Databaspool; oversatt: (rad: Utkorgsrad) => unknown }): Mottagare {
  return {
    async mottag(rad) {
      if (typeof rad?.roomId !== 'string' || !rad.roomId || !Number.isSafeInteger(rad.ver) || rad.ver < 1) {
        throw new TypeError('Ogiltig rad ur utkorgen.');
      }
      const avtryck = fingerprint(rad);
      const innehall = JSON.stringify({ row: rad, presentation: oversatt(rad) });
      return transaktion(pool, async (tx) => {
        // Klass 4: ett lås per bord, så att prövningen och skrivningen hör ihop också mellan två processer.
        await tx.query('SELECT pg_advisory_xact_lock(4, hashtext($1))', [rad.roomId]);
        const [sparad] = (
          await tx.query<{ ver: number; fingerprint: string }>(
            'SELECT ver, fingerprint FROM play.presentation_receiver WHERE table_id = $1',
            [rad.roomId],
          )
        ).rows;
        if (sparad && rad.ver < sparad.ver) return 'stale';
        if (sparad && rad.ver === sparad.ver) {
          if (sparad.fingerprint !== avtryck) throw new Error('presentation_version_conflict');
          return 'applied'; // Kvittensen kom bort. Raden är redan mottagen och skrivs inte igen.
        }
        await tx.query(
          `INSERT INTO play.presentation_receiver (table_id, ver, fingerprint, body) VALUES ($1, $2, $3, $4)
           ON CONFLICT (table_id) DO UPDATE SET ver = EXCLUDED.ver, fingerprint = EXCLUDED.fingerprint, body = EXCLUDED.body`,
          [rad.roomId, rad.ver, avtryck, innehall],
        );
        return 'applied';
      });
    },
    senaste: (bordId) =>
      transaktion(
        pool,
        async (tx) =>
          (await tx.query<{ ver: number }>('SELECT ver FROM play.presentation_receiver WHERE table_id = $1', [bordId])).rows[0]?.ver ?? 0,
        { lage: 'las' },
      ),
    aktuell: (bordId) =>
      transaktion(
        pool,
        async (tx) => {
          const [rad] = (await tx.query<{ body: string }>('SELECT body FROM play.presentation_receiver WHERE table_id = $1', [bordId])).rows;
          return rad ? ((JSON.parse(rad.body) as { presentation?: unknown }).presentation ?? null) : null;
        },
        { lage: 'las' },
      ),
  };
}
