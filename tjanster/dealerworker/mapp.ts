// Jobbens mappar på disken: filerna arbetare och stadad, och jobb/<jobbets id>, i DEALERWORKER_MAPP. Inget annat där läses eller
// raderas härifrån.
import { createHash, randomUUID } from 'node:crypto';
import { link, lstat, mkdir, readdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { createServer, type ListenOptions, type Server } from 'node:net';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { Startfel } from './miljo.ts';
import { Jobbstopp, type Mappar } from './typer.ts';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Ett led i ett filnamn. Punkt sist stoppar . och .., och Windows stryker den ur namnet. */
const LED = /^[A-Za-z0-9._-]*[A-Za-z0-9_-]$/;
/** Enheter i Windows, också med ett filslut efter. */
const RESERVERAT = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i;

/** Fillagrets egen mapp i jobbets mapp. LED godtar inte tecknet först, så ett namn ur en jobbkod når den aldrig. */
const HAMTAT = '~hamtat';

const harKod = (fel: unknown, kod: string): boolean => (fel as NodeJS.ErrnoException | null)?.code === kod;
/** Diskens egna fel bär sökvägen, så de går aldrig vidare. */
const diskfel = (): Jobbstopp => new Jobbstopp('lagring', { omtag: true });
const frammande = (): Startfel =>
  new Startfel('mapp_frammande', 'DEALERWORKER_MAPP har något som dealerworkern inte har lagt dit. Peka på en egen mapp. Inget är raderat.');

function finnsRedan(fel: unknown): void {
  if (!harKod(fel, 'EEXIST')) throw fel;
}

async function finnsInte<T>(fel: unknown, svar: T): Promise<T> {
  if (harKod(fel, 'ENOENT')) return svar;
  throw fel;
}

/** Id:t som skrevs vid mappens första start. */
async function lasId(rot: string): Promise<string> {
  const fil = join(rot, 'arbetare');
  const las = (): Promise<string | null> => readFile(fil, 'utf8').catch((fel: unknown) => finnsInte(fel, null));
  let id = await las();
  if (id === null) {
    // Mappar utan ett id är någon annans, eller så är id:t borta och raderna i databasen går inte att svara för.
    const fore = await readdir(join(rot, 'jobb')).catch((fel: unknown) => finnsInte(fel, []));
    if (fore.length > 0) throw frammande();
    // Filen får sitt namn först när den är hel, så ett avbrott lämnar aldrig ett halvt id. Hinner en annan före gäller dess.
    const ny = join(rot, `arbetare-${randomUUID()}`);
    try {
      await writeFile(ny, randomUUID(), { flag: 'wx', flush: true });
      await link(ny, fil).catch(finnsRedan);
    } finally {
      await rm(ny, { force: true });
    }
    id = await las();
  }
  if (id === null || !UUID.test(id)) throw frammande();
  return id;
}

/** Adressen som bara en process i taget kan ha. Systemet släpper den när processen dör. */
function sparradress(id: string): ListenOptions {
  const namn = `scout-dealerworker-${id}`;
  if (process.platform === 'win32') return { path: `\\\\.\\pipe\\${namn}` };
  if (process.platform === 'linux') return { path: `\0${namn}` };
  return { host: '127.0.0.1', port: 20_000 + (createHash('sha256').update(id).digest().readUInt16BE() % 10_000) };
}

async function sparra(id: string): Promise<Server> {
  const server = createServer((anslutning) => anslutning.destroy());
  await new Promise<void>((klar, nekad) => {
    // Lyssnaren står kvar: ett senare fel på spärren får inte fälla processen.
    server.on('error', nekad);
    server.listen({ ...sparradress(id), exclusive: true }, klar);
  }).catch((fel: unknown) => {
    throw harKod(fel, 'EADDRINUSE') ? new Startfel('mapp_upptagen', 'En annan dealerworker använder redan DEALERWORKER_MAPP.') : fel;
  });
  // Spärren ska inte hålla processen vid liv.
  return server.unref();
}

/** Mappen jobb/, som måste vara en riktig mapp med bara jobb i. */
async function oppnaJobbroten(rot: string): Promise<string> {
  const jobbrot = join(rot, 'jobb');
  await mkdir(jobbrot).catch(finnsRedan);
  if (!(await lstat(jobbrot)).isDirectory()) throw frammande();
  if ((await readdir(jobbrot)).some((namn) => !UUID.test(namn))) throw frammande();
  return jobbrot;
}

/** lstat följer inte en länk. */
async function kravMapp(mapp: string): Promise<void> {
  if (!(await lstat(mapp)).isDirectory()) throw new Jobbstopp('okant');
}

/** Platsen för en fil i jobbets mapp. Varje led prövas innan nästa skapas, så en länk leder aldrig ut. */
async function platsI(mapp: string, namn: string): Promise<string> {
  const led = typeof namn === 'string' ? namn.split('/') : [];
  const sist = led.pop();
  if (sist === undefined || [...led, sist].some((del) => !LED.test(del) || RESERVERAT.test(del))) throw new Jobbstopp('okant');
  try {
    // Är jobbets mapp tömd faller det här, så den kommer aldrig tillbaka.
    await kravMapp(mapp);
    let ovanfor = mapp;
    for (const del of led) {
      ovanfor = join(ovanfor, del);
      await mkdir(ovanfor).catch(finnsRedan);
      await kravMapp(ovanfor);
    }
    const fil = join(ovanfor, sist);
    const finns = await lstat(fil).catch((fel: unknown) => finnsInte(fel, null));
    if (finns?.isSymbolicLink()) throw new Jobbstopp('okant');
    return fil;
  } catch (fel) {
    throw fel instanceof Jobbstopp ? fel : diskfel();
  }
}

/** Windows håller en fil en stund efter att en process har slutat. Egna omförsök, för rm:s egna gånger sig själva för varje mapp ner. */
async function radera(mapp: string): Promise<void> {
  for (const paus of [100, 200, 400, 0]) {
    try {
      return await rm(mapp, { recursive: true, force: true });
    } catch (fel) {
      if (paus === 0) throw fel;
      await setTimeout(paus);
    }
  }
}

/** Tidpunkten i filen, skriven av sparaStadat. Allt annat är en trasig fil. */
function somTid(text: string): Date | null {
  const tid = new Date(text);
  return Number.isNaN(tid.getTime()) || tid.toISOString() !== text ? null : tid;
}

/** Tar mappen i bruk för den här processen. Kastar Startfel om den inte går att använda. Mappar som blev kvar står i kvar(). */
export async function oppnaMappar(onskad: string): Promise<Mappar> {
  let server: Server | undefined;
  let id: string;
  let rot: string;
  let jobbrot: string;
  try {
    await mkdir(onskad, { recursive: true });
    rot = await realpath(onskad);
    id = await lasId(rot);
    server = await sparra(id);
    jobbrot = await oppnaJobbroten(rot);
  } catch (fel) {
    server?.close();
    throw fel instanceof Startfel ? fel : new Startfel('lagring', 'DEALERWORKER_MAPP går inte att läsa eller skriva i.');
  }
  const sparr = server;
  const stadad = join(rot, 'stadad');

  const tom = async (jobbId: string): Promise<boolean> => {
    // Utan spärren kan mappen vara en annan process.
    if (!sparr.listening || !UUID.test(jobbId)) return false;
    try {
      // Har jobb/ bytts mot en länk pekar den på något som inte är vårt.
      await kravMapp(jobbrot);
      await radera(join(jobbrot, jobbId));
      return !(await readdir(jobbrot)).includes(jobbId);
    } catch {
      return false;
    }
  };

  return {
    arbetare: `dator-${id}`,
    async oppna(jobbId) {
      if (!UUID.test(jobbId)) throw new Jobbstopp('okant');
      if (!(await tom(jobbId))) throw diskfel();
      const mapp = join(jobbrot, jobbId);
      await mkdir(mapp).catch(() => {
        throw diskfel();
      });
      return { plats: (namn) => platsI(mapp, namn), hamtat: join(mapp, HAMTAT) };
    },
    tom,
    async kvar() {
      const poster = await readdir(jobbrot).catch(() => {
        throw diskfel();
      });
      return poster.filter((namn) => UUID.test(namn));
    },
    // En fil som inte går att läsa hindrar inget: det är skrivningen efter som avgör om det städas.
    senastStadat: () => readFile(stadad, 'utf8').then(somTid, () => null),
    async sparaStadat(nu) {
      if (!sparr.listening) throw diskfel();
      try {
        // Namnet kommer sist, så ett avbrott lämnar den gamla tidpunkten hel. Mappen har bara en process, så ett namn räcker.
        await writeFile(`${stadad}-ny`, nu.toISOString(), { flush: true });
        await rename(`${stadad}-ny`, stadad);
      } catch {
        throw diskfel();
      }
    },
    slapp: () => new Promise((klar) => void sparr.close(() => klar())),
  };
}
