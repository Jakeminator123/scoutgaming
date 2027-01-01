// Dealerworkerns miljö. Värdena kommer in som argument, och bara grinden, modelltjänsten och rörelsepaketets mapp läser processens egen
// miljö som förval. Här läses aldrig en fil, och ett fel bär aldrig ett värde.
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

/** Var filerna ligger. Lokalt i en mapp på den egna datorn, och i produktionen hos leverantören med en nyckel per lager. */
export type Filval =
  | { readonly slag: 'lokalt'; readonly filmapp: string }
  | { readonly slag: 'molnet'; readonly privatNyckel: string; readonly publikNyckel: string; readonly publikVard: string };

/** Samma form som NYCKELFORM i grund/filer/blob.ts. Den första gruppen är lagrets id. */
const NYCKEL = /^vercel_blob_rw_([a-zA-Z0-9]+)_\S+$/;
/**
 * Leverantörens paket läser de här på egen hand. En av dem är en nyckel som det tar till själv, och en annan skickar nycklarna och
 * filerna till en annan värd. Paketets lista växer, så början på namnet avgör.
 */
const PAKETETS = /^(?:(?:NEXT_PUBLIC_)?VERCEL_BLOB_|BLOB_|(?:NEXT_PUBLIC_)?DEBUG$)/;

/** Sant också när de är samma mapp. */
function liggerI(mapp: string, yttre: string): boolean {
  const vag = relative(yttre, mapp);
  return !isAbsolute(vag) && vag !== '..' && !vag.startsWith(`..${sep}`);
}

/** En full sökväg som ligger utanför repot. */
function provaMapp(namn: string, varde: string): string {
  if (!FULL.test(varde)) throw new Startfel('miljo', `${namn} är inte en full sökväg.`);
  const mapp = resolve(varde);
  if (liggerI(mapp, REPOT)) throw new Startfel('miljo', `${namn} ligger i repot. Välj en mapp utanför.`);
  return mapp;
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

/**
 * Mappen med det uppackade rörelsepaketet, bara på den egna datorn. Null när den inte är satt, och då läses spåren ur det privata
 * lagret. Läses när rörelser ska räknas ut. Starten prövar bara formen.
 */
export function rorelsemapp(miljo: NodeJS.ProcessEnv = process.env): string | null {
  const varde = miljo.DEALERWORKER_RORELSEPAKET;
  return varde?.trim() ? provaMapp('DEALERWORKER_RORELSEPAKET', varde) : null;
}

/** Molnets fyra variabler. Allt annat som kan peka ut ett lager nekas, så att bara de avgör var filerna ligger. */
function lasMolnet(miljo: NodeJS.ProcessEnv, las: (namn: string) => string): Filval {
  const lasNyckel = (namn: string): { nyckel: string; lager: string } => {
    const nyckel = las(namn);
    const lager = NYCKEL.exec(nyckel)?.[1];
    if (!lager) throw new Startfel('miljo', `${namn} är inte en nyckel till ett av leverantörens lager.`);
    return { nyckel, lager: lager.toLowerCase() };
  };
  /** Värden säger vilket lager som menas. Utan den ser en nyckel till ett annat projekts lager hel ut, och där är varje fil borta. */
  const lasVard = (namn: string, nyckelnamn: string, nyckelns: string): string => {
    const vard = las(namn);
    if (vard !== nyckelns) throw new Startfel('miljo', `${namn} är inte värden till lagret som ${nyckelnamn} hör till. Skriv den utan https:// och med små bokstäver.`);
    return vard;
  };

  for (const [namn, varde] of Object.entries(miljo)) {
    if (varde !== undefined && PAKETETS.test(namn)) throw new Startfel('miljo', `${namn} läses av leverantörens paket och får inte vara satt, inte heller tom. Ta bort den.`);
  }
  for (const namn of ['DEALERWORKER_FILMAPP', 'DEALERWORKER_RORELSEPAKET']) {
    if (miljo[namn] !== undefined) throw new Startfel('miljo', `${namn} gäller bara på den egna datorn och får inte vara satt i produktionen. Ta bort den.`);
  }
  const privat = lasNyckel('DEALERWORKER_PRIVAT_NYCKEL');
  const publik = lasNyckel('DEALERWORKER_PUBLIK_NYCKEL');
  if (privat.lager === publik.lager) {
    throw new Startfel('miljo', 'DEALERWORKER_PRIVAT_NYCKEL och DEALERWORKER_PUBLIK_NYCKEL hör till samma lager. Välj en nyckel per lager.');
  }
  // Den privata värden används bara här: lagret når filerna med nyckeln.
  lasVard('DEALERWORKER_PRIVAT_VARD', 'DEALERWORKER_PRIVAT_NYCKEL', `${privat.lager}.private.blob.vercel-storage.com`);
  const publikVard = lasVard('DEALERWORKER_PUBLIK_VARD', 'DEALERWORKER_PUBLIK_NYCKEL', `${publik.lager}.public.blob.vercel-storage.com`);
  return { slag: 'molnet', privatNyckel: privat.nyckel, publikNyckel: publik.nyckel, publikVard };
}

/** Bara NODE_ENV=production ger molnets lager. Annars läses aldrig molnets variabler. */
export function lasMiljo(miljo: NodeJS.ProcessEnv): { databas: string; mapp: string; filer: Filval } {
  const las = (namn: string): string => {
    const varde = miljo[namn];
    if (!varde?.trim()) throw new Startfel('miljo', `${namn} saknas.`);
    return varde;
  };
  const lasMapp = (namn: string): string => provaMapp(namn, las(namn));

  const databas = las('DEALERWORKER_DATABAS_URL');
  try {
    provaAdress(databas);
  } catch {
    throw new Startfel('miljo', 'DEALERWORKER_DATABAS_URL är inte en adress till databasen med roll, lösenord och sslmode=verify-full.');
  }
  const mapp = lasMapp('DEALERWORKER_MAPP');
  if (miljo.NODE_ENV === 'production') return { databas, mapp, filer: lasMolnet(miljo, las) };
  const filmapp = lasMapp('DEALERWORKER_FILMAPP');
  if (liggerI(mapp, filmapp) || liggerI(filmapp, mapp)) {
    throw new Startfel('miljo', 'DEALERWORKER_MAPP och DEALERWORKER_FILMAPP ligger i varandra. Välj två skilda mappar.');
  }
  // Jobbet kan bara svara med en kod. Här syns det vilken variabel som är fel.
  rorelsemapp(miljo);
  return { databas, mapp, filer: { slag: 'lokalt', filmapp } };
}
