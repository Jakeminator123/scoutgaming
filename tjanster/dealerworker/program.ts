// Programmet: prövar miljön, databasen och mappen, och kör slingan tills någon säger stopp. Slingan tömmer det som blev kvar
// efter ett tidigare program innan den hämtar sitt första jobb.
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { databasensTid, type Databaspool, kravRoll, kravSchema, Lagringsfel, provaAdress, saktDatabasfel, skapaPool } from '@scout/grund-databas';
import { FilFel, type PrivatLager, skapaPrivatLager, skapaPubliktLager } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { skapaLogg } from './logg.ts';
import { oppnaMappar } from './mapp.ts';
import type { Omvarld } from './forsok.ts';
import { lasMiljo, Startfel } from './miljo.ts';
import { skapaSlinga, type Slinga } from './slinga.ts';
import type { Jobbkoder, Loggkod, Mappar, Offentligt, Stadlager } from './typer.ts';

/** Filerna i schema/ som dealerworkern bygger på: grunden, uppladdningarna, beställningen, personen, raderingens spel, tagningarna, dockbyggena och raderingens utkast. */
const SCHEMA = [1, 31, 61, 62, 68, 69, 70, 71];
/** Databasens värd så som provaAdress ger den, alltså ::1 utan hakar. */
const EGEN_DATOR = new Set(['localhost', '127.0.0.1', '::1']);
/** Leasen är 300 s och tiden kommer från datorn. En klocka som går mer fel än så här kan ta ett jobb från en annan. */
const STORSTA_SKILLNAD = 60_000;
/**
 * Så länge får ett svar från databasen dröja, sedan är anslutningen tyst och byts ut. Mer än rollens 15 s för en sats. Två
 * sådana väntningar, satsen och dess ROLLBACK, ryms i avslutMs i forsok.ts.
 */
export const LANGSTA_SVAR = 18_000;
/** Så länge väntar slutet på att databasen släpper anslutningarna. */
const LANGSTA_STANGNING = 5_000;

/** fore och efter är datorns tid runt frågan, så att en långsam fråga inte räknas som en klocka som går fel. */
export function kravKlocka(databasens: Date, fore: Date, efter: Date): void {
  if (databasens.getTime() < fore.getTime() - STORSTA_SKILLNAD || databasens.getTime() > efter.getTime() + STORSTA_SKILLNAD) {
    throw new Startfel('klocka', 'Datorns klocka skiljer mer än 60 sekunder från databasens. Ställ klockan och starta igen.');
  }
}

export async function provaDatabasen(db: Databaspool): Promise<void> {
  try {
    await kravRoll(db, 'dealerworker');
    await kravSchema(db, SCHEMA);
    const fore = new Date();
    kravKlocka(await databasensTid(db), fore, new Date());
  } catch (fel) {
    throw fel instanceof Startfel ? fel : saktDatabasfel(fel);
  }
}

/**
 * Sant när databasen ligger på samma dator som den lokala filklienten. Mot en annan databas hade den lokala mappen svarat att
 * filen är borta, och raden hade sagt det för alltid medan filen låg kvar. Därför raderas ingen person då heller.
 */
export const farStada = (databas: string): boolean => EGEN_DATOR.has(provaAdress(databas).vard);

/**
 * Fillagren på den egna datorn. Varje försök får sitt eget privata lager, så att det hämtade töms med jobbets mapp. Städningen
 * har ett eget utanför jobb/, och dess cache är alltid tom: den hämtar inget.
 */
async function oppnaLagren(filmapp: string, mapp: string): Promise<{ privat: Omvarld['privat']; offentligt: Offentligt; stada: Stadlager }> {
  await mkdir(filmapp, { recursive: true });
  const klient = skapaLokalKlient(filmapp);
  const val = { klient: async () => klient, nyckel: () => 'lokal' };
  const privat = (cacheMapp: string): PrivatLager => skapaPrivatLager({ ...val, cacheMapp });
  const publikt = skapaPubliktLager(val);
  const offentligt: Offentligt = {
    publikt,
    async adressenNekar(sokvag, avbryt = new AbortController().signal) {
      try {
        return (await klient.head(sokvag, { nyckel: 'lokal', abortSignal: avbryt })) === null;
      } catch (orsak) {
        throw new FilFel('lagring', { orsak });
      }
    },
  };
  return { privat, offentligt, stada: { privat: privat(join(mapp, 'stadcache')), publikt } };
}

