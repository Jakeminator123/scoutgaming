// Lägger in det som ska finnas från början: borden, bakgrunderna med rummen, riggen, en dealer, en låst stillbildsscen, dockan
// med sina rörelser, tre låsta scener med henne, och samma docka som filmdealer med en låst scen.
// Går att köra flera gånger.
//   node tjanster/dealerworker/jobb/startinnehall.ts --filer <mapp utanför repot> --konto <Scoutkontots id>
//     [--bilder <mapp>] [--docka <mapp>] [--godkann-dockan] [--film <mapp>] [--godkann-filmen] [--bord <bord.glb eller dess mapp>]
//   node tjanster/dealerworker/jobb/startinnehall.ts --vard <värd> --databas <namn> --konto <Scoutkontots id>
//     [--lager <det publika lagrets värd>], och efter --lager samma sex val
//
// Den första gäller en databas och en filmapp på den egna datorn. Den andra gäller en databas som redan finns, också i molnet.
// Utan --lager lägger den bara in det som inte har någon fil i ett lager. Med --lager läser den varje fil på dess publika
// adress innan raden skrivs, så att ingen rad pekar på en fil som inte finns. Den laddar aldrig upp något.
//
// --godkann-dockan skrivs först när någon har tittat på dockan, och --godkann-filmen när någon har sett filmerna. De godkänns i
// kontots namn.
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
import { laggInBordsfil, lasBordsfil } from './startinnehall/bordsfilen.ts';
import { laggInDealern } from './startinnehall/dealern.ts';
import { dockanUtanMapp, type Dockfiler, laggInDockan, lasDockfiler } from './startinnehall/dockan.ts';
import { laggInDockscener } from './startinnehall/dockscener.ts';
import { type Filmfiler, laggInFilmdealern, lasFilmfiler } from './startinnehall/filmdealern.ts';
import { type Lagerfil, skapaLaslager } from './startinnehall/lagret.ts';
import { Stopp } from './startinnehall/rad.ts';
import { laggInScen } from './startinnehall/scener.ts';

const SA_HAR = 'Skriv: node tjanster/dealerworker/jobb/startinnehall.ts --filer <mapp utanför repot> --konto <Scoutkontots id>'
  + ' [--bilder <mapp>] [--docka <mapp>] [--godkann-dockan] [--film <mapp>] [--godkann-filmen] [--bord <bord.glb eller dess mapp>]\n'
  + 'En databas som redan finns: node tjanster/dealerworker/jobb/startinnehall.ts --vard <värd> --databas <namn> --konto <Scoutkontots id>'
  + ' [--lager <det publika lagrets värd>], och efter --lager samma sex val';
const EGNA_DATORN = ['localhost', '127.0.0.1'];
/** Tabellerna, scenytan, personen och raderingens spärr. */
const SCHEMA = [1, 60, 62, 66];

/** Det som inte skriver någon fil. Riggens fil ligger redan i repot. */
const laggInUtanFiler = async (tx: Tx, skapadAv: string): Promise<string[]> =>
  [...(await laggInBord(tx)), ...(await laggInFasta(tx)), ...(await laggInDealern(tx)), ...(await laggInScen(tx, skapadAv))];

/** Mapparna och valet som bara finns ihop med ett lager. Null: ingen mapp är vald. */
type Medfiler = {
  bilder?: string | null; docka?: string | null; godkann?: boolean; rum?: readonly Rum[]; film?: string | null; godkannFilmen?: boolean;
  bord?: string | null;
};
type Lasta = { dockfiler: Dockfiler | null; filmfiler: Filmfiler | null; bordsfil: Lagerfil | null };

/** Hela mapparna och bordets fil, innan något är skrivet. */
const lasMapparna = async ({ docka = null, film = null, bord = null }: Medfiler): Promise<Lasta> => ({
  dockfiler: docka === null ? null : await lasDockfiler(docka), filmfiler: film === null ? null : await lasFilmfiler(film),
  bordsfil: bord === null ? null : await lasBordsfil(bord),
});

/**
 * Det som har filer, och sist scenerna, som pekar på allt annat. Rummen, borden med 3D-fil, rörelserna, dockan,
 * scenerna och filmdealern har var sin transaktion, i låsens ordning. Filerna läses och skrivs utanför dem.
 */
