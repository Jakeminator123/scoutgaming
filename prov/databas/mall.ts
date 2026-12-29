// Databaserna i ett kluster: rollerna, mallen med grundschemat, en kopia per prov och en inloggning per roll.
import { randomBytes } from 'node:crypto';
import { type Databaspool, type Klient, type Roll, skapaPool } from '@scout/grund-databas';
import { ROLLER, scramVerifierare } from '@scout/grund-databas/roller';
import { laggInSchemat, MOLNAGARE, overlamna, skapaRoller } from './bygge.ts';
import { type Kluster, SUPERANVANDARE, VARD } from './kluster.ts';
import type { Databasval, Provdatabas, Provkluster } from './typer.ts';

/** Det som behövs för att ansluta. Värden står inte här: den är alltid den egna datorn. */
export interface Klusternyckel {
  port: number;
  ca: string;
  losenord: Record<string, string>;
}

const MALL = 'mall';
/** Ett lås per kluster för den som skapar en databas. Överlämningen lånar en roll som alla databaser delar. */
const SKAPARLAS = 4_101;
const STANGTID = 5_000;

function adressTill({ port, losenord }: Klusternyckel, roll: string, databas: string): string {
  const hemlighet = losenord[roll];
  if (!hemlighet) throw new Error(`Provklustret har ingen inloggning för ${roll}.`);
  return `postgresql://${roll}:${hemlighet}@${VARD}:${port}/${databas}?sslmode=verify-full`;
}
const anslut = (nyckel: Klusternyckel, roll: string, databas: string, max?: number): Databaspool =>
  skapaPool({ adress: adressTill(nyckel, roll, databas), ca: nyckel.ca, namn: `prov-${roll}`, ...(max === undefined ? {} : { max }) });

/** Kastar om en klient är ute. En läcka i koden som provas hade annars bara gjort provet långsammare. */
function kravTillbaka(roller: readonly string[]): void {
  if (roller.length > 0) throw new Error(`En klient lämnades aldrig tillbaka med release(). Poolens roll: ${roller.join(', ')}.`);
}

async function medPool<T>(pool: Databaspool, arbete: (pool: Databaspool) => Promise<T>): Promise<T> {
  try {
    return await arbete(pool);
  } finally {
    await pool.end();
  }
}

/** Skapar rollerna i ett nytt kluster, med ett slumpat lösenord för var och en. */
export async function grundlagg({ port, ca, losenord }: Kluster): Promise<Klusternyckel> {
  const nyckel: Klusternyckel = { port, ca, losenord: { [SUPERANVANDARE]: losenord } };
  for (const roll of [MOLNAGARE, ...ROLLER]) nyckel.losenord[roll] = randomBytes(24).toString('hex');
  const verifierare = (roll: string): string => scramVerifierare(nyckel.losenord[roll]!);
  await medPool(anslut(nyckel, SUPERANVANDARE, 'postgres'), (admin) =>
    medPool(anslut(nyckel, MOLNAGARE, 'postgres'), async (molnagare) => {
      await skapaRoller(admin, molnagare, verifierare(MOLNAGARE));
      for (const roll of ROLLER) await molnagare.query(`ALTER ROLE ${roll} PASSWORD '${verifierare(roll)}'`);
    }));
  return nyckel;
}

