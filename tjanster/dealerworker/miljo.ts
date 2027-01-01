// Dealerworkerns miljö. Värdena kommer in som argument, och bara grinden och modelltjänsten läser processens egen miljö som förval. Här läses
// aldrig en fil, och ett fel bär aldrig ett värde.
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { provaAdress } from '@scout/grund-databas';
import type { Loggkod } from './typer.ts';

const REPOT = resolve(import.meta.dirname, '../..');
/** Windows godtar också \mapp, som pekar på den enhet man råkar stå på. */
const FULL = process.platform === 'win32' ? /^[A-Za-z]:[\\/]/ : /^\//;

/** Programmet får inte starta. Texten är skriven här och får visas: den nämner variabeln men aldrig värdet. */
export class Startfel extends Error {
  override readonly name = 'Startfel';
  readonly kod: Loggkod;

  constructor(kod: Loggkod, text: string) {
    super(text);
    this.kod = kod;
  }
}

/** Sant också när de är samma mapp. */
function liggerI(mapp: string, yttre: string): boolean {
  const vag = relative(yttre, mapp);
  return !isAbsolute(vag) && vag !== '..' && !vag.startsWith(`..${sep}`);
}

/**
 * Grinden för filer med en verklig person: samma variabel och samma regel som i studion. Bara exakt ja öppnar. Den sätts aldrig
 * i en fil i repot.
 */
export const personfilerOppna = (miljo: NodeJS.ProcessEnv = process.env): boolean => miljo.PERSONFILER_OPPNA === 'ja';

/** Modelltjänstens adress och nyckel. De ges bara till kopplingen, och skrivs aldrig i ett fel eller en logg. */
export type Modellatkomst = { readonly adress: string; readonly nyckel: string };

/** Båda värdena, eller null när något saknas. Läses när ett köp ska göras, aldrig i starten: utan dem går allt utom köpen. */
export function modellatkomst(miljo: NodeJS.ProcessEnv = process.env): Modellatkomst | null {
  const adress = miljo.DEALERWORKER_MODELLTJANST_ADRESS?.trim();
  const nyckel = miljo.DEALERWORKER_MODELLTJANST_NYCKEL?.trim();
  return adress && nyckel ? { adress, nyckel } : null;
}

export function lasMiljo(miljo: NodeJS.ProcessEnv): { databas: string; mapp: string; filmapp: string } {
  const las = (namn: string): string => {
    const varde = miljo[namn];
    if (!varde?.trim()) throw new Startfel('miljo', `${namn} saknas.`);
    return varde;
  };
  const lasMapp = (namn: string): string => {
    const varde = las(namn);
    if (!FULL.test(varde)) throw new Startfel('miljo', `${namn} är inte en full sökväg.`);
    const mapp = resolve(varde);
    if (liggerI(mapp, REPOT)) throw new Startfel('miljo', `${namn} ligger i repot. Välj en mapp utanför.`);
    return mapp;
  };

  const databas = las('DEALERWORKER_DATABAS_URL');
  try {
    provaAdress(databas);
  } catch {
    throw new Startfel('miljo', 'DEALERWORKER_DATABAS_URL är inte en adress till databasen med roll, lösenord och sslmode=verify-full.');
  }
  const mapp = lasMapp('DEALERWORKER_MAPP');
  const filmapp = lasMapp('DEALERWORKER_FILMAPP');
  if (liggerI(mapp, filmapp) || liggerI(filmapp, mapp)) {
    throw new Startfel('miljo', 'DEALERWORKER_MAPP och DEALERWORKER_FILMAPP ligger i varandra. Välj två skilda mappar.');
  }
  return { databas, mapp, filmapp };
}
