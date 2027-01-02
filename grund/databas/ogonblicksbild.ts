// En ögonblicksbild av databasen, för att jämföra den före och efter en återställning. Den läser bara, och ingen rad
// lämnar databasen: bilden har namn, antal och avtryck.
//
//   node grund/databas/ogonblicksbild.ts                        visar bilden
//   ... --ut <fil>                                              sparar den också, i en ny fil
//   ... --jamfor <bilden före> <bilden efter>                   jämför två sparade bilder, utan databas
//
// Adressen står i miljövariabeln SCOUT_MIGRATOR_ADRESS, som för installera.ts.
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { felrad, INSTALLATIONSLAS, lasMigratoradress } from './kommando.ts';
import { skapaPool } from './pool.ts';
import { ROLLER, SCHEMAN } from './roller/matris.ts';
import { Installationsfel, versionsnamn } from './schemafiler.ts';
import { transaktion } from './transaktion.ts';
import type { Databaspool, Tx } from './typer.ts';

const SLAG = 'scout-ogonblicksbild/1';
const GRANSER = { satsMs: 120_000, lasMs: 10_000, vilaMs: 60_000 };

export interface Bild {
  slag: typeof SLAG;
  /** Databasens tid när bilden togs. */
  tid: string;
  databas: string;
  roll: string;
  filer: readonly { version: number; namn: string; kontrollsumma: string }[];
  /** Av databasens sex roller, de som finns. */
  roller: readonly { namn: string; inloggning: boolean }[];
  tabeller: Readonly<Record<string, { rader: number; avtryck: string }>>;
  /** Senaste numret i varje nummerserie. null är en serie som aldrig har använts. */
  serier: Readonly<Record<string, string | null>>;
}

/**
 * Databasen skriver själv frågan för varje tabell, så att namnen citeras rätt och en ny tabell alltid är med. Avtrycket är
 * sha256 över radernas egna avtryck i ordning: det beror inte på radernas plats, och databasen lämnar aldrig ut en rad.
 */
const TABELLER = `SELECT n.nspname || '.' || c.relname AS namn, format(
    'SELECT count(*) AS rader, encode(sha256(convert_to(coalesce(string_agg(r.avtryck, '''' ORDER BY r.avtryck COLLATE "C"), ''''), ''UTF8'')), ''hex'') AS avtryck
       FROM (SELECT encode(sha256(convert_to(to_jsonb(hela_raden)::text, ''UTF8'')), ''hex'') AS avtryck FROM %I.%I hela_raden) r',
    n.nspname, c.relname) AS fraga
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = ANY($1::text[]) AND c.relkind = 'r' ORDER BY n.nspname || '.' || c.relname COLLATE "C"`;

const upptagen = (): Installationsfel =>
  new Installationsfel('upptagen', 'Databasen byggs om just nu, så bilden hade blivit fel. Vänta och ta den igen.');

/**
 * Efter en omskrivning (ALTER TABLE, TRUNCATE) ser en äldre ögonblicksbild tabellen som tom, utan fel. Det syns på att
 * tabellen har bytt fil: pg_class läses i ögonblicksbilden, men pg_relation_filenode svarar med det som gäller nu. Frågan
 * ställs när varje tabell är läst. Läsningen håller tabellen låst till transaktionens slut, så ingen skrivs om efteråt.
 */
const OMSKRIVNA = `SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = ANY($1::text[]) AND c.relkind = 'r' AND c.relfilenode IS DISTINCT FROM pg_relation_filenode(c.oid)`;

