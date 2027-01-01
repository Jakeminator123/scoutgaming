// Demospelet: ett riktigt spelbord hos Scout och ett hos Provbolaget, och en provspelare att logga in som.
//   node prov/klick/demo.ts [--utan-bygge] [--port <nr>]        allt på den egna datorn, tills någon trycker Ctrl+C
//   node prov/klick/demo.ts --vard <värd> --databas <namn>      en databas som redan finns, med webbens adress i SCOUT_WEBB_ADRESS
// Lösenorden skrivs in i terminalen och sparas ingenstans. Kommandot går att köra om.
import process from 'node:process';
import { kravRoll, kravSchema, provaAdress, SakertFel, saktDatabasfel, skapaPool } from '@scout/grund-databas';
import { hittaKonto } from '@scout/grund-konton';
import { type Inskrivning, oppnaInskrivning } from './demo/inskrivning.ts';
import { laggInStartinnehallet } from './demo/startinnehall.ts';
import { AVBRUTET, DEMOSPELARE, Demostopp, laggUtDemot } from './demo/utlaggning.ts';
import { type Demoval, lasDemoval } from './demo/val.ts';
import { besked, startaAllt } from './start.ts';
import { brevtext, type LokaltBrev } from './startprogram/brevladan.ts';
import { medPool } from './startprogram/konton.ts';
import type { Startat } from './startprogram/typer.ts';

const UTAN_TERMINAL = 'Kommandot frågar efter lösenord och ska köras i ett vanligt terminalfönster. På Windows: PowerShell, inte Git Bash.\n'
  + 'Inget är startat.';
/** Det som dörrarna läser och skriver: kontona, spelaren, spelets version med bolagets val, bordet och scenytan. */
const DATABASFILER = [1, 10, 30, 32, 33, 40, 60];
/** Samma konto som startprogrammet skapar i en egen databas. */
const BOLAGETS_KONTO = 'bolag-prov@provbolaget.test';

type Under = {
  fraga: Inskrivning['fraga'];
  rad(text: string): void;
  avbryt: AbortSignal;
  /** Samma avbrott. Blir klar vid Ctrl+C mellan frågorna. */
  avbrutet: Promise<void>;
};

/** Startar allt, lägger ut spelen och står kvar till Ctrl+C. Allt stängs, också efter ett fel. */
async function paEgnaDatorn({ bygg, port }: Extract<Demoval, { mal: 'egen' }>, { fraga, rad, avbryt, avbrutet }: Under): Promise<void> {
  rad(bygg ? 'Bygger sidorna och startar allt på den egna datorn. Det tar någon minut …' : 'Startar allt på den egna datorn …');
  // Utskriften säger att länken till ett nytt lösenord hamnar här.
  const visaBrev = (brev: LokaltBrev): void => rad(brevtext(brev));
  const { slut, stang, ...igang } = await startaAllt({ bygg, port, avbryt, visaBrev }).catch(medEgenMening);
  const dog = slut.then(() => stoppa('Något av det som startades har avslutats. Allt stängs.'));
  try {
    await Promise.race([fyll(igang, { fraga, rad, avbryt }), dog, avbrutet.then(() => stoppa(AVBRUTET))]);
    // Raderna om --filer, --bilder och --docka gäller start.ts. Här finns varken de flaggorna eller Dealerbordet.
    rad(besked({ ...igang, filer: { provbord: false, provrum: false, provdocka: false } }, true, false));
    rad(`Provspelaren heter ${DEMOSPELARE} och har lösenordet du skrev in.`);
    await Promise.race([avbrutet, dog]);
  } finally {
    await stang().catch(medEgenMening);
  }
}

