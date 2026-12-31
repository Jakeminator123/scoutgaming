// Provsidan på den egna datorn: node prov/klick/provsida.ts [--telefon] [--filer <mapp>] [--paket <mapp> [--gammal <mapp>]] [--port <nr>] [--docka <mapp>]
// Bara fasta adresser, filmerna på sina avtryck, givarna i sidans lista, dealerns rörelser på löpnummer och stegen i de fasta händerna.
// Inget filnamn läses ur en adress, och allt annat ger 404.
import { readFile } from 'node:fs/promises';
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { lasSpar } from '@scout/innehall-rorelser/paket/spar';
import { provhand, PROVHANDER } from '@scout/spel-blackjack/spelbord/provhand';
import { build } from 'esbuild';
import { type Dockmapp, oppnaDockmapp, provmapp } from './dockmappen.ts';
import { oppnaGammalt } from './gammalt.ts';
import { GIVAR, type Jamforelse, skapaJamforelse } from './given.ts';
import { provbord, provdocka } from './provdocka/index.ts';
import { type Filmpaket, oppnaPaket } from './paketet.ts';
import { ADRESSER, FILMADRESS, GIVADRESS, sidansHtml } from './sida/mall.ts';
import type { Uppgradering } from './startprogram/fordelare.ts';

const EGEN_DATOR = '127.0.0.1';
/** Den enda filen som lämnas ut ur mappen i --filer. */
const BORDETS_FIL = 'bord.glb';
const PORTAR = Array.from({ length: 10 }, (_, i) => 4410 + i);

/** Webbläsarens kod som en enda modul. Ett byggfel kastas med fil och rad i texten. */
export async function byggKod(start = join(import.meta.dirname, 'sida/start.ts')): Promise<Uint8Array> {
  const { outputFiles } = await build({
    entryPoints: [start],
    bundle: true,
    platform: 'browser',
    format: 'esm',
    write: false,
    logLevel: 'silent',
  });
  const [kod] = outputFiles;
  if (!kod) throw new Error('Bygget gav ingen kod.');
  return kod.contents;
}

/** Går bygget inte igenom får webbläsaren kod som skriver ut felet på sidan. */
export async function kodEllerFel(start?: string): Promise<Uint8Array | string> {
  try {
    return await byggKod(start);
  } catch (fel) {
    const text = JSON.stringify(`Sidans kod gick inte att bygga. ${fel instanceof Error ? fel.message : String(fel)}`);
    return `document.getElementById('fel').textContent = ${text};\ndocument.body.dataset.lage = 'fel';\n`;
  }
}

type Svar = { typ: string; innehall: string | Uint8Array };