async function laggInMedFiler({
  pool, klient, skapadAv, bilder = null, rum = RUMMEN, godkann = false, godkannFilmen = false, dockfiler, filmfiler, bordsfil,
}: Omit<Medfiler, 'docka' | 'film' | 'bord'> & Lasta & { pool: Databaspool; klient: BlobKlient; skapadAv: string }): Promise<string[]> {
  const rummen = await laggInRummen({ pool, klient, bilder, rum });
  const bordet = bordsfil ? await laggInBordsfil(pool, klient, bordsfil) : { rader: [], fil: null };
  const dockan = dockfiler ? await laggInDockan({ pool, klient, filer: dockfiler, godkann, skapadAv }) : [await dockanUtanMapp(pool)];
  const scenerna = await transaktion(pool, (tx) => laggInDockscener(tx, skapadAv, bordet.fil));
  const filmen = filmfiler ? await laggInFilmdealern({ pool, klient, filer: filmfiler, godkann: godkannFilmen, skapadAv }) : [];
  return [...rummen, ...bordet.rader, ...dockan, ...scenerna, ...filmen];
}

/** Raderna som kommandot skriver ut. Poolen har rollen studio. */
export async function laggInStartinnehall(val: Medfiler & { pool: Databaspool; klient: BlobKlient; skapadAv: string }): Promise<readonly string[]> {
  const { pool, skapadAv } = val;
  // Först av allt: med ett fel i dockans eller filmens mapp, eller i bordets fil, skrivs inget alls.
  const lasta = await lasMapparna(val);
  // Allt utan filer i en transaktion: med ett okänt konto läggs inget in.
  const fasta = await transaktion(pool, (tx) => laggInUtanFiler(tx, skapadAv));
  return [...fasta, ...(await laggInMedFiler({ ...val, ...lasta }))];
}

/** Det som står efter --vard och --databas. */
export type Mal = { vard: string; databas: string };

/**
 * En databas som redan finns: målet och raderna. Databasen svarar själv på vilken den är och vem som är inloggad, i samma
 * transaktion som de första raderna skrivs i. Utan `lager` läggs bara det in som inte har någon fil i ett lager, och då är allt
 * en enda transaktion.
 */
export async function laggInIDatabasen(val: Medfiler & {
  pool: Databaspool; mal: Mal; skapadAv: string; lager?: BlobKlient | null;
}): Promise<readonly string[]> {
  const { pool, mal, skapadAv, lager = null } = val;
  const lasta = await lasMapparna(lager === null ? {} : val);
  const rader = await transaktion(pool, async (tx) => {
    if ((await databasensNamn(tx)) !== mal.databas) throw new Stopp('Databasen svarar att den är en annan än den efter --databas. Inget lades in.');
    await kravRoll(tx, 'studio');
    await kravSchema(tx, SCHEMA);
    const fasta = await laggInUtanFiler(tx, skapadAv);
    const forst = [`Mål: värd ${mal.vard}, databas ${mal.databas}, roll studio`, ...fasta];
    return lager === null ? [...forst, await dockanUtanMapp(tx), ...(await laggInDockscener(tx, skapadAv))] : forst;
  });
  return lager === null ? rader : [...rader, ...(await laggInMedFiler({ ...val, klient: lager, ...lasta }))];
}

const TEXT = { type: 'string' } as const;
const FLAGGOR = {
  filer: TEXT, konto: TEXT, bilder: TEXT, docka: TEXT, vard: TEXT, databas: TEXT, lager: TEXT, 'godkann-dockan': { type: 'boolean' },
  film: TEXT, 'godkann-filmen': { type: 'boolean' }, bord: TEXT,
} as const;
type Ja = 'godkann-dockan' | 'godkann-filmen';
type Flaggor = { [namn in Exclude<keyof typeof FLAGGOR, Ja>]?: string } & { [namn in Ja]?: boolean };
/** mal är null på den egna datorn, där filerna skrivs. */
type Kommandoval = { konto: string; adress: string; bilder: string | null; docka: string | null; godkann: boolean; film: string | null; godkannFilmen: boolean; bord: string | null }
  & ({ mal: Mal; lager: BlobKlient | null } | { mal: null; filer: string });

