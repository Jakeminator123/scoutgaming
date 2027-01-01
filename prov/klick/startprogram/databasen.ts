// Databasen som egen process: prov/databas/starta.ts. Den importeras aldrig, för då hade alla prov i prov/klick flyttats
// till databaskörningen, också de som kräver Chrome. Adresserna kommer över processens meddelandekanal.
import { fork } from 'node:child_process';
import { join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { provaAdress } from '@scout/grund-databas';
import type { Databas } from './typer.ts';

const PROGRAM = join(import.meta.dirname, '../../databas/starta.ts');
const LANGSTA_START = 120_000;
const LANGSTA_STOPP = 60_000;
const EGEN_DATOR = new Set(['127.0.0.1', '::1', 'localhost']);

/** Allt som en process får ärva. En adress, en nyckel eller ett undantag från TLS står inte här. */
const FAR_FOLJA_MED = new Set([
  'PATH', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE',
  'NUMBER_OF_PROCESSORS', 'CI', 'NO_COLOR', 'FORCE_COLOR',
]);

/** Windows skriver Path och SystemRoot, så stora och små bokstäver räknas lika. */
export const rensadMiljo = (fran: NodeJS.ProcessEnv = process.env): Record<string, string> =>
  Object.fromEntries(
    Object.entries(fran).filter((par): par is [string, string] => par[1] !== undefined && FAR_FOLJA_MED.has(par[0].toUpperCase())),
  );

/** Startprogrammet går aldrig mot en databas någon annanstans. Felet säger aldrig adressen. */
export function kravEgenDator(adress: string): string {
  if (!EGEN_DATOR.has(provaAdress(adress).vard)) {
    throw new Error('Databasen ligger inte på den egna datorn. Startprogrammet ansluter aldrig till en annan.');
  }
  return adress;
}

/** Meddelandet från databasens process. Varje adress prövas innan något ansluter. */
export function lasBesked(ra: unknown): Omit<Databas, 'slut' | 'stang'> {
  const { migrator, webb, studio, dealerworker, spelserver, ca } = (ra ?? {}) as Record<string, unknown>;
  if ([migrator, webb, studio, dealerworker, spelserver, ca].some((varde) => typeof varde !== 'string' || varde === '')) {
    throw new Error('Databasens besked saknar en adress eller certifikatet.');
  }
  const adresser = { migrator, webb, studio, dealerworker, spelserver } as Record<'migrator' | 'webb' | 'studio' | 'dealerworker' | 'spelserver', string>;
  for (const [roll, adress] of Object.entries(adresser)) {
    if (provaAdress(kravEgenDator(adress)).roll !== roll) throw new Error(`Databasens adress till ${roll} har en annan roll.`);
  }
  return { ...adresser, ca: ca as string };
}

/**
 * Startar en fil som egen process och väntar på dess första meddelande. efterat får dem som kommer sedan. Bryts kanalen ska
 * processen städa efter sig och sluta, och då gör den det också när startprogrammet dödas. Bara felen visas, om inte visa är
 * sant. forst är en fil som laddas före fil, i en process som inte själv talar med startprogrammet.
 */
export async function startaProcess(
  fil: string,
  val: { namn: string; miljo: Record<string, string>; argument?: readonly string[]; visa?: boolean; forst?: string; efterat?: ((ra: unknown) => void) | undefined },
): Promise<{ besked: unknown; slut: Promise<void>; stang(): Promise<void> }> {
  const barn = fork(fil, val.argument, {
    env: val.miljo,
    // Aldrig startprogrammets egna flaggor.
    execArgv: val.forst === undefined ? [] : ['--import', pathToFileURL(val.forst).href],
    stdio: ['ignore', val.visa ? 'inherit' : 'ignore', 'inherit', 'ipc'],
    // Annars dödar Windows processen tillsammans med startprogrammet, innan den har städat. Ctrl+C når den inte heller.
    detached: true,
    windowsHide: true,
  });
  const slut = new Promise<void>((klar) => void barn.once('exit', () => klar()).once('error', () => klar()));
  const stang = async (): Promise<void> => {
    if (barn.connected) barn.disconnect();
    const klocka = setTimeout(() => barn.kill('SIGKILL'), LANGSTA_STOPP);
    await slut;
    clearTimeout(klocka);
  };
  let klocka: NodeJS.Timeout | undefined;
  try {
    const besked = await new Promise<unknown>((klar, avbruten) => {
      barn.once('message', (forsta) => {
        if (val.efterat) barn.on('message', val.efterat);
        klar(forsta);
      });
      void slut.then(() => avbruten(new Error(`${val.namn} avslutades innan den var klar.`)));
      klocka = setTimeout(() => avbruten(new Error(`${val.namn} blev inte klar i tid.`)), LANGSTA_START);
    });
    return { besked, slut, stang };
  } catch (fel) {
    await stang();
    throw fel;
  } finally {
    clearTimeout(klocka);
  }
}

export async function startaDatabas(): Promise<Databas> {
  const { besked, slut, stang } = await startaProcess(PROGRAM, { namn: 'Databasen', miljo: rensadMiljo() });
  try {
    return { ...lasBesked(besked), slut, stang };
  } catch (fel) {
    await stang();
    throw fel;
  }
}
