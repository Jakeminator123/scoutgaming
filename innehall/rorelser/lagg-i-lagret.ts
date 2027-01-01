// Lägger rörelsepaketets spår i det privata lagret, ett per klipp, och med --original också filmerna. Går att köra om.
//
//   node innehall/rorelser/lagg-i-lagret.ts <mapp med uppackat paket> --filer <mapp utanför Git> [--original]
//   node innehall/rorelser/lagg-i-lagret.ts <mapp med uppackat paket> --vard <värd> --databas <namn> [--original]
//
// Den första gäller en databas och en filmapp på den egna datorn. Den andra gäller molnet, och läser det privata lagrets nyckel
// ur SCOUT_PRIVAT_NYCKEL. Databasens adress står i SCOUT_STUDIO_ADRESS. Certifikatet läser Node själv ur NODE_EXTRA_CA_CERTS.
// Studions rutt nekar filerna, men den andra kräver ändå ägarens ja, se LAS-MIG.md.
//
// Slutkod: 0 allt ligger i lagret, 2 nekat eller avbrutet. Utskriften är antal, och vid ett fel en egen mening eller en fast kod:
// aldrig en storlek, en sökväg, ett id, ett filnamn, en adress eller nyckeln.
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, existsSync, realpathSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { Readable } from 'node:stream';
import { parseArgs } from 'node:util';
import {
  databasensNamn, type Databaspool, kravRoll, kravSchema, provaAdress, SakertFel, saktDatabasfel, skapaPool, STUDIOGRANSER, transaktion,
} from '@scout/grund-databas';
import { type BlobKlient, type Fil, FilFel, type Filpost, filsokvag, type PrivatLager, provaFilpost, registreraFil, skapaPrivatLager } from '@scout/grund-filer';
import { skapaPrivatKlient } from '@scout/grund-filer/blob';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import type { Kvitto, Lista, Rad } from './paket/format.ts';
import { kravSammaPaket, sparkallaUr } from './paket/kalla.ts';
import { lasKlippfil, skrivKlippfil } from './paket/klippfil.ts';
import { KVITTO } from './paket/kvitto.ts';
import { originalfil, sparfil } from './paket/lagret.ts';
import { filavtryck, lasPaket, Paketfel, type Paketfilm } from './paket/las.ts';
import { LISTA } from './paket/lista.ts';

const SA_HAR = 'Skriv: node innehall/rorelser/lagg-i-lagret.ts <mapp med uppackat paket> --filer <mapp utanför Git> [--original]\n'
  + 'Mot molnet: node innehall/rorelser/lagg-i-lagret.ts <mapp med uppackat paket> --vard <värd> --databas <namn> [--original]';
const IGEN = 'Kör samma kommando igen: det som redan ligger i lagret läggs inte in en gång till.';
const EGNA_DATORN = ['localhost', '127.0.0.1', '::1'];
/** Registret över filerna. */
const SCHEMA = [1];

/** Ett stopp med en mening som går att visa som den är. */
export class Stopp extends Error {
  override readonly name = 'Stopp';
}

export type Svar = { readonly rader: readonly string[]; readonly kod: 0 | 2 };

/** Ett oväntat fel ger steget och fasta koder. Drivrutinens och leverantörens text kan bära en adress eller en nyckel. */
function nej(fel: unknown, steg: string): Svar {
  if (fel instanceof Stopp || fel instanceof Paketfel) return { rader: [fel.message], kod: 2 };
  // kravRoll och kravSchema säger vad som saknas i en hel mening.
  if (fel instanceof SakertFel && fel.message.includes(' ')) return { rader: [fel.message], kod: 2 };
  const { kod, cause } = fel instanceof SakertFel ? fel : saktDatabasfel(fel);
  return { rader: [`Det gick inte ${steg}: ${[kod, cause].filter((del) => typeof del === 'string').join(', ')}.`, IGEN], kod: 2 };
}

// ---- Lagret ----

