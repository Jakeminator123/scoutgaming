// Allt på den egna datorn: node prov/klick/start.ts [--med-spel] [--egen-docka] [--utan-bygge] [--filer <mapp>] [--bilder <mapp>] [--docka <mapp>] [--port <nr>] [--film <mapp>] [--paket <mapp>]
// Bygger webben och studion, startar en egen databas med två provkonton, spelservern och realtidskanalen, och öppnar allt
// bakom en adress. Rör aldrig molnet.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { lasFilmmapp } from '@scout/tjanster-dealerworker/filma';
import { lasDockfiler } from '@scout/tjanster-dealerworker/jobb/dockan';
import { taPort } from './provsida.ts';
import { medBilderna } from './startprogram/bilderna.ts';
import { brevtext, type LokaltBrev, skapaBrevlada } from './startprogram/brevladan.ts';
import { taBygget } from './startprogram/bygget.ts';
import { startaDatabas } from './startprogram/databasen.ts';
import { DEALERBORDET, laggUtDealerbordet } from './startprogram/dealerbordet.ts';
import { startaDealerworker } from './startprogram/dealerworker.ts';
import { geEgnaScener } from './startprogram/egna-scener.ts';
import { type LokalaFiler, medFiler, oppnaFiler, oppnaMapp } from './startprogram/filerna.ts';
import { oppnaFillagret } from './startprogram/fillagret.ts';
import { DEN_FILMADE_DOCKAN, FILMBORDET, laggUtFilmbordet } from './startprogram/filmbordet.ts';
import { FILMDEALER, laggInFilmdealern, laggInProvtagningen } from './startprogram/filmdealern.ts';
import { type Startval, taVarden } from './startprogram/flaggor.ts';
import { lasRegler, skapaFordelare, skapaUppgradering } from './startprogram/fordelare.ts';
import { startaKanalen } from './startprogram/kanalen.ts';
import { LANGSTA_VANTAN, vantaPaKlar } from './startprogram/klar.ts';
import { PROVBOLAG, skapaProvkonton } from './startprogram/konton.ts';
import { laggInKartdockan } from './startprogram/kartdocka.ts';
import { medPool } from './startprogram/konton.ts';
import { laggInProvklipp } from './startprogram/provklipp.ts';
import { laggInRorelseprovet } from './startprogram/rorelseprovet.ts';
import { geRumsscener } from './startprogram/rumsscener.ts';
import { laggUtSpelen } from './startprogram/spelen.ts';
import { startaSpelservern } from './startprogram/spelservern.ts';
import { personerTasEmot, startaStudion } from './startprogram/studion.ts';
import type { Databas, Kanal, Koppling, Spelserver, Startat, Webb } from './startprogram/typer.ts';
import { startaWebben } from './startprogram/webben.ts';

const PORTAR = [4440, 4441, 4442, 4443, 4444];
/** Allt som kan sluta av sig självt, som det står i ett fel. */
const DELARNA = 'Webben, studion, spelservern, dealerworkern eller databasen';
/** Fördelarens port, eller flera att välja bland. Den första lediga tas, och de andra delarna tar de fyra närmast efter den. */
type Portval = { port?: number | readonly number[] | undefined };

/**
 * Webben bakom fördelaren, och studion bakom webben. Saknas studions databasadress startas varken den eller dess fillager,
 * och webben får inte veta var den ligger. Saknas spelserverns startas varken den eller realtidskanalen, och spel saknas i
 * svaret. filmapp är fillagrets mapp, för dealerworkern. taEmot får breven från webbens process. Varje steg läggs i attStanga så
 * snart det är igång, så att den som ropar kan stänga allt.
 */
