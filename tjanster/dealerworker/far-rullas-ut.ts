// Kommandot som utrullningen kör före bytet till en ny version: node far-rullas-ut.ts, utan flaggor och med tjänstens miljö.
// Det skriver inget i databasen och rör aldrig disken. Slutkoderna står under Utrullningen i LAS-MIG.md.
import process from 'node:process';
import { type Databaspool, skapaPool } from '@scout/grund-databas';
import { farRullasUt } from '@scout/grund-jobb';
import { inom } from './forsok.ts';
import { lasMiljo } from './miljo.ts';
import { LANGSTA_SVAR, provaDatabasen, skalet } from './program.ts';

/** 0: ja. 2: nej, ett betalt jobb hindrar. 1: det gick inte att fråga. Raden bär aldrig ett id, en adress eller ett värde. */
export type Besked = { slutkod: 0 | 1 | 2; rad: string };

/** Så länge väntar slutet på att databasen släpper anslutningarna. */
const LANGSTA_STANGNING = 5_000;

/**
 * Prövar det som den nya versionen själv kräver för att starta, och frågar sedan kön. Så tar en version som inte kan starta aldrig
 * över. Allt som inte är ett tydligt ja är ett nej.
 */
export async function provaBytet(miljo: NodeJS.ProcessEnv): Promise<Besked> {
  let db: Databaspool | undefined;
  try {
    db = skapaPool({ adress: lasMiljo(miljo).databas, namn: 'dealerworker', svarMs: LANGSTA_SVAR });
    await provaDatabasen(db);
    const { ja, skal } = await farRullasUt(db);
    return ja
      ? { slutkod: 0, rad: 'Inget betalt jobb pågår eller väntar. Den nya versionen får ta över.' }
      : { slutkod: 2, rad: skal ?? 'Kön säger nej till bytet.' };
  } catch (fel) {
    return { slutkod: 1, rad: `Det gick inte att pröva bytet: ${skalet(fel).text}` };
  } finally {
    // Svaret är redan givet, så en stängning som hänger ändrar inget.
    if (db) await inom(db.end(), LANGSTA_STANGNING).catch(() => {});
  }
}

if (import.meta.main) {
  const { slutkod, rad } = await provaBytet(process.env);
  // Processen avslutas direkt efteråt, så raden måste ha gått iväg först.
  await new Promise<void>((klar) => void (slutkod === 0 ? process.stdout : process.stderr).write(`${rad}\n`, () => klar()));
  process.exit(slutkod);
}