/**
 * Sparar, läser och tar bort en påhittad fil, så att fel lager eller fel nyckel stoppar innan något ur paketet skickas. Den
 * privata klienten ber alltid om privat åtkomst, och `spara` läser tillbaka filen på det privata lagrets värd.
 */
async function provaLagret(lager: PrivatLager): Promise<void> {
  const innehall = Buffer.from('{}');
  const sha256 = createHash('sha256').update(innehall).digest('hex');
  const contentType = 'application/json';
  const post: Filpost = { store: 'blob', path: filsokvag('rorelser', randomUUID(), sha256, contentType), sha256, bytes: innehall.byteLength, contentType };
  try {
    await lager.spara(post, innehall);
    if ((await lager.provaMetadata(post)) !== 200) throw new FilFel('lagring');
  } finally {
    await lager.taBort(post);
  }
}

/** Raden är sparad innan filen skickas, så att städningen och raderingen hittar också en fil vars svar tappades. */
async function registrera(pool: Databaspool, fil: Fil): Promise<void> {
  try {
    await transaktion(pool, (tx) => registreraFil(tx, fil), { granser: STUDIOGRANSER });
  } catch (fel) {
    if (!(fel instanceof FilFel)) throw fel;
    if (fel.kod === 'saknas') throw new Stopp('En av paketets filer är begärd bort. Den kommer aldrig tillbaka, så kommandot stannar där.');
    if (fel.kod === 'inaktuell') throw new Stopp('En av paketets filer finns redan med annat innehåll. Den ändrades inte. Har spårfilens form ändrats ska formatets nummer höjas.');
    throw fel;
  }
}

/** `innehall` anropas bara när filen ska skickas. Sant: filen är ny. */
async function laggFil(pool: Databaspool, lager: PrivatLager, fil: Fil, innehall: () => Uint8Array | ReadableStream<Uint8Array>): Promise<boolean> {
  const post = provaFilpost(fil);
  if (post?.store !== 'blob') throw new FilFel('ogiltigt');
  await registrera(pool, fil);
  const status = await lager.provaMetadata(post);
  if (status === 200) return false;
  if (status === 503) throw new FilFel('lagring');
  // En halv fil efter ett avbrott. Lagret skriver aldrig över, och sökvägen bär vårt eget id.
  if (status === 409) await lager.taBort(post);
  await lager.spara(post, innehall());
  return true;
}

// ---- Filmerna ----

/** Räknar filmens avtryck innan raden skrivs. En rad om en trasig film hade låst filmens id för alltid. */
async function lasOriginal(film: Paketfilm): Promise<Fil> {
  if ((await filavtryck(film.sokvag)) !== film.sha256) throw new Paketfel('filen är en annan än den som manifestet beskriver.', film);
  const info = await stat(film.sokvag).catch(() => null);
  if (!info) throw new Paketfel('filen går inte att läsa.', film);
  return originalfil(film.sha256, info.size);
}

// ---- Kommandot ----