export async function oppnaWebben(
  databas: Pick<Databas, 'webb' | 'ca'> & Partial<Pick<Databas, 'studio' | 'spelserver'>>,
  attStanga: (() => Promise<void>)[],
  val: { filer?: LokalaFiler; taEmot?: (ra: unknown) => void } & Portval = {},
): Promise<{ adress: string; ytor: readonly Webb[]; filmapp: string | undefined; spel?: { spelserver: Spelserver; kanal: Kanal } }> {
  const portar = new Map<string, number>();
  const regler = lasRegler(JSON.parse(await readFile(join(import.meta.dirname, '../../vercel.json'), 'utf8')));
  const { port, filer = await oppnaFiler(), taEmot } = val;
  const egna = port === undefined ? undefined : [port].flat();
  const uppgradering = skapaUppgradering(regler, portar);
  const lager = databas.studio === undefined ? undefined : await oppnaFillagret();
  // Före fördelaren, så att lagret stängs efter den och dess anslutningar.
  if (lager) attStanga.push(lager.stang);
  const svara = medFiler(skapaFordelare(regler, portar), filer);
  const fordelare = await taPort(lager?.framfor(medBilderna(svara, filer, lager.nyckel), filer) ?? svara, ['127.0.0.1'], egna ?? PORTAR, uppgradering.ta);
  const efter = (steg: number): number | undefined => egna && fordelare.port + steg;
  // Fördelaren stänger inte förrän varje öppen anslutning är bruten.
  attStanga.push(fordelare.stang, async () => uppgradering.stang());
  const adress = `http://localhost:${fordelare.port}`;

  const ytor: Webb[] = [];
  const igang = (yta: Webb): Webb => {
    attStanga.push(yta.stang);
    ytor.push(yta);
    return yta;
  };
  const studio = databas.studio === undefined || !lager ? undefined : igang(await startaStudion({
    adress, databas: databas.studio, nyckel: lager.nyckel, spar: filer.spar, ca: databas.ca, port: efter(2),
  }));
  let koppling: Koppling | undefined;
  let spel: { spelserver: Spelserver; kanal: Kanal } | undefined;
  if (databas.spelserver !== undefined) {
    const lika = { publik: adress, hemlighet: randomBytes(32).toString('base64url') };
    const spelserver = await startaSpelservern({
      ...lika, databas: databas.spelserver, ca: databas.ca, portar: egna && [fordelare.port + 3],
    });
    attStanga.push(spelserver.stang);
    koppling = { ...lika, spelserver: spelserver.adress };
    const kanal = await startaKanalen(koppling, egna && [fordelare.port + 4]);
    attStanga.push(kanal.stang);
    portar.set('realtidskanal', kanal.port);
    spel = { spelserver, kanal };
  }
  const webb = igang(await startaWebben({
    adress, databas: databas.webb, ca: databas.ca, studio: studio && `http://localhost:${studio.port}`, koppling, port: efter(1),
    taEmot,
  }));
  portar.set('webb', webb.port);
  return { adress, ytor, filmapp: lager?.mapp, ...(spel && { spel }) };
}

/**
 * Klar när hälsan säger klar: true. Går något fel stängs det som redan är startat, och felet kastas.
 * medSpel fyller lobbyn med påhittade spelbord, lägger ut Dealerbordet med dockan ur docka eller provdockan, ger Provbolaget
 * scener till Nytt spel och lägger in en filmdealer i studions tagningsplan och två klipp att granska på kartan. Studions karta
 * visar samma docka, också utan medSpel. film är mappen med den filmade dockan, som blir en filmdealer i studions scen och delar vid
 * Filmbordet. Den kräver medSpel. egenDocka lägger in en egen docka på kartan, där ett klipp går att beställa, och kräver också
 * medSpel. avbryt stoppar starten mellan två steg. visaBrev får länken till ett nytt lösenord. Utan den
 * skrivs länken aldrig ut, och den ligger bara i breven: så hamnar den aldrig i loggen från CI. paket är mappen med rörelsepaketet,
 * och bara dealerworkern får veta den. filmapp i svaret är studions fillager, som försvinner när allt stängs.
 */
