// Lägger in det som ska finnas från början i en databas och en filmapp på den egna datorn: borden, bakgrunderna med rummen
// och en låst stillbildsscen. Går att köra flera gånger.
//   node tjanster/dealerworker/jobb/startinnehall.ts --filer <mapp utanför repot> --konto <Scoutkontots id> [--bilder <mapp>]
//
// Adressen står i SCOUT_STUDIO_ADRESS och skrivs aldrig ut. Certifikatet läser Node själv ur NODE_EXTRA_CA_CERTS, och
// SCOUT_RUMSBILDER är reserv för --bilder. Kommandot når aldrig molnet: där skulle raderna peka på filer som inte finns.
import { isAbsolute, relative, resolve } from 'node:path';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { type Databaspool, kravSchema, provaAdress, SakertFel, saktDatabasfel, skapaPool, transaktion } from '@scout/grund-databas';
import type { BlobKlient } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { type Rum, RUMMEN } from '@scout/innehall-bakgrunder/rummen';
import { laggInFasta, laggInRummen } from './startinnehall/bakgrunder.ts';
import { laggInBord } from './startinnehall/bord.ts';
import { Stopp } from './startinnehall/rad.ts';
import { laggInScen } from './startinnehall/scener.ts';

const SA_HAR = 'Skriv: node tjanster/dealerworker/jobb/startinnehall.ts --filer <mapp utanför repot> --konto <Scoutkontots id> [--bilder <mapp>]';
const EGNA_DATORN = ['localhost', '127.0.0.1'];
/** Tabellerna, scenytan och raderingens spärr. */
const SCHEMA = [1, 60, 66];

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
  const fasta = await transaktion(pool, async (tx) => [...(await laggInBord(tx)), ...(await laggInFasta(tx)), ...(await laggInScen(tx, skapadAv))]);
  return [...fasta, ...(await laggInRummen({ pool, klient, bilder, rum }))];
}

type Kommandoval = { filer: string; konto: string; bilder: string | null; adress: string };

/** Prövar allt som går att pröva utan databasen. */
function lasVal(argument: string[], miljo: NodeJS.ProcessEnv): Kommandoval {
  let varden: { filer?: string; konto?: string; bilder?: string };
  try {
    const text = { type: 'string' } as const;
    varden = parseArgs({ args: argument, options: { filer: text, konto: text, bilder: text } }).values;
  } catch {
    throw new Stopp(SA_HAR);
  }
  const { filer, konto } = varden;
  if (!filer || !konto) throw new Stopp(SA_HAR);
  if (miljo['NODE_ENV'] === 'production') throw new Stopp('Kommandot är bara för den egna datorn och körs aldrig i produktionen.');
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(konto)) throw new Stopp('Kontots id har fel form.');
  const fran = relative(resolve(import.meta.dirname, '../../..'), resolve(filer));
  if (!isAbsolute(fran) && !/^\.\.(?:[\\/]|$)/.test(fran)) throw new Stopp('Mappen för filer ligger i repot. Bilder läggs aldrig i Git. Välj en mapp utanför.');
  return { filer, konto, bilder: varden.bilder || miljo['SCOUT_RUMSBILDER'] || null, adress: lasAdress(miljo['SCOUT_STUDIO_ADRESS']) };
}

function lasAdress(adress: string | undefined): string {
  if (!adress) throw new Stopp('Miljövariabeln SCOUT_STUDIO_ADRESS saknas.');
  let delar: ReturnType<typeof provaAdress>;
  try {
    delar = provaAdress(adress);
  } catch (fel) {
    // Texterna i provaAdress säger vad som är fel och bär aldrig adressen.
    throw new Stopp((fel as Error).message);
  }
  if (!EGNA_DATORN.includes(delar.vard)) throw new Stopp('Databasen ligger inte på den egna datorn. Värden ska vara localhost eller 127.0.0.1.');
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
  const { filer, konto, bilder, adress } = lasVal(argument, miljo);
  const klient = skapaLokalKlient(filer);
  const pool = skapaPool({ adress, max: 1, namn: 'scout-startinnehall' });
  try {
    await kravSchema(pool, SCHEMA);
    for (const rad of await laggInStartinnehall({ pool, klient, bilder, skapadAv: konto })) console.log(rad);
  } finally {
    await pool.end();
  }
}

if (import.meta.main) {
  try {
    await kor(process.argv.slice(2), process.env);
  } catch (fel) {
    console.error(felrad(fel));
    process.exitCode = 1;
  }
}
