// PostgreSQL 18 i processen (PGlite), för prov av tabeller, spärrar, triggrar och rättigheter.
import type { TestContext } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { laggInSchemat, MOLNAGARE, overlamna, skapaRoller } from './bygge.ts';
import { skapaRollpooler } from './pglite-roller.ts';
import type { Databasval, Pgliteprov } from './typer.ts';

type Mall = Awaited<ReturnType<PGlite['dumpDataDir']>>;
const DATABAS = 'scoutprov';

/** Kör arbetet mot en databas och ger tillbaka dess filer. En öppen PGlite håller annars processen vid liv. */
async function bygg(db: PGlite, arbete: (pooler: Awaited<ReturnType<typeof skapaRollpooler>>) => Promise<void>): Promise<Mall> {
  const pooler = await skapaRollpooler(db);
  try {
    await arbete(pooler);
    // Allt skrivs till filerna först. Annars läser varje kopia om loggen när den öppnas.
    await pooler.som(null).query('CHECKPOINT');
    return await db.dumpDataDir('none');
  } finally {
    await pooler.stang();
  }
}

async function byggTom(): Promise<Mall> {
  const server = await bygg(await PGlite.create(), async ({ som }) => {
    await skapaRoller(som(null), som(MOLNAGARE));
    await som(MOLNAGARE).query(`CREATE DATABASE ${DATABAS}`);
  });
  return bygg(await oppna(server), ({ som }) => overlamna(som(MOLNAGARE)));
}

const byggFardig = async (): Promise<Mall> =>
  bygg(await oppna(await tomMall()), ({ som }) => laggInSchemat(som('migrator'), 'localhost', DATABAS));

const oppna = (mall: Mall): Promise<PGlite> => PGlite.create({ loadDataDir: mall, database: DATABAS });

/** En mall byggs en gång per process och kopieras till varje prov. */
function enGang(arbete: () => Promise<Mall>): () => Promise<Mall> {
  let mall: Promise<Mall> | undefined;
  return () => (mall ??= arbete());
}
const tomMall = enGang(byggTom);
const fardigMall = enGang(byggFardig);

export async function oppnaPglite(val: Databasval & { vantaMs?: number } = {}): Promise<Pgliteprov> {
  const db = await oppna(await (val.tom ? tomMall() : fardigMall()));
  const pooler = await skapaRollpooler(db, val.vantaMs);
  // pool är superanvändaren, som admin i nyProvdatabas(). En rättighet bevisas med som(roll).
  return { pool: pooler.som(null), som: (roll) => pooler.som(roll), stang: () => pooler.stang() };
}

/** Samma schemafiler, en enda session. Säger inget om lås, TLS eller anslutningstak. */
export async function nyPglite(t: TestContext, val?: Databasval): Promise<Pgliteprov> {
  const prov = await oppnaPglite(val);
  t.after(() => prov.stang());
  return prov;
}