export async function startaAllt(
  val: { bygg?: boolean; medSpel?: boolean; egenDocka?: boolean; avbryt?: AbortSignal; visaBrev?: (brev: LokaltBrev) => void } & Omit<Startval, 'port'> & Portval = {},
): Promise<Startat & { filmapp: string }> {
  const { bygg = true, medSpel = false, egenDocka = false, avbryt, visaBrev, port, film, paket, ...mappar } = val;
  if (film !== undefined && !medSpel) throw new Error(FILM_UTAN_SPEL);
  if (egenDocka && !medSpel) throw new Error(DOCKA_UTAN_SPEL);
  // Före bygget: en mapp som saknas eller inte duger ska sägas på en gång.
  const filer = await oppnaFiler(mappar);
  const dockmapp = mappar.docka === undefined ? undefined : await oppnaMapp(mappar.docka, '--docka');
  // Kartan nöjer sig med de rörelser som finns. Dealerbordet kräver hela mappen, med samma prövning som när dockan läggs in.
  if (medSpel && dockmapp !== undefined) await lasDockfiler(dockmapp);
  const filmmapp = film === undefined ? undefined : await oppnaMapp(film, '--film');
  if (filmmapp !== undefined) await lasFilmmapp(filmmapp);
  const paketmapp = paket === undefined ? undefined : await oppnaMapp(paket, '--paket');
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
    // Först i listan, alltså sist av allt som stängs.
    attStanga.push(await taBygget({ bygg, avbryt }));
    avbryt?.throwIfAborted();

    const databas = await startaDatabas();
    attStanga.push(databas.stang);
    avbryt?.throwIfAborted();
    const konton = await skapaProvkonton(databas);

    const { breven, taEmot } = skapaBrevlada(visaBrev);
    const { adress, ytor, filmapp, spel } = await oppnaWebben(databas, attStanga, { filer, port, taEmot });
    const { spelserver, kanal } = spel!;
    // Före dealerworkern: den som tar emot en docka bakar rörelseprovet. Med spelen kommer raderna med Dealerbordet.
    await laggInRorelseprovet(databas, { filmapp: filmapp!, medRader: !medSpel });
    // Efter webben i listan, så att den stängs före fillagret som den läser.
    const dealerworker = await startaDealerworker({ databas: databas.dealerworker, ca: databas.ca, filmapp, paket: paketmapp });
    attStanga.push(dealerworker.stang);

    const slut = Promise.race([...ytor.map((yta) => yta.slut), spelserver.slut, databas.slut, dealerworker.slut]);
    const sluta = new AbortController();
    try {
      await Promise.race([
        vantaPaKlar(
          `${adress}/api/halsa`, AbortSignal.any([sluta.signal, AbortSignal.timeout(LANGSTA_VANTAN), ...(avbryt ? [avbryt] : [])]), 'Webben',
        ),
        slut.then(() => Promise.reject(new Error(`${DELARNA} avslutades under starten.`))),
      ]);
    } finally {
      sluta.abort();
    }
    const { migrator, webb, studio, spelserver: spelserverns, ca } = databas;
    const igang = { adress, konton, filer, databas: { migrator, webb, studio, spelserver: spelserverns, ca } };
    if (medSpel) {
      await laggUtSpelen(igang);
      // Före de egna scenerna: den som bolaget får sist är förvald i Nytt spel.
      await laggUtDealerbordet(igang, { docka: dockmapp, film: filmmapp });
      if (filmmapp !== undefined) await laggUtFilmbordet(igang, DEN_FILMADE_DOCKAN);
      await geEgnaScener({ databas: igang.databas, bolag: PROVBOLAG.slug });
      await laggInFilmdealern(igang);
      await laggInProvklipp(igang);
      if (egenDocka) await medPool(databas.studio, databas.ca, async (pool) => void (await laggInKartdockan(pool)));
    }
    avbryt?.throwIfAborted();
    return { ...igang, filmapp: filmapp!, ytor, dealerworker, spelserver, kanal, breven, slut, stang };
  } catch (fel) {
    await stang().catch((orsak: unknown) => console.error(orsak));
    throw fel;
  }
}

/** Filmdealern läggs in ihop med Dealerbordets docka. */
const FILM_UTAN_SPEL = 'Flaggan --film går bara ihop med --med-spel.';
/** Kartdockan får rörelserna ur listan som läggs in med Dealerbordet. */
const DOCKA_UTAN_SPEL = 'Flaggan --egen-docka går bara ihop med --med-spel.';

export type Flaggor = { bygg: boolean; medSpel: boolean; egenDocka?: true } & Startval;

/** Kastar vid en flagga som inte finns eller saknar sitt värde. */
export function lasFlaggor(alla: readonly string[]): Flaggor {
  const { ovriga: flaggor, val } = taVarden(alla);
  const okand = flaggor.find((flagga) => flagga !== '--utan-bygge' && flagga !== '--med-spel' && flagga !== '--egen-docka');
  if (okand !== undefined) throw new Error(`Flaggan ${okand} finns inte. Välj bland --filer, --bilder, --docka, --port, --film, --paket, --egen-docka, --med-spel och --utan-bygge.`);
  if (val.film !== undefined && !flaggor.includes('--med-spel')) throw new Error(FILM_UTAN_SPEL);
  const egenDocka = flaggor.includes('--egen-docka');
  if (egenDocka && !flaggor.includes('--med-spel')) throw new Error(DOCKA_UTAN_SPEL);
  return { bygg: !flaggor.includes('--utan-bygge'), medSpel: flaggor.includes('--med-spel'), ...(egenDocka && { egenDocka }), ...val };
}

