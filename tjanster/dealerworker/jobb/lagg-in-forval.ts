// Lägger munnens förval i det privata lagret. Går att köra flera gånger.
//   node tjanster/dealerworker/jobb/lagg-in-forval.ts --fil <forval.json> --filer <mapp utanför Git>
//   node tjanster/dealerworker/jobb/lagg-in-forval.ts --fil <forval.json> --vard <värd> --databas <namn>
//
// Den första gäller en databas och en filmapp på den egna datorn. Den andra gäller en databas som redan finns, också i molnet: den
// skriver raden och säger vilken plats i det privata lagret filen ska ha. Den laddar aldrig upp något, och mot molnet kräver den
// ägarens ja. Bara filen med avtrycket i python/kvitto.ts duger.
//
// Adressen står i SCOUT_STUDIO_ADRESS, som för startinnehall.ts. Varken den eller något ur filen skrivs ut.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import process from 'node:process';
import { parseArgs } from 'node:util';
import { databasensNamn, type Databaspool, kravRoll, kravSchema, skapaPool, transaktion } from '@scout/grund-databas';
import { type BlobKlient, type Fil, FilFel, lasFil, registreraFil, skapaPrivatLager } from '@scout/grund-filer';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { iGit, verkligPlats } from '../utanfor-git.ts';
import { FORVALENS_AVTRYCK, forvalsfil } from './munnens-forval.ts';
import { felrad, lasAdress, type Mal } from './startinnehall.ts';
import { Stopp } from './startinnehall/rad.ts';

const SA_HAR = 'Skriv: node tjanster/dealerworker/jobb/lagg-in-forval.ts --fil <forval.json> --filer <mapp utanför Git>\n'
  + 'En databas som redan finns: node tjanster/dealerworker/jobb/lagg-in-forval.ts --fil <forval.json> --vard <värd> --databas <namn>';
/** Registret över filerna. */
const SCHEMA = [1];

/** Prövar den verkliga platsen, så att en länk in i en arbetskopia inte ser ut att ligga utanför. */
function kravUtanforGit(vag: string, text: string): void {
  const plats = verkligPlats(vag);
  if (plats === null) throw new Stopp('Platsen är en länk som inte leder någonstans.');
  if (iGit(plats)) throw new Stopp(text);
}

/** Filen och dess rad. En fil med ett annat avtryck nekas, och svaret säger inte vad den hade. */
async function lasForvalen(vag: string, avtryck: string): Promise<{ fil: Fil; innehall: Uint8Array }> {
  kravUtanforGit(vag, 'Förvalen ligger i en arbetskopia. De läggs aldrig i Git. Flytta filen ut.');
  const innehall = await readFile(vag).catch(() => {
    throw new Stopp('Filen efter --fil går inte att läsa.');
  });
  if (createHash('sha256').update(innehall).digest('hex') !== avtryck) throw new Stopp('Filen har inte det avtryck som står i python/kvitto.ts. Inget lades in.');
  return { fil: forvalsfil(avtryck, innehall.byteLength), innehall };
}

/** Raden i registret. Databasen svarar själv på vilken den är och vem som är inloggad. `databas` är null på den egna datorn. */
const skrivRaden = (pool: Databaspool, fil: Fil, databas: string | null): Promise<string> => transaktion(pool, async (tx) => {
  if (databas !== null && (await databasensNamn(tx)) !== databas) throw new Stopp('Databasen svarar att den är en annan än den efter --databas. Inget lades in.');
  await kravRoll(tx, 'studio');
  await kravSchema(tx, SCHEMA);
  const fanns = await lasFil(tx, fil.id).then(() => true, (fel: unknown) => {
    if (fel instanceof FilFel && fel.kod === 'saknas') return false;
    throw fel;
  });
  await registreraFil(tx, fil);
  return `Munnens förval: raden ${fanns ? 'fanns redan' : 'är inlagd'}`;
});

type Inlagt = { readonly pool: Databaspool; readonly vag: string; readonly avtryck?: string };