/** Prövar allt som går att pröva utan databasen. */
function lasVal(argument: string[], miljo: NodeJS.ProcessEnv): Kommandoval {
  let varden: Flaggor;
  try {
    varden = parseArgs({ args: argument, options: FLAGGOR }).values;
  } catch {
    throw new Stopp(SA_HAR);
  }
  const mal = lasMal(varden);
  const { filer = '', konto, docka = null, 'godkann-dockan': godkann = false, film = null, 'godkann-filmen': godkannFilmen = false, bord = null } = varden;
  if (!(mal || filer) || !konto) throw new Stopp(SA_HAR);
  if (godkann && docka === null) throw new Stopp('--godkann-dockan gäller dockan i mappen efter --docka. Skriv båda.');
  if (godkannFilmen && film === null) throw new Stopp('--godkann-filmen gäller filmerna i mappen efter --film. Skriv båda.');
  if (miljo['NODE_ENV'] === 'production') throw new Stopp('Kommandot är bara för den egna datorn och körs aldrig i produktionen.');
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(konto)) throw new Stopp('Kontots id har fel form.');
  const adress = lasAdress(miljo['SCOUT_STUDIO_ADRESS'], mal);
  if (mal) {
    const lager = varden.lager === undefined ? null : skapaLaslager(varden.lager);
    return { mal, lager, konto, adress, docka, godkann, film, godkannFilmen, bord, bilder: varden.bilder ?? null };
  }
  const fran = relative(resolve(import.meta.dirname, '../../..'), resolve(filer));
  if (!isAbsolute(fran) && !/^\.\.(?:[\\/]|$)/.test(fran)) throw new Stopp('Mappen för filer ligger i repot. Bilder läggs aldrig i Git. Välj en mapp utanför.');
  return { mal, filer, konto, adress, docka, godkann, film, godkannFilmen, bord, bilder: varden.bilder || miljo['SCOUT_RUMSBILDER'] || null };
}

/** Målet anges en gång till bredvid adressen, så att ingen skriver i fel databas av misstag. */
function lasMal({ vard, databas, filer, bilder, docka, lager, film, bord }: Flaggor): Mal | null {
  if (vard === undefined && databas === undefined) {
    if (lager !== undefined) throw new Stopp('--lager går bara ihop med --vard och --databas. På den egna datorn skrivs filerna i mappen efter --filer.');
    return null;
  }
  if (vard === undefined || databas === undefined) throw new Stopp('--vard och --databas anges tillsammans.');
  if (filer !== undefined) throw new Stopp('--filer gäller bara den egna datorn. Filerna till en databas som redan finns läses med --lager.');
  if (lager === undefined && (bilder !== undefined || docka !== undefined)) {
    throw new Stopp('--bilder och --docka kräver --lager när databasen redan finns. Annars pekar raderna på filer som kanske inte finns.');
  }
  if (lager === undefined && film !== undefined) throw new Stopp('--film kräver --lager när databasen redan finns, som --docka.');
  if (lager === undefined && bord !== undefined) throw new Stopp('--bord kräver --lager när databasen redan finns, som --docka.');
  return { vard, databas };
}

export function lasAdress(adress: string | undefined, mal: Mal | null): string {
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
export function felrad(fel: unknown): string {
  if (fel instanceof Stopp) return fel.message;
  if (fel instanceof SakertFel && !fel.message.includes(' ')) return `Det gick inte: ${fel.kod}`;
  if (fel instanceof SakertFel) return fel.message;
  const { kod, regel, cause } = saktDatabasfel(fel);
  if (regel === 'scenes_created_by_fkey') return 'Kontot finns inte i databasen. Inget lades in.';
  return `Det gick inte: ${[kod, regel, cause].filter((del) => typeof del === 'string').join(', ')}`;
}

async function kor(argument: string[], miljo: NodeJS.ProcessEnv): Promise<void> {
  const { adress, konto: skapadAv, ...val } = lasVal(argument, miljo);
  // Ett svar som försvinner på vägen från molnet får inte hänga kommandot.
  const pool = skapaPool({ adress, max: 1, namn: 'scout-startinnehall', ...(val.mal && { svarMs: 60_000 }) });
  try {
    const rader = val.mal ? await laggInIDatabasen({ ...val, pool, skapadAv }) : await paEgnaDatorn({ ...val, pool, skapadAv });
    for (const rad of rader) console.log(rad);
  } finally {
    await pool.end();
  }
}

async function paEgnaDatorn({ filer, pool, ...val }: Medfiler & { filer: string; pool: Databaspool; skapadAv: string }): Promise<readonly string[]> {
  const klient = skapaLokalKlient(filer);
  await kravSchema(pool, SCHEMA);
  return laggInStartinnehall({ ...val, pool, klient });
}

if (import.meta.main) {
  try {
    await kor(process.argv.slice(2), process.env);
  } catch (fel) {
    console.error(felrad(fel));
    process.exitCode = 1;
  }
}