/** Bordets riktiga fil, eller null när den saknas. Den läses varje gång, så att en ny fil syns när sidan laddas om. */
async function lasBord(filer: string | undefined): Promise<Uint8Array | null> {
  if (filer === undefined) return null;
  try {
    return await readFile(join(filer, BORDETS_FIL));
  } catch (fel) {
    if ((fel as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw fel;
  }
}

/**
 * Hela servern utom porten. `paket` lämnar ut filmerna, eller null utan --paket. `jamforelse` finns bara med --gammal.
 * `dealer` är dockan och hennes rörelser.
 */
export function skapaSvar(filer: string | undefined, paket: Filmpaket | null, jamforelse: Jamforelse | null = null, dealer?: Dockmapp): RequestListener {
  const docka = provdocka();
  const bord = provbord();
  const svar: Readonly<Record<string, (sok: URLSearchParams) => Svar | Promise<Svar>>> = {
    [ADRESSER.sida]: async (sok) => ({
      typ: 'text/html; charset=utf-8',
      innehall: sidansHtml(sok, { provbord: (await lasBord(filer)) === null, paket: paket !== null, gammal: jamforelse !== null, ...(dealer && { dealer }), hander: PROVHANDER }),
    }),
    [ADRESSER.kod]: async () => ({ typ: 'text/javascript; charset=utf-8', innehall: await kodEllerFel() }),
    [ADRESSER.docka]: () => ({ typ: 'model/gltf-binary', innehall: docka }),
    [ADRESSER.bord]: () => ({ typ: 'model/gltf-binary', innehall: bord }),
    [ADRESSER.bordsfil]: async () => ({ typ: 'model/gltf-binary', innehall: (await lasBord(filer)) ?? bord }),
  };
  const film = async (adress: string): Promise<Svar | null> => {
    if (!paket || !adress.startsWith(FILMADRESS) || !adress.endsWith('.mp4')) return null;
    const tecken = adress.slice(FILMADRESS.length, -'.mp4'.length);
    const innehall = (await paket(tecken)) ?? (await jamforelse?.film(tecken));
    return innehall ? { typ: 'video/mp4', innehall } : null;
  };
  const giv = async (adress: string): Promise<Svar | null> => {
    if (!jamforelse || !adress.startsWith(GIVADRESS) || !adress.endsWith('.json')) return null;
    const par = await jamforelse.giv(adress.slice(GIVADRESS.length, -'.json'.length));
    return par && { typ: 'application/json; charset=utf-8', innehall: JSON.stringify(par) };
  };
  const dealern = async (adress: string): Promise<Svar | null> => {
    if (!dealer) return null;
    if (adress === ADRESSER.dealer) return { typ: 'model/gltf-binary', innehall: await dealer.docka() };
    const nr = /^\/dealer\/([1-9]\d*)\.bakad$/.exec(adress)?.[1];
    const innehall = nr === undefined ? null : await dealer.bakad(Number(nr));
    return innehall && { typ: 'application/octet-stream', innehall };
  };
  /** Ett steg i taget, räknat här: sidan får det dolda kortet först i steget där det vänds. */
  const handen = (adress: string): Svar | null => {
    const [, id, nr] = /^\/hand\/([a-z-]+)\/([1-9]\d?)\.json$/.exec(adress) ?? [];
    const steg = Number(nr);
    const hand = PROVHANDER.find((en) => en.id === id);
    if (!hand || steg > hand.antalSteg) return null;
    return { typ: 'application/json; charset=utf-8', innehall: JSON.stringify(provhand({ id: hand.id, steg, startAt: Date.now() })) };
  };
  return async (fraga, ut) => {
    // Adressen delas för hand. new URL() skulle städa bort ".." och kan kasta.
    const [adress = '', sok = ''] = (fraga.url ?? '').split(/\?(.*)/s);
    try {
      const hittat = fraga.method === 'GET' ? await (Object.hasOwn(svar, adress) ? svar[adress]!(new URLSearchParams(sok)) : ((await film(adress)) ?? (await giv(adress)) ?? handen(adress) ?? dealern(adress))) : null;
      if (!hittat) {
        ut.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Sidan finns inte.');
        return;
      }
      ut.writeHead(200, { 'content-type': hittat.typ, 'cache-control': 'no-store' }).end(hittat.innehall);
    } catch (fel) {
      console.error(fel);
      ut.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end('Något gick fel. Felet står i terminalen.');
    }
  };
}

const stang = (server: Server): Promise<void> =>
  new Promise((klar) => {
    server.close(() => klar());
    server.closeAllConnections();
  });

const lyssna = (svara: RequestListener, vard: string, port: number, uppgradera?: Uppgradering['ta']): Promise<Server> =>
  new Promise((klar, avbruten) => {
    const server = createServer(svara);
    if (uppgradera) server.on('upgrade', uppgradera);
    server.once('error', avbruten).listen(port, vard, () => klar(server));
  });

/**
 * Tar första porten som är ledig på alla adresser. En server per adress, aldrig 0.0.0.0:
 * Windows släpper in 0.0.0.0 på en port som redan används på 127.0.0.1, och då svarar fel sida.
 * Den som skickar med uppgradera stänger också dess anslutningar. Annars blir stang aldrig klar.
 */
export async function taPort(
  svara: RequestListener,
  varder: readonly string[],
  portar: readonly number[] = PORTAR,
  uppgradera?: Uppgradering['ta'],
): Promise<{ port: number; lyssnar: readonly string[]; stang(): Promise<void> }> {
  for (const port of portar) {
    const servrar: Server[] = [];
    try {
      for (const vard of varder) servrar.push(await lyssna(svara, vard, port, uppgradera));
      const lyssnar = servrar.map((server) => (server.address() as AddressInfo).address);
      return { port, lyssnar, stang: async () => void (await Promise.all(servrar.map(stang))) };
    } catch (fel) {
      await Promise.all(servrar.map(stang));
      const kod = (fel as NodeJS.ErrnoException).code;
      if (kod !== 'EADDRINUSE' && kod !== 'EACCES') throw fel;
    }
  }
  const vilka = portar.length === 1 ? `Porten ${portar[0]} är upptagen` : `Portarna ${portar[0]} till ${portar.at(-1)} är upptagna`;
  throw new Error(`${vilka}. Stäng en provsida och försök igen.`);
}

/** Datorns adresser i det egna nätet. 169.254 betyder att nätet inte har delat ut någon adress. */
const natadresser = (): string[] =>
  Object.values(networkInterfaces())
    .flatMap((kort) => kort ?? [])
    .filter(({ family, internal, address }) => family === 'IPv4' && !internal && !address.startsWith('169.254.'))
    .map(({ address }) => address);

export type Provsidesval = {
  telefon?: boolean | undefined;
  /** Mappen med bordets fil, bord.glb. */
  filer?: string | undefined;
  /** Mappen med det uppackade rörelsepaketet. */
  paket?: string | undefined;
  /** Mappen med äldre games, för scenen Gammalt och nytt. Kräver `paket`. */
  gammal?: string | undefined;
  /** En bestämd port. Annars den första lediga från 4410 till 4419. */
  port?: number | undefined;
  /** Mappen med den lätta dockan och de bakade rörelserna. */
  docka?: string | undefined;
};

const KOMMANDO = 'Skriv: node prov/klick/provsida.ts [--telefon] [--filer <mapp>] [--paket <mapp> [--gammal <mapp>]] [--port <nr>] [--docka <mapp>]';

const kravPaket = ({ paket, gammal }: Pick<Provsidesval, 'paket' | 'gammal'>): void => {
  if (gammal !== undefined && paket === undefined) throw new Error(`--gammal behöver också --paket. ${KOMMANDO}`);
};

/** Läser flaggorna för den som startar för hand. Ett fel säger hela kommandot. */
export function lasFlaggor(flaggor: string[]): Provsidesval {
  let val: Omit<Provsidesval, 'port'> & { port?: string | undefined };
  try {
    val = parseArgs({
      args: flaggor,
      options: {
        telefon: { type: 'boolean' },
        filer: { type: 'string' },
        paket: { type: 'string' },
        gammal: { type: 'string' },
        port: { type: 'string' },
        docka: { type: 'string' },
      },
    }).values;
  } catch (fel) {
    throw new Error(`Flaggorna går inte att läsa. ${KOMMANDO}`, { cause: fel });
  }
  kravPaket(val);
  const port = val.port === undefined ? undefined : Number(val.port);
  if (port !== undefined && !(Number.isInteger(port) && port >= 1024 && port <= 65535)) {
    throw new Error(`Porten ska vara ett heltal från 1024 till 65535. ${KOMMANDO}`);
  }
  return { ...val, port };
}

const oppnaJamforelse = async (paket: string, gammal: string): Promise<Jamforelse> =>
  skapaJamforelse(() => lasSpar(paket, LISTA, KVITTO), await oppnaGammalt(gammal));

export async function startaProvsida(
  val: Provsidesval = {},
): Promise<{ adress: string; telefonadresser: readonly string[]; lyssnar: readonly string[]; stang(): Promise<void> }> {
  kravPaket(val);
  const natet = val.telefon ? natadresser() : [];
  const paket = val.paket === undefined ? null : await oppnaPaket(val.paket);
  const jamforelse = val.paket === undefined || val.gammal === undefined ? null : await oppnaJamforelse(val.paket, val.gammal);
  const dealer = await (val.docka === undefined ? provmapp() : oppnaDockmapp(val.docka));
  const { port, lyssnar, stang: stangAlla } = await taPort(skapaSvar(val.filer, paket, jamforelse, dealer), [EGEN_DATOR, ...natet], val.port ? [val.port] : PORTAR);
  // Först när porten är tagen, annars dröjer ett fel om den. Går något inte att läsa säger givens adress det när sidan frågar.
  for (const kort of GIVAR) void jamforelse?.giv(kort).catch(() => {});
  return {
    adress: `http://${EGEN_DATOR}:${port}`,
    telefonadresser: natet.map((vard) => `http://${vard}:${port}`),
    /** Adresserna som servrarna själva säger att de lyssnar på. */
    lyssnar,
    stang: stangAlla,
  };
}

if (import.meta.main) {
  try {
    const val = lasFlaggor(process.argv.slice(2));
    const { adress, telefonadresser } = await startaProvsida(val);
    console.log(`Provsidan: ${adress}`);
    for (const rad of telefonadresser) console.log(`På en telefon i samma nät: ${rad}`);
    if (val.telefon && telefonadresser.length === 0) console.log('Datorn är inte med i något nät, så telefonen når inte sidan.');
    if (val.filer !== undefined && (await lasBord(val.filer)) === null) console.log(`Mappen har ingen ${BORDETS_FIL}, så ett enkelt provbord visas.`);
    if (val.gammal !== undefined) console.log('Spåren till Gammalt och nytt läses in. Scenen står på Laddar tills det är klart, oftast under en minut.');
    console.log('Stäng med Ctrl+C.');
  } catch (fel) {
    console.error(fel instanceof Error ? fel.message : fel);
    process.exitCode = 1;
  }
}
