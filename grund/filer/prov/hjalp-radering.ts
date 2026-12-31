// Hjälp till proven av raderingen: scener som pekar på en fil, radernas läge, och två transaktioner bredvid varandra.
import assert from 'node:assert/strict';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, type Fragare, transaktion, type Tx } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { markeraDealerfiler } from '../radering.ts';
import { registreraFil } from '../register.ts';
import type { Fil } from '../typer.ts';
import { nyFil, nyttId } from './hjalp-register.ts';

/** En fri bakgrund i registret. Numret blir de tre sista siffrorna i filens id. */
export const laggInFil = (studio: Databaspool, nr: number, andrat: Partial<Fil> = {}): Promise<Fil> =>
  transaktion(studio, (tx) => registreraFil(tx, nyFil({ id: nyttId(nr), ...andrat })));

/** En rad i bakgrunderna som pekar på filen. Ingen scen visar den än. Svaret är radens id. */
export async function nyBakgrund(fragare: Fragare, filId: string): Promise<string> {
  const { rows } = await fragare.query<{ id: string }>(
    `INSERT INTO studio.backgrounds (label, kind, asset_id, licence, source, horizon, rotation, mirrored, blur, brightness)
     VALUES ('Bakgrund 3', 'rum', $1, 'licens-1', 'källa-1', 0, 0, false, 0, 1) RETURNING id`,
    [filId],
  );
  assert.ok(rows[0]);
  return rows[0].id;
}

/** En låst version av en scen i fixturen, med en egen bakgrund. Resten är som i scenens första version. */
export const lasScen = (
  fragare: Fragare,
  { sceneId = ID.scener.scen1, version, bakgrund }: { sceneId?: string; version: number; bakgrund: string },
): Promise<unknown> =>
  fragare.query(
    `INSERT INTO studio.scene_versions (scene_id, version, dealer_kind, dealer_id, dealer_version, bake_version, table_design_id,
       background_id, schedule_id, schedule_version, shoe_id, discard_id, chair_asset_id, still_asset_id, placement, created_by)
     SELECT scene_id, $2, dealer_kind, dealer_id, dealer_version, bake_version, table_design_id,
       $3, schedule_id, schedule_version, shoe_id, discard_id, chair_asset_id, still_asset_id, placement, created_by
     FROM studio.scene_versions WHERE scene_id = $1 AND version = 1`,
    [sceneId, version, bakgrund],
  );

/** En låst version av en scen i fixturen, med en egen stillbild. Resten är som i scenens första version. */
export const lasScenMedStillbild = (fragare: Fragare, version: number, stillbild: string): Promise<unknown> =>
  fragare.query(
    `INSERT INTO studio.scene_versions
     SELECT (jsonb_populate_record(s, $2::jsonb)).* FROM studio.scene_versions s WHERE s.scene_id = $1 AND s.version = 1`,
    [ID.scener.scen1, JSON.stringify({ version, still_asset_id: stillbild })],
  );

/** Fixturens två dealrar. Var och en har fem privata filer, och en låst scen som visar dealern och en publik stillbild. */
export async function dealrarna(admin: Fragare): Promise<{ id: string; privata: string[]; stillbild: string }[]> {
  const { rows } = await admin.query<{ id: string; privata: string[]; stillbild: string }>(
    `SELECT d.id,
       (SELECT array_agg(a.id ORDER BY a.id) FROM studio.assets a WHERE a.path LIKE 'prov/' || d.slug || '/%') AS privata,
       (SELECT a.id FROM studio.assets a WHERE a.path = 'prov/' || replace(d.slug, 'dealer', 'scen') || '.webp') AS stillbild
     FROM studio.dealers d ORDER BY d.slug`,
  );
  assert.deepEqual(rows.map(({ privata, stillbild }) => [privata.length, typeof stillbild]), [[5, 'string'], [5, 'string']]);
  return rows;
}

/** Dealrarna får personen och sedan filerna, i en transaktion. */
export const knyt = (studio: Databaspool, dealerIds: readonly string[], personId: string): Promise<number> =>
  transaktion(studio, async (tx) => {
    await tx.query('UPDATE studio.dealers SET person_id = $2 WHERE id = ANY($1::uuid[]) AND person_id IS NULL', [dealerIds, personId]);
    return markeraDealerfiler(tx, { dealerIds, personId });
  });

/** Dockans andra version, gjord av den första med de filer som ges. */
export const nyDockversion = (fragare: Fragare, dealerId: string, filer: Record<string, string>): Promise<unknown> =>
  fragare.query(
    `INSERT INTO studio.dealer_versions
     SELECT (jsonb_populate_record(v, $2::jsonb)).* FROM studio.dealer_versions v WHERE v.dealer_id = $1 AND v.version = 1`,
    [dealerId, JSON.stringify({ version: 2, ...filer })],
  );

export type Lage = { begard: Date | null; borta: Date | null };
/** Alla filer och deras tider. Jämförs före och efter, så att ingen annan rad ändras obemärkt. */
export async function lagen(fragare: Fragare): Promise<Map<string, Lage>> {
  const { rows } = await fragare.query<Lage & { id: string }>(
    'SELECT id, delete_requested_at AS begard, deleted_at AS borta FROM studio.assets ORDER BY id',
  );
  return new Map(rows.map(({ id, begard, borta }) => [id, { begard, borta }]));
}

/** Id:na på de filer som har fått en annan tid, eller som är nya. */
export const andrade = (fore: Map<string, Lage>, efter: Map<string, Lage>): string[] => {
  assert.ok([...fore.keys()].every((id) => efter.has(id)), 'en rad i registret stryks aldrig');
  return [...efter].filter(([id, lage]) => JSON.stringify(lage) !== JSON.stringify(fore.get(id))).map(([id]) => id);
};

/** En transaktion som står öppen tills slapp() anropas. Sedan gör den det sista och sparas. */
export async function oppen<T>(
  pool: Databaspool,
  arbete: (tx: Tx) => Promise<T>,
  sist: (tx: Tx) => Promise<unknown> = async () => {},
): Promise<{ klar: Promise<T>; slapp(): void }> {
  const inne = Promise.withResolvers<void>();
  const grind = Promise.withResolvers<void>();
  const klar = transaktion(pool, async (tx) => {
    const svar = await arbete(tx);
    inne.resolve();
    await grind.promise;
    await sist(tx);
    return svar;
  });
  await Promise.race([inne.promise, klar]);
  return { klar, slapp: grind.resolve };
}

/** Väntar tills så många står i kö på ett lås. */
export async function iKo(admin: Fragare, antal: number): Promise<void> {
  const sql = "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'";
  for (const slut = Date.now() + 10_000; (await admin.query(sql)).rows.length !== antal; await vanta(10)) {
    assert.ok(Date.now() < slut, `${antal} skulle vänta på ett lås`);
  }
}
