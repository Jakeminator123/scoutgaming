// Programmet: prövar miljön, databasen och mappen, och kör slingan tills någon säger stopp. Slingan tömmer det som blev kvar
// efter ett tidigare program innan den hämtar sitt första jobb.
import { mkdir } from 'node:fs/promises';
import process from 'node:process';
import { databasensTid, type Databaspool, kravRoll, kravSchema, Lagringsfel, saktDatabasfel, skapaPool } from '@scout/grund-databas';
import { skapaPrivatLager } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { skapaLogg } from './logg.ts';
import { oppnaMappar } from './mapp.ts';
import type { Omvarld } from './forsok.ts';
import { lasMiljo, Startfel } from './miljo.ts';
import { skapaSlinga, type Slinga } from './slinga.ts';
import type { Jobbkoder, Loggkod, Mappar } from './typer.ts';

/** Filerna i schema/ som dealerworkern bygger på: grunden och beställningen. */
const SCHEMA = [1, 61];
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

async function provaDatabasen(db: Databaspool): Promise<void> {
  try {
    await kravRoll(db, 'dealerworker');
    await kravSchema(db, SCHEMA);
    const fore = new Date();
    kravKlocka(await databasensTid(db), fore, new Date());
  } catch (fel) {
    throw fel instanceof Startfel ? fel : saktDatabasfel(fel);
  }
}

/** Fillagret på den egna datorn. Varje försök får sitt eget, så att det hämtade töms med jobbets mapp. */
async function oppnaLagret(filmapp: string): Promise<Omvarld['privat']> {
  await mkdir(filmapp, { recursive: true });
  const klient = skapaLokalKlient(filmapp);
  return (cacheMapp) => skapaPrivatLager({ klient: async () => klient, nyckel: () => 'lokal', cacheMapp });
}

/** Bara texter som är skrivna här eller i grund/databas visas. Alla andra fel kan bära en sökväg eller en adress. */
const skalet = (fel: unknown): { kod: Loggkod; text: string } =>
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
    let privat: Omvarld['privat'];
    try {
      mappar = await oppnaMappar(mapp);
      privat = await oppnaLagret(filmapp);
    } catch (fel) {
      // Diskens eget fel bär sökvägen.
      throw fel instanceof Startfel ? fel : new Startfel('lagring', 'DEALERWORKER_MAPP eller DEALERWORKER_FILMAPP går inte att skriva i.');
    }
    if (skal) return;
    slinga = skapaSlinga({ db, jobbkoder, mappar, privat, logg });
    logg('startad');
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
