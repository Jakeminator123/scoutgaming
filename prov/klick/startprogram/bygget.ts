// Bygget av webben och studion, som alla startprogram i samma arbetskopia delar. Två byggen samtidigt i samma mapp förstör
// för varandra, och ett nytt bygge tar bort filerna för den som redan kör. Därför bygger en i taget, och den som kommer
// sist använder samma bygge när koden är densamma.
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import process from 'node:process';
import { setTimeout as vila } from 'node:timers/promises';
import { byggStudion } from './studion.ts';
import { byggWebben } from './webben.ts';

type Lamna = () => Promise<void>;
export type Byggval = {
  /** false: använd det som redan är byggt, vad det än är. */
  bygg: boolean;
  avbryt?: AbortSignal | undefined;
  /** Bara till proven: en annan mapp och andra byggen. */
  rot?: string;
  byggen?: readonly (() => Promise<unknown>)[];
};

const ROT = join(import.meta.dirname, '../../..');
/** Så många startprogram kan köra samma bygge samtidigt. */
const PLATSER = 8;

/**
 * Klar när webben och studion är byggda. Svaret lämnar bygget, och ropas när allt som kör det är stängt. Den som kommer
 * medan ett annat startprogram bygger väntar. Måste det byggas om medan någon kör det gamla kastas ett fel.
 */
export async function taBygget({ bygg, avbryt, rot = ROT, byggen = [byggStudion, byggWebben] }: Byggval): Promise<Lamna> {
  const namn = lasnamn(rot);
  const platser = Array.from({ length: PLATSER }, (_, nr) => `${namn}-${nr}`);
  const slappLaset = await vantaPaNamnet(`${namn}-bygger`, avbryt);
  try {
    const avtryck = bygg ? kodensAvtryck(rot) : undefined;
    if (avtryck !== undefined && !arByggt(rot, avtryck)) {
      for (const plats of platser) {
        const lamna = await taNamnet(plats);
        if (!lamna) throw new Error('Webben och studion måste byggas om, men ett annat startprogram kör dem ur samma mapp. Stäng det och försök igen.');
        await lamna();
      }
      rmSync(market(rot), { force: true });
      await allaFardiga(byggen.map(async (ett) => ett()));
      // Har någon ändrat koden under tiden vet ingen vad som kom med. Då byggs det om nästa gång.
      if (kodensAvtryck(rot) === avtryck) writeFileSync(market(rot), marketsText(rot, avtryck));
    }
    for (const plats of platser) {
      const lamna = await taNamnet(plats);
      if (lamna) return lamna;
    }
    throw new Error(`Fler än ${PLATSER} startprogram kör redan webben och studion ur samma mapp.`);
  } finally {
    await slappLaset();
  }
}

/** Väntar på alla, också när ett faller: de andra skriver fortfarande i sina mappar, och låset släpps först när de är klara. */
async function allaFardiga(arbeten: readonly Promise<unknown>[]): Promise<void> {
  const fallet = (await Promise.allSettled(arbeten)).find((utfall) => utfall.status === 'rejected');
  if (fallet) throw fallet.reason;
}

// Avtrycket ------------------------------------------------------------------------------------------------------

/** Det som bygget skriver själv eller aldrig läser. */
const UTANFOR = /^(?:node_modules|\.next|dist|\.vercel|next-env\.d\.ts|.*\.tsbuildinfo)$/;
const MILJOFIL = /\.env(?:\.|$)/;
const ROTENS_FILER = ['package.json', 'package-lock.json', 'tsconfig.bas.json', 'granser.json'];

/** Ändras när en fil i något av lagren, ett paket eller Node är en annan. En miljöfil öppnas aldrig, bara tiden läses. */
export function kodensAvtryck(rot: string): string {
  const summa = createHash('sha256').update(process.version);
  const taMed = (fil: string): void => {
    const innehall = MILJOFIL.test(fil) ? String(statSync(join(rot, fil)).mtimeMs) : readFileSync(join(rot, fil));
    summa.update(`\0${fil}\0${innehall.length}\0`).update(innehall);
  };
  const las = (mapp: string): void => {
    for (const post of readdirSync(join(rot, mapp), { withFileTypes: true }).toSorted((a, b) => (a.name < b.name ? -1 : 1))) {
      if (UTANFOR.test(post.name)) continue;
      if (post.isDirectory()) las(`${mapp}/${post.name}`);
      else taMed(`${mapp}/${post.name}`);
    }
  };
  for (const fil of ROTENS_FILER) taMed(fil);
  // Allt som ytorna får läsa ligger i lagren. Det här paketet gör det inte.
  for (const lager of (JSON.parse(readFileSync(join(rot, 'granser.json'), 'utf8')) as { lager: string[] }).lager) las(lager);
  return summa.digest('hex');
}