/** Bara texter som är skrivna här eller i grund/databas visas. Alla andra fel kan bära en sökväg eller en adress. */
export const skalet = (fel: unknown): { kod: Loggkod; text: string } =>
  fel instanceof Startfel || fel instanceof Lagringsfel
    ? { kod: fel.kod, text: fel.message === fel.kod ? `Databasen svarade ${fel.kod}.` : fel.message }
    : { kod: 'okant', text: 'Ett okänt fel.' };

/**
 * Kör tills någon säger stopp: Ctrl+C, SIGTERM, eller att programmet som startade processen försvinner. Svaret är
 * slutkoden, 0 efter ett stopp och 1 när starten nekades eller något gick sönder. Anroparen avslutar processen med den,
 * också när en jobbkod inte har slutat.
 */
export async function korDealerworker({ jobbkoder, miljo }: { jobbkoder: Jobbkoder; miljo: NodeJS.ProcessEnv }): Promise<0 | 1> {
  // console.log fäller aldrig processen när den som läste utdatan är borta.
  const logg = skapaLogg((rad) => console.log(rad));
  let slinga: Slinga | undefined;
  let skal: 'stopp' | 'krasch' | undefined;
  /** Bara för en krasch innan slingan finns. Sedan är det slingan som slutar. */
  const kraschIStarten = Promise.withResolvers<void>();
  const avsluta = (nytt: 'stopp' | 'krasch'): void => {
    if (skal !== 'krasch') skal = nytt;
    if (slinga) void slinga.stoppa(nytt);
    else if (nytt === 'krasch') kraschIStarten.resolve();
  };
  const stopp = (): void => avsluta('stopp');
  // Felet skrivs aldrig ut: det kan bära ett namn eller en adress.
  const krasch = (): void => {
    logg('krasch', { kod: 'okant' });
    avsluta('krasch');
  };
  // Lyssnarna ligger kvar tills processen är slut: ett andra Ctrl+C får inte avbryta tömningen.
  for (const handelse of ['SIGINT', 'SIGTERM', 'disconnect'] as const) process.on(handelse, stopp);
  process.on('uncaughtException', krasch);
  if (process.send && !process.connected) stopp();

  let db: Databaspool | undefined;
  let mappar: Mappar | undefined;
  const kor = async (): Promise<void> => {
    const { databas, mapp, filmapp } = lasMiljo(miljo);
    db = skapaPool({ adress: databas, namn: 'dealerworker', svarMs: LANGSTA_SVAR });
    await provaDatabasen(db);
    let lagren: Awaited<ReturnType<typeof oppnaLagren>>;
    try {
      mappar = await oppnaMappar(mapp);
      lagren = await oppnaLagren(filmapp, mapp);
    } catch (fel) {
      if (fel instanceof Startfel) throw fel;
      // Den lokala filklienten nekar i produktionen, och något annat lager har arbetaren inte än.
      if (fel instanceof FilFel && fel.kod === 'nekad') throw new Startfel('lagring', 'Den lokala filklienten körs inte i produktionen, och dealerworkern har inget annat lager än.');
      // Diskens eget fel bär sökvägen.
      throw new Startfel('lagring', 'DEALERWORKER_MAPP eller DEALERWORKER_FILMAPP går inte att skriva i.');
    }
    if (skal) return;
    const { stada: stadlager, ...forsokens } = lagren;
    const stada = farStada(databas) ? stadlager : null;
    const { 'radera-person': _, ...utanRadering } = jobbkoder;
    slinga = skapaSlinga({ db, jobbkoder: stada ? jobbkoder : utanRadering, mappar, ...forsokens, stada, logg });
    logg('startad');
    if (!stada) logg('stadning_avstangd');
    // Den som startade processen får veta att allt är klart. Har den försvunnit går det inte fram, och då är stoppet på väg.
    process.send?.('klar', () => {});
    await slinga.kor();
  };

  let foll = false;
  try {
    await Promise.race([kor(), kraschIStarten.promise]);
  } catch (fel) {
    foll = true;
    // Slingan har redan loggat varför den inte slutade i tid.
    if (!slinga) {
      const { kod, text } = skalet(fel);
      logg('start_nekad', { kod });
      console.error(`Dealerworkern startade inte: ${text}`);
    }
  }
  const klocka = AbortSignal.timeout(LANGSTA_STANGNING);
  await Promise.race([
    Promise.allSettled([mappar?.slapp(), db?.end()]),
    new Promise((klar) => klocka.addEventListener('abort', klar, { once: true })),
  ]);
  logg('stoppad');
  // Processen avslutas direkt efter svaret, så den sista raden måste ha gått iväg.
  await new Promise<void>((klar) => void process.stdout.write('', () => klar()));
  return foll || skal === 'krasch' ? 1 : 0;
}