/** Startprogrammet har just skapat de två kontona, så bara provspelarens lösenord är okänt. */
async function fyll({ konton: [scout, bolagets], databas }: Pick<Startat, 'konton' | 'databas'>, under: Omit<Under, 'avbrutet'>): Promise<void> {
  if (!scout || !bolagets) throw new Demostopp('Startprogrammet gav inte två konton.');
  await medPool(databas.webb, databas.ca, async (pool) => {
    const konto = await hittaKonto(pool, { namn: scout.namn });
    if (!konto) throw new Demostopp('Scouts konto finns inte i databasen.');
    await laggInStartinnehallet({ databas, kontoId: konto.id });
    await laggUtDemot({ pool, scout, bolagets, ...under });
  });
}

/** Bara utläggningen. Webben startas inte, och startscenen ska redan finnas i databasen. */
async function iDatabasen(adress: string, { fraga, rad, avbryt }: Under): Promise<void> {
  const { vard, databas } = provaAdress(adress);
  rad(`Databasen ${databas} på ${vard}, som rollen webb.`);
  const pool = skapaPool({ adress, max: 2, namn: 'scout-demospelet', svarMs: 60_000 });
  try {
    await kravRoll(pool, 'webb');
    await kravSchema(pool, DATABASFILER);
    const namn = await fraga('Scoutkontots användarnamn:');
    const losenord = await fraga('Scoutkontots lösenord:', { dolt: true });
    await laggUtDemot({ pool, scout: { namn, losenord }, bolagets: { namn: BOLAGETS_KONTO }, fraga, rad, avbryt });
    rad(`\nKlart. Provspelaren heter ${DEMOSPELARE} och har lösenordet du skrev in.`);
  } finally {
    await pool.end();
  }
}

// Felen ----------------------------------------------------------------------------------------------------------

function stoppa(mening: string): never {
  throw new Demostopp(mening);
}

/** Startprogrammets egna fel är en svensk mening utan kod. Ett fel med kod kommer ur Node eller databasen och visas aldrig rått. */
function medEgenMening(fel: unknown): never {
  throw fel instanceof Error && !('code' in fel) ? new Demostopp(fel.message) : fel;
}

/** Bara egna meningar och fasta koder. Drivrutinens text kan bära värden ur frågan eller adressen. */
function felrad(fel: unknown): string {
  if (fel instanceof Demostopp) return fel.message;
  if (fel instanceof SakertFel && fel.message.includes(' ')) return fel.message;
  const { kod, cause } = fel instanceof SakertFel ? fel : saktDatabasfel(fel);
  return `Det gick inte: ${[kod, cause].filter((del) => typeof del === 'string').join(', ')}`;
}

/** Ger slutkoden: 0 när allt är klart, 1 när något stoppade det. */
async function kommando(): Promise<0 | 1> {
  // Först av allt: går det inte att skriva in ett lösenord ska inget startas, byggas eller väljas i stället.
  const inskrivning = oppnaInskrivning(process.stdin, process.stdout);
  if (!inskrivning) {
    console.error(UTAN_TERMINAL);
    return 1;
  }
  const avbrott = new AbortController();
  const avbrutet = new Promise<void>((klar) => {
    // Lyssnarna ligger kvar: ett andra Ctrl+C får inte avbryta stängningen.
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
      process.on(signal, () => {
        if (!avbrott.signal.aborted) console.log('Stänger …');
        avbrott.abort();
        klar();
        inskrivning.stang();
      });
    }
  });
  // Ett steg som hann börja före Ctrl+C skriver inget efter det.
  const rad = (text: string): void => void (avbrott.signal.aborted || console.log(text));
  try {
    const val = lasDemoval(process.argv.slice(2), process.env);
    const under: Under = { fraga: inskrivning.fraga, rad, avbryt: avbrott.signal, avbrutet };
    await (val.mal === 'egen' ? paEgnaDatorn(val, under) : iDatabasen(val.adress, under));
    return 0;
  } catch (fel) {
    console.error(avbrott.signal.aborted && !(fel instanceof Demostopp) ? AVBRUTET : felrad(fel));
    return 1;
  } finally {
    inskrivning.stang();
  }
}

if (import.meta.main) process.exitCode = await kommando();