async function las(tx: Tx): Promise<Bild> {
  // Anslutningens egna inställningar styr hur en tid och ett flyttal blir text, och hade annars ändrat avtrycken.
  await tx.query(`SET LOCAL TimeZone = 'UTC'; SET LOCAL extra_float_digits = 1; SET LOCAL search_path = pg_catalog`);
  const [om] = (
    await tx.query<{ tid: Date; databas: string; roll: string; ledig: boolean }>(
      // Delat med andra bilder, men aldrig med en installation. Låset släpps med transaktionen.
      `SELECT now() AS tid, current_database()::text AS databas, current_user::text AS roll,
         pg_try_advisory_xact_lock_shared($1::integer, $2::integer) AS ledig`,
      INSTALLATIONSLAS,
    )
  ).rows;
  if (!om) throw new Installationsfel('fel_mal', 'Databasen svarade inte på vilken den är.');
  if (!om.ledig) throw upptagen();

  const tabeller: Record<string, { rader: number; avtryck: string }> = {};
  for (const { namn, fraga } of (await tx.query<{ namn: string; fraga: string }>(TABELLER, [SCHEMAN])).rows) {
    const [svar] = (await tx.query<{ rader: number; avtryck: string }>(fraga)).rows;
    if (svar) tabeller[namn] = { rader: svar.rader, avtryck: svar.avtryck };
  }
  if ((await tx.query(OMSKRIVNA, [SCHEMAN])).rows.length > 0) throw upptagen();
  const filer = tabeller['ops.schema_migrations']
    ? (
        await tx.query<{ version: number; namn: string; kontrollsumma: string }>(
          'SELECT version, name AS namn, checksum AS kontrollsumma FROM ops.schema_migrations ORDER BY version',
        )
      ).rows
    : [];
  const roller = (
    await tx.query<{ namn: string; inloggning: boolean }>(
      `SELECT rolname::text AS namn, rolcanlogin AS inloggning FROM pg_catalog.pg_roles WHERE rolname = ANY($1::text[])
         ORDER BY rolname::text COLLATE "C"`,
      [ROLLER],
    )
  ).rows;
  const serier = (
    await tx.query<{ namn: string; senast: string | null }>(
      `SELECT schemaname || '.' || sequencename AS namn, last_value::text AS senast FROM pg_catalog.pg_sequences
         WHERE schemaname = ANY($1::text[]) ORDER BY schemaname || '.' || sequencename COLLATE "C"`,
      [SCHEMAN],
    )
  ).rows;
  return {
    slag: SLAG,
    tid: om.tid.toISOString(),
    databas: om.databas,
    roll: om.roll,
    filer,
    roller,
    tabeller,
    serier: Object.fromEntries(serier.map(({ namn, senast }) => [namn, senast])),
  };
}

/**
 * Allt läses i en enda skrivskyddad transaktion, så tabellerna är från samma ögonblick. Byggs databasen om blir det ett nej.
 * Bara serierna kan hinna vidare.
 */
export const taBild = (pool: Databaspool): Promise<Bild> =>
  transaktion(pool, las, { lage: 'las', granser: GRANSER }).catch((fel: unknown) => {
    // Väntan på en tabell som någon annan håller tog slut.
    throw (fel as { code?: unknown } | null)?.code === '55P03' ? upptagen() : fel;
  });

const summor = (bild: Bild) => Object.fromEntries(bild.filer.map((fil) => [versionsnamn(fil), fil.kontrollsumma]));
const inloggningar = (bild: Bild) => Object.fromEntries(bild.roller.map(({ namn, inloggning }) => [namn, inloggning]));

/** En rad per skillnad. Tiden, databasens namn och rollen som läste jämförs inte. */
export function jamforBilder(fore: Bild, efter: Bild): string[] {
  const skillnader = <T>(vad: string, a: Readonly<Record<string, T>>, b: Readonly<Record<string, T>>, text: (x: T, y: T) => string | null) =>
    [...new Set([...Object.keys(a), ...Object.keys(b)])].sort().flatMap((namn) => {
      const [x, y] = [a[namn], b[namn]];
      if (x === undefined || y === undefined) return [`${vad} ${namn} finns bara ${y === undefined ? 'före' : 'efter'}.`];
      const skillnad = text(x, y);
      return skillnad === null ? [] : [`${vad} ${namn}: ${skillnad}.`];
    });
  return [
    ...skillnader('Databasfilen', summor(fore), summor(efter), (x, y) => (x === y ? null : 'kördes från olika texter')),
    ...skillnader('Rollen', inloggningar(fore), inloggningar(efter), (x, y) =>
      x === y ? null : `${y ? 'får' : 'får inte'} logga in efter, men ${x ? 'fick' : 'fick inte'} före`),
    ...skillnader('Tabellen', fore.tabeller, efter.tabeller, (x, y) => {
      if (x.rader !== y.rader) return `${x.rader} rader före, ${y.rader} efter`;
      return x.avtryck === y.avtryck ? null : `${x.rader} rader både före och efter, men innehållet skiljer`;
    }),
    ...skillnader('Serien', fore.serier, efter.serier, (x, y) => (x === y ? null : `${x ?? 'oanvänd'} före, ${y ?? 'oanvänd'} efter`)),
  ];
}

