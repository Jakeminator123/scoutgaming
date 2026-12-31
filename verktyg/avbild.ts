// Avbilden för spelservern: node verktyg/avbild.ts [--utan-docker]
// Jobbet spelserver i CI. Bygger tjanster/spelserver/Dockerfile, läser avbildens filer, startar den utan nät med --prova
// och sedan mot en provdatabas med TLS som grund/databas/installera.ts har installerat, och frågar /halsa tills klar är sann.
// Alla värden är påhittade, och inget läses ur miljön. Docker finns på CI:s Linux. Med --utan-docker körs samma steg mot
// koden i arbetskopian, utan bygget och fillistan: så prövas skriptet på en dator utan docker.
// Överst står reglerna för Dockerfilen, .dockerignore och fillistan. Dem prövar avbild.test.ts utan docker.
import { type ChildProcess, fork, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import process from 'node:process';
import { setTimeout as vanta } from 'node:timers/promises';
import { FORBJUDNA_FILSLUT, NYCKELFIL, repotsFiler } from './repo.ts';

const ROT = join(import.meta.dirname, '..');
export const SPELSERVERN = 'tjanster/spelserver';
export const DOCKERFIL = `${SPELSERVERN}/Dockerfile`;
const ARBETSYTA = '@scout/tjanster-spelserver';
/** Det som kopieras in ur roten: npm ci läser båda. */
const ROTFILER = ['package.json', 'package-lock.json'];

// ---------------------------------------------------------------------------------------------------------------
// Dockerfilen

/** Paketen som filerna ligger i: den närmaste mappen med en package.json. Roten är inget paket här. */
export function paketMed(filer: readonly string[], finns: (fil: string) => boolean): string[] {
  const paket = new Set<string>();
  for (const fil of filer) {
    let mapp = posix.dirname(fil);
    while (mapp !== '.' && !finns(`${mapp}/package.json`)) mapp = posix.dirname(mapp);
    if (mapp === '.') throw new Error(`${fil} ligger inte i något paket.`);
    paket.add(mapp);
  }
  return [...paket].sort();
}

/** Instruktionerna utan kommentarer och tomma rader. Summan efter FROM byts mot <summa>: den är det enda som inte går att räkna ut. */
export function lasDockerfil(text: string): string[] {
  return text.replaceAll('\r\n', '\n').split('\n').map((rad) => rad.trimEnd()).filter((rad) => rad !== '' && !rad.startsWith('#'))
    .map((rad) => rad.replace(/^(FROM \S+)@sha256:[\da-f]{64}$/, '$1@sha256:<summa>'));
}

/**
 * Dockerfilen som den ska vara, rad för rad. node är versionen i engines i rotens package.json, och paket är mapparna som
 * spelservern når. En ändring i Dockerfilen skrivs här också.
 */
export function vantadDockerfil({ node, paket }: { node: string; paket: readonly string[] }): string[] {
  return [
    `FROM node:${node}-bookworm-slim@sha256:<summa>`,
    'WORKDIR /app',
    `COPY ${ROTFILER.join(' ')} ./`,
    ...paket.map((mapp) => `COPY ${mapp}/package.json ${mapp}/`),
    `RUN npm ci --workspace=${ARBETSYTA} --omit=dev --ignore-scripts --no-audit --no-fund --cache=/tmp/npm && rm -rf /tmp/npm`,
    ...paket.map((mapp) => `COPY ${mapp} ${mapp}`),
    'ARG SPELSERVER_COMMIT=""',
    'ENV NODE_ENV=production SPELSERVER_COMMIT=$SPELSERVER_COMMIT',
    'USER node',
    `WORKDIR /app/${SPELSERVERN}`,
    'CMD ["node", "start.ts"]',
  ];
}

/** Felen i Dockerfilen, ett per rad som saknas eller inte hör dit. Raderna jämförs ordagrant och i ordning. */
export function provaDockerfil(text: string, vantat: { node: string; paket: readonly string[] }): string[] {
  const [skrivna, vantade] = [lasDockerfil(text), vantadDockerfil(vantat)];
  const mapp = (rad: string): string | undefined => /^COPY (\S+) \1$/.exec(rad)?.[1] ?? /^COPY (\S+)\/package\.json \1\/$/.exec(rad)?.[1];
  const fel = [
    ...vantade.filter((rad) => !skrivna.includes(rad)).map((rad) => {
      const skal = mapp(rad) ? ` Spelservern når ${mapp(rad)}, så utan raden saknas mappen i avbilden.` : '';
      return `${DOCKERFIL}: raden saknas: ${rad}${skal}`;
    }),
    ...skrivna.filter((rad) => !vantade.includes(rad)).map((rad) => {
      const skal = mapp(rad) ? ` Spelservern når inte ${mapp(rad)}. Stryk raden.` : ' Ska den stå där skrivs den också i vantadDockerfil i verktyg/avbild.ts.';
      return `${DOCKERFIL}: raden hör inte dit: ${rad}${skal}`;
    }),
  ];
  if (fel.length === 0 && skrivna.join('\n') !== vantade.join('\n')) {
    fel.push(`${DOCKERFIL}: raderna står i fel ordning eller flera gånger. Ordningen är:\n${vantade.join('\n')}`);
  }
  return fel;
}

/** Mapparna med kod som Dockerfilen kopierar in. */
export const kopieradeMappar = (text: string): string[] => lasDockerfil(text).flatMap((rad) => /^COPY (\S+) \1$/.exec(rad)?.[1] ?? []);

// ---------------------------------------------------------------------------------------------------------------
// .dockerignore

/** Raderna som alltid ska stå i .dockerignore. Fler får finnas. */
export const IGNORERAS: readonly string[] = [
  '.git', '**/.env*', '**/*.env', '**/*.pem', '**/*.p12', '**/*.pfx', '**/*.key', '**/*.jks', '**/*.keystore',
  '**/id_rsa*', '**/id_dsa*', '**/id_ecdsa*', '**/id_ed25519*', '**/.npmrc', '**/.netrc', '**/.pgpass',
  '**/prov', '**/*.test.ts', '**/node_modules', 'ytor', 'visning', 'innehall', 'spel/*/klient', 'nystart', 'verktyg',
];

export const lasIgnorering = (text: string): string[] =>
  text.replaceAll('\r\n', '\n').split('\n').map((rad) => rad.trim()).filter((rad) => rad !== '' && !rad.startsWith('#'));

/** Samma regler som Docker har: * är ett namn eller en del av det, ? ett tecken och ** hur många mappar som helst. */
function somMonster(rad: string): RegExp {
  let monster = '';
  const text = rad.replace(/^\/+|\/+$/g, '');
  for (let i = 0; i < text.length; i++) {
    if (text.startsWith('**', i)) {
      i += text[i + 2] === '/' ? 2 : 1;
      monster += i === text.length - 1 ? '.*' : '(?:.*/)?';
    } else if (text[i] === '*') monster += '[^/]*';
    else if (text[i] === '?') monster += '[^/]';
    else monster += text[i]!.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${monster}$`);
}
const MONSTER = new Map<string, RegExp>();

/** Sant om raderna tar bort filen ur kontexten. En rad som träffar en mapp tar bort allt i den. */
export function ignoreras(rader: readonly string[], sokvag: string): boolean {
  const delar = sokvag.split('/');
  const vagar = delar.map((_, i) => delar.slice(0, i + 1).join('/'));
  return rader.some((rad) => {
    const monster = MONSTER.get(rad) ?? somMonster(rad);
    MONSTER.set(rad, monster);
    return vagar.some((vag) => monster.test(vag));
  });
}

/**
 * Felen i .dockerignore. nar är filerna som spelservern når, och repofiler alla filer i repot: varje prov och varje fil i
 * ett lager som spelservern inte når ska vara borta ur kontexten, och inget som den når.
 */
export function provaIgnorering(text: string, { nar, repofiler }: { nar: readonly string[]; repofiler: readonly string[] }): string[] {
  const rader = lasIgnorering(text);
  const fil = '.dockerignore';
  const fel = IGNORERAS.filter((rad) => !rader.includes(rad)).map((rad) => `${fil}: raden ${rad} saknas.`);
  // Ett undantag och en teckenklass läser Docker på sitt eget sätt, och då säger provet här något annat än bygget.
  for (const rad of rader.filter((r) => /^!|[[\]\\]/.test(r))) fel.push(`${fil}: raden ${rad} går inte att pröva. Skriv den utan !, [ och \\.`);
  if (fel.length > 0) return fel;
  for (const sokvag of nar.filter((f) => ignoreras(rader, f))) fel.push(`${fil}: spelservern når ${sokvag}, men en rad tar bort filen ur avbilden.`);
  const skaBort = (sokvag: string): boolean => horInteHemma(sokvag) !== undefined || NYCKELFIL.test(posix.basename(sokvag));
  const hemliga = ['.env', '.env.local', 'prod.env', 'nyckel.pem', 'id_ed25519', '.npmrc'].flatMap((namn) => [namn, `${SPELSERVERN}/${namn}`, `grund/databas/roller/${namn}`]);
  for (const sokvag of [...repofiler, ...hemliga].filter((f) => skaBort(f) && !ignoreras(rader, f))) {
    fel.push(`${fil}: ingen rad tar bort ${sokvag}. Den är ett prov, en nyckel eller ligger i en mapp som spelservern aldrig når.`);
  }
  return fel;
}

// ---------------------------------------------------------------------------------------------------------------
// Avbildens filer

const UTANFOR = /^(?:ytor|visning|innehall|nystart|verktyg|prov|\.git[^/]*)\//;

/** Skälet till att en fil ur repot aldrig ligger i avbilden, eller undefined. Gäller inte det som npm har installerat. */
function horInteHemma(sokvag: string): string | undefined {
  if (UTANFOR.test(sokvag)) return 'ligger i en mapp som spelservern aldrig når';
  if (/^spel\/[^/]+\/klient\//.test(sokvag)) return 'hör till speltypens klient';
  if (/(?:^|\/)prov\/|\.test\.[cm]?[jt]sx?$/.test(sokvag)) return 'är ett prov';
  if (/(?:^|\/)fixtur/.test(sokvag)) return 'är en fixtur';
  return undefined;
}

/** Filerna som avbilden ska ha utanför node_modules: det Dockerfilen kopierar in ur repot och .dockerignore inte tar bort. */
export function vantadeFiler(repofiler: readonly string[], mappar: readonly string[], rader: readonly string[]): string[] {
  return repofiler.filter((fil) => (ROTFILER.includes(fil) || mappar.some((mapp) => fil.startsWith(`${mapp}/`))) && !ignoreras(rader, fil)).sort();
}

/**
 * Felen i avbildens fillista. filer är varje fil under /app, utan /app/ först. De två första reglerna beror inte på
 * .dockerignore, så en trasig rad där syns ändå. utveckling är paket som aldrig ska vara installerade.
 */
export function provaFiler(filer: readonly string[], vantade: readonly string[], utveckling: readonly string[] = []): string[] {
  const fel: string[] = [];
  const egna = new Set(filer.filter((fil) => !/(?:^|\/)node_modules\//.test(fil)));
  const kanda = new Set(vantade);
  for (const fil of filer) {
    const namn = posix.basename(fil);
    if (NYCKELFIL.test(namn)) fel.push(`${fil} kan ha hemligheter.`);
    else if (FORBJUDNA_FILSLUT.has(posix.extname(namn).toLowerCase())) fel.push(`${fil} är media eller en annan binär fil.`);
    else if (egna.has(fil) && horInteHemma(fil)) fel.push(`${fil} ${horInteHemma(fil)}.`);
    else if (egna.has(fil) && !kanda.has(fil)) fel.push(`${fil} ligger i avbilden men kopieras inte in av Dockerfilen.`);
  }
  for (const paket of utveckling.filter((namn) => filer.some((fil) => fil.startsWith(`node_modules/${namn}/`)))) {
    fel.push(`node_modules/${paket} är installerat, men hör bara till utvecklingen.`);
  }
  for (const fil of vantade.filter((f) => !egna.has(f))) fel.push(`${fil} saknas i avbilden.`);
  return fel.map((rad) => `Avbilden: ${rad}`);
}

// ---------------------------------------------------------------------------------------------------------------
// Jobbet

const AVBILD = 'scout-spelserver:prov';
const CONTAINER = 'scout-spelserver-prov';
const VARD = '127.0.0.1';
const MOTOR = 'https://motor.example.test';
/** Påhittad. /halsa och /version ska svara med just den. */
const COMMIT = 'a1'.repeat(20);
const INGRESS = { PUBLIK_ADRESS: 'https://spel.example.test', SPELSERVER_ADRESS: MOTOR, INGRESS_HEMLIGHET: 'avbildens-prov-'.repeat(3) };
/** En hel miljö som aldrig leder någonstans, för starten med --prova. */
const PAHITTAD = {
  ...INGRESS, PORT: '10000',
  SPELSERVER_DATABAS_URL: ['postgresql://spelserver', `${'x'.repeat(24)}@databas.example.test/scout?sslmode=verify-full`].join(':'),
  SPELSERVER_DATABAS_VARD: 'databas.example.test', SPELSERVER_DATABAS_NAMN: 'scout',
};
/** Kortare än jobbets tio minuter, så att steget som hängde får ett namn. Provet i ci.test.ts håller det. */
export const LANGSTA_TID = 540_000;
/** Vad som helst ur miljön följer inte med till ett barn: en adress eller ett undantag från TLS står inte här. */
const FAR_FOLJA_MED = /^(?:PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TEMP|TMP|TMPDIR|HOME|USERPROFILE|NUMBER_OF_PROCESSORS|CI|NO_COLOR|FORCE_COLOR|XDG_RUNTIME_DIR|DOCKER_\w+)$/i;
const rensad = (): Record<string, string> =>
  Object.fromEntries(Object.entries(process.env).filter((par): par is [string, string] => par[1] !== undefined && FAR_FOLJA_MED.test(par[0])));

type Miljo = Readonly<Record<string, string>>;
/** kod är null när programmet inte startade eller avbröts. ut är allt som skrevs, och svar bara det på stdout. */
type Svar = { kod: number | null; ut: string; svar: string };
/** Det som skiljer avbilden från koden i arbetskopian. */
type Korsatt = {
  /** Kör start.ts till slut. */
  prova(argument: readonly string[], miljo: Miljo): Promise<Svar>;
  /** Startar servern. ca är filen med databasens certifikat. */
  starta(miljo: Miljo, ca: string): Promise<{ lever(): Promise<boolean>; logg(): Promise<string>; stoppa(): Promise<Svar> }>;
};

const hemliga = new Set<string>();
/** Det som skrivs ut går alltid hit först. Ett lösenord är slumpat för körningen, men det ska inte stå i en logg för det. */
const maska = (text: string): string => [...hemliga].reduce((kvar, hemlig) => kvar.replaceAll(hemlig, '[dold]'), text);
class Provfel extends Error {}
function krav(villkor: unknown, text: string): asserts villkor {
  if (!villkor) throw new Provfel(maska(text));
}

/** Kör ett program till slut. Utdatan samlas, eller visas direkt när visa är sant. */
async function kor(program: string, argument: readonly string[], val: { miljo?: Miljo; mapp?: string; tidMs?: number; visa?: boolean } = {}): Promise<Svar> {
  const barn = spawn(program, argument, {
    cwd: val.mapp ?? ROT, env: { ...rensad(), ...val.miljo }, stdio: ['ignore', val.visa ? 'inherit' : 'pipe', val.visa ? 'inherit' : 'pipe'], windowsHide: true,
  });
  let [ut, svar] = ['', ''];
  barn.stdout?.on('data', (bit) => {
    ut += bit;
    svar += bit;
  });
  barn.stderr?.on('data', (bit) => (ut += bit));
  const klocka = setTimeout(() => barn.kill('SIGKILL'), val.tidMs ?? 60_000);
  try {
    return { kod: await slutkod(barn), ut, svar };
  } finally {
    clearTimeout(klocka);
  }
}

/** null när programmet inte gick att starta eller dödades. close kommer när allt som skrevs är läst, men aldrig utan rör. */
const slutkod = (barn: ChildProcess, handelse: 'close' | 'exit' = 'close'): Promise<number | null> =>
  new Promise((klar) => void barn.once(handelse, (kod: number | null) => klar(kod)).once('error', () => klar(null)));

const docker = (argument: readonly string[], val?: Parameters<typeof kor>[2]): Promise<Svar> => kor('docker', argument, val);
/** Bara namnen står i kommandot. Värdena går genom miljön, så att de inte syns i listan över processer. */
const medMiljo = (miljo: Miljo): string[] => Object.keys(miljo).flatMap((namn) => ['--env', namn]);

/** Skriptet som körs i avbilden: användaren, om koden går att ändra, och varje fil under /app. */
const AVLASNING = `const fs = require('node:fs');
const filer = fs.readdirSync('/app', { recursive: true, withFileTypes: true }).filter((post) => post.isFile()).map((post) => (post.parentPath + '/' + post.name).slice(5));
let skrivbar = true;
try { fs.accessSync(process.cwd(), fs.constants.W_OK); } catch { skrivbar = false; }
console.log(JSON.stringify({ uid: process.getuid(), mapp: process.cwd(), node: process.version, skrivbar, filer }));`;

const iAvbilden: Korsatt = {
  prova: (argument, miljo) => docker(['run', '--rm', '--network', 'none', ...medMiljo(miljo), AVBILD, 'node', 'start.ts', ...argument], { miljo }),
  async starta(miljo, ca) {
    // Databasen lyssnar bara på 127.0.0.1, och certifikatet gäller den adressen. Därför delar containern värdens nät.
    const start = await docker(
      ['run', '--detach', '--name', CONTAINER, '--network', 'host', '--volume', `${ca}:/ca.pem:ro`, '--env', 'NODE_EXTRA_CA_CERTS=/ca.pem', ...medMiljo(miljo), AVBILD],
      { miljo },
    );
    krav(start.kod === 0, `Containern startade inte:\n${start.ut}`);
    const las = async (format: string): Promise<string> => (await docker(['inspect', '--format', format, CONTAINER])).svar.trim();
    return {
      lever: async () => (await las('{{.State.Running}}')) === 'true',
      logg: async () => (await docker(['logs', CONTAINER])).ut,
      async stoppa() {
        // Som värden gör vid en utrullning: SIGTERM och 90 sekunder.
        await docker(['stop', '-t', '90', CONTAINER], { tidMs: 120_000 });
        const { ut } = await docker(['logs', CONTAINER]);
        return { kod: Number(await las('{{.State.ExitCode}}')), ut, svar: ut };
      },
    };
  },
};

/** Det som Dockerfilen sätter med ENV. */
const AVBILDENS_MILJO = { NODE_ENV: 'production', SPELSERVER_COMMIT: COMMIT };

/** Koden i arbetskopian, utan docker. Processen dödas vid stopp, så slutkoden är null och det ordnade stoppet prövas inte. */
const iArbetskopian: Korsatt = {
  prova: (argument, miljo) =>
    kor(process.execPath, ['start.ts', ...argument], { miljo: { ...AVBILDENS_MILJO, ...miljo }, mapp: join(ROT, SPELSERVERN) }),
  async starta(miljo, ca) {
    const barn = spawn(process.execPath, ['start.ts'], {
      cwd: join(ROT, SPELSERVERN), env: { ...rensad(), ...AVBILDENS_MILJO, ...miljo, NODE_EXTRA_CA_CERTS: ca },
      stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    let ut = '';
    for (const strom of [barn.stdout, barn.stderr]) strom.on('data', (bit) => (ut += bit));
    const slut = slutkod(barn);
    return {
      lever: async () => barn.exitCode === null && barn.signalCode === null,
      logg: async () => ut,
      async stoppa() {
        barn.kill();
        await slut;
        return { kod: null, ut, svar: ut };
      },
    };
  },
};

async function ledigPort(): Promise<number> {
  const server = createServer().listen(0, VARD);
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  server.close();
  await once(server, 'close');
  return port;
}

/** Statusen och svaret som JSON, eller null när servern inte svarar. Inte fetch: den väljer själv värden, och ingressen kräver spelserverns. */
async function fraga(port: number, vag: string): Promise<{ status: number; svar: Record<string, unknown> } | null> {
  const begaran = http.get({ host: VARD, port, path: vag, headers: { host: new URL(MOTOR).host }, agent: false, signal: AbortSignal.timeout(5_000) });
  try {
    const [svar] = (await once(begaran, 'response')) as [http.IncomingMessage];
    return { status: svar.statusCode ?? 0, svar: JSON.parse(Buffer.concat(await svar.toArray()).toString()) as Record<string, unknown> };
  } catch {
    return null;
  } finally {
    begaran.on('error', () => {});
    begaran.destroy();
  }
}

type Databas = { migrator: string; spelserver: string; ca: string; stang(): Promise<void> };

/** prov/databas/starta.ts som egen process: ett kluster med TLS och en tom databas med rollerna. Den städar när kanalen bryts. */
async function startaDatabas(): Promise<Databas> {
  const barn = fork(join(ROT, 'prov/databas/starta.ts'), ['--tom'], { env: rensad(), execArgv: [], stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  const slut = slutkod(barn, 'exit');
  const stang = async (): Promise<void> => {
    if (barn.connected) barn.disconnect();
    const klocka = setTimeout(() => barn.kill('SIGKILL'), 60_000);
    await slut;
    clearTimeout(klocka);
  };
  const besked = await Promise.race([once(barn, 'message').then(([ett]) => ett as Record<string, unknown>), slut.then(() => null), vanta(120_000, null, { ref: false })]);
  const { migrator, spelserver, ca } = besked ?? {};
  if (typeof migrator !== 'string' || typeof spelserver !== 'string' || typeof ca !== 'string') {
    await stang();
    throw new Provfel('Provdatabasen startade inte.');
  }
  for (const adress of [migrator, spelserver]) hemliga.add(adress).add(new URL(adress).password);
  return { migrator, spelserver, ca, stang };
}

const lasJson = <T>(fil: string): T => JSON.parse(readFileSync(join(ROT, fil), 'utf8')) as T;

/** Bygger avbilden och läser den: användaren, Node och varje fil. */
async function byggOchLas(): Promise<void> {
  const version = await docker(['version', '--format', '{{.Server.Version}}']);
  krav(version.kod === 0, 'docker svarar inte. Jobbet körs i CI. På en dator utan docker: node verktyg/avbild.ts --utan-docker');
  console.log(`docker ${version.ut.trim()}`);
  const bygge = await docker(['build', '--file', DOCKERFIL, '--tag', AVBILD, '--build-arg', `SPELSERVER_COMMIT=${COMMIT}`, '.'], { visa: true, tidMs: 300_000 });
  krav(bygge.kod === 0, 'Avbilden gick inte att bygga. Felet står ovanför.');

  const installning = await docker(['image', 'inspect', '--format', '{{.Config.User}} {{json .Config.Cmd}} {{.Config.WorkingDir}}', AVBILD]);
  krav(installning.svar.trim() === `node ["node","start.ts"] /app/${SPELSERVERN}`, `Avbilden har fel användare, kommando eller mapp: ${installning.ut}`);

  // Mappen har "type": "module", och skriptet är CommonJS.
  const avlasning = await docker(['run', '--rm', '--network', 'none', AVBILD, 'node', '--input-type=commonjs', '--eval', AVLASNING]);
  krav(avlasning.kod === 0, `Avbilden gick inte att läsa:\n${avlasning.ut}`);
  const last = JSON.parse(avlasning.svar) as { uid: number; mapp: string; node: string; skrivbar: boolean; filer: string[] };
  const paket = lasJson<{ engines: { node: string }; devDependencies: Record<string, string>; allowScripts: Record<string, boolean> }>('package.json');
  krav(last.uid !== 0, 'Processen i avbilden kör som root.');
  krav(!last.skrivbar, 'Processen i avbilden kan ändra sin egen kod.');
  krav(last.node === `v${paket.engines.node}`, `Avbilden har Node ${last.node}, och engines säger ${paket.engines.node}.`);
  const rader = lasIgnorering(readFileSync(join(ROT, '.dockerignore'), 'utf8'));
  const vantade = vantadeFiler(repotsFiler(ROT).map(({ sokvag }) => sokvag), kopieradeMappar(readFileSync(join(ROT, DOCKERFIL), 'utf8')), rader);
  const fel = provaFiler(last.filer, vantade, [...Object.keys(paket.devDependencies), ...Object.keys(paket.allowScripts)]);
  krav(fel.length === 0, fel.join('\n'));
  console.log(`Användaren har uid ${last.uid} och kan inte ändra koden. ${vantade.length} filer ur repot, ${last.filer.length - vantade.length} från npm, och inget annat.`);
}

/** Stegen i ordning. stada fylls på med det som ska bort efteråt, också när ett steg faller. */
async function jobbet(utanDocker: boolean, steg: (namn: string) => void, stada: (() => Promise<unknown>)[]): Promise<void> {
  const satt = utanDocker ? iArbetskopian : iAvbilden;
  if (!utanDocker) {
    steg('bygger avbilden och läser dess filer');
    stada.push(() => docker(['rm', '--force', CONTAINER]));
    await byggOchLas();
  }

  steg('startar utan nät med --prova');
  const prov = await satt.prova(['--prova'], PAHITTAD);
  krav(prov.kod === 0 && /"steg":"miljo","utfall":"klar"/.test(prov.ut), `--prova med en hel miljö ska sluta med 0:\n${prov.ut}`);
  const utan = await satt.prova(['--prova'], {});
  krav(utan.kod === 1 && utan.ut.includes('Spelservern startade inte. miljo_saknas: PORT'), `--prova utan miljö ska nekas med variabelns namn:\n${utan.ut}`);

  steg('startar provdatabasen med TLS och installerar schemat');
  const databas = await startaDatabas();
  stada.push(databas.stang);
  const mapp = mkdtempSync(join(tmpdir(), 'scout-avbild-'));
  stada.push(async () => rmSync(mapp, { recursive: true, force: true }));
  const ca = join(mapp, 'ca.pem');
  // Certifikatet är ingen hemlighet, och användaren node i containern ska kunna läsa det.
  writeFileSync(ca, databas.ca, { mode: 0o644 });
  const namn = new URL(databas.spelserver).pathname.slice(1);
  const installation = await kor(process.execPath, ['grund/databas/installera.ts', '--kor', '--vard', VARD, '--databas', namn, '--roll', 'migrator'], {
    miljo: { SCOUT_MIGRATOR_ADRESS: databas.migrator, NODE_EXTRA_CA_CERTS: ca }, tidMs: 180_000,
  });
  console.log(maska(installation.ut.trim()));
  krav(installation.kod === 0, `grund/databas/installera.ts slutade med ${installation.kod}.`);

  steg('startar mot databasen och frågar /halsa');
  const port = await ledigPort();
  const server = await satt.starta({ ...INGRESS, PORT: String(port), SPELSERVER_DATABAS_URL: databas.spelserver, SPELSERVER_DATABAS_VARD: VARD, SPELSERVER_DATABAS_NAMN: namn }, ca);
  let stoppad = false;
  stada.push(async () => stoppad || server.stoppa());
  const slut = Date.now() + 90_000;
  let halsa = await fraga(port, '/halsa');
  while (halsa?.svar['klar'] !== true) {
    krav(await server.lever(), `Servern avslutades innan den blev klar:\n${await server.logg()}`);
    krav(Date.now() < slut, `Servern blev inte klar på 90 sekunder. Senaste svaret: ${JSON.stringify(halsa)}\n${await server.logg()}`);
    await vanta(500);
    halsa = await fraga(port, '/halsa');
  }
  const { lever, commit, coreSha } = halsa.svar;
  krav(halsa.status === 200 && lever === true && commit === COMMIT, `/halsa svarade fel: ${JSON.stringify(halsa)}`);
  // null är att mapparna i KARNMAPPAR inte ligger där karnsumma.ts letar. Loggraden karnsumma_saknas säger vilken kod felet hade.
  krav(typeof coreSha === 'string' && /^[\da-f]{64}$/.test(coreSha), `coreSha är inte en summa: ${JSON.stringify(coreSha)}\n${await server.logg()}`);
  const version = await fraga(port, '/version');
  krav(version?.status === 200 && version.svar['commitSha'] === COMMIT && version.svar['coreSha'] === coreSha, `/version svarade fel: ${JSON.stringify(version)}`);
  console.log(`/halsa: klar. /version: commit ${COMMIT.slice(0, 8)}, coreSha ${coreSha.slice(0, 8)}.`);

  steg('stoppar servern');
  const stopp = await server.stoppa();
  stoppad = true;
  console.log(maska(stopp.ut.trim()));
  if (!utanDocker) {
    krav(stopp.kod === 0 && /"slag":"stopp","steg":"allt","utfall":"klar"/.test(stopp.ut), `Servern stängde inte i ordning efter SIGTERM. Slutkod ${stopp.kod}.`);
  }
}

if (import.meta.main) {
  const argument = process.argv.slice(2);
  const utanDocker = argument.includes('--utan-docker');
  let nu = 'start';
  const stada: (() => Promise<unknown>)[] = [];
  // Blir jobbet avbrutet av GitHub skrivs inget ut om var det hängde.
  setTimeout(() => {
    console.error(`Jobbet blev inte klart på ${LANGSTA_TID / 60_000} minuter. Det stod i steget: ${nu}.`);
    if (!utanDocker) spawnSync('docker', ['rm', '--force', CONTAINER], { stdio: 'ignore', timeout: 30_000 });
    process.exit(1);
  }, LANGSTA_TID).unref();
  try {
    if (argument.some((ett) => ett !== '--utan-docker')) throw new Provfel('Så här: node verktyg/avbild.ts [--utan-docker]');
    await jobbet(utanDocker, (namn) => console.log(`\n== ${(nu = namn)}`), stada);
    console.log(utanDocker ? '\nStegen utan docker är gröna. Avbilden själv prövas bara av jobbet spelserver i CI.' : '\nAvbilden är grön.');
  } catch (fel) {
    // Ett oväntat fel kan bära en adress, så bara dess namn visas.
    console.error(fel instanceof Provfel ? `\nFel i steget ${nu}: ${fel.message}` : `\nOväntat fel i steget ${nu}: ${(fel as Error)?.name}`);
    process.exitCode = 1;
  } finally {
    for (const gor of stada.reverse()) await gor().catch(() => {});
  }
}
