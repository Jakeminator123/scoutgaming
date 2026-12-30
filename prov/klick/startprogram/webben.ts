// Webben som egen process: next build, och sedan den här filen som server. Node startar Next direkt. Genom npm blir
// processen kvar på Windows.
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { RequestListener } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { taPort } from '../provsida.ts';
import { rensadMiljo, startaProcess } from './databasen.ts';
import type { Webb } from './typer.ts';

const PORTAR = [4445, 4446, 4447, 4448, 4449];
const MAPP = join(import.meta.dirname, '../../../ytor/webb');
/** Webbens egen Next, var npm än har lagt den. */
const hamta = createRequire(join(MAPP, 'package.json'));

/** Tom text, inte borta: Next fyller i det som saknas ur en lokal miljöfil. */
const TOMMA = { SPELSERVER_ADRESS: '', INGRESS_HEMLIGHET: '', VERCEL: '' };

/** Hela webbens miljö. Utan val är det byggets. */
export function webbmiljo(
  val?: { adress: string; databas: string; cafil: string },
  fran: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  return {
    ...rensadMiljo(fran),
    ...TOMMA,
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    ...(val && { PUBLIK_ADRESS: val.adress, WEBB_DATABAS_URL: val.databas, NODE_EXTRA_CA_CERTS: val.cafil }),
  };
}

/** Utdatan visas bara när bygget faller. */
export async function byggWebben(): Promise<void> {
  const barn = spawn(process.execPath, [hamta.resolve('next/dist/bin/next'), 'build'], {
    cwd: MAPP,
    env: webbmiljo(),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let utdata = '';
  for (const strom of [barn.stdout, barn.stderr]) strom.on('data', (bit) => (utdata = (utdata + bit).slice(-8_000)));
  const kod = await new Promise((klar, avbruten) => void barn.once('close', klar).once('error', avbruten));
  if (kod !== 0) throw new Error(`Webben gick inte att bygga.\n${utdata.trim()}`);
}

export async function startaWebben(val: { adress: string; databas: string; ca: string }): Promise<Webb> {
  const mapp = await mkdtemp(join(tmpdir(), 'scout-startprogram-'));
  // Processen tar själv bort mappen när den slutar. Det här är för den som dödades.
  const stada = (): Promise<void> => rm(mapp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  try {
    const cafil = join(mapp, 'ca.crt');
    await writeFile(cafil, val.ca);
    const { besked, slut, stang } = await startaProcess(import.meta.filename, {
      namn: 'Webben',
      miljo: webbmiljo({ adress: val.adress, databas: val.databas, cafil }),
      argument: [val.adress, mapp],
    });
    return { port: Number(besked), mapp, slut, stang: () => stang().finally(stada) };
  } catch (fel) {
    await stada();
    throw fel;
  }
}

/**
 * Webbens egen process. "next start" tror att besökaren skrev in dess egen port, och då nekar webben varje anrop genom
 * fördelaren. Nexts eget anrop för en egen server får i stället besökarens adress.
 */
async function visaWebben(adress: string, mapp: string): Promise<void> {
  process.once('exit', () => rmSync(mapp, { recursive: true, force: true }));
  process.once('disconnect', () => process.exit());

  type Next = (val: { dir: string; hostname: string; port: number }) => { prepare(): Promise<void>; getRequestHandler(): RequestListener };
  const { hostname, port } = new URL(adress);
  const webben = (hamta('next') as Next)({ dir: MAPP, hostname, port: Number(port) });
  await webben.prepare();
  process.send?.((await taPort(webben.getRequestHandler(), ['127.0.0.1'], PORTAR)).port);
}

if (import.meta.main) {
  const [, , adress, mapp] = process.argv;
  if (!process.connected || !adress || !mapp) {
    console.error('Webben startas av prov/klick/start.ts.');
    process.exit(1);
  }
  await visaWebben(adress, mapp);
}
