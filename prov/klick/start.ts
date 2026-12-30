// Allt på den egna datorn: node prov/klick/start.ts [--med-spel] [--utan-bygge]
// Bygger webben, startar en egen databas med två provkonton och öppnar allt bakom en adress. Rör aldrig molnet.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as vila } from 'node:timers/promises';
import { taPort } from './provsida.ts';
import { startaDatabas } from './startprogram/databasen.ts';
import { lasRegler, skapaFordelare } from './startprogram/fordelare.ts';
import { PROVBOLAG, skapaProvkonton } from './startprogram/konton.ts';
import { laggUtSpelen } from './startprogram/spelen.ts';
import type { Adresser, Startat, Webb } from './startprogram/typer.ts';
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

/** Webben bakom fördelaren. Varje steg läggs i attStanga så snart det är igång, så att den som ropar kan stänga allt. */
export async function oppnaWebben(
  databas: Pick<Adresser, 'webb' | 'ca'>,
  attStanga: (() => Promise<void>)[],
): Promise<{ adress: string; webb: Webb }> {
  const portar = new Map<string, number>();
  const regler = lasRegler(JSON.parse(await readFile(join(import.meta.dirname, '../../vercel.json'), 'utf8')));
  const fordelare = await taPort(skapaFordelare(regler, portar), ['127.0.0.1'], PORTAR);
  attStanga.push(fordelare.stang);
  const adress = `http://localhost:${fordelare.port}`;

  const webb = await startaWebben({ adress, databas: databas.webb, ca: databas.ca });
  attStanga.push(webb.stang);
  portar.set('webb', webb.port);
  return { adress, webb };
}

/**
 * Klar när hälsan säger klar: true. Går något fel stängs det som redan är startat, och felet kastas.
 * medSpel fyller lobbyn med påhittade spelbord. avbryt stoppar starten mellan två steg.
 */
export async function startaAllt(val: { bygg?: boolean; medSpel?: boolean; avbryt?: AbortSignal } = {}): Promise<Startat> {
  const { bygg = true, medSpel = false, avbryt } = val;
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

    const { adress, webb } = await oppnaWebben(databas, attStanga);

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
    const igang = { adress, konton, databas: { migrator: databas.migrator, webb: databas.webb, ca: databas.ca } };
    if (medSpel) await laggUtSpelen(igang);
    avbryt?.throwIfAborted();
    return { ...igang, webb: { mapp: webb.mapp, slut: webb.slut }, slut, stang };
  } catch (fel) {
    await stang().catch((orsak: unknown) => console.error(orsak));
    throw fel;
  }
}

export type Flaggor = { bygg: boolean; medSpel: boolean };

/** Kastar vid en flagga som inte finns. */
export function lasFlaggor(flaggor: readonly string[]): Flaggor {
  const okand = flaggor.find((flagga) => flagga !== '--utan-bygge' && flagga !== '--med-spel');
  if (okand !== undefined) throw new Error(`Flaggan ${okand} finns inte. Välj bland --med-spel och --utan-bygge.`);
  return { bygg: !flaggor.includes('--utan-bygge'), medSpel: flaggor.includes('--med-spel') };
}

/** Det som skrivs ut när allt är igång: vart man går, och kontona. */
export function besked({ adress, konton }: Pick<Startat, 'adress' | 'konton'>, medSpel: boolean): string {
  return [
    `\nÖppna: ${adress}`,
    `Lobbyn: ${adress}/lobby`,
    `${PROVBOLAG.namn}s egen lobby: ${adress}/${PROVBOLAG.slug}`,
    ...(medSpel ? [] : ['Båda är tomma. Starta med --med-spel för att se dem med spelbord.']),
    '',
    ...konton.map(({ namn, losenord, vad }) => `${vad}\n  Användarnamn: ${namn}\n  Lösenord: ${losenord}`),
    '\nStäng med Ctrl+C. Då försvinner allt som sparats.',
  ].join('\n');
}

/** Kör tills någon stänger. Ger slutkoden: 0 efter Ctrl+C, 1 när något gick fel eller dog. */
async function kommando({ bygg, medSpel }: Flaggor): Promise<0 | 1> {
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
    const { slut, stang, ...igang } = await startaAllt({ bygg, medSpel, avbryt: avbrott.signal });
    console.log(besked(igang, medSpel));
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
  try {
    process.exitCode = await kommando(lasFlaggor(process.argv.slice(2)));
  } catch (fel) {
    console.error(fel instanceof Error ? fel.message : fel);
    process.exitCode = 1;
  }
}
