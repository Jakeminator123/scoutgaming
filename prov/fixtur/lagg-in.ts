// Lägger in fixturens rader i en databas som har grundschemat.
import { hashaLosenord, transaktion, type Databaspool, type Fragare, type Losenordshash, type Rad } from '@scout/grund-databas';
import { fixturrader, PROVLOSENORD } from './innehall.ts';
import { NU } from './klocka.ts';
import type { Rundval } from './typer.ts';

// Hashen är långsam med flit. Den räknas en gång per process och delas av alla konton.
let losenord: Promise<Losenordshash> | undefined;

/** Provriggen skriver den här commiten på varje schemafil. En vanlig installation skriver sin riktiga. */
const PROVCOMMIT = '0'.repeat(40);

/** Fixturen har ett Scout-konto med ett lösenord som alla kan läsa, och konton raderas aldrig. */
async function kravProvdatabas(fragare: Fragare): Promise<void> {
  const { rows } = await fragare.query<{ prov: boolean | null }>(
    'SELECT bool_and(commit_sha = $1) AS prov FROM ops.schema_migrations',
    [PROVCOMMIT],
  );
  // En tom lista ger null, och nekas också.
  if (rows[0]?.prov !== true) throw new Error('Databasen är inte en provdatabas från @scout/prov-databas. Inget är inlagt.');
}

async function laggInRad(fragare: Fragare, tabell: string, rad: Rad): Promise<void> {
  const kolumner = Object.keys(rad);
  const platser = kolumner.map((_, nr) => `$${nr + 1}`);
  await fragare.query(`INSERT INTO ${tabell} (${kolumner.join(', ')}) VALUES (${platser.join(', ')})`, Object.values(rad));
}

/** Lägger in allt i en transaktion. Kräver en databas från @scout/prov-databas, och admin eller migrator. */
export async function laggInFixtur(pool: Databaspool): Promise<void> {
  const hash = await (losenord ??= hashaLosenord(PROVLOSENORD, 'f1'.repeat(16)));
  await transaktion(pool, async (tx) => {
    await kravProvdatabas(tx);
    for (const { tabell, rader } of fixturrader(hash)) {
      for (const rad of rader) await laggInRad(tx, tabell, rad);
    }
  });
}

/**
 * En runda vid ett bord, för prov av plånbok och avräkning före steg 6. Bara raden i rounds läggs in:
 * den får bordets spel och version, men bordet självt ändras inte.
 */
export async function laggInRunda(fragare: Fragare, val: Rundval): Promise<void> {
  const avgjord = val.avgjord ? new Date(NU.getTime() + 60_000).toISOString() : null;
  const { rows } = await fragare.query(
    `INSERT INTO play.rounds (id, table_id, game_id, game_version, started_at, settled_at)
     SELECT $1::uuid, id, game_id, game_version, $3::timestamptz, $4::timestamptz FROM play.tables WHERE id = $2::uuid
     RETURNING id`,
    [val.id, val.bord, NU.toISOString(), avgjord],
  );
  if (rows.length === 0) throw new Error(`Bordet ${val.bord} finns inte i databasen.`);
}