const byggmappen = (rot: string, yta: 'webb' | 'studio'): string => join(rot, 'ytor', yta, '.next');
/** Säger vilken kod som är byggd. Next tömmer mappen före varje bygge, så ett annat bygge tar bort filen. */
const market = (rot: string): string => join(byggmappen(rot, 'webb'), 'startprogrammets-bygge');
/** Med byggenas egna id:n: byggs en av ytorna för sig stämmer texten inte längre. */
const marketsText = (rot: string, avtryck: string): string =>
  [avtryck, ...(['webb', 'studio'] as const).map((yta) => readFileSync(join(byggmappen(rot, yta), 'BUILD_ID'), 'utf8'))].join('\n');

function arByggt(rot: string, avtryck: string): boolean {
  try {
    return readFileSync(market(rot), 'utf8') === marketsText(rot, avtryck);
  } catch {
    return false;
  }
}

// Låset ----------------------------------------------------------------------------------------------------------

/** Lika för alla som startar ur samma mapp, hur sökvägen än är skriven. */
function lasnamn(rot: string): string {
  const mapp = realpathSync.native(rot);
  return `scout-bygget-${createHash('sha256').update(process.platform === 'win32' ? mapp.toLowerCase() : mapp).digest('hex').slice(0, 16)}`;
}

/**
 * Windows och Linux har namn som inte är filer, och datorn tar bort dem när processen slutar. På andra system är namnet en
 * fil, som blir kvar efter en process som dödades.
 */
const UTAN_FIL = process.platform === 'win32' || process.platform === 'linux';
/** Var låset finns. fil väljer filen också i Linux, och finns bara till proven. Windows har aldrig någon fil. */
export const lasadress = (namn: string, fil = !UTAN_FIL): string =>
  process.platform === 'win32' ? `\\\\.\\pipe\\${namn}` : fil ? join(tmpdir(), `${namn}.sock`) : `\0${namn}`;

/**
 * Ett namn som bara ett startprogram på datorn kan ha åt gången. null när någon annan har det. På Windows och Linux släpper
 * datorn det när processen slutar, också när den dödas, så ett lås blir aldrig kvar. En fil som har blivit kvar tas aldrig
 * bort härifrån: två som gör det samtidigt kan båda få namnet.
 */
export async function taNamnet(namn: string, fil = !UTAN_FIL): Promise<Lamna | null> {
  const adress = lasadress(namn, fil);
  const arFil = fil && process.platform !== 'win32';
  const server = createServer((uttag) => uttag.destroy());
  server.listen(adress);
  try {
    // once kastar när servern ger error i stället.
    await once(server, 'listening');
  } catch (fel) {
    if ((fel as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw fel;
    if (!arFil || (await svarar(adress))) return null;
    // Bara filens namn: mappen är datorns egen, och ett fel får aldrig bära en lokal sökväg. Därför följer inte heller orsaken med.
    throw new Error(`Låset ${basename(adress)} bland datorns tillfälliga filer blev kvar efter ett startprogram som dödades. Ta bort filen och försök igen.`);
  }
  // Namnet håller aldrig en process vid liv.
  server.unref();
  return () => new Promise((klar) => void server.close(() => klar()));
}

const svarar = (adress: string): Promise<boolean> =>
  new Promise((klar) => {
    const uttag = connect(adress, () => {
      uttag.destroy();
      klar(true);
    }).once('error', () => klar(false));
  });

async function vantaPaNamnet(namn: string, avbryt?: AbortSignal): Promise<Lamna> {
  for (;;) {
    avbryt?.throwIfAborted();
    const lamna = await taNamnet(namn);
    if (lamna) return lamna;
    await vila(250);
  }
}
