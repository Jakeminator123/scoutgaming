// Lägger in det som ska finnas från början: borden, bakgrunderna med rummen, riggen, en dealer, en låst stillbildsscen och tre
// låsta scener med en docka, när dockan är klar.
// Går att köra flera gånger.
//   node tjanster/dealerworker/jobb/startinnehall.ts --filer <mapp utanför repot> --konto <Scoutkontots id> [--bilder <mapp>]
//   node tjanster/dealerworker/jobb/startinnehall.ts --vard <värd> --databas <namn> --konto <Scoutkontots id>
//
// Den första raden gäller en databas och en filmapp på den egna datorn, aldrig molnet: där skulle rummens rader peka på filer
// som inte finns. Den andra gäller en databas som redan finns, också i molnet, och lägger bara in
// det som inte har någon fil i ett lager.
//
// Adressen står i SCOUT_STUDIO_ADRESS och skrivs aldrig ut. Certifikatet läser Node själv ur NODE_EXTRA_CA_CERTS, och
// SCOUT_RUMSBILDER är reserv för --bilder.
import { isAbsolute, relative, resolve } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import {
  databasensNamn, type Databaspool, kravRoll, kravSchema, provaAdress, SakertFel, saktDatabasfel, skapaPool, transaktion, type Tx,
} from '@scout/grund-databas';
import type { BlobKlient } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { type Rum, RUMMEN } from '@scout/innehall-bakgrunder/rummen';
import { laggInFasta, laggInRummen } from './startinnehall/bakgrunder.ts';
import { laggInBord } from './startinnehall/bord.ts';
import { laggInDealern } from './startinnehall/dealern.ts';
import { laggInDockscener } from './startinnehall/dockscener.ts';
import { Stopp } from './startinnehall/rad.ts';
import { laggInScen } from './startinnehall/scener.ts';

const SA_HAR = 'Skriv: node tjanster/dealerworker/jobb/startinnehall.ts --filer <mapp utanför repot> --konto <Scoutkontots id> [--bilder <mapp>]\n'
  + 'En databas som redan finns: node tjanster/dealerworker/jobb/startinnehall.ts --vard <värd> --databas <namn> --konto <Scoutkontots id>';
const EGNA_DATORN = ['localhost', '127.0.0.1'];
/** Tabellerna, scenytan och raderingens spärr. */
const SCHEMA = [1, 60, 66];

/** Det som inte skriver någon fil. Riggens fil ligger redan i repot. */
const laggInUtanFiler = async (tx: Tx, skapadAv: string): Promise<string[]> =>
  [...(await laggInBord(tx)), ...(await laggInFasta(tx)), ...(await laggInDealern(tx)), ...(await laggInScen(tx, skapadAv))];

/** Raderna som kommandot skriver ut. Poolen har rollen studio. */
export async function laggInStartinnehall(val: {
  pool: Databaspool;
  klient: BlobKlient;
  /** Mappen med rummens bilder, eller null när ingen är vald. */
  bilder: string | null;
  skapadAv: string;
  rum?: readonly Rum[];
}): Promise<readonly string[]> {
  const { pool, klient, bilder, skapadAv, rum = RUMMEN } = val;
  // Allt utan filer i en transaktion: med ett okänt konto läggs inget in.
  const fasta = await transaktion(pool, (tx) => laggInUtanFiler(tx, skapadAv));
  const rummen = await laggInRummen({ pool, klient, bilder, rum });
  // Sist, för scenerna pekar på rummen.
  return [...fasta, ...rummen, ...(await transaktion(pool, (tx) => laggInDockscener(tx, skapadAv)))];
}

/** Det som står efter --vard och --databas. */
type Mal = { vard: string; databas: string };

/**
 * En databas som redan finns: målet och raderna om det som inte har någon fil i ett lager. Databasen svarar själv på vilken
 * den är och vem som är inloggad, i samma transaktion som raderna skrivs i.
 */
export async function laggInIDatabasen({ pool, mal, skapadAv }: { pool: Databaspool; mal: Mal; skapadAv: string }): Promise<readonly string[]> {
  return transaktion(pool, async (tx) => {
    if ((await databasensNamn(tx)) !== mal.databas) throw new Stopp('Databasen svarar att den är en annan än den efter --databas. Inget lades in.');
    await kravRoll(tx, 'studio');
    await kravSchema(tx, SCHEMA);
    const fasta = await laggInUtanFiler(tx, skapadAv);
    // Rummen läggs inte in här, så scenerna med dockan väntar. De prövas i samma transaktion som resten.
    return [`Mål: värd ${mal.vard}, databas ${mal.databas}, roll studio`, ...fasta, ...(await laggInDockscener(tx, skapadAv))];
  });
}

type Flaggor = { filer?: string; konto?: string; bilder?: string; vard?: string; databas?: string };
/** mal är null på den egna datorn, där filerna också läggs in. */
type Kommandoval = { konto: string; adress: string } & ({ mal: Mal } | { mal: null; filer: string; bilder: string | null });

