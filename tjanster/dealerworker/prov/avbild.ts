// Dealerworkerns avbild: node tjanster/dealerworker/prov/avbild.ts, från repots rot
//
// Jobbet dealerworker i CI. Bygger Dockerfile, läser avbilden och dess storlek, provar FFmpeg, Blender och de två
// Pythonmiljöerna i den, kör kommandot före bytet och tjänsten mot en provdatabas, och mäter minnet för en tung docka, först i
// Node och sedan i Blender. Kräver docker, som finns på CI:s Linux. Reglerna för Dockerfile, Dockerfile.dockerignore och
// låsfilerna prövas utan docker av avbild.test.ts och python/prov/lasfiler.test.ts.
//
// Alla värden är påhittade eller slumpade för körningen, och inget läses ur miljön.
import { type ChildProcess, fork, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as vanta } from 'node:timers/promises';
import type { Filmbesked } from './filmprov.ts';
import type { Minnesmatt } from './minne.ts';
import type { Tungmatt } from './tung-docka.ts';

export const ROT = join(import.meta.dirname, '../../..');
export const DEALERWORKERN = 'tjanster/dealerworker';
export const DOCKERFIL = `${DEALERWORKERN}/Dockerfile`;
/** Det som kopieras in ur roten: npm ci läser båda. */
export const ROTFILER = ['package.json', 'package-lock.json'];
/** Kortare än jobbets tio minuter, så att steget som hängde får ett namn. Provet i verktyg/ci.test.ts håller det. */
export const LANGSTA_TID = 540_000;