// Kommandot ------------------------------------------------------------------------------------------------------

function visaBild(bild: Bild): string {
  const lista = (rubrik: string, rader: readonly string[]): string =>
    rader.length === 0 ? `${rubrik}: inget` : `${rubrik}:\n${rader.map((rad) => `  ${rad}`).join('\n')}`;
  return [
    `Bilden är tagen ${bild.tid}`,
    lista('Körda databasfiler', bild.filer.map(versionsnamn)),
    lista('Roller', bild.roller.map(({ namn, inloggning }) => (inloggning ? namn : `${namn} (får inte logga in)`))),
    lista('Rader per tabell', Object.entries(bild.tabeller).map(([namn, { rader }]) => `${namn}: ${rader}`)),
    lista('Nummerserier', Object.entries(bild.serier).map(([namn, senast]) => `${namn}: ${senast ?? 'oanvänd'}`)),
  ].join('\n');
}

const arObjekt = (varde: unknown): varde is Record<string, unknown> => typeof varde === 'object' && varde !== null;

async function lasBild(fil: string, vilken: 'före' | 'efter'): Promise<Bild> {
  let bild: unknown;
  try {
    bild = JSON.parse(await readFile(fil, 'utf8'));
  } catch {
    // Nodes egen text bär sökvägen eller en bit av filen.
    throw new Installationsfel('ogiltigt_val', `Bilden ${vilken} går inte att läsa.`);
  }
  const hel =
    arObjekt(bild) && bild['slag'] === SLAG && Array.isArray(bild['filer']) && Array.isArray(bild['roller']) &&
    arObjekt(bild['tabeller']) && arObjekt(bild['serier']);
  if (!hel) throw new Installationsfel('ogiltigt_val', `Filen ${vilken} är ingen ögonblicksbild.`);
  return bild as unknown as Bild;
}

function lasVal(args: string[]): { ut?: string | undefined; jamfor?: [string, string] } {
  try {
    const { values, positionals } = parseArgs({
      args, allowPositionals: true, options: { ut: { type: 'string' }, jamfor: { type: 'boolean', default: false } },
    });
    const [fore, efter] = positionals;
    if (!values.jamfor && positionals.length === 0 && values.ut !== '') return { ut: values.ut };
    if (values.jamfor && values.ut === undefined && positionals.length === 2 && fore && efter) return { jamfor: [fore, efter] };
  } catch {
    // Nodes egen text upprepar argumentet, och någon kan ha skrivit adressen där.
  }
  throw new Installationsfel('ogiltigt_val', 'Skriv inget, --ut <fil> eller --jamfor <bilden före> <bilden efter>.');
}

/** 0 är klart eller lika, 1 är att bilderna skiljer sig. Ett fel kastas. */
async function kommando(args: string[]): Promise<0 | 1> {
  const { ut, jamfor } = lasVal(args);
  if (jamfor) {
    const skillnader = jamforBilder(await lasBild(jamfor[0], 'före'), await lasBild(jamfor[1], 'efter'));
    console.log(skillnader.length === 0 ? 'Bilderna är lika.' : skillnader.join('\n'));
    return skillnader.length === 0 ? 0 : 1;
  }
  const { adress, delar } = lasMigratoradress();
  const pool = skapaPool({ adress, max: 1, namn: 'scout-ogonblicksbild' });
  try {
    const bild = await taBild(pool);
    // Värden visas, så att den som kör ser vilken databas det var, men den sparas aldrig i filen.
    console.log(`Databasen: värd ${delar.vard}, databas ${bild.databas}, roll ${bild.roll}\n${visaBild(bild)}`);
    if (ut !== undefined) {
      await writeFile(ut, `${JSON.stringify(bild, null, 2)}\n`, { flag: 'wx' }).catch((fel: unknown) => {
        const finns = (fel as { code?: unknown }).code === 'EEXIST';
        throw new Installationsfel('ogiltigt_val', finns ? 'Filen finns redan. Bilden är inte sparad.' : 'Bilden gick inte att spara.');
      });
    }
    return 0;
  } finally {
    await pool.end();
  }
}

if (import.meta.main) {
  try {
    process.exitCode = await kommando(process.argv.slice(2));
  } catch (fel) {
    console.error(felrad(fel));
    process.exitCode = 2;
  }
}
