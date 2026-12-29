// En egen PostgreSQL 18 på 127.0.0.1: start, stopp, omstart och städning. Allt ligger i en egen tillfällig mapp.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { hittaBinarer, type Binarer } from './binarer.ts';
import { skapaCertifikat } from './certifikat.ts';
import { rensadMiljo } from './miljo.ts';

export const VARD = '127.0.0.1';
export const SUPERANVANDARE = 'provadmin';
const FORE = 'scout-provkluster-';
const MARKE = '.scout-agare.json';

export interface Klusterval {
  /** true sparar på riktigt och krävs när omstarten är det som provas. */
  fsync: boolean;
}

export interface Kluster {
  readonly mapp: string;
  readonly port: number;
  readonly ca: string;
  /** Superanvändarens lösenord, slumpat för varje kluster. */
  readonly losenord: string;
  /** snallt stänger som en utrullning. hart avbryter allt på en gång, som ett strömavbrott. */
  startaOm(satt?: 'snallt' | 'hart'): Promise<void>;
  stang(): Promise<void>;
}

/** Kör ett databasprogram till slut. Utdatan kommer med i felet, aldrig argumenten. */
async function kor(program: string, argument: readonly string[], valMs = 90_000): Promise<string> {
  const barn = spawn(program, argument, { env: rensadMiljo(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let utdata = '';
  for (const strom of [barn.stdout, barn.stderr]) strom.on('data', (bit) => (utdata = (utdata + bit).slice(-4_000)));
  const klocka = setTimeout(() => barn.kill('SIGKILL'), valMs);
  try {
    const [kod, signal] = (await once(barn, 'exit')) as [number | null, string | null];
    if (kod === 0) return utdata;
    throw new Error(`${program.split(/[\\/]/).pop()} misslyckades (${signal ?? kod}): ${utdata.trim()}`);
  } finally {
    clearTimeout(klocka);
    // Servern som pg_ctl startar kan ärva rören. De får inte hålla den här processen vid liv.
    barn.stdout.destroy();
    barn.stderr.destroy();
  }
}

async function ledigPort(): Promise<number> {
  const server = createServer().listen(0, VARD);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

// Städning -------------------------------------------------------------------------------------------------------

/** Stoppar servern om den går och tar bort mappen. Synkront, så att det också fungerar när processen avslutas. */
function stoppaOchRadera(pg_ctl: string, mapp: string): void {
  const data = join(mapp, 'data');
  const val = { env: rensadMiljo(), stdio: 'ignore', windowsHide: true, timeout: 30_000 } as const;
  // 0 är att servern går, 3 att den inte går och 4 att datamappen saknas eller är halvfärdig.
  const { status } = spawnSync(pg_ctl, ['-D', data, 'status'], val);
  if (status === 0) {
    const stopp = spawnSync(pg_ctl, ['-D', data, '-m', 'immediate', '-w', 'stop'], val);
    if (stopp.status !== 0) throw new Error(`Klustret i ${mapp} gick inte att stoppa. Mappen är kvar.`);
  } else if (status !== 3 && status !== 4) throw new Error(`Okänt läge för klustret i ${mapp}. Mappen är kvar.`);
  // Datamappen först och ägarmärket sist. Avbryts raderingen kan nästa start fortfarande känna igen mappen.
  for (const del of [data, mapp]) rmSync(del, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}

function lever(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (fel) {
    return (fel as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

/** Tar bort kluster vars process är död. Bara riktiga mappar med rätt namn och ett läsbart ägarmärke rörs. */
export function stadaDoda(pg_ctl = hittaBinarer().pg_ctl, rot = realpathSync(tmpdir())): string[] {
  const stadade: string[] = [];
  for (const post of readdirSync(rot, { withFileTypes: true })) {
    if (!post.isDirectory() || !post.name.startsWith(FORE)) continue;
    const mapp = join(rot, post.name);
    try {
      const { pid } = JSON.parse(readFileSync(join(mapp, MARKE), 'utf8')) as { pid?: unknown };
      if (!Number.isInteger(pid) || lever(pid as number)) continue;
      stoppaOchRadera(pg_ctl, mapp);
      stadade.push(mapp);
    } catch {
      // Inget märke, eller så städar en annan process samma mapp just nu. Nästa start försöker igen.
    }
  }
  return stadade;
}

const oppna = new Map<string, string>();
/** En krasch eller process.exit() mitt i ett prov lämnar inget efter sig. Dödas processen städar nästa start. */
function stadaVidSlut(): void {
  for (const [mapp, pg_ctl] of oppna) {
    try {
      stoppaOchRadera(pg_ctl, mapp);
    } catch (fel) {
      console.error((fel as Error).message);
    }
  }
}

// Start ----------------------------------------------------------------------------------------------------------

/** Snedstreck framåt fungerar på båda plattformarna, och en apostrof i en sökväg dubblas. */
const citera = (sokvag: string): string => `'${sokvag.replaceAll('\\', '/').replaceAll("'", "''")}'`;

function skrivInstallningar(mapp: string, port: number, fsync: boolean): void {
  writeFileSync(
    join(mapp, 'data', 'postgresql.auto.conf'),
    [
      `listen_addresses = '${VARD}'`,
      `port = ${port}`,
      `unix_socket_directories = ''`,
      'max_connections = 200',
      'jit = off',
      `fsync = ${fsync ? 'on' : 'off'}`,
      // Efter ett avbrott sparas annars varje fil för sig innan servern startar. På Linux går det i ett svep.
      ...(process.platform === 'linux' ? ['recovery_init_sync_method = syncfs'] : []),
      'ssl = on',
      `ssl_cert_file = ${citera(join(mapp, 'server.crt'))}`,
      `ssl_key_file = ${citera(join(mapp, 'server.key'))}`,
      `password_encryption = 'scram-sha-256'`,
      '',
    ].join('\n'),
    { mode: 0o600 },
  );
}

async function starta({ pg_ctl }: Binarer, mapp: string): Promise<void> {
  const logg = join(mapp, 'postgres.log');
  try {
    await kor(pg_ctl, ['-D', join(mapp, 'data'), '-l', logg, '-w', '-t', '60', 'start']);
  } catch (fel) {
    throw new Error(`${(fel as Error).message}\n${loggensFel(mapp)}`, { cause: fel });
  }
}

/** Serverns fel utan SQL-satserna, till utdata när något gick sönder. */
export function loggensFel(mapp: string): string {
  const logg = join(mapp, 'postgres.log');
  if (!existsSync(logg)) return '';
  return readFileSync(logg, 'utf8').split(/\r?\n/).filter((rad) => /\b(?:FATAL|PANIC|ERROR):/.test(rad)).slice(-20).join('\n');
}

export async function startaKluster({ fsync }: Klusterval): Promise<Kluster> {
  const binarer = hittaBinarer();
  const version = await kor(binarer.postgres, ['--version']);
  if (!/\) 18\./.test(version)) throw new Error(`Provdatabasen ska vara PostgreSQL 18, inte ${version.trim()}.`);
  stadaDoda(binarer.pg_ctl);

  const mapp = realpathSync(mkdtempSync(join(tmpdir(), FORE)));
  writeFileSync(join(mapp, MARKE), JSON.stringify({ pid: process.pid }), { mode: 0o600 });
  if (oppna.size === 0) process.on('exit', stadaVidSlut);
  oppna.set(mapp, binarer.pg_ctl);

  let stangt = false;
  const stang = async (): Promise<void> => {
    if (stangt) return;
    stangt = true;
    stoppaOchRadera(binarer.pg_ctl, mapp);
    oppna.delete(mapp);
    if (oppna.size === 0) process.off('exit', stadaVidSlut);
  };

  try {
    const losenord = randomBytes(24).toString('hex');
    const { nyckel, certifikat } = skapaCertifikat();
    writeFileSync(join(mapp, 'server.key'), nyckel, { mode: 0o600 });
    writeFileSync(join(mapp, 'server.crt'), certifikat, { mode: 0o600 });
    const losenordsfil = join(mapp, 'losenord');
    writeFileSync(losenordsfil, losenord, { mode: 0o600 });
    // Samma teckenregler som PGlite: ordning efter tecknens nummer, och å, ä och ö har stora och små former.
    await kor(binarer.initdb, [
      '-D', join(mapp, 'data'), `--username=${SUPERANVANDARE}`, `--pwfile=${losenordsfil}`, '--auth=scram-sha-256',
      '--encoding=UTF8', '--locale=C', '--locale-provider=builtin', '--builtin-locale=C.UTF-8', '--no-sync', '--no-instructions',
    ]);
    rmSync(losenordsfil);
    // Bara TLS, bara lösenord och bara den här datorn. Det gäller superanvändaren också.
    writeFileSync(join(mapp, 'data', 'pg_hba.conf'), `hostssl all all ${VARD}/32 scram-sha-256\n`, { mode: 0o600 });

    // Någon annan kan hinna ta porten mellan frågan och starten.
    let port = 0;
    for (let forsok = 1; ; forsok++) {
      port = await ledigPort();
      skrivInstallningar(mapp, port, fsync);
      try {
        await starta(binarer, mapp);
        break;
      } catch (fel) {
        if (forsok === 3) throw fel;
      }
    }
    return {
      mapp,
      port,
      ca: certifikat,
      losenord,
      stang,
      async startaOm(satt = 'snallt') {
        const lage = satt === 'hart' ? 'immediate' : 'fast';
        await kor(binarer.pg_ctl, ['-D', join(mapp, 'data'), '-m', lage, '-w', 'stop']);
        await starta(binarer, mapp);
      },
    };
  } catch (fel) {
    await stang();
    throw fel;
  }
}