/** Prövar allt som går att pröva utan databasen. */
function lasVal(argument: string[], miljo: NodeJS.ProcessEnv): Kommandoval {
  let varden: Flaggor;
  try {
    const text = { type: 'string' } as const;
    varden = parseArgs({ args: argument, options: { filer: text, konto: text, bilder: text, vard: text, databas: text } }).values;
  } catch {
    throw new Stopp(SA_HAR);
  }
  const mal = lasMal(varden);
  const { filer = '', konto } = varden;
  if (!(mal || filer) || !konto) throw new Stopp(SA_HAR);
  if (miljo['NODE_ENV'] === 'production') throw new Stopp('Kommandot är bara för den egna datorn och körs aldrig i produktionen.');
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(konto)) throw new Stopp('Kontots id har fel form.');
  const adress = miljo['SCOUT_STUDIO_ADRESS'];
  if (mal) return { mal, konto, adress: lasAdress(adress, mal) };
  const fran = relative(resolve(import.meta.dirname, '../../..'), resolve(filer));
  if (!isAbsolute(fran) && !/^\.\.(?:[\\/]|$)/.test(fran)) throw new Stopp('Mappen för filer ligger i repot. Bilder läggs aldrig i Git. Välj en mapp utanför.');
  return { mal, filer, konto, bilder: varden.bilder || miljo['SCOUT_RUMSBILDER'] || null, adress: lasAdress(adress, mal) };
}

/** Målet anges en gång till bredvid adressen, så att ingen skriver i fel databas av misstag. */
function lasMal({ vard, databas, filer, bilder }: Flaggor): Mal | null {
  if (vard === undefined && databas === undefined) return null;
  if (vard === undefined || databas === undefined) throw new Stopp('--vard och --databas anges tillsammans.');
  if (filer !== undefined || bilder !== undefined) {
    throw new Stopp('--filer och --bilder gäller bara den egna datorn. I en databas som redan finns läggs inga rum och inga bilder in.');
  }
  return { vard, databas };
}

function lasAdress(adress: string | undefined, mal: Mal | null): string {
  if (!adress) throw new Stopp('Miljövariabeln SCOUT_STUDIO_ADRESS saknas.');
  let delar: ReturnType<typeof provaAdress>;
  try {
    delar = provaAdress(adress);
  } catch (fel) {
    // Texterna i provaAdress säger vad som är fel och bär aldrig adressen.
    throw new Stopp((fel as Error).message);
  }
  const egen = EGNA_DATORN.includes(delar.vard);
  if (!mal && !egen) throw new Stopp('Databasen ligger inte på den egna datorn. Värden ska vara localhost eller 127.0.0.1.');
  if (mal && delar.vard !== mal.vard) throw new Stopp('Värden i SCOUT_STUDIO_ADRESS är en annan än den efter --vard.');
  if (mal && delar.databas !== mal.databas) throw new Stopp('Databasen i SCOUT_STUDIO_ADRESS är en annan än den efter --databas.');
  if (!egen && new URL(adress).searchParams.get('sslmode') !== 'verify-full') {
    throw new Stopp('Adressen ska ha sslmode=verify-full när databasen inte ligger på den egna datorn.');
  }
  if (delar.roll !== 'studio') throw new Stopp('Adressen ska ha rollen studio.');
  return adress;
}

/** Bara egna meningar och fasta koder. Drivrutinens text kan bära värden ur frågan eller adressen. */
function felrad(fel: unknown): string {
  if (fel instanceof Stopp) return fel.message;
  if (fel instanceof SakertFel && !fel.message.includes(' ')) return `Det gick inte: ${fel.kod}`;
  if (fel instanceof SakertFel) return fel.message;
  const { kod, regel, cause } = saktDatabasfel(fel);
  if (regel === 'scenes_created_by_fkey') return 'Kontot finns inte i databasen. Inget lades in.';
  return `Det gick inte: ${[kod, regel, cause].filter((del) => typeof del === 'string').join(', ')}`;
}

async function kor(argument: string[], miljo: NodeJS.ProcessEnv): Promise<void> {
  const val = lasVal(argument, miljo);
  const { konto: skapadAv, adress } = val;
  // Ett svar som försvinner på vägen från molnet får inte hänga kommandot.
  const pool = skapaPool({ adress, max: 1, namn: 'scout-startinnehall', ...(val.mal && { svarMs: 60_000 }) });
  try {
    const rader = val.mal ? await laggInIDatabasen({ pool, mal: val.mal, skapadAv }) : await paEgnaDatorn(pool, val);
    for (const rad of rader) console.log(rad);
  } finally {
    await pool.end();
  }
}

async function paEgnaDatorn(pool: Databaspool, { filer, bilder, konto: skapadAv }: Extract<Kommandoval, { mal: null }>): Promise<readonly string[]> {
  const klient = skapaLokalKlient(filer);
  await kravSchema(pool, SCHEMA);
  return laggInStartinnehall({ pool, klient, bilder, skapadAv });
}

if (import.meta.main) {
  try {
    await kor(process.argv.slice(2), process.env);
  } catch (fel) {
    console.error(felrad(fel));
    process.exitCode = 1;
  }
}
