// Spelservern som egen process: tjanster/spelserver/start.ts, oförändrad, mot den egna databasen.
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { signera } from '@scout/grund-ingress';
import { kravEgenDator, rensadMiljo, startaProcess } from './databasen.ts';
import { LANGSTA_VANTAN, ledigPort, vantaPaKlar } from './klar.ts';
import type { Koppling, Spelserver } from './typer.ts';

const PROGRAM = join(import.meta.dirname, '../../../tjanster/spelserver/start.ts');
const STOPPA = join(import.meta.dirname, 'stoppa.ts');
const PORTAR = [4455, 4456, 4457, 4458, 4459] as const;
/** Ett kommando till ett bord som inte finns. Utan inloggning svarar spelservern aldrig om bordet. */
const INGET_KOMMANDO = '/api/shared-room/00000000-0000-4000-8000-000000000000/command';

/** De fyra värdena som webben, kanalen och spelservern ska ha lika. */
export const ingressmiljo = (
  { publik, spelserver, hemlighet }: Koppling,
): Record<'INGRESS_LAGE' | 'PUBLIK_ADRESS' | 'SPELSERVER_ADRESS' | 'INGRESS_HEMLIGHET', string> => ({
  INGRESS_LAGE: 'lokalt', PUBLIK_ADRESS: publik, SPELSERVER_ADRESS: spelserver, INGRESS_HEMLIGHET: hemlighet,
});

/** Hela spelserverns miljö. Aldrig NODE_ENV: med production nekas det lokala läget. */
export function spelservermiljo(
  { koppling, databas, cafil }: { koppling: Koppling; databas: string; cafil: string },
  fran: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  return {
    ...rensadMiljo(fran),
    ...ingressmiljo(koppling),
    PORT: new URL(koppling.spelserver).port,
    SPELSERVER_DATABAS_URL: databas,
    NODE_EXTRA_CA_CERTS: cafil,
  };
}

/** Hälsan är öppen, så den säger inte vems den är. Den egna svarar 401 på vår signatur, och en med en annan hemlighet 421. */
async function arDenEgna({ publik, spelserver, hemlighet }: Koppling): Promise<boolean> {
  const svar = await fetch(`${spelserver}${INGET_KOMMANDO}`, {
    method: 'POST',
    headers: signera(
      new Headers({ origin: publik, 'content-type': 'application/json' }), { publikAdress: publik, spelserverAdress: spelserver, hemlighet },
    ),
    body: '{}',
    signal: AbortSignal.timeout(10_000),
  });
  await svar.body?.cancel();
  return svar.status === 401;
}

/**
 * Klar när den egna processens hälsa säger klar: true, på den första lediga av portar. Slutar processen före det kastas
 * felet direkt, utan adress och hemlighet. Spelservern tar porten först när den har prövat databasen och sig själv. Hann ett
 * annat program ta den under tiden provas nästa.
 */
export async function startaSpelservern(
  { portar = PORTAR, ...val }: { publik: string; hemlighet: string; databas: string; ca: string; portar?: readonly number[] | undefined },
): Promise<Spelserver> {
  const databas = kravEgenDator(val.databas);
  for (;;) {
    // Kastar när ingen är ledig, så varvet tar slut.
    const port = await ledigPort(portar);
    try {
      return await startaPaPorten({ publik: val.publik, spelserver: `http://127.0.0.1:${port}`, hemlighet: val.hemlighet }, databas, val.ca);
    } catch (fel) {
      // Är porten ledig var det inte den som felet gällde.
      if (await ledigPort([port]).then(() => true, () => false)) throw fel;
      console.error(`Porten ${port} togs av ett annat program under starten.`);
    }
  }
}

async function startaPaPorten(koppling: Koppling, databas: string, ca: string): Promise<Spelserver> {
  // Den verkliga sökvägen: Windows kan ge den tillfälliga mappen ett kort namn.
  const mapp = await realpath(await mkdtemp(join(tmpdir(), 'scout-spelserver-')));
  const stada = (): Promise<void> => rm(mapp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  try {
    const cafil = join(mapp, 'ca.crt');
    await writeFile(cafil, ca);
    const { slut, stang } = await startaProcess(PROGRAM, {
      namn: 'Spelservern', forst: STOPPA, miljo: spelservermiljo({ koppling, databas, cafil }),
    });
    const sluta = new AbortController();
    try {
      await Promise.race([
        vantaPaKlar(
          `${koppling.spelserver}/halsa`, AbortSignal.any([sluta.signal, AbortSignal.timeout(LANGSTA_VANTAN)]), 'Spelservern',
          () => arDenEgna(koppling),
        ),
        slut.then(() => Promise.reject(new Error('Spelservern avslutades innan den var klar.'))),
      ]);
    } catch (fel) {
      await stang();
      throw fel;
    } finally {
      sluta.abort();
    }
    return { adress: koppling.spelserver, mapp, slut, stang: () => stang().finally(stada) };
  } catch (fel) {
    await stada();
    throw fel;
  }
}