/** Poolen har rollen studio. `lista` och `kvitto` är repots om inget annat sägs. Kastar aldrig: ett fel blir slutkod 2. */
export async function laggILagret({ mapp, pool, klient, nyckel, original = false, lista = LISTA, kvitto = KVITTO }: {
  mapp: string; pool: Databaspool; klient: BlobKlient; nyckel: string; original?: boolean; lista?: Lista; kvitto?: Kvitto;
}): Promise<Svar> {
  // Ingen fil ryms i en cache på en byte, så inget ur paketet läggs på datorns disk.
  const lager = skapaPrivatLager({ klient: async () => klient, nyckel: () => nyckel, cacheByte: 1 });
  const rader: string[] = [];
  let steg = 'att läsa paketet';
  try {
    const paket = await lasPaket(mapp);
    kravSammaPaket(paket, kvitto);
    steg = 'att pröva lagret';
    await provaLagret(lager);

    const laggAlla = async (vad: string, lagg: (rad: Rad) => Promise<boolean>): Promise<void> => {
      let nya = 0;
      for (const rad of lista.rader) if (await lagg(rad)) nya += 1;
      rader.push(`${vad}: ${nya} nya, ${lista.rader.length - nya} fanns redan.`);
    };

    steg = 'att lägga in spåren';
    const kalla = sparkallaUr(paket);
    await laggAlla('Spåren', (rad) => {
      const innehall = skrivKlippfil(rad.avtryck, kalla);
      // Det som läsningen nekar får aldrig en rad: då är id:t låst vid en fil som ingen kan läsa.
      lasKlippfil(innehall, rad);
      return laggFil(pool, lager, sparfil(kvitto, rad.avtryck, innehall), () => innehall);
    });

    if (original) {
      steg = 'att lägga in originalen';
      const filmer = new Map(paket.filmer.map((film) => [film.sha256, film]));
      await laggAlla('Originalen', async ({ avtryck }) => {
        const film = filmer.get(avtryck);
        if (!film) throw new Paketfel('En film i listan finns inte i paketet.');
        return laggFil(pool, lager, await lasOriginal(film), () => Readable.toWeb(createReadStream(film.sokvag)) as ReadableStream<Uint8Array>);
      });
    }
    return { rader, kod: 0 };
  } catch (fel) {
    const svar = nej(fel, steg);
    return { ...svar, rader: [...rader, ...svar.rader] };
  }
}

/** Databasen svarar själv på vilken den är och vem som är inloggad. `databas` är null på den egna datorn. */
export const provaMalet = (pool: Databaspool, databas: string | null): Promise<void> =>
  transaktion(pool, async (tx) => {
    if (databas !== null && (await databasensNamn(tx)) !== databas) throw new Stopp('Databasen svarar att den är en annan än den efter --databas. Inget lades in.');
    await kravRoll(tx, 'studio');
    await kravSchema(tx, SCHEMA);
  }, { lage: 'las', granser: STUDIOGRANSER });

type Mal = { readonly vard: string; readonly databas: string };
/** mal är null på den egna datorn, där filerna skrivs i en mapp. */
type Kommandoval = { mapp: string; original: boolean; adress: string } & ({ mal: null; filer: string } | { mal: Mal; nyckel: string });

const FLAGGOR = { filer: { type: 'string' }, vard: { type: 'string' }, databas: { type: 'string' }, original: { type: 'boolean' } } as const;

/** Den riktiga sökvägen, också när mappen inte finns än, så att en länk in i en arbetskopia syns. */
function riktig(vag: string): string {
  const hel = resolve(vag);
  if (existsSync(hel)) return realpathSync.native(hel);
  return dirname(hel) === hel ? hel : join(riktig(dirname(hel)), basename(hel));
}
/** Den här arbetskopian eller en annan, som har .git som en fil. */
const iArbetskopia = (mapp: string): boolean => existsSync(join(mapp, '.git')) || (dirname(mapp) !== mapp && iArbetskopia(dirname(mapp)));

