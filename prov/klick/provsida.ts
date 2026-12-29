// Provsidan på den egna datorn: node prov/klick/provsida.ts [--telefon]
// Bara fasta adresser. Ingen fil läses ur en adress, och allt annat ger 404.
import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { provbord, provdocka } from './provdocka/index.ts';
import { ADRESSER, sidansHtml } from './sida/mall.ts';

const EGEN_DATOR = '127.0.0.1';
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

function skapaSvar(): RequestListener {
  const docka = provdocka();
  const bord = provbord();
  const svar: Readonly<Record<string, (sok: URLSearchParams) => Svar | Promise<Svar>>> = {
    [ADRESSER.sida]: (sok) => ({ typ: 'text/html; charset=utf-8', innehall: sidansHtml(sok) }),
    [ADRESSER.kod]: async () => ({ typ: 'text/javascript; charset=utf-8', innehall: await kodEllerFel() }),
    [ADRESSER.docka]: () => ({ typ: 'model/gltf-binary', innehall: docka }),
    [ADRESSER.bord]: () => ({ typ: 'model/gltf-binary', innehall: bord }),
  };
  return async (fraga, ut) => {
    // Adressen delas för hand. new URL() skulle städa bort ".." och kan kasta.
    const [adress = '', sok = ''] = (fraga.url ?? '').split(/\?(.*)/s);
    const ger = fraga.method === 'GET' && Object.hasOwn(svar, adress) ? svar[adress] : undefined;
    if (!ger) {
      ut.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Sidan finns inte.');
      return;
    }
    try {
      const { typ, innehall } = await ger(new URLSearchParams(sok));
      ut.writeHead(200, { 'content-type': typ, 'cache-control': 'no-store' }).end(innehall);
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

const lyssna = (svara: RequestListener, vard: string, port: number): Promise<Server> =>
  new Promise((klar, avbruten) => {
    const server = createServer(svara);
    server.once('error', avbruten).listen(port, vard, () => klar(server));
  });

/**
 * Tar första porten som är ledig på alla adresser. En server per adress, aldrig 0.0.0.0:
 * Windows släpper in 0.0.0.0 på en port som redan används på 127.0.0.1, och då svarar fel sida.
 */
export async function taPort(
  svara: RequestListener,
  varder: readonly string[],
  portar: readonly number[] = PORTAR,
): Promise<{ port: number; lyssnar: readonly string[]; stang(): Promise<void> }> {
  for (const port of portar) {
    const servrar: Server[] = [];
    try {
      for (const vard of varder) servrar.push(await lyssna(svara, vard, port));
      const lyssnar = servrar.map((server) => (server.address() as AddressInfo).address);
      return { port, lyssnar, stang: async () => void (await Promise.all(servrar.map(stang))) };
    } catch (fel) {
      await Promise.all(servrar.map(stang));
      const kod = (fel as NodeJS.ErrnoException).code;
      if (kod !== 'EADDRINUSE' && kod !== 'EACCES') throw fel;
    }
  }
  throw new Error(`Portarna ${portar[0]} till ${portar.at(-1)} är upptagna. Stäng en provsida och försök igen.`);
}

/** Datorns adresser i det egna nätet. 169.254 betyder att nätet inte har delat ut någon adress. */
const natadresser = (): string[] =>
  Object.values(networkInterfaces())
    .flatMap((kort) => kort ?? [])
    .filter(({ family, internal, address }) => family === 'IPv4' && !internal && !address.startsWith('169.254.'))
    .map(({ address }) => address);

export async function startaProvsida(
  val: { telefon?: boolean } = {},
): Promise<{ adress: string; telefonadresser: readonly string[]; lyssnar: readonly string[]; stang(): Promise<void> }> {
  const natet = val.telefon ? natadresser() : [];
  const { port, lyssnar, stang: stangAlla } = await taPort(skapaSvar(), [EGEN_DATOR, ...natet]);
  return {
    adress: `http://${EGEN_DATOR}:${port}`,
    telefonadresser: natet.map((vard) => `http://${vard}:${port}`),
    /** Adresserna som servrarna själva säger att de lyssnar på. */
    lyssnar,
    stang: stangAlla,
  };
}

if (import.meta.main) {
  const flaggor = process.argv.slice(2);
  const okand = flaggor.find((flagga) => flagga !== '--telefon');
  if (okand !== undefined) {
    console.error(`Flaggan ${okand} finns inte. Den enda flaggan är --telefon.`);
    process.exit(1);
  }
  const telefon = flaggor.includes('--telefon');
  try {
    const { adress, telefonadresser } = await startaProvsida({ telefon });
    console.log(`Provsidan: ${adress}`);
    for (const rad of telefonadresser) console.log(`På en telefon i samma nät: ${rad}`);
    if (telefon && telefonadresser.length === 0) console.log('Datorn är inte med i något nät, så telefonen når inte sidan.');
    console.log('Stäng med Ctrl+C.');
  } catch (fel) {
    console.error(fel instanceof Error ? fel.message : fel);
    process.exitCode = 1;
  }
}
