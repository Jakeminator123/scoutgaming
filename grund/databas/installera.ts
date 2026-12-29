// Dörren @scout/grund-databas/installera: bara för kommandot, utrullningen och proven. Ingen tjänst läser den.
//
//   node grund/databas/installera.ts                                       visar planen och skriver inget
//   ... --kor --vard <v> --databas <d> --roll migrator                     kör det som planen visar
//   ... --forsta-konto <användarnamn> --visningsnamn <namn> --vard ...     lösenordet läses från standard in
//
// Adressen står i miljövariabeln SCOUT_MIGRATOR_ADRESS.
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { Lagringsfel } from './fel.ts';
import { skapaForstaScoutkonto } from './forsta-konto.ts';
import { provaAdress, skapaPool } from './pool.ts';
import { jamforRattigheter, lasRollfil } from './roller/index.ts';
import { SCHEMAN } from './roller/matris.ts';
import { Installationsfel, lasSchemafiler, seriefel, versionsnamn } from './schemafiler.ts';
import type { Databaspool, Klient, Korval, Mal, Plan, Planval, Schemafil } from './typer.ts';

export type { ForstaKonto, Korval, Mal, Plan, Planval, Schemafil } from './typer.ts';
export { Installationsfel, lasSchemafiler, skapaForstaScoutkonto };
export type { Installationskod } from './schemafiler.ts';

const AGARE = 'migrator';
/** Installationens eget lås: SCUT och INST i ASCII. */
const LAS = [0x53435554, 0x494e5354];
const LASVANTAN = '60s';