/** Prövar allt som går att pröva utan databasen, lagret och paketet. */
export function lasVal(argument: string[], miljo: NodeJS.ProcessEnv): Kommandoval {
  let last: ReturnType<typeof parseArgs<{ options: typeof FLAGGOR; allowPositionals: true }>>;
  try {
    last = parseArgs({ args: argument, options: FLAGGOR, allowPositionals: true });
  } catch {
    throw new Stopp(SA_HAR);
  }
  const { values: { filer, vard, databas, original = false }, positionals: [mapp, ...fler] } = last;
  if (!mapp || fler.length > 0) throw new Stopp(SA_HAR);
  if ((vard === undefined) !== (databas === undefined)) throw new Stopp('--vard och --databas anges tillsammans.');
  if (filer !== undefined && vard !== undefined) throw new Stopp('--filer gäller den egna datorn, och --vard och --databas molnet. Välj ett av dem.');
  if (!filer && !(vard && databas)) throw new Stopp(SA_HAR);
  if (miljo['NODE_ENV'] === 'production') throw new Stopp('Kommandot körs från den egna datorn och aldrig i produktionen.');

  if (vard && databas) {
    const mal = { vard, databas };
    const adress = lasAdress(miljo['SCOUT_STUDIO_ADRESS'], mal);
    const nyckel = miljo['SCOUT_PRIVAT_NYCKEL'];
    if (!nyckel?.trim()) throw new Stopp('Miljövariabeln SCOUT_PRIVAT_NYCKEL saknas. Den bär det privata lagrets nyckel.');
    // Leverantörens paket läser dem själv, och en av dem skickar nyckeln och filerna till en annan värd.
    if (Object.keys(miljo).some((namn) => /^(?:NEXT_PUBLIC_)?VERCEL_BLOB_/i.test(namn))) {
      throw new Stopp('Miljön har en variabel som börjar med VERCEL_BLOB_. Ta bort den: den kan skicka filerna till en annan värd.');
    }
    return { mapp, original, adress, mal, nyckel };
  }
  if (iArbetskopia(riktig(filer!))) throw new Stopp('Mappen för filer ligger i en arbetskopia. Spår läggs aldrig i Git. Välj en mapp utanför.');
  return { mapp, original, adress: lasAdress(miljo['SCOUT_STUDIO_ADRESS'], null), mal: null, filer: filer! };
}

/** Lagret och databasen hör ihop: en rad i molnet får aldrig peka på en fil i en mapp på den egna datorn, eller tvärtom. */
function lasAdress(adress: string | undefined, mal: Mal | null): string {
  if (!adress) throw new Stopp('Miljövariabeln SCOUT_STUDIO_ADRESS saknas.');
  let delar: ReturnType<typeof provaAdress>;
  try {
    delar = provaAdress(adress);
  } catch (fel) {
    // Texterna i provaAdress säger vad som är fel och bär aldrig adressen.
    throw new Stopp((fel as Error).message);
  }
  const egen = EGNA_DATORN.includes(delar.vard.toLowerCase());
  if (!mal && !egen) throw new Stopp('Databasen ligger inte på den egna datorn. --filer kräver localhost eller 127.0.0.1.');
  if (mal) {
    if (egen) throw new Stopp('Databasen ligger på den egna datorn. Skriv --filer i stället för --vard och --databas.');
    if (delar.vard !== mal.vard) throw new Stopp('Värden i SCOUT_STUDIO_ADRESS är en annan än den efter --vard.');
    if (delar.databas !== mal.databas) throw new Stopp('Databasen i SCOUT_STUDIO_ADRESS är en annan än den efter --databas.');
    if (new URL(adress).searchParams.get('sslmode') !== 'verify-full') throw new Stopp('Adressen ska ha sslmode=verify-full när databasen inte ligger på den egna datorn.');
  }
  if (delar.roll !== 'studio') throw new Stopp('Adressen ska ha rollen studio.');
  return adress;
}

async function kor(argument: string[], miljo: NodeJS.ProcessEnv): Promise<Svar> {
  let pool: Databaspool | undefined;
  try {
    const val = lasVal(argument, miljo);
    const { mapp, original, adress, mal } = val;
    // Ett svar som försvinner på vägen från molnet får inte hänga kommandot.
    pool = skapaPool({ adress, max: 1, namn: 'scout-rorelsepaketet', ...(mal && { svarMs: 60_000 }) });
    await provaMalet(pool, mal?.databas ?? null);
    // Den lokala klienten har ingen nyckel, men lagret frågar efter en.
    const [klient, nyckel] = val.mal ? [skapaPrivatKlient(), val.nyckel] : [skapaLokalKlient(val.filer), 'lokal'];
    return await laggILagret({ mapp, pool, klient, nyckel, original });
  } catch (fel) {
    return nej(fel, 'att nå databasen');
  } finally {
    await pool?.end();
  }
}

if (import.meta.main) {
  const { rader, kod } = await kor(process.argv.slice(2), process.env);
  (kod === 2 ? console.error : console.log)(rader.join('\n'));
  process.exitCode = kod;
}
