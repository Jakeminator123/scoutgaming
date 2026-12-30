// Internt: nedladdningscachen på disk. Den håller ett tak i byte och släpper bara ut filer vars avtryck är räknat.
import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { type FileHandle, lstat, mkdir, open, readdir, realpath, rename, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { FilFel } from './fel.ts';
import type { Filpost } from './format.ts';
import { kravInteAvbruten, sha256Av, somFilFel } from './leverantor.ts';
import type { Lagerval } from './typer.ts';

/** Webbfunktionens disk är 512 MB. */
export const FORVALD_CACHE = 400 * 1024 * 1024;
const FLEST_BEVIS = 1024;

// Delas av alla lager i processen, eftersom två lager kan ha samma mapp. Nyckeln är filens hela sökväg på disk.
/** Nedladdningar som pågår. */
const hamtas = new Map<string, Promise<string>>();
/** Beviset att avtrycket är räknat, för exakt den fil som låg på disken då. */
const provade = new Map<string, { sha256: string; stampel: string }>();
/** Hur många som har filen öppen. */
const lanade = new Map<string, number>();
/** Filerna per mapp, äldst använd först, och summan av deras byte. */
type Cachelage = { filer: Map<string, number>; byte: number; klar: Promise<void> };
const lagen = new Map<string, Cachelage>();

/** Skriver nästa bit av filen. */
export type Skriv = (bit: Uint8Array) => Promise<void>;
export type ProvadFil = {
  fil: FileHandle;
  /** Kastar om filen har ändrats eller bytts ut sedan avtrycket räknades. */
  kravOforandrad(): Promise<void>;
};
export type Cache = {
  tak: number;
  /** Var filen ligger, vare sig den är hämtad eller inte. */
  plats(post: Filpost): string;
  /** Skyddar filen från rensning tills svaret anropas. */
  lana(plats: string): () => void;
  /** Lägger filen i cachen om den inte redan ligger där. Två som vill ha samma fil delar en nedladdning. */
  hamta(post: Filpost, avbryt: AbortSignal | undefined, las: (skriv: Skriv) => Promise<void>): Promise<void>;
  /** Öppnar en hämtad fil och räknar avtrycket, om det inte redan är räknat för just den filen. */
  oppna(post: Filpost): Promise<ProvadFil>;
  /** Filen måste prövas igen nästa gång. */
  misstro(plats: string): void;
  taBort(post: Filpost): Promise<void>;
};

/** Räknas en gång per mapp. .part-filer hör till en pågående nedladdning och räknas aldrig. */
function lasLage(mapp: string): Cachelage {
  const finns = lagen.get(mapp);
  if (finns) return finns;
  const lage: Cachelage = { filer: new Map(), byte: 0, klar: Promise.resolve() };
  lage.klar = (async () => {
    const hittade: { plats: string; bytes: number; anvand: number }[] = [];
    for (const namn of await readdir(mapp).catch(() => [])) {
      if (namn.endsWith('.part')) continue;
      const plats = join(mapp, namn);
      const info = await lstat(plats).catch(() => null);
      if (info?.isFile()) hittade.push({ plats, bytes: info.size, anvand: info.mtimeMs });
    }
    hittade.sort((a, b) => a.anvand - b.anvand);
    for (const { plats, bytes } of hittade) if (!lage.filer.has(plats)) rakna(lage, plats, bytes);
  })();
  lagen.set(mapp, lage);
  return lage;
}

function rakna(lage: Cachelage, plats: string, bytes: number): void {
  lage.filer.set(plats, bytes);
  lage.byte += bytes;
}

function glom(lage: Cachelage, plats: string): void {
  lage.byte -= lage.filer.get(plats) ?? 0;
  lage.filer.delete(plats);
}

/** Filen blir senast använd, och sedan går de äldsta som ingen använder tills taket håller. Fäller aldrig en utlämning. */
async function anvand(mapp: string, plats: string, bytes: number, tak: number): Promise<void> {
  const lage = lasLage(mapp);
  await lage.klar;
  glom(lage, plats);
  rakna(lage, plats, bytes);
  const bort: [string, number][] = [];
  for (const rad of lage.filer) {
    if (lage.byte <= tak) break;
    if (rad[0] === plats || hamtas.has(rad[0]) || lanade.has(rad[0])) continue;
    glom(lage, rad[0]);
    bort.push(rad);
  }
  for (const [gammal, storlek] of bort) {
    provade.delete(gammal);
    await unlink(gammal).catch((fel: NodeJS.ErrnoException) => {
      // Ligger kvar, till exempel för att något annat har den öppen i Windows. Då räknas den igen, som nyast.
      if (fel.code !== 'ENOENT' && !lage.filer.has(gammal)) rakna(lage, gammal, storlek);
    });
  }
}

const sammaPlats = (a: string, b: string): boolean => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);

/** Mappen får inte vara en länk eller nås genom en. */
async function kravEgenMapp(mapp: string): Promise<void> {
  await mkdir(mapp, { recursive: true });
  if (!(await lstat(mapp)).isDirectory() || !sammaPlats(await realpath(mapp), mapp)) throw new FilFel('nekad');
}