export function provkluster(nyckel: Klusternyckel, stangMs = STANGTID): Provkluster & { slappAlla(): Promise<void> } {
  /** Stänger en databas pooler och svarar med rollerna som har en klient ute. */
  const oppna = new Set<() => Promise<string[]>>();

  /** Skapar databasen och lämnar över den, som ägarkontot i molnet gör. */
  async function skapa(namn: string, mall?: string): Promise<void> {
    await medPool(anslut(nyckel, MOLNAGARE, 'postgres', 1), (molnagare) =>
      molnagare.query(`CREATE DATABASE ${namn}${mall === undefined ? '' : ` TEMPLATE ${mall}`}`));
    await medPool(anslut(nyckel, MOLNAGARE, namn, 1), overlamna);
  }

  /** Mallen byggs av det första provet som behöver den. Den märks som mall först när den är hel. */
  async function byggMall(admin: Klient): Promise<void> {
    const { rows } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1 AND datistemplate', [MALL]);
    if (rows.length > 0) return;
    await admin.query(`DROP DATABASE IF EXISTS ${MALL} WITH (FORCE)`);
    await skapa(MALL);
    await medPool(anslut(nyckel, 'migrator', MALL), (migrator) => laggInSchemat(migrator, VARD, MALL));
    await admin.query(`ALTER DATABASE ${MALL} WITH IS_TEMPLATE true ALLOW_CONNECTIONS false`);
  }

  async function underLaset(arbete: (admin: Klient) => Promise<void>): Promise<void> {
    await medPool(anslut(nyckel, SUPERANVANDARE, 'postgres', 1), async (pool) => {
      const admin = await pool.connect();
      try {
        await admin.query('SELECT pg_advisory_lock($1)', [SKAPARLAS]);
        await arbete(admin);
      } finally {
        admin.release(true); // anslutningen stängs, och låset släpps med den
      }
    });
  }

  async function taBort(namn: string, vantaMs: number): Promise<void> {
    await medPool(anslut(nyckel, SUPERANVANDARE, 'postgres', 1), async (admin) => {
      // En pool är stängd innan servern har märkt det. Vänta in den, så att FORCE bara träffar det som provet glömde.
      for (const slut = Date.now() + vantaMs; Date.now() < slut; ) {
        const { rows } = await admin.query('SELECT 1 FROM pg_stat_activity WHERE datname = $1 LIMIT 1', [namn]);
        if (rows.length === 0) break;
        await new Promise((klar) => setTimeout(klar, 20));
      }
      await admin.query(`DROP DATABASE IF EXISTS ${namn} WITH (FORCE)`);
    });
  }

  async function nyDatabas(val: Databasval = {}): Promise<Provdatabas> {
    const namn = `prov_${randomBytes(6).toString('hex')}`;
    await underLaset(async (admin) => {
      if (!val.tom) await byggMall(admin);
      await skapa(namn, val.tom ? undefined : MALL);
    });
    const pooler = new Map<Databaspool, string>();
    const ny = (roll: string, max?: number): Databaspool => {
      const pool = anslut(nyckel, roll, namn, max);
      pooler.set(pool, roll);
      return pool;
    };
    /** En pool som provet redan har stängt är klar. En klient som aldrig lämnades tillbaka får inte hänga provet. */
    const slapp = async (): Promise<string[]> => {
      oppna.delete(slapp);
      const kvar = new Map(pooler);
      const klocka = Promise.withResolvers<void>();
      const vakt = setTimeout(klocka.resolve, stangMs);
      const stangda = [...pooler.keys()].map((pool) => pool.end().catch(() => {}).then(() => kvar.delete(pool)));
      await Promise.race([Promise.all(stangda), klocka.promise]);
      clearTimeout(vakt);
      return [...kvar.values()];
    };
    const stang = async (): Promise<void> => {
      const ute = await slapp();
      // En klient som är ute kommer inte tillbaka, så då finns inget att vänta in.
      await taBort(namn, ute.length > 0 ? 0 : stangMs);
      kravTillbaka(ute);
    };
    oppna.add(slapp);
    let stangd: Promise<void> | undefined;
    return {
      namn,
      ca: nyckel.ca,
      admin: ny(SUPERANVANDARE),
      som: (roll: Roll, { max } = {}) => ny(roll, max),
      adress: (roll: Roll) => adressTill(nyckel, roll, namn),
      stang: () => (stangd ??= stang()),
    };
  }

  return {
    nyDatabas,
    async slappAlla() {
      kravTillbaka((await Promise.all([...oppna].map((slapp) => slapp()))).flat());
    },
  };
}