/** På den egna datorn: raden och sedan filen. */
export async function laggInForvalen({ pool, klient, vag, avtryck = FORVALENS_AVTRYCK }: Inlagt & { readonly klient: BlobKlient }): Promise<readonly string[]> {
  const { fil, innehall } = await lasForvalen(vag, avtryck);
  const raden = await skrivRaden(pool, fil, null);
  const post = { ...fil, store: 'blob' } as const;
  // Ingen fil ryms i en cache på en byte, så förvalen läggs bara i filmappen.
  const lager = skapaPrivatLager({ klient: async () => klient, nyckel: () => 'lokal', cacheByte: 1 });
  const lage = await lager.provaMetadata(post);
  if (lage === 503) throw new FilFel('lagring');
  // En halv fil efter ett avbrott. Lagret skriver aldrig över.
  if (lage === 409) await lager.taBort(post);
  if (lage === 200) await lager.provaInnehall(post);
  else await lager.spara(post, innehall);
  return [raden, `Filen: ${lage === 200 ? 'fanns redan' : 'är inlagd'}`];
}

/** En databas som redan finns: raden, och platsen som filen ska ha. */
export async function laggInRaden({ pool, mal, vag, avtryck = FORVALENS_AVTRYCK }: Inlagt & { readonly mal: Mal }): Promise<readonly string[]> {
  const { fil } = await lasForvalen(vag, avtryck);
  const raden = await skrivRaden(pool, fil, mal.databas);
  return [
    `Mål: värd ${mal.vard}, databas ${mal.databas}, roll studio`, raden,
    `Filen laddas inte upp här. Den ska ligga i det privata lagret på platsen ${fil.path}, med typen ${fil.contentType}.`,
  ];
}

const TEXT = { type: 'string' } as const;
const FLAGGOR = { fil: TEXT, filer: TEXT, vard: TEXT, databas: TEXT } as const;
type Kommandoval = { vag: string; adress: string } & ({ mal: Mal } | { mal: null; filer: string });

/** Prövar allt som går att pröva utan databasen. */
export function lasVal(argument: string[], miljo: NodeJS.ProcessEnv): Kommandoval {
  let varden: { [namn in keyof typeof FLAGGOR]?: string };
  try {
    varden = parseArgs({ args: argument, options: FLAGGOR }).values;
  } catch {
    throw new Stopp(SA_HAR);
  }
  const { fil: vag, filer, vard, databas } = varden;
  if ((vard === undefined) !== (databas === undefined)) throw new Stopp('--vard och --databas anges tillsammans.');
  if (filer !== undefined && vard !== undefined) throw new Stopp('--filer gäller bara den egna datorn. Välj --filer, eller --vard och --databas.');
  if (!vag || !(filer || (vard && databas))) throw new Stopp(SA_HAR);
  if (miljo['NODE_ENV'] === 'production') throw new Stopp('Kommandot körs från den egna datorn och aldrig i produktionen.');
  const mal = vard && databas ? { vard, databas } : null;
  const adress = lasAdress(miljo['SCOUT_STUDIO_ADRESS'], mal);
  if (mal) return { vag, adress, mal };
  kravUtanforGit(filer!, 'Mappen för filer ligger i en arbetskopia. Förvalen läggs aldrig i Git. Välj en mapp utanför.');
  return { vag, adress, mal, filer: filer! };
}

async function kor(argument: string[], miljo: NodeJS.ProcessEnv): Promise<void> {
  const val = lasVal(argument, miljo);
  // Ett svar som försvinner på vägen från molnet får inte hänga kommandot.
  const pool = skapaPool({ adress: val.adress, max: 1, namn: 'scout-munnens-forval', ...(val.mal && { svarMs: 60_000 }) });
  try {
    const rader = val.mal ? await laggInRaden({ pool, mal: val.mal, vag: val.vag }) : await laggInForvalen({ pool, klient: skapaLokalKlient(val.filer), vag: val.vag });
    for (const rad of rader) console.log(rad);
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