type Filinfo = { dev: bigint; ino: bigint; size: bigint; mtimeNs: bigint; ctimeNs: bigint };
const stampelAv = (info: Filinfo): string => `${info.dev}:${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;

async function kravOforandrad(fil: FileHandle, plats: string, stampel: string): Promise<void> {
  const nulage = Promise.all([fil.stat({ bigint: true }), lstat(plats, { bigint: true }), realpath(plats)]);
  const [oppnad, nu, verklig] = await nulage.catch(() => {
    throw new FilFel('inaktuell');
  });
  const samma = oppnad.isFile() && nu.isFile() && stampelAv(oppnad) === stampel && stampelAv(nu) === stampel;
  if (!samma || !sammaPlats(verklig, plats)) throw new FilFel('inaktuell');
}

async function oppna(plats: string, post: Filpost): Promise<ProvadFil> {
  const info = await lstat(plats, { bigint: true });
  if (!info.isFile() || info.size !== BigInt(post.bytes)) throw new FilFel('inaktuell');
  const fil = await open(plats, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const oppnad = await fil.stat({ bigint: true });
    const stampel = stampelAv(oppnad);
    if (!oppnad.isFile() || stampel !== stampelAv(info)) throw new FilFel('inaktuell');
    const bevis = provade.get(plats);
    provade.delete(plats);
    if (bevis?.sha256 !== post.sha256 || bevis.stampel !== stampel) {
      const hash = createHash('sha256');
      for await (const bit of fil.createReadStream({ autoClose: false, start: 0 })) hash.update(bit as Buffer);
      if (hash.digest('hex') !== post.sha256) throw new FilFel('inaktuell');
    }
    // Fångar också en fil som ändrades medan avtrycket räknades.
    await kravOforandrad(fil, plats, stampel);
    provade.set(plats, { sha256: post.sha256, stampel });
    for (const aldst of provade.keys()) {
      if (provade.size <= FLEST_BEVIS) break;
      provade.delete(aldst);
    }
    return { fil, kravOforandrad: () => kravOforandrad(fil, plats, stampel) };
  } catch (fel) {
    await fil.close().catch(() => {});
    throw fel;
  }
}

/** Skriver till en .part-fil, som får sitt namn först när las har gått igenom. */
async function laddaNed(mapp: string, plats: string, post: Filpost, avbryt: AbortSignal | undefined, las: (skriv: Skriv) => Promise<void>): Promise<void> {
  await kravEgenMapp(mapp);
  const finns = await lstat(plats).catch((fel: NodeJS.ErrnoException) => {
    if (fel.code === 'ENOENT') return null;
    throw fel;
  });
  if (finns) {
    if (!finns.isFile() || finns.size !== post.bytes) throw new FilFel('inaktuell');
    return;
  }
  const tillfallig = `${plats}.${randomUUID()}.part`;
  let fil: FileHandle | undefined;
  try {
    await las(async (bit) => {
      fil ??= await open(tillfallig, 'wx');
      for (let skrivet = 0; skrivet < bit.byteLength; ) {
        skrivet += (await fil.write(bit, skrivet, bit.byteLength - skrivet)).bytesWritten;
      }
    });
    await fil?.sync();
    await fil?.close();
    fil = undefined;
    kravInteAvbruten(avbryt);
    await rename(tillfallig, plats);
  } finally {
    await fil?.close().catch(() => {});
    await unlink(tillfallig).catch(() => {});
  }
}

async function vantaPa(hamtning: Promise<string>, avbryt: AbortSignal | undefined): Promise<void> {
  const { promise: avbrott, reject } = Promise.withResolvers<never>();
  const geUpp = (): void => reject(new FilFel('avbruten'));
  avbryt?.addEventListener('abort', geUpp, { once: true });
  try {
    await Promise.race([hamtning, avbrott]);
  } finally {
    avbryt?.removeEventListener('abort', geUpp);
  }
}

export function skapaCache({ cacheMapp, cacheByte = 0 }: Pick<Lagerval, 'cacheMapp' | 'cacheByte'>): Cache {
  const mapp = resolve(cacheMapp ?? join(tmpdir(), 'scout-filer'));
  const tak = Number.isSafeInteger(cacheByte) && cacheByte > 0 ? cacheByte : FORVALD_CACHE;
  const platsFor = ({ path }: Filpost): string => join(mapp, `${sha256Av(path)}.${path.split('.').at(-1)}`);

  return {
    tak,
    plats: platsFor,

    lana(plats) {
      lanade.set(plats, (lanade.get(plats) ?? 0) + 1);
      let slappt = false;
      return () => {
        if (slappt) return;
        slappt = true;
        const kvar = (lanade.get(plats) ?? 1) - 1;
        if (kvar > 0) lanade.set(plats, kvar);
        else lanade.delete(plats);
      };
    },

    async hamta(post, avbryt, las) {
      kravInteAvbruten(avbryt);
      const plats = platsFor(post);
      const pagar = hamtas.get(plats);
      // Den som bara väntar kan ge upp utan att avbryta nedladdningen, som hör till någon annan.
      if (pagar) return vantaPa(pagar, avbryt);
      const hamtning = laddaNed(mapp, plats, post, avbryt, las)
        .then(async () => {
          await anvand(mapp, plats, post.bytes, tak);
          return plats;
        })
        .catch((fel: unknown) => {
          throw somFilFel(fel);
        })
        .finally(() => hamtas.delete(plats));
      hamtas.set(plats, hamtning);
      await hamtning;
    },

    oppna: (post) =>
      oppna(platsFor(post), post).catch((fel: unknown) => {
        throw somFilFel(fel);
      }),

    misstro: (plats) => void provade.delete(plats),

    async taBort(post) {
      const plats = platsFor(post);
      provade.delete(plats);
      await unlink(plats).catch(() => {});
      const lage = lagen.get(mapp);
      if (lage) glom(lage, plats);
    },
  };
}