/** Instruktionerna i Dockerfile, en per rad, utan kommentarer och tomma rader. En rad som slutar med \ hör ihop med nästa. */
export const instruktioner = (text: string): string[] =>
  text.replaceAll('\r\n', '\n').replace(/^#.*\n/gm, '').replace(/\\\n\s*/g, '').split('\n').map((rad) => rad.trimEnd()).filter((rad) => rad !== '');
/** Mapparna med kod som Dockerfile kopierar in. */
export const kopieradeMappar = (text: string): string[] => instruktioner(text).flatMap((rad) => /^COPY (\S+) \1$/.exec(rad)?.[1] ?? []);
/** Det som ignorefilen tar bort ur de kopierade mapparna. Allt annat där ska ligga i avbilden. */
export const arProv = (fil: string): boolean => /(?:^|\/)prov\/|\.test\.ts$/.test(fil);

/** Platsen i avbilden. Jobben når Blender här. */
export const BLENDER = '/opt/blender/blender';
/** Avbilden börjar som root i den här filen, som gör i ordning disken och kör kommandot som node. */
export const STARTFIL = `${DEALERWORKERN}/som-node.sh`;
export const BORJAN = ['/bin/sh', `/app/${STARTFIL}`];
/** Varje miljö ligger i /opt/python/<miljö> och installeras ur python/<miljö>.txt. */
export const PYTHONMILJOER = ['matning', 'rigg'] as const;
export type Last = { namn: string; version: string; sha256: string };
/** En rad per paket: namn==version --hash=sha256:<64 tecken>. Kommentarer och tomma rader hoppas över. En annan form kastar. */
export function lasLasfil(text: string): Last[] {
  const rader = text.split('\n').map((rad) => rad.trim()).filter((rad) => rad !== '' && !rad.startsWith('#'));
  return rader.map((rad) => {
    const [, namn, version, sha256] = /^([a-z\d](?:[\w.-]*[a-z\d])?)==(\d[\w.+!]*) --hash=sha256:([\da-f]{64})$/i.exec(rad) ?? [];
    if (!namn || !version || !sha256) throw new Error(`Raden i låsfilen ska vara namn==version --hash=sha256:<64 tecken>: ${rad}`);
    return { namn, version, sha256 };
  });
}
/** I byte, uppackad. */
export const STORSTA_AVBILD = 4_000_000_000;

// ---------------------------------------------------------------------------------------------------------------
// Processer

const AVBILD = 'scout-dealerworker:prov';
/** Gränserna i minnesprovet: 2 GB utan växlingsminne och en kärna, som den mindre tjänsten. */
const MINNE = 2 * 1024 ** 3;
const LANGSTA_MATNING = 240_000;
/** Bara det här ur miljön följer med till ett barn. */
const FAR_FOLJA_MED = /^(?:PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TEMP|TMP|TMPDIR|HOME|USERPROFILE|NUMBER_OF_PROCESSORS|CI|NO_COLOR|FORCE_COLOR|XDG_RUNTIME_DIR|DOCKER_HOST|DOCKER_CONFIG|DOCKER_CONTEXT)$/i;
const rensad = (): Record<string, string> =>
  Object.fromEntries(Object.entries(process.env).filter((par): par is [string, string] => par[1] !== undefined && FAR_FOLJA_MED.test(par[0])));

type Miljo = Readonly<Record<string, string>>;
/** kod är null när programmet inte startade eller avbröts. ut är allt som skrevs, och svar bara det på stdout. */
type Svar = { kod: number | null; ut: string; svar: string };

const hemliga = new Set<string>();
/** Det som skrivs ut går alltid hit först. Lösenordet är slumpat för körningen, men det ska inte stå i en logg för det. */
const maska = (text: string): string => [...hemliga].reduce((kvar, hemlig) => kvar.replaceAll(hemlig, '[dold]'), text);
const skriv = (text: string): void => console.log(maska(text));
class Provfel extends Error {}
function krav(villkor: unknown, text: string): asserts villkor {
  if (!villkor) throw new Provfel(text);
}

/** null när programmet inte gick att starta eller dödades. close kommer när allt som skrevs är läst. */
const slutkod = (barn: ChildProcess, handelse: 'close' | 'exit' = 'close'): Promise<number | null> =>
  new Promise((klar) => void barn.once(handelse, (kod: number | null) => klar(kod)).once('error', () => klar(null)));

/** Kör ett program till slut, från repots rot. Utdatan samlas, eller visas direkt när visa är sant. */
async function kor(program: string, argument: readonly string[], val: { miljo?: Miljo; tidMs?: number; visa?: boolean } = {}): Promise<Svar> {
  const ror = val.visa ? 'inherit' : 'pipe';
  const barn = spawn(program, argument, { cwd: ROT, env: { ...rensad(), ...val.miljo }, stdio: ['ignore', ror, ror], windowsHide: true });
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
const docker = (argument: readonly string[], val?: Parameters<typeof kor>[2]): Promise<Svar> => kor('docker', argument, val);

/** Containrarna som har startats. De tas bort vid namn på slutet, också när klienten som startade dem har dödats. */
const containrar = new Set<string>();
/** Startar en container. Bara variablernas namn står i kommandot: värdena går genom miljön och syns inte i listan över processer. */
function korContainer(namn: string, flaggor: readonly string[], kommando: readonly string[], val: { miljo?: Miljo; tidMs?: number } = {}): Promise<Svar> {
  containrar.add(namn);
  const variabler = Object.keys(val.miljo ?? {}).flatMap((variabel) => ['--env', variabel]);
  return docker(['run', '--name', namn, ...flaggor, ...variabler, AVBILD, ...kommando], val);
}
const lasContainer = async (namn: string, format: string): Promise<string> => (await docker(['inspect', '--format', format, namn])).svar.trim();

/** Proven ligger aldrig i avbilden. De som körs i den monteras in på sin plats, skrivskyddade. */
const MED_PROVEN = ['--volume', `${join(ROT, DEALERWORKERN, 'prov')}:/app/${DEALERWORKERN}/prov:ro`];

/** Svaret från ett av proven: den sista raden på stdout, som JSON. */
function lasSvar<T>(namn: string, { kod, ut, svar }: Svar): T {
  krav(kod === 0, `${namn} slutade med ${kod ?? 'ett avbrott'}:\n${ut}`);
  try {
    return JSON.parse(svar.trim().split('\n').at(-1) ?? '') as T;
  } catch {
    throw new Provfel(`${namn} svarade inte med en rad JSON:\n${ut}`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Stegen

async function bygg(): Promise<void> {
  const version = await docker(['version', '--format', '{{.Server.Version}}']);
  krav(version.kod === 0, 'docker svarar inte. Provet körs av jobbet dealerworker i CI.');
  skriv(`docker ${version.svar.trim()}`);
  const bygge = await docker(['build', '--file', DOCKERFIL, '--tag', AVBILD, '.'], { visa: true, tidMs: 360_000 });
  krav(bygge.kod === 0, 'Avbilden gick inte att bygga. Felet står ovanför.');
}

/** Körs i avbilden: vem processen är, vad den får skriva i, och varje fil under /app utanför node_modules. */
const AVLASNING = `const fs = require('node:fs');
const skrivbar = (vag) => { try { fs.accessSync(vag, fs.constants.W_OK); return true; } catch { return false; } };
const poster = fs.readdirSync('/app', { recursive: true, withFileTypes: true }).map((post) => ({ vag: post.parentPath + '/' + post.name, mapp: post.isDirectory() }));
console.log(JSON.stringify({
  uid: process.getuid(), node: process.version, data: skrivbar('/data'),
  skrivbara: ['/app', ...poster.map(({ vag }) => vag)].filter(skrivbar).slice(0, 10),
  filer: poster.filter(({ vag, mapp }) => !mapp && !vag.split('/').includes('node_modules')).map(({ vag }) => vag.slice('/app/'.length)),
}));`;
/** Variablerna i Nodes egen avbild, och den som Dockerfile sätter. */
const VARIABLER = new Set(['PATH', 'NODE_VERSION', 'YARN_VERSION', 'NODE_ENV']);

async function lasAvbilden(): Promise<void> {
  type Installning = { User?: string; WorkingDir?: string; Entrypoint?: string[] | null; Cmd?: string[]; Env?: string[]; ExposedPorts?: object | null };
  const installning = lasSvar<Installning>('docker image inspect', await docker(['image', 'inspect', '--format', '{{json .Config}}', AVBILD]));
  krav(!installning.User && installning.WorkingDir === `/app/${DEALERWORKERN}`, 'Avbilden har fel användare eller mapp.');
  krav(installning.Entrypoint?.join(' ') === BORJAN.join(' '), `Avbilden börjar inte i ${STARTFIL}, så programmet kör som root.`);
  krav(installning.Cmd?.join(' ') === 'node start.ts', 'Avbilden startar inte start.ts.');
  krav(Object.keys(installning.ExposedPorts ?? {}).length === 0, 'Avbilden har en öppen port.');
  // Bara namnet skrivs ut: en variabel som inte hör dit kan bära vad som helst.
  const okanda = (installning.Env ?? []).map((rad) => rad.split('=')[0] ?? '').filter((namn) => !VARIABLER.has(namn));
  krav(okanda.length === 0, `Avbilden har variabler som inte hör dit: ${okanda.join(', ')}.`);
  krav(installning.Env?.includes('NODE_ENV=production'), 'NODE_ENV är inte production i avbilden.');

  // Mappen har "type": "module", och skriptet är CommonJS.
  const avlasning = await korContainer('scout-dealerworker-las', ['--network', 'none'], ['node', '--input-type=commonjs', '--eval', AVLASNING]);
  const last = lasSvar<{ uid: number; node: string; data: boolean; skrivbara: string[]; filer: string[] }>('Avläsningen', avlasning);
  const { engines } = JSON.parse(readFileSync(join(ROT, 'package.json'), 'utf8')) as { engines: { node: string } };
  krav(last.uid !== 0, 'Processen i avbilden kör som root.');
  krav(last.skrivbara.length === 0, `Processen i avbilden kan ändra sin egen kod: ${last.skrivbara.join(', ')}`);
  krav(last.data, 'Processen i avbilden kan inte skriva i /data.');
  krav(last.node === `v${engines.node}`, `Avbilden har Node ${last.node}, och engines säger ${engines.node}.`);

  const git = await kor('git', ['ls-files', '-z', '--', ...ROTFILER, ...kopieradeMappar(readFileSync(join(ROT, DOCKERFIL), 'utf8'))]);
  krav(git.kod === 0, `git ls-files slutade med ${git.kod}.`);
  const vantade = new Set(git.svar.split('\0').filter((fil) => fil !== '' && !arProv(fil)));
  const fel = [
    ...last.filer.filter((fil) => !vantade.has(fil)).map((fil) => `${fil} ligger i avbilden men hör inte dit.`),
    ...[...vantade].filter((fil) => !last.filer.includes(fil)).map((fil) => `${fil} saknas i avbilden.`),
  ];
  krav(vantade.size > 0 && fel.length === 0, `${fel.length} fel i avbildens filer:\n${fel.slice(0, 20).join('\n')}`);
  skriv(`Användaren har uid ${last.uid} och kan inte ändra koden. ${vantade.size} filer ur repot, och inga andra utanför node_modules.`);
}

/**
 * Som värden monterar en ny disk: tom, och bara root får skriva i den. En volym hade inte visat något, för docker ger den samma
 * ägare som /data har i avbilden.
 */
const ROOTS_DISK = ['--tmpfs', '/data:mode=0755,uid=0,gid=0'];
/** Körs i avbilden: vem Node är, vem Blender är när Node startar det, och vem som äger sökvägarna i argumenten. null finns inte. */
const VEM = String.raw`const fs = require('node:fs');
const status = fs.readFileSync('/proc/self/status', 'utf8');
const falt = (namn) => new RegExp('^' + namn + ':(.*)$', 'm').exec(status)[1].split(/\s+/).filter(Boolean);
const agaren = (vag) => { try { const { uid } = fs.lstatSync(vag); return uid === 0 ? 'root' : uid === process.getuid() ? 'node' : String(uid); } catch { return null; } };
const skrivbar = (vag) => { try { fs.writeFileSync(vag + '/prov', ''); fs.rmSync(vag + '/prov'); return true; } catch { return false; } };
const flaggor = ['--background', '--factory-startup', '--disable-autoexec', '--offline-mode', '--python-exit-code', '1'];
const uttryck = 'import os; print("\\nUID", *os.getresuid(), flush=True)';
const blender = require('node:child_process').spawnSync('${BLENDER}', [...flaggor, '--python-expr', uttryck], { encoding: 'utf8', timeout: 45000 });
const vagar = process.argv.slice(1);
console.log(JSON.stringify({
  pid: process.pid, hem: process.env.HOME, formagor: [...falt('CapPrm'), ...falt('CapEff')],
  node: [...falt('Uid'), ...falt('Gid'), ...falt('Groups')].map(Number),
  blender: (/^UID (.+)$/m.exec(blender.stdout)?.[1] ?? '').split(' ').filter(Boolean).map(Number),
  agare: Object.fromEntries(vagar.map((vag) => [vag, agaren(vag)])), skrivbara: vagar.filter(skrivbar),
}));`;
type Vem = { pid: number; hem: string; formagor: string[]; node: number[]; blender: number[]; agare: Record<string, string | null>; skrivbara: string[] };
/** fore körs som root innan avbildens egen början, för det som docker inte kan ställa i ordning. */
type Diskfall = { namn: string; flaggor: readonly string[]; mapp?: string; fore?: string; agare: Record<string, 'root' | 'node' | null> };
const DISKFALL: readonly Diskfall[] = [
  { namn: 'ny', flaggor: ROOTS_DISK, agare: { '/data': 'root', '/data/arbete': 'node' } },
  // Bara mappen själv får en ny ägare, inte det som ligger i den eller bredvid.
  { namn: 'anvand', flaggor: ROOTS_DISK, fore: 'mkdir /data/arbete /data/annat && touch /data/arbete/fil', agare: { '/data/arbete': 'node', '/data/arbete/fil': 'root', '/data/annat': 'root' } },
  { namn: 'saknas', flaggor: [], fore: 'rmdir /data', agare: { '/data': null } },
  { namn: 'skrivskyddad', flaggor: ['--tmpfs', `${ROOTS_DISK[1]},ro`], agare: { '/data': 'root', '/data/arbete': null } },
  { namn: 'lank', flaggor: ROOTS_DISK, fore: 'mkdir /srv/annans && ln -s /srv/annans /data/arbete', agare: { '/srv/annans': 'root', '/data/arbete': 'root' } },
  { namn: 'utanfor', flaggor: ROOTS_DISK, mapp: '/data/../srv/annans', fore: 'mkdir /srv/annans', agare: { '/srv/annans': 'root' } },
  // Redan node: startfilen kör bara kommandot.
  { namn: 'redan-node', flaggor: [...ROOTS_DISK, '--user', 'node'], agare: { '/data': 'root', '/data/arbete': null } },
];

/** Node och Blender är aldrig root, hur disken än ser ut, och arbetsmappen på en disk som root äger går att skriva i. */
async function provaDisken(): Promise<void> {
  for (const { namn, flaggor, mapp = '/data/arbete', fore, agare } of DISKFALL) {
    const kommando = ['node', '--input-type=commonjs', '--eval', VEM, ...Object.keys(agare)];
    const svar = await korContainer(
      `scout-dealerworker-disk-${namn}`, ['--network', 'none', ...flaggor, ...(fore ? ['--entrypoint', '/bin/sh'] : [])],
      fore ? ['-c', `${fore} && exec "$@"`, 'sh', ...BORJAN, ...kommando] : kommando, { miljo: { DEALERWORKER_MAPP: mapp } },
    );
    const vem = lasSvar<Vem>(`Disken ${namn}`, svar);
    const sag = `Disken ${namn}: ${JSON.stringify(vem)}`;
    krav(vem.node.length >= 8 && vem.node.every((id) => id > 0) && vem.formagor.every((en) => /^0+$/.test(en)), `Node kör som root eller har kvar roots rättigheter. ${sag}`);
    krav(vem.blender.length === 3 && vem.blender.every((id) => id > 0), `Blender kör som root eller startade inte. ${sag}`);
    // Är Node inte process 1 når värdens SIGTERM inte fram till det.
    krav(vem.pid === 1 && vem.hem === '/home/node', `Startfilen ligger kvar framför Node, eller så är hemmappen inte nodes. ${sag}`);
    krav(JSON.stringify(vem.agare) === JSON.stringify(agare), `Fel ägare. ${sag}`);
    krav(vem.skrivbara.join() === Object.keys(agare).filter((vag) => agare[vag] === 'node').join(), `Fel mappar går att skriva i. ${sag}`);
  }
  skriv(`Node och Blender kör aldrig som root, och arbetsmappen går att skriva i på en disk som root äger. ${DISKFALL.length} fall: ${DISKFALL.map(({ namn }) => namn).join(', ')}.`);
}

async function provaFilmen(): Promise<void> {
  const last = / ffmpeg=\d+:(\S+)/.exec(readFileSync(join(ROT, DOCKERFIL), 'utf8'))?.[1];
  krav(last, 'Dockerfile låser inte FFmpeg till en version.');
  const svar = await korContainer('scout-dealerworker-film', ['--network', 'none', ...MED_PROVEN], ['node', 'prov/filmprov.ts', '/data'], { tidMs: 90_000 });
  const { version, rutor } = lasSvar<Filmbesked>('prov/filmprov.ts', svar);
  krav(version === last, `Avbilden har FFmpeg ${version}, och Dockerfile säger ${last}.`);
  krav(rutor > 0, 'Filmen som FFmpeg skrev har inga rutor.');
  skriv(`FFmpeg ${version} skrev och läste ${rutor} rutor.`);
}

/** prov/databas/starta.ts som egen process: ett kluster med TLS och en databas med schemat. Den städar när kanalen bryts. */
async function startaDatabasen(stada: (() => Promise<unknown>)[]): Promise<{ adress: string; ca: string }> {
  const barn = fork(join(ROT, 'prov/databas/starta.ts'), [], { env: rensad(), execArgv: [], stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
  const slut = slutkod(barn, 'exit');
  stada.push(async () => {
    if (barn.connected) barn.disconnect();
    const klocka = setTimeout(() => barn.kill('SIGKILL'), 60_000);
    await slut;
    clearTimeout(klocka);
  });
  const besked = await Promise.race([once(barn, 'message').then(([ett]) => ett as Record<string, unknown>), slut.then(() => null), vanta(120_000, null, { ref: false })]);
  const { dealerworker: adress, ca } = besked ?? {};
  krav(typeof adress === 'string' && typeof ca === 'string', 'Provdatabasen startade inte.');
  hemliga.add(adress).add(new URL(adress).password);
  return { adress, ca };
}

/** Kommandot före bytet, och sedan tjänsten: startad, och stoppad med slutkod 0. */
async function korTjansten(mapp: string, { adress, ca }: { adress: string; ca: string }): Promise<void> {
  const certifikat = join(mapp, 'ca.pem');
  // Certifikatet är ingen hemlighet, och användaren node i containern ska kunna läsa det.
  writeFileSync(certifikat, ca, { mode: 0o644 });
  // Databasen lyssnar bara på 127.0.0.1, och certifikatet gäller den adressen. Därför delar containern värdens nät.
  const flaggor = ['--network', 'host', '--volume', `${certifikat}:/ca.pem:ro`];
  // Avbilden säger production. Där kräver arbetaren nycklarna till molnets två lager och nekar DEALERWORKER_FILMAPP, och här finns
  // inga nycklar. Därför provas att båda går i avbilden med filerna på disken, inte att de går i molnet.
  const miljo = {
    NODE_ENV: 'development', NODE_EXTRA_CA_CERTS: '/ca.pem',
    DEALERWORKER_DATABAS_URL: adress, DEALERWORKER_MAPP: '/data/arbete', DEALERWORKER_FILMAPP: '/tmp/filer',
  };
  skriv('Kommandot och tjänsten provas med NODE_ENV=development: i produktionen krävs nycklarna till molnets lager.');

  // Utan disken och med kommandot som i LAS-MIG.md: startfilen körs två gånger, och den andra gången är den redan node.
  const bytet = await korContainer('scout-dealerworker-bytet', flaggor, ['sh', 'som-node.sh', 'node', 'far-rullas-ut.ts'], { miljo });
  krav(bytet.kod === 0, `far-rullas-ut.ts ska ge 0 med en tom kö, och gav ${bytet.kod}:\n${bytet.ut}`);
  skriv(bytet.ut.trim());

  const tjansten = 'scout-dealerworker-tjanst';
  const start = await korContainer(tjansten, ['--detach', ...flaggor, ...ROOTS_DISK], [], { miljo });
  krav(start.kod === 0, `Containern startade inte:\n${start.ut}`);
  const logg = async (): Promise<string> => (await docker(['logs', tjansten])).ut;
  const slut = Date.now() + 60_000;
  while (!(await logg()).includes('"handelse":"startad"')) {
    krav((await lasContainer(tjansten, '{{.State.Running}}')) === 'true', `Tjänsten avslutades innan den var startad:\n${await logg()}`);
    krav(Date.now() < slut, `Tjänsten blev inte startad på 60 sekunder:\n${await logg()}`);
    await vanta(500);
  }
  const ettan = await docker(['exec', '--user', 'node', tjansten, 'cat', '/proc/1/status']);
  krav(/^Uid:(?:\t[1-9]\d*){4}$/m.test(ettan.svar), `Tjänsten kör som root, eller så gick det inte att läsa:\n${ettan.ut}`);
  // Som värden gör vid en utrullning: SIGTERM, och tid att lämna tillbaka jobbet.
  await docker(['stop', '-t', '90', tjansten], { tidMs: 120_000 });
  const kod = await lasContainer(tjansten, '{{.State.ExitCode}}');
  skriv((await logg()).trim());
  krav(kod === '0' && (await logg()).includes('"handelse":"stoppad"'), `Tjänsten stoppade inte i ordning efter SIGTERM. Slutkod ${kod}.`);
}

const mb = (byte: number): string => (byte / 1e6).toFixed(1).replace('.', ',');
const sekunder = (ms: number): string => (ms / 1000).toFixed(1).replace('.', ',');

/** Två lätta varianter av en tung docka, med minnet begränsat. Talen är till den som väljer tjänstens storlek. */
async function matMinnet(mapp: string): Promise<void> {
  const fil = join(mapp, 'docka.glb');
  const fore = Date.now();
  // Dockan görs utanför containern, så att bara arbetet mäts.
  const dockan = lasSvar<Tungmatt>('prov/tung-docka.ts', await kor(process.execPath, [`${DEALERWORKERN}/prov/tung-docka.ts`, fil], { tidMs: 150_000 }));
  skriv(`Dockan: ${mb(dockan.byte)} MB, ${dockan.trianglar} trianglar och ${dockan.former} ansiktsformer, gjord på ${sekunder(Date.now() - fore)} s.`);

  const namn = 'scout-dealerworker-minne';
  const flaggor = ['--network', 'none', '--memory', '2g', '--memory-swap', '2g', '--cpus', '1', ...MED_PROVEN, '--volume', `${fil}:/docka.glb:ro`];
  const svar = await korContainer(namn, flaggor, ['node', 'prov/minne.ts', '/docka.glb'], { tidMs: LANGSTA_MATNING });
  krav(svar.kod !== null, `Minnesprovet blev inte klart på ${LANGSTA_MATNING / 1000} sekunder:\n${svar.ut}`);
  if (svar.kod !== 0) {
    const tog = (await lasContainer(namn, '{{.State.OOMKilled}}')) === 'true';
    throw new Provfel(`Minnesprovet slutade med ${svar.kod}. Minnet ${tog ? 'tog slut' : 'tog inte slut'} (${mb(MINNE)} MB).\n${svar.ut}`);
  }
  const { byteIn, varianter, processen, containern, ms } = lasSvar<Minnesmatt>('prov/minne.ts', svar);
  krav(byteIn === statSync(fil).size && varianter.length > 0 && processen > 0, `Minnesprovet mätte inte dockan:\n${svar.ut}`);
  const rader = varianter.map((en) => `${en.bild} punkter: ${mb(en.byte)} MB, ${en.trianglar} trianglar, ${sekunder(en.ms)} s`);
  skriv(`Minnesprov: ${mb(byteIn)} MB in, högst ${mb(processen)} MB i processen och ${containern === null ? 'okänt' : mb(containern)} MB i containern av ${mb(MINNE)}, ${sekunder(ms)} s. ${rader.join('. ')}.`);
}

/** Proven i Python. De monteras in som de andra proven. */
const PYTHONPROV = `/app/${DEALERWORKERN}/python/prov`;
const MED_PYTHONPROVEN = ['--volume', `${join(ROT, DEALERWORKERN, 'python/prov')}:${PYTHONPROV}:ro`];
/** Som kedjan startar Blender: utan skärm, användarens val, skript ur filer och nät. Ett fel i skriptet ger slutkod 1. */
const BLENDERPROVET = [
  BLENDER, '--background', '--factory-startup', '--disable-autoexec', '--offline-mode', '--threads', '4', '--python-exit-code', '1', '--python', `${PYTHONPROV}/blenderprov.py`,
];
type Blendermatt = { version: string; trianglar: number; bild: readonly [number, number] | null; processen: number | null; containern: number | null; ms: number };
type Miljobesked = { python: string; paket: readonly { namn: string; version: string }[] };

/** Svaret från ett prov i Python: raden som börjar med SVAR. Blender skriver egna rader efter den. */
function lasSvarsraden<T>(namn: string, { kod, ut, svar }: Svar): T {
  krav(kod !== null, `${namn} blev inte klart i tid:\n${ut}`);
  const rad = svar.split('\n').findLast((en) => en.startsWith('SVAR '));
  return lasSvar<T>(namn, { kod, ut, svar: rad?.slice('SVAR '.length) ?? '' });
}

async function provaBlender(): Promise<void> {
  const last = /\/blender-(\d+\.\d+\.\d+)-linux-x64\.tar\.xz/.exec(readFileSync(join(ROT, DOCKERFIL), 'utf8'))?.[1];
  krav(last, 'Dockerfile låser inte Blender till en version.');
  const svar = await korContainer('scout-dealerworker-blender', ['--network', 'none', ...MED_PYTHONPROVEN], BLENDERPROVET, { tidMs: 120_000 });
  const { version, trianglar, bild, processen, ms } = lasSvarsraden<Blendermatt>('python/prov/blenderprov.py', svar);
  krav(version === last, `Avbilden har Blender ${version}, och Dockerfile säger ${last}.`);
  krav(bild && processen, `Blenderprovet ritade ingen bild eller mätte inte minnet:\n${svar.ut}`);
  skriv(`Blender: ${version} skrev och läste en figur med ${trianglar} trianglar och ritade en bild på ${bild.join(' x ')} punkter, ${sekunder(ms)} s, högst ${mb(processen)} MB.`);
}

/** De installerade paketen är precis låsfilens. Ett namn kan skrivas med -, _ eller punkt, och med stora bokstäver. */
async function provaPython(): Promise<void> {
  const skrivet = ({ namn, version }: { namn: string; version: string }): string => `${namn.replace(/[-_.]+/g, '-').toLowerCase()} ${version}`;
  const rader: string[] = [];
  for (const miljo of PYTHONMILJOER) {
    const kommando = [`/opt/python/${miljo}/bin/python`, '-I', '-B', `${PYTHONPROV}/miljoprov.py`, miljo];
    const svar = await korContainer(`scout-dealerworker-python-${miljo}`, ['--network', 'none', ...MED_PYTHONPROVEN], kommando, { tidMs: 60_000 });
    const { python, paket } = lasSvarsraden<Miljobesked>(`python/prov/miljoprov.py ${miljo}`, svar);
    const lasta = lasLasfil(readFileSync(join(ROT, DEALERWORKERN, 'python', `${miljo}.txt`), 'utf8')).map(skrivet);
    // pip följer med miljön och står inte i låsfilen.
    const finns = paket.map(skrivet).filter((ett) => !ett.startsWith('pip '));
    const fel = [
      ...lasta.filter((ett) => !finns.includes(ett)).map((ett) => `${ett} saknas i miljön.`),
      ...finns.filter((ett) => !lasta.includes(ett)).map((ett) => `${ett} står inte i låsfilen.`),
    ];
    krav(lasta.length > 0 && fel.length === 0, `Miljön ${miljo} är inte den i python/${miljo}.txt:\n${fel.join('\n')}`);
    rader.push(`${miljo} har Python ${python} och ${finns.length} paket`);
  }
  skriv(`Python: ${rader.join(', ')}, precis låsfilernas.`);
}

/** Blender läser dockan som matMinnet gjorde, med mer minne. Talen är till den som väljer tjänstens storlek. */
async function matBlender(mapp: string): Promise<void> {
  const namn = 'scout-dealerworker-blenderminne';
  const flaggor = ['--network', 'none', '--memory', '4g', '--memory-swap', '4g', '--cpus', '2', ...MED_PYTHONPROVEN, '--volume', `${join(mapp, 'docka.glb')}:/docka.glb:ro`];
  const svar = await korContainer(namn, flaggor, [...BLENDERPROVET, '--', '/docka.glb'], { tidMs: 120_000 });
  if (svar.kod !== null && svar.kod !== 0) {
    const tog = (await lasContainer(namn, '{{.State.OOMKilled}}')) === 'true';
    throw new Provfel(`Blenders minnesprov slutade med ${svar.kod}. Minnet ${tog ? 'tog slut' : 'tog inte slut'} (${mb(4 * 1024 ** 3)} MB).\n${svar.ut}`);
  }
  const { trianglar, processen, containern, ms } = lasSvarsraden<Blendermatt>('Blenders minnesprov', svar);
  krav(processen, `Blenders minnesprov mätte inte minnet:\n${svar.ut}`);
  skriv(`Blenderminne: ${trianglar} trianglar, högst ${mb(processen)} MB i processen och ${containern === null ? 'okänt' : mb(containern)} MB i containern av ${mb(4 * 1024 ** 3)}, ${sekunder(ms)} s.`);
}

/** Uppackad, som docker räknar den. Det som är installerat utanför /app ska processen inte heller kunna ändra. */
async function provaStorleken(): Promise<void> {
  const { kod, ut, svar } = await docker(['image', 'inspect', '--format', '{{.Size}}', AVBILD]);
  const byte = Number(svar.trim());
  krav(kod === 0 && byte > 0, `docker säger inte hur stor avbilden är:\n${ut}`);
  skriv(`Avbildens storlek: ${mb(byte)} MB uppackad, av högst ${mb(STORSTA_AVBILD)}.`);
  krav(byte < STORSTA_AVBILD, 'Avbilden är för stor.');
  const sokning = await korContainer('scout-dealerworker-opt', ['--network', 'none'], ['find', '/opt', '!', '-type', 'l', '-writable', '-print', '-quit']);
  krav(sokning.kod === 0 && sokning.ut.trim() === '', `Processen i avbilden kan ändra det som ligger i /opt, eller så gick det inte att läsa:\n${sokning.ut}`);
}

// ---------------------------------------------------------------------------------------------------------------
// Jobbet

if (import.meta.main) {
  let nu = 'start';
  const steg = (namn: string): void => console.log(`\n== ${(nu = namn)}`);
  /** Det som ska bort efteråt, också när ett steg faller. Det som startades sist tas först. */
  const stada: (() => Promise<unknown>)[] = [];
  const mapp = mkdtempSync(join(tmpdir(), 'scout-dealerworkerns-avbild-'));
  const taBortMappen = (): void => rmSync(mapp, { recursive: true, force: true, maxRetries: 5 });
  // Blir jobbet avbrutet av GitHub skrivs inget ut om var det hängde. Databasen städar själv när den här processen är borta.
  setTimeout(() => {
    console.error(`Jobbet blev inte klart på ${LANGSTA_TID / 60_000} minuter. Det stod i steget: ${nu}.`);
    if (containrar.size > 0) spawnSync('docker', ['rm', '--force', ...containrar], { env: rensad(), stdio: 'ignore', timeout: 30_000 });
    taBortMappen();
    process.exit(1);
  }, LANGSTA_TID).unref();
  try {
    stada.push(async () => taBortMappen());
    steg('bygger avbilden');
    await bygg();
    stada.push(async () => containrar.size > 0 && docker(['rm', '--force', ...containrar]));
    steg('läser avbilden');
    await lasAvbilden();
    steg('läser avbildens storlek');
    await provaStorleken();
    steg('provar användaren och disken');
    await provaDisken();
    steg('provar FFmpeg utan nät');
    await provaFilmen();
    steg('provar Blender utan nät');
    await provaBlender();
    steg('provar Pythonmiljöerna utan nät');
    await provaPython();
    steg('startar provdatabasen');
    const databasen = await startaDatabasen(stada);
    steg('kör kommandot före bytet och tjänsten mot databasen');
    await korTjansten(mapp, databasen);
    steg('mäter minnet');
    await matMinnet(mapp);
    steg('mäter Blenders minne');
    await matBlender(mapp);
    console.log('\nAvbilden är grön.');
  } catch (fel) {
    // Ett oväntat fel kan bära en adress, så bara dess namn visas.
    console.error(fel instanceof Provfel ? `\nFel i steget ${nu}: ${maska(fel.message)}` : `\nOväntat fel i steget ${nu}: ${(fel as Error)?.name}`);
    process.exitCode = 1;
  } finally {
    for (const gor of stada.reverse()) await gor().catch(() => {});
  }
}
