// Allt på den egna datorn: node prov/klick/start.ts [--utan-bygge]
// Bygger webben, startar en egen databas med två provkonton och öppnar allt bakom en adress. Rör aldrig molnet.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as vila } from 'node:timers/promises';
import { taPort } from './provsida.ts';
import { startaDatabas } from './startprogram/databasen.ts';
import { lasRegler, skapaFordelare } from './startprogram/fordelare.ts';
import { skapaProvkonton } from './startprogram/konton.ts';
import type { Startat } from './startprogram/typer.ts';
import { byggWebben, startaWebben } from './startprogram/webben.ts';

const PORTAR = [4440, 4441, 4442, 4443, 4444];
const LANGSTA_VANTAN = 60_000;

/** Frågar hälsan genom fördelaren tills webben säger att allt är kopplat. */
async function vantaPaKlar(adress: string, avbrott: AbortSignal): Promise<void> {
  while (!avbrott.aborted) {
    try {
      const svar = await fetch(`${adress}/api/halsa`, { signal: AbortSignal.any([avbrott, AbortSignal.timeout(10_000)]) });
      if (((await svar.json()) as { klar?: unknown }).klar === true) return;
    } catch {
      // Webben svarar inte än.
    }
    await vila(250);
  }
  throw new Error('Webben blev inte klar i tid.');
}

/**
 * Klar när hälsan säger klar: true. Går något fel stängs det som redan är startat, och felet kastas.
 * avbryt stoppar starten mellan två steg.
 */
export async function startaAllt(val: { bygg?: boolean; avbryt?: AbortSignal } = {}): Promise<Startat> {
  const { bygg = true, avbryt } = val;
  const attStanga: (() => Promise<void>)[] = [];
  let stangning: Promise<void> | undefined;
  /** I omvänd ordning. Ett steg som faller hindrar inte de andra. */
  const stang = (): Promise<void> =>
    (stangning ??= (async () => {
      const fel: unknown[] = [];
      for (const ett of attStanga.toReversed()) await ett().catch((orsak: unknown) => fel.push(orsak));
      if (fel.length > 0) throw new AggregateError(fel, `Allt gick inte att stänga: ${fel.map(String).join('; ')}`);
    })());

  try {
    if (bygg) await byggWebben();
    avbryt?.throwIfAborted();

    const databas = await startaDatabas();
    attStanga.push(databas.stang);
    avbryt?.throwIfAborted();
    const konton = await skapaProvkonton(databas);

    const portar = new Map<string, number>();
    const regler = lasRegler(JSON.parse(await readFile(join(import.meta.dirname, '../../vercel.json'), 'utf8')));
    const fordelare = await taPort(skapaFordelare(regler, portar), ['127.0.0.1'], PORTAR);
    attStanga.push(fordelare.stang);
    const adress = `http://localhost:${fordelare.port}`;

    const webb = await startaWebben({ adress, databas: databas.webb, ca: databas.ca });
    attStanga.push(webb.stang);
    portar.set('webb', webb.port);

    const slut = Promise.race([webb.slut, databas.slut]);
    const sluta = new AbortController();
    try {
      await Promise.race([
        vantaPaKlar(adress, AbortSignal.any([sluta.signal, AbortSignal.timeout(LANGSTA_VANTAN), ...(avbryt ? [avbryt] : [])])),
        slut.then(() => Promise.reject(new Error('Webben eller databasen avslutades under starten.'))),
      ]);
    } finally {
      sluta.abort();
    }
    return { adress, konton, databas: { migrator: databas.migrator, webb: databas.webb, ca: databas.ca }, slut, stang };
  } catch (fel) {
    await stang().catch((orsak: unknown) => console.error(orsak));
    throw fel;
  }
}

/** Kör tills någon stänger. Ger slutkoden: 0 efter Ctrl+C, 1 när något gick fel eller dog. */
async function kommando(bygg: boolean): Promise<0 | 1> {
  const avbrott = new AbortController();
  const avbrutet = new Promise<void>((klar) => {
    // Lyssnarna ligger kvar: ett andra Ctrl+C får inte avbryta stängningen.
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
      process.on(signal, () => {
        if (!avbrott.signal.aborted) console.log('Stänger …');
        avbrott.abort();
        klar();
      });
    }
  });
  try {
    console.log(bygg ? 'Bygger webben och startar databasen. Det tar någon minut …' : 'Startar databasen och webben …');
    const { adress, konton, slut, stang } = await startaAllt({ bygg, avbryt: avbrott.signal });
    console.log(`\nÖppna: ${adress}`);
    for (const { namn, losenord, vad } of konton) console.log(`${vad}\n  Användarnamn: ${namn}\n  Lösenord: ${losenord}`);
    console.log('\nStäng med Ctrl+C. Då försvinner allt som sparats.');
    await Promise.race([avbrutet, slut]);
    if (!avbrott.signal.aborted) console.error('Webben eller databasen avslutades. Allt stängs.');
    await stang();
    return avbrott.signal.aborted ? 0 : 1;
  } catch (fel) {
    if (avbrott.signal.aborted && !(fel instanceof AggregateError)) return 0;
    console.error(fel instanceof Error ? fel.message : fel);
    return 1;
  }
}

if (import.meta.main) {
  const flaggor = process.argv.slice(2);
  const okand = flaggor.find((flagga) => flagga !== '--utan-bygge');
  if (okand !== undefined) {
    console.error(`Flaggan ${okand} finns inte. Den enda flaggan är --utan-bygge.`);
    process.exitCode = 1;
  } else {
    process.exitCode = await kommando(!flaggor.includes('--utan-bygge'));
  }
}
