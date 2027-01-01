// En yta som egen process: next build, och sedan den här filen som server. Node startar Next direkt. Genom npm blir
// processen kvar på Windows. webben.ts och studion.ts säger vilken miljö var och en får.
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import type { RequestListener } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { taPort } from '../provsida.ts';
import { rensadMiljo, startaProcess } from './databasen.ts';
import type { Webb } from './typer.ts';

const YTOR = {
  webb: { namn: 'Webben', portar: [4445, 4446, 4447, 4448, 4449] },
  studio: { namn: 'Studion', portar: [4450, 4451, 4452, 4453, 4454] },
} as const;
export type Ytnamn = keyof typeof YTOR;

const mappFor = (yta: Ytnamn): string => join(import.meta.dirname, '../../../ytor', yta);
/** Ytans egen Next, var npm än har lagt den. */
const hamtaFor = (yta: Ytnamn): NodeJS.Require => createRequire(join(mappFor(yta), 'package.json'));

/** Det som varje yta får, i bygget och i starten. */
export const grundmiljo = (fran: NodeJS.ProcessEnv = process.env): Record<string, string> => ({
  ...rensadMiljo(fran), NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1',
});

/** Utdatan visas bara när bygget faller. */
export async function byggYtan(yta: Ytnamn, miljo: Record<string, string>): Promise<void> {
  const barn = spawn(process.execPath, [hamtaFor(yta).resolve('next/dist/bin/next'), 'build'], {
    cwd: mappFor(yta),
    env: miljo,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let utdata = '';
  for (const strom of [barn.stdout, barn.stderr]) strom.on('data', (bit) => (utdata = (utdata + bit).slice(-8_000)));
  const kod = await new Promise((klar, avbruten) => void barn.once('close', klar).once('error', avbruten));
  if (kod !== 0) throw new Error(`${YTOR[yta].namn} gick inte att bygga.\n${utdata.trim()}`);
}

/**
 * miljo får filen med databasens certifikat. adress är den som besökaren ser, alltså fördelarens. Utan port tas en ledig.
 * efterat får det som processen säger när den är igång.
 */
export async function startaYtan(
  yta: Ytnamn,
  val: {
    adress: string; ca: string; port?: number | undefined; efterat?: ((ra: unknown) => void) | undefined;
    miljo(cafil: string): Record<string, string>;
  },
): Promise<Webb> {
  // Den verkliga sökvägen: Windows kan ge den tillfälliga mappen ett kort namn, och grund/filer nekar en omväg.
  const mapp = await realpath(await mkdtemp(join(tmpdir(), 'scout-startprogram-')));
  // Processen tar själv bort mappen när den slutar. Det här är för den som dödades.
  const stada = (): Promise<void> => rm(mapp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  try {
    const cafil = join(mapp, 'ca.crt');
    await writeFile(cafil, val.ca);
    const { besked, slut, stang } = await startaProcess(import.meta.filename, {
      namn: YTOR[yta].namn,
      miljo: val.miljo(cafil),
      argument: [yta, val.adress, mapp, ...(val.port === undefined ? [] : [String(val.port)])],
      efterat: val.efterat,
    });
    return { port: Number(besked), mapp, slut, stang: () => stang().finally(stada) };
  } catch (fel) {
    await stada();
    throw fel;
  }
}

/**
 * Ytans egen process. "next start" tror att besökaren skrev in dess egen port, och då nekar ytan varje anrop genom
 * fördelaren. Nexts eget anrop för en egen server får i stället besökarens adress.
 */
async function visaYtan(yta: Ytnamn, adress: string, mapp: string, egenPort?: string): Promise<void> {
  process.once('exit', () => rmSync(mapp, { recursive: true, force: true }));
  process.once('disconnect', () => process.exit());
  // Nexts inställningar läser sina egna filer från mappen som processen står i. next build står redan där.
  process.chdir(mappFor(yta));

  type Next = (val: { dir: string; hostname: string; port: number }) => { prepare(): Promise<void>; getRequestHandler(): RequestListener };
  const { hostname, port } = new URL(adress);
  const appen = (hamtaFor(yta)('next') as Next)({ dir: mappFor(yta), hostname, port: Number(port) });
  await appen.prepare();
  process.send?.((await taPort(appen.getRequestHandler(), ['127.0.0.1'], egenPort ? [Number(egenPort)] : YTOR[yta].portar)).port);
}

if (import.meta.main) {
  const [, , yta, adress, mapp, egenPort] = process.argv;
  if (!process.connected || (yta !== 'webb' && yta !== 'studio') || !adress || !mapp) {
    console.error('Webben och studion startas av prov/klick/start.ts.');
    process.exit(1);
  }
  await visaYtan(yta, adress, mapp, egenPort);
}