/** Kör arbetet i en transaktion på en given klient. Ett commit som databasen gör om till rollback är ett fel. */
async function iTransaktion<T>(klient: Klient, lage: 'skriv' | 'las', arbete: () => Promise<T>): Promise<T> {
  await klient.query(lage === 'las' ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN');
  try {
    await klient.query(
      `SET LOCAL statement_timeout = '120s'; SET LOCAL lock_timeout = '10s';
       SET LOCAL idle_in_transaction_session_timeout = '60s'; SET LOCAL search_path = pg_catalog`,
    );
    const svar = await arbete();
    if ((await klient.query('COMMIT')).command === 'ROLLBACK') {
      throw new Installationsfel('avbruten', 'Databasen rullade tillbaka i stället för att spara.');
    }
    return svar;
  } catch (fel) {
    // Är anslutningen bruten går det inte att rulla tillbaka. Det första felet är det som ska synas.
    await klient.query('ROLLBACK').catch(() => undefined);
    throw fel;
  }
}

/** Den värd som klienten verkligen är ansluten till. pg:s klient bär den, PGlite har ingen. */
function anslutenVard(klient: Klient): string | undefined {
  const { host } = klient as { host?: unknown };
  return typeof host === 'string' && host !== '' ? host : undefined;
}

async function lasMal(klient: Klient, angivet?: Mal): Promise<{ mal: Mal; fel: string[] }> {
  const [rad] = (
    await klient.query<{ databas: string; roll: string; i_processen: boolean }>(
      'SELECT current_database()::text AS databas, current_user::text AS roll, inet_server_addr() IS NULL AS i_processen',
    )
  ).rows;
  if (!rad) throw new Installationsfel('fel_mal', 'Databasen svarade inte på vilken den är.');
  const vard = anslutenVard(klient) ?? (rad.i_processen ? (angivet?.vard ?? 'i processen') : undefined);
  const mal: Mal = { vard: vard ?? 'okänd', databas: rad.databas, roll: rad.roll };
  const fel: string[] = [];
  if (angivet) {
    if (mal.vard !== angivet.vard) fel.push(`Fel värd: ansluten till ${mal.vard}, inte ${angivet.vard}.`);
    if (mal.databas !== angivet.databas) fel.push(`Fel databas: ansluten till ${mal.databas}, inte ${angivet.databas}.`);
    if (mal.roll !== angivet.roll) fel.push(`Fel roll: ansluten som ${mal.roll}, inte ${angivet.roll}.`);
  }
  return { mal, fel };
}

/** Databasen, schemana och allt i dem ska ägas av migrator. Annars når rättigheterna inte fram. */
async function lasAgarfel(klient: Klient): Promise<string[]> {
  const { rows } = await klient.query<{ namn: string; agare: string }>(
    `SELECT 'databasen' AS namn, datdba::regrole::text AS agare FROM pg_database WHERE datname = current_database()
     UNION ALL SELECT nspname, nspowner::regrole::text FROM pg_namespace WHERE nspname = ANY($1::text[])
     UNION ALL SELECT nspname || '.' || relname, relowner::regrole::text
       FROM pg_class JOIN pg_namespace n ON n.oid = relnamespace
       WHERE nspname = ANY($1::text[]) AND relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
     UNION ALL SELECT nspname || '.' || proname || '()', proowner::regrole::text
       FROM pg_proc JOIN pg_namespace n ON n.oid = pronamespace WHERE nspname = ANY($1::text[])`,
    [SCHEMAN],
  );
  return rows
    .filter(({ agare }) => agare !== AGARE)
    .map(({ namn, agare }) => `Fel ägare: ${namn} ägs av ${agare}, inte av ${AGARE}.`)
    .sort();
}

interface Kord {
  version: number;
  namn: string;
  kontrollsumma: string;
}

async function lasKorda(klient: Klient): Promise<{ korda: Kord[]; finns: boolean; fel: string[] }> {
  const scheman = (
    await klient.query<{ namn: string }>('SELECT nspname::text AS namn FROM pg_namespace WHERE nspname = ANY($1::text[])', [
      SCHEMAN,
    ])
  ).rows.map(({ namn }) => namn);
  const [lista] = (
    await klient.query<{ finns: boolean }>(
      `SELECT EXISTS (SELECT FROM pg_class JOIN pg_namespace n ON n.oid = relnamespace
         WHERE nspname = 'ops' AND relname = 'schema_migrations') AS finns`,
    )
  ).rows;
  if (!lista?.finns) {
    const fel = scheman.sort().map((namn) => `Schemat ${namn} finns, men listan ops.schema_migrations saknas.`);
    return { korda: [], finns: false, fel };
  }
  const { rows } = await klient.query<{ version: number; namn: string; kontrollsumma: string }>(
    'SELECT version, name AS namn, checksum AS kontrollsumma FROM ops.schema_migrations ORDER BY version',
  );
  return { korda: rows, finns: true, fel: rows.length > 0 ? [] : ['Listan ops.schema_migrations finns men är tom.'] };
}

async function lasPlan(klient: Klient, filer: readonly Schemafil[], angivet?: Mal): Promise<Plan> {
  return iTransaktion(klient, 'las', async () => {
    const { mal, fel: malfel } = await lasMal(klient, angivet);
    const { korda, finns, fel: listfel } = await lasKorda(klient);
    const hinder = [...malfel, ...seriefel(filer), ...listfel, ...(await lasAgarfel(klient))];
    for (const kord of korda) {
      const samma = filer.filter(({ version }) => version === kord.version);
      if (samma.length === 0) {
        hinder.push(`Okänd version: databasen har ${versionsnamn(kord)}, som inte finns bland filerna.`);
      } else if (!samma.some(({ kontrollsumma }) => kontrollsumma === kord.kontrollsumma)) {
        hinder.push(`Ändrad fil: ${versionsnamn(kord)} är inte den som kördes. En körd fil ändras aldrig.`);
      }
    }
    const nummer = new Set(korda.map(({ version }) => version));
    const hogst = Math.max(0, ...nummer);
    const attKora = filer
      .filter(({ version }) => !nummer.has(version))
      .toSorted((a, b) => a.version - b.version)
      .map(({ version, namn }) => ({ version, namn, fyllerLucka: version < hogst }));
    const rattigheter = finns ? await jamforRattigheter(klient) : [];
    return {
      mal,
      korda: korda.map(({ version, namn }) => ({ version, namn })),
      attKora,
      hinder,
      rattigheter,
      klar: attKora.length === 0 && hinder.length === 0 && rattigheter.length === 0,
    };
  });
}

/** Läser i en skrivskyddad ögonblicksbild. Skriver ingenting. */
export async function planera(pool: Databaspool, val: Planval = {}): Promise<Plan> {
  const filer = val.filer ?? (await lasSchemafiler());
  const klient = await pool.connect();
  let trasig = true;
  try {
    const plan = await lasPlan(klient, filer, val.mal);
    trasig = false;
    return plan;
  } finally {
    klient.release(trasig);
  }
}

/** Säger vilken fil som föll och varför. Bara namn ur databasen visas, aldrig värden ur en rad. */
function filfel(vad: string, sql: string, fel: unknown): Installationsfel {
  if (fel instanceof Installationsfel) return fel;
  const { code, message, constraint, position } = (fel ?? {}) as Record<string, unknown>;
  const kod = typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) ? code : 'okänt fel';
  // Klass 42 är fel i själva SQL-texten, och P0001 är filens egen RAISE. Andra klasser kan bära ett värde i meddelandet.
  const skal = kod.startsWith('42') || kod === 'P0001' ? `: ${String(message)}` : typeof constraint === 'string' ? `: ${constraint}` : '';
  const plats = Number(position);
  const rad = Number.isInteger(plats) && plats > 0 ? `, rad ${sql.slice(0, plats).split('\n').length}` : '';
  return new Installationsfel('avbruten', `${vad} föll (${kod}${rad})${skal}. Inget av det är sparat.`);
}

