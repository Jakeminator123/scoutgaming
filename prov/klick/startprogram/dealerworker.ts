// Dealerworkern som egen process, med studions fillager och en egen arbetsmapp som försvinner när allt stängs.
// Körd direkt visar filen ett påhittat jobb: node prov/klick/startprogram/dealerworker.ts
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as vila } from 'node:timers/promises';
import { skapaPool, transaktion } from '@scout/grund-databas';
import { skapaForstaScoutkonto } from '@scout/grund-databas/installera';
import { koa, lasJobb } from '@scout/grund-jobb';
import { kravEgenDator, rensadMiljo, startaDatabas, startaProcess } from './databasen.ts';
import type { Databas, Dealerworker } from './typer.ts';

const TJANSTEN = join(import.meta.dirname, '../../../tjanster/dealerworker');
/** Så länge väntar titten på att det påhittade jobbet blir klart. */
const LANGSTA_VANTAN = 60_000;

/**
 * Hela dealerworkerns miljö. mapp är dess egen tillfälliga mapp, där jobbens filer får en del. filmapp är fillagrets. paket är den
 * fulla sökvägen till rörelsepaketet. Utan det finns variabeln inte, och då läser jobbet rörelserna ur fillagret.
 */
export function dealerworkermiljo(
  val: { databas: string; mapp: string; filmapp: string; cafil: string; paket?: string | undefined },
  fran: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  return {
    ...rensadMiljo(fran),
    NODE_EXTRA_CA_CERTS: val.cafil,
    DEALERWORKER_DATABAS_URL: val.databas,
    DEALERWORKER_MAPP: join(val.mapp, 'arbete'),
    DEALERWORKER_FILMAPP: val.filmapp,
    ...(val.paket !== undefined && { DEALERWORKER_RORELSEPAKET: val.paket }),
  };
}

/**
 * Klar när dealerworkern har prövat miljön och databasen. filmapp är studions fillager, så att en radering når filerna där. Utan
 * studion, undefined, får dealerworkern ett eget. Stäng dealerworkern före fillagret. pahittad kör samma program med en jobbkod
 * för titten.
 */
export async function startaDealerworker(
  val: { databas: string; ca: string; filmapp: string | undefined; pahittad?: boolean; paket?: string | undefined },
): Promise<Dealerworker> {
  const databas = kravEgenDator(val.databas);
  // Den verkliga sökvägen: Windows kan ge den tillfälliga mappen ett kort namn.
  const mapp = await realpath(await mkdtemp(join(tmpdir(), 'scout-dealerworker-')));
  const stada = (): Promise<void> => rm(mapp, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  try {
    const cafil = join(mapp, 'ca.crt');
    await writeFile(cafil, val.ca);
    const filmapp = val.filmapp === undefined ? join(mapp, 'filer') : await realpath(val.filmapp);
    const { slut, stang } = await startaProcess(join(TJANSTEN, val.pahittad ? 'prov/pahittad.ts' : 'start.ts'), {
      namn: 'Dealerworkern',
      miljo: dealerworkermiljo({ databas, mapp, filmapp, cafil, paket: val.paket }),
      visa: val.pahittad === true,
    });
    return { mapp, slut, stang: () => stang().finally(stada) };
  } catch (fel) {
    await stada();
    throw fel;
  }
}

// Titten ---------------------------------------------------------------------------------------------------------

/** Köar ett jobb som inte gör något riktigt, och väntar tills dealerworkern har gjort det. Ingen person och ingen dealer finns. */
async function gorEttJobb({ migrator, ca }: Databas, avbryt: AbortSignal): Promise<void> {
  const pool = skapaPool({ adress: kravEgenDator(migrator), ca, max: 1, namn: 'startprogram' });
  try {
    await skapaForstaScoutkonto(pool, { anvandarnamn: 'scout-prov', visningsnamn: 'Scout prov', losenord: randomBytes(18).toString('base64url') });
    const { rows } = await pool.query<{ id: string }>('SELECT id FROM identity.accounts');
    const { jobb } = await transaktion(pool, (tx) => koa(tx, {
      typ: 'baka-rorelser', payload: {}, bestallning: null, mal: `dealer/${randomUUID()}/1`, person: null, efter: null,
      skapadAv: rows[0]!.id, nu: new Date(),
    }));
    for (const klocka = AbortSignal.timeout(LANGSTA_VANTAN); !avbryt.aborted; await vila(100)) {
      if (klocka.aborted) throw new Error('Jobbet blev inte klart i tid.');
      const [nu] = await lasJobb(pool, { id: jobb.id });
      if (nu?.lage === 'succeeded') return;
      if (nu?.slut) throw new Error(`Jobbet slutade som ${nu.lage}.`);
    }
  } finally {
    await pool.end();
  }
}

/** Databasen, dealerworkern och ett jobb. Allt stängs i omvänd ordning, också när något faller. */
async function titta(avbryt: AbortSignal): Promise<void> {
  console.log('Startar databasen och dealerworkern …');
  const databas = await startaDatabas();
  try {
    if (avbryt.aborted) return;
    const dealerworker = await startaDealerworker({ databas: databas.dealerworker, ca: databas.ca, filmapp: undefined, pahittad: true });
    const dog = dealerworker.slut.then(() => Promise.reject(new Error('Dealerworkern avslutades.')));
    // Den slutar alltid till sist. Bara när den gör det för tidigt är det ett fel.
    dog.catch(() => {});
    try {
      await Promise.race([gorEttJobb(databas, avbryt), dog]);
    } finally {
      await dealerworker.stang();
    }
  } finally {
    await databas.stang();
  }
}

if (import.meta.main) {
  const avbrott = new AbortController();
  // Lyssnarna ligger kvar: ett andra Ctrl+C får inte avbryta stängningen.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => avbrott.abort());
  try {
    await titta(avbrott.signal);
    console.log(avbrott.signal.aborted ? 'Stängt.' : 'Jobbet är klart, och allt är stängt.');
  } catch (fel) {
    console.error(fel instanceof Error ? fel.message : fel);
    process.exitCode = 1;
  }
}
