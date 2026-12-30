// Allt på den egna datorn: node prov/klick/start.ts [--med-spel] [--utan-bygge] [--filer <mapp>] [--bilder <mapp>] [--port <nr>]
// Bygger webben och studion, startar en egen databas med två provkonton och öppnar allt bakom en adress. Rör aldrig molnet.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as vila } from 'node:timers/promises';
import { taPort } from './provsida.ts';
import { startaDatabas } from './startprogram/databasen.ts';
import { startaDealerworker } from './startprogram/dealerworker.ts';
import { type LokalaFiler, medFiler, oppnaFiler } from './startprogram/filerna.ts';
import { type Startval, taVarden } from './startprogram/flaggor.ts';
import { lasRegler, skapaFordelare } from './startprogram/fordelare.ts';
import { PROVBOLAG, skapaProvkonton } from './startprogram/konton.ts';
import { laggUtSpelen } from './startprogram/spelen.ts';
import { byggStudion, startaStudion } from './startprogram/studion.ts';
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

/**
 * Webben bakom fördelaren, och studion bakom webben. Saknas studions databasadress startas den inte, och webben får
 * inte veta var den ligger. port är fördelarens, och ytorna tar de två närmast efter. Varje steg läggs i attStanga så
 * snart det är igång, så att den som ropar kan stänga allt.
 */
export async function oppnaWebben(
  databas: Pick<Adresser, 'webb' | 'ca'> & Partial<Pick<Adresser, 'studio'>>,
  attStanga: (() => Promise<void>)[],
  val: { filer?: LokalaFiler; port?: number | undefined } = {},
): Promise<{ adress: string; ytor: readonly Webb[] }> {
  const portar = new Map<string, number>();
  const regler = lasRegler(JSON.parse(await readFile(join(import.meta.dirname, '../../vercel.json'), 'utf8')));
  const { port, filer = await oppnaFiler() } = val;
  const efter = (steg: number): number | undefined => (port === undefined ? undefined : port + steg);
  const fordelare = await taPort(medFiler(skapaFordelare(regler, portar), filer), ['127.0.0.1'], port === undefined ? PORTAR : [port]);
  attStanga.push(fordelare.stang);
  const adress = `http://localhost:${fordelare.port}`;

  const ytor: Webb[] = [];
  const igang = (yta: Webb): Webb => {
    attStanga.push(yta.stang);
    ytor.push(yta);
    return yta;
  };
  const studio = databas.studio === undefined ? undefined : igang(await startaStudion({
    adress, databas: databas.studio, ca: databas.ca, port: efter(2),
  }));
  const webb = igang(await startaWebben({
    adress, databas: databas.webb, ca: databas.ca, studio: studio && `http://localhost:${studio.port}`, port: efter(1),
  }));
  portar.set('webb', webb.port);
  return { adress, ytor };
}

/**
 * Klar när hälsan säger klar: true. Går något fel stängs det som redan är startat, och felet kastas.
 * medSpel fyller lobbyn med påhittade spelbord. avbryt stoppar starten mellan två steg.
 */
export async function startaAllt(val: { bygg?: boolean; medSpel?: boolean; avbryt?: AbortSignal } & Startval = {}): Promise<Startat> {
  const { bygg = true, medSpel = false, avbryt, port, ...mappar } = val;
  // Före bygget: en mapp som saknas ska sägas på en gång.
  const filer = await oppnaFiler(mappar);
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
    if (bygg) await Promise.all([byggStudion(), byggWebben()]);
    avbryt?.throwIfAborted();

    const databas = await startaDatabas();
    attStanga.push(databas.stang);
    avbryt?.throwIfAborted();
    const konton = await skapaProvkonton(databas);

    const { adress, ytor } = await oppnaWebben(databas, attStanga, { filer, port });
    const dealerworker = await startaDealerworker({ databas: databas.dealerworker, ca: databas.ca });
    attStanga.push(dealerworker.stang);

    const slut = Promise.race([...ytor.map((yta) => yta.slut), databas.slut, dealerworker.slut]);
    const sluta = new AbortController();
    try {
      await Promise.race([
        vantaPaKlar(adress, AbortSignal.any([sluta.signal, AbortSignal.timeout(LANGSTA_VANTAN), ...(avbryt ? [avbryt] : [])])),
        slut.then(() => Promise.reject(new Error('Webben, studion, dealerworkern eller databasen avslutades under starten.'))),
      ]);
    } finally {
      sluta.abort();
    }
    const { migrator, webb, studio, ca } = databas;
    const igang = { adress, konton, filer, databas: { migrator, webb, studio, ca } };
    if (medSpel) await laggUtSpelen(igang);
    avbryt?.throwIfAborted();
    return { ...igang, ytor, dealerworker, slut, stang };
  } catch (fel) {
    await stang().catch((orsak: unknown) => console.error(orsak));
    throw fel;
  }
}

export type Flaggor = { bygg: boolean; medSpel: boolean } & Startval;

/** Kastar vid en flagga som inte finns eller saknar sitt värde. */
export function lasFlaggor(alla: readonly string[]): Flaggor {
  const { ovriga: flaggor, val } = taVarden(alla);
  const okand = flaggor.find((flagga) => flagga !== '--utan-bygge' && flagga !== '--med-spel');
  if (okand !== undefined) throw new Error(`Flaggan ${okand} finns inte. Välj bland --filer, --bilder, --port, --med-spel och --utan-bygge.`);
  return { bygg: !flaggor.includes('--utan-bygge'), medSpel: flaggor.includes('--med-spel'), ...val };
}

/** Det som skrivs ut när allt är igång: vart man går, och kontona. */
export function besked(
  { adress, konton, filer }: Pick<Startat, 'adress' | 'konton'> & { filer: Omit<LokalaFiler, 'svar'> },
  medSpel: boolean,
): string {
  return [
    `\nÖppna: ${adress}`,
    `Lobbyn: ${adress}/lobby`,
    `${PROVBOLAG.namn}s egen lobby: ${adress}/${PROVBOLAG.slug}`,
    ...(medSpel ? [] : ['Båda är tomma. Starta med --med-spel för att se dem med spelbord.']),
    `Studions scen: ${adress}/studio/4-gra-studio`,
    ...(filer.provbord ? ['Bordet är ett enkelt provbord. Starta med --filer <mapp med bord.glb> för att se det riktiga.'] : []),
    ...(filer.provrum ? ['Rummen är ritade provrum. Starta med --bilder <mapp med rummens bilder> för att se de riktiga.'] : []),
    '',
    ...konton.map(({ namn, losenord, vad }) => `${vad}\n  Användarnamn: ${namn}\n  Lösenord: ${losenord}`),
    '\nStäng med Ctrl+C. Då försvinner allt som sparats.',
  ].join('\n');
}

/** Kör tills någon stänger. Ger slutkoden: 0 efter Ctrl+C, 1 när något gick fel eller dog. */
async function kommando({ bygg, medSpel, ...val }: Flaggor): Promise<0 | 1> {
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
    console.log(bygg ? 'Bygger webben och studion och startar databasen. Det tar någon minut …' : 'Startar databasen, studion och webben …');
    const { slut, stang, ...igang } = await startaAllt({ ...val, bygg, medSpel, avbryt: avbrott.signal });
    console.log(besked(igang, medSpel));
    await Promise.race([avbrutet, slut]);
    if (!avbrott.signal.aborted) console.error('Webben, studion, dealerworkern eller databasen avslutades. Allt stängs.');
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