async function taLaset(klient: Klient): Promise<void> {
  try {
    await iTransaktion(klient, 'skriv', async () => {
      await klient.query(`SET LOCAL lock_timeout = '${LASVANTAN}'`);
      await klient.query('SELECT pg_advisory_lock($1::integer, $2::integer)', LAS);
    });
  } catch (fel) {
    if ((fel as { code?: unknown }).code !== '55P03') throw fel;
    throw new Installationsfel('upptagen', 'En annan installation pågår. Vänta och läs planen igen.');
  }
}

/** Låset hör till sessionen. Går adressen genom en pooler byts sessionen, och då skyddar låset ingenting. */
async function kravLaset(klient: Klient): Promise<void> {
  const { rows } = await klient.query(
    `SELECT FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid() AND granted
       AND classid = $1::oid AND objid = $2::oid AND objsubid = 2`,
    LAS,
  );
  if (rows.length === 0) {
    throw new Installationsfel('avbruten', 'Installationens lås är borta. Använd en direkt adress, inte en pooler.');
  }
}

/** Kräver att målet är precis det som angetts. En transaktion per fil, sedan rättigheterna. */
export async function installera(pool: Databaspool, val: Korval): Promise<Plan> {
  if (val.bekrafta !== true) throw new Installationsfel('ogiltigt_val', 'Installationen kräver en bekräftelse.');
  if (!/^[0-9a-f]{40}$/.test(val.commit)) {
    throw new Installationsfel('ogiltigt_val', 'Installationen kräver en commit med 40 hextecken.');
  }
  if (val.mal.roll !== AGARE) throw new Installationsfel('fel_mal', `Installationen körs bara som ${AGARE}.`);
  // Allt läses från disken innan låset tas.
  const filer = val.filer ?? (await lasSchemafiler());
  const rattigheter = await lasRollfil('03-rattigheter');
  const klient = await pool.connect();
  let trasig = true;
  try {
    await taLaset(klient);
    try {
      const plan = await lasPlan(klient, filer, val.mal);
      if (plan.hinder.length > 0) throw new Installationsfel('hinder', plan.hinder.join('\n'));
      for (const { version } of plan.attKora) {
        await korFil(klient, filer.find((fil) => fil.version === version)!, val.commit);
      }
      await iTransaktion(klient, 'skriv', async () => {
        await kravLaset(klient);
        await klient.query(rattigheter);
      }).catch((fel: unknown) => {
        throw filfel('Rättigheterna', rattigheter, fel);
      });
      return await lasPlan(klient, filer, val.mal);
    } finally {
      await klient.query('SELECT pg_advisory_unlock($1::integer, $2::integer)', LAS).then(
        () => (trasig = false),
        () => undefined,
      );
    }
  } finally {
    klient.release(trasig);
  }
}

/** Filen och versionens rad sparas tillsammans eller inte alls. */
async function korFil(klient: Klient, fil: Schemafil, commit: string): Promise<void> {
  try {
    await iTransaktion(klient, 'skriv', async () => {
      await kravLaset(klient);
      await klient.query(fil.sql);
      await klient.query(
        `INSERT INTO ops.schema_migrations (version, name, checksum, applied_by, commit_sha)
         VALUES ($1, $2, $3, current_user::text, $4)`,
        [fil.version, fil.namn, fil.kontrollsumma, commit],
      );
    });
  } catch (fel) {
    throw filfel(versionsnamn(fil), fil.sql, fel);
  }
}

// Kommandot ------------------------------------------------------------------------------------------------------

const visaPlan = (plan: Plan): string => {
  const lista = (rubrik: string, rader: readonly string[]): string =>
    rader.length === 0 ? `${rubrik}: inget` : `${rubrik}:\n${rader.map((rad) => `  ${rad}`).join('\n')}`;
  return [
    `Mål: värd ${plan.mal.vard}, databas ${plan.mal.databas}, roll ${plan.mal.roll}`,
    lista('Kört', plan.korda.map(versionsnamn)),
    lista('Att köra', plan.attKora.map((fil) => versionsnamn(fil) + (fil.fyllerLucka ? ' (fyller en lucka)' : ''))),
    lista('Hinder', plan.hinder),
    lista('Rättigheter som skiljer', plan.rattigheter),
    `Klar: ${plan.klar ? 'ja' : 'nej'}`,
  ].join('\n');
};