/**
 * Det som skrivs ut när allt är igång: vart man går, kontona och hur Glömt lösenordet provas. Demospelet har spelbord men inget
 * Dealerbord. Filmbordet finns bara med --film.
 */
export function besked(
  { adress, konton, filer }: Pick<Startat, 'adress' | 'konton'> & { filer: Pick<LokalaFiler, 'provbord' | 'provrum' | 'provdocka'> },
  medSpel: boolean,
  dealerbordet = medSpel,
  filmbordet = false,
): string {
  return [
    `\nÖppna: ${adress}`,
    `Lobbyn: ${adress}/lobby`,
    `${PROVBOLAG.namn}s egen lobby: ${adress}/${PROVBOLAG.slug}`,
    ...(medSpel ? [] : ['Båda är tomma. Starta med --med-spel för att se dem med spelbord.']),
    ...(dealerbordet ? [`${DEALERBORDET.namn}, med dealern: ${adress}/${PROVBOLAG.slug}/blackjack/${DEALERBORDET.adress}`] : []),
    ...(filmbordet ? [`${FILMBORDET.namn}, med dealern på film: ${adress}/${PROVBOLAG.slug}/blackjack/${FILMBORDET.adress}`] : []),
    `Studions scen: ${adress}/studio/4-gra-studio`,
    `Studions karta: ${adress}/studio/3-rorelser`,
    ...(filer.provbord ? ['Bordet är ett enkelt provbord. Starta med --filer <mapp med bord.glb> för att se det riktiga.'] : []),
    ...(filer.provrum ? ['Rummen är ritade provrum. Starta med --bilder <mapp med rummens bilder> för att se de riktiga.'] : []),
    ...(filer.provdocka ? [`${dealerbordet ? 'Dealern vid Dealerbordet och dockan på kartan' : 'Dockan på kartan'} är en enkel provdocka. Starta med --docka <mapp med den lätta dockan och de bakade filerna> för att se den riktiga.`] : []),
    '',
    ...konton.map(({ namn, losenord, vad }) => `${vad}\n  Användarnamn: ${namn}\n  Lösenord: ${losenord}`),
    '\nGlömt lösenordet provar du med bolagets användarnamn. Länken skrivs ut här, och inget mejl skickas.',
    'Scouts provkonto har ingen e-postadress och får därför ingen länk.',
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
    console.log(bygg ? 'Bygger webben och studion och startar databasen. Det tar någon minut …' : 'Startar databasen, studion, spelservern och webben …');
    const visaBrev = (brev: LokaltBrev): void => console.log(brevtext(brev));
    const { slut, stang, ...igang } = await startaAllt({ ...val, bygg, medSpel, avbryt: avbrott.signal, visaBrev });
    let provtagning = false;
    // Inte i startaAllt: proven räknar Provbolagets scener, och de ska gå utan FFmpeg.
    try {
      if (medSpel) await geRumsscener(igang, { slug: PROVBOLAG.slug });
      if (medSpel) provtagning = await laggInProvtagningen(igang, igang);
    } catch (fel) {
      await stang().catch((orsak: unknown) => console.error(orsak));
      throw fel;
    }
    console.log(besked(igang, medSpel, medSpel, val.film !== undefined));
    if (val.film !== undefined) console.log(`${DEN_FILMADE_DOCKAN} finns också i studions scen, under Film.`);
    if (medSpel) {
      console.log(provtagning
        ? `En tagning att göra klipp av, strax: ${igang.adress}/studio/3-rorelser/tagning?dealer=${FILMDEALER.id}`
        : `FFmpeg finns inte på datorn, så ${FILMDEALER.namn} får ingen tagning att göra klipp av.`);
    }
    if (personerTasEmot()) console.log('Studion tar emot filer med en verklig person: PERSONFILER_OPPNA är ja.');
    await Promise.race([avbrutet, slut]);
    if (!avbrott.signal.aborted) console.error(`${DELARNA} avslutades. Allt stängs.`);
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