function lasFlaggor(args: string[]) {
  try {
    return parseArgs({
      args,
      options: {
        kor: { type: 'boolean', default: false },
        vard: { type: 'string' },
        databas: { type: 'string' },
        roll: { type: 'string' },
        'forsta-konto': { type: 'string' },
        visningsnamn: { type: 'string' },
      },
    }).values;
  } catch {
    // Nodes egen text upprepar argumentet. Någon kan ha skrivit lösenordet där.
    throw new Installationsfel(
      'ogiltigt_val',
      'Okänd flagga. Tillåtna: --kor, --vard, --databas, --roll, --forsta-konto och --visningsnamn.\n' +
        'Lösenordet skickas in genom standard in, aldrig som ett argument.',
    );
  }
}

/** Lösenordet kommer genom ett rör. En radbrytning sist hör till röret och tas bort. */
async function lasLosenord(): Promise<string> {
  if (process.stdin.isTTY) {
    throw new Installationsfel('ogiltigt_val', 'Lösenordet skickas in genom ett rör, så att det aldrig syns på skärmen.');
  }
  const delar: Buffer[] = [];
  for await (const del of process.stdin) delar.push(del as Buffer);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(delar)).replace(/\r?\n$/, '');
  } catch {
    throw new Installationsfel('ogiltigt_val', 'Lösenordet är inte giltig UTF-8.');
  }
}

function lasCommit(): string {
  const { status, stdout } = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: import.meta.dirname, encoding: 'utf8' });
  if (status !== 0) throw new Installationsfel('ogiltigt_val', 'Commiten går inte att läsa. Kör kommandot i repot.');
  return stdout.trim();
}

/** 0 är klart, 1 är att något återstår. Ett fel kastas. */
async function kommando(args: string[]): Promise<0 | 1> {
  const val = lasFlaggor(args);
  const { vard, databas, roll, 'forsta-konto': anvandarnamn, visningsnamn } = val;
  const skriver = val.kor || anvandarnamn !== undefined;
  if (val.kor && anvandarnamn !== undefined) {
    throw new Installationsfel('ogiltigt_val', 'Kör installationen först och skapa sedan kontot, i två kommandon.');
  }
  const mal = vard && databas && roll ? { vard, databas, roll } : undefined;
  if (!mal && (skriver || vard || databas || roll)) {
    throw new Installationsfel('ogiltigt_val', 'Målet anges med alla tre: --vard, --databas och --roll.');
  }
  if ((anvandarnamn === undefined) !== (visningsnamn === undefined)) {
    throw new Installationsfel('ogiltigt_val', '--forsta-konto och --visningsnamn anges tillsammans.');
  }
  const adress = process.env['SCOUT_MIGRATOR_ADRESS'];
  if (!adress) throw new Installationsfel('ogiltigt_val', 'Miljövariabeln SCOUT_MIGRATOR_ADRESS saknas.');
  try {
    provaAdress(adress);
  } catch (fel) {
    // Texten säger vilken del av adressen som är fel, aldrig vad den innehåller.
    throw new Installationsfel('ogiltigt_val', (fel as Error).message);
  }
  const pool = skapaPool({ adress, max: 1, namn: 'scout-installera' });
  try {
    if (val.kor && mal) {
      const plan = await installera(pool, { mal, bekrafta: true, commit: lasCommit() });
      console.log(visaPlan(plan));
      return plan.klar ? 0 : 1;
    }
    const plan = await planera(pool, { mal });
    if (anvandarnamn === undefined || visningsnamn === undefined) {
      console.log(visaPlan(plan));
      return plan.klar ? 0 : 1;
    }
    if (plan.hinder.length > 0) throw new Installationsfel('hinder', plan.hinder.join('\n'));
    if (plan.attKora.length > 0) throw new Installationsfel('hinder', 'Schemat är inte klart. Kör installationen först.');
    const { skapat } = await skapaForstaScoutkonto(pool, { anvandarnamn, visningsnamn, losenord: await lasLosenord() });
    console.log(skapat ? 'Det första kontot är skapat.' : 'Databasen har redan konton. Inget är ändrat.');
    return 0;
  } finally {
    await pool.end();
  }
}

/** Drivrutinens egen text kan bära adressen eller ett värde, så bara koden visas. */
function felrad(fel: unknown): string {
  if (fel instanceof Installationsfel) return fel.message;
  if (fel instanceof Lagringsfel) return `Databasen svarade nej (${[fel.kod, fel.regel].filter(Boolean).join(', ')}).`;
  const { code } = (fel ?? {}) as { code?: unknown };
  return `Kommandot avbröts (${typeof code === 'string' && /^[0-9A-Z_]{5,40}$/.test(code) ? code : 'okänt fel'}).`;
}

if (import.meta.main) {
  try {
    process.exitCode = await kommando(process.argv.slice(2));
  } catch (fel) {
    console.error(felrad(fel));
    process.exitCode = 2;
  }
}
