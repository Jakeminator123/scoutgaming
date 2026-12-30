/** Startar ett program åt ett jobb: ren miljö, tidsgräns, avbrott och data genom rör. Alla program i workern startas här. */
import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, win32 } from 'node:path';
import process from 'node:process';
import type { Writable } from 'node:stream';

export type Programval = {
  readonly program: string;
  readonly argument: readonly string[];
  /** Jobbets egen mapp, hela sökvägen. Den är också programmets hemmapp och mapp för tillfälliga filer. */
  readonly mapp: string;
  /** Millisekunder, från start tills programmet är borta. */
  readonly tid: number;
  readonly avbryt?: AbortSignal;
  /** Det enda programmet får utöver den fasta listan. */
  readonly miljo?: Readonly<Record<string, string>>;
  readonly indata?: AsyncIterable<Uint8Array>;
};

export type Stegskal = 'saknas' | 'startade_inte' | 'tid' | 'avbrutet' | 'slutkod' | 'for_mycket_ut' | 'for_manga_rader';

const TEXT: Readonly<Record<Stegskal, string>> = {
  saknas: 'finns inte på datorn',
  startade_inte: 'gick inte att starta',
  tid: 'tog för lång tid',
  avbrutet: 'avbröts',
  slutkod: 'slutade med ett fel',
  for_mycket_ut: 'skrev för mycket',
  for_manga_rader: 'skrev för många rader',
};

/** Texten har bara programmets namn, skälet och slutkoden, så den går att spara. */
export class Stegfel extends Error {
  readonly skal: Stegskal;
  /** null också när programmet dödades av något annat, till exempel när minnet tog slut. */
  readonly slutkod: number | null;
  /** Det sista programmet skrev. Där kan filnamn stå, så det sparas aldrig i databasen. */
  readonly logg: string;

  constructor(program: string, skal: Stegskal, slutkod: number | null = null, logg = '') {
    // win32 delar på både / och \.
    super(`${win32.basename(program)} ${TEXT[skal]}${slutkod === null ? '' : ` (${slutkod})`}`);
    this.name = 'Stegfel';
    this.skal = skal;
    this.slutkod = slutkod;
    this.logg = logg;
  }
}

const WINDOWS = process.platform === 'win32';
/** Så länge får ett program på Linux avsluta sig själv. */
const FRIST = 5_000;
const LOGG_HOGST = 64 * 1024;
const TEXT_HOGST = 1024 * 1024;

/** En lista, inte workerns miljö: där finns adresser och nycklar. */
function programmetsMiljo(mapp: string, miljo: Programval['miljo']): Record<string, string> {
  const arvs = ['PATH', 'LANG', ...(WINDOWS ? ['SystemRoot', 'WINDIR'] : [])];
  // Windows läser hemmappen ur USERPROFILE, och Node fyller annars i datorns egen.
  const jobbets = ['HOME', 'TMPDIR', 'TEMP', 'TMP', ...(WINDOWS ? ['USERPROFILE'] : [])];
  return {
    ...Object.fromEntries(arvs.flatMap((namn) => (process.env[namn] === undefined ? [] : [[namn, process.env[namn]]]))),
    ...Object.fromEntries(jobbets.map((namn) => [namn, mapp])),
    ...miljo,
  };
}

function starta({ program, argument, mapp, miljo }: Programval) {
  try {
    return spawn(program, argument, {
      cwd: mapp,
      env: programmetsMiljo(mapp, miljo),
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      // En egen processgrupp på Linux, så att hela trädet går att döda på en gång.
      detached: !WINDOWS,
    });
  } catch {
    throw new Stegfel(program, 'startade_inte');
  }
}

function signalera(grupp: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-grupp, signal);
  } catch {
    // Gruppen är redan tom.
  }
}

/** Klart när Windows har dödat trädet. På Linux säger programmets exit när det är borta. */
function dodaTradet(barn: ChildProcess, pid: number): Promise<void> {
  if (!WINDOWS) {
    signalera(pid, 'SIGTERM');
    const hart = setTimeout(signalera, FRIST, pid, 'SIGKILL');
    barn.once('exit', () => clearTimeout(hart));
    return Promise.resolve();
  }
  return new Promise((klar) => {
    const sist = (): void => {
      barn.kill('SIGKILL');
      klar();
    };
    const taskkill = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe');
    spawn(taskkill, ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).once('error', sist).once('close', sist);
  });
}

/** Skriver en bit i taget och väntar tills den är borta. Slutar programmet läsa är det inget fel här: slutkoden avgör. */
async function mata(indata: AsyncIterable<Uint8Array>, stdin: Writable): Promise<void> {
  for await (const bit of indata) {
    if (stdin.destroyed) return;
    // Svaret kommer också när röret går sönder.
    await new Promise<void>((klar) => void stdin.write(bit, () => klar()));
  }
  stdin.end();
}

/**
 * Klart först när programmet är borta och las är färdig. Kastar las eller indata dödas programmet, och det felet lämnas
 * vidare. ut tar slut bara när programmet lyckades, annars kastar den: las kan alltså lita på att den har fått allt.
 * Slutar las läsa i förtid får programmet skriva klart, och resten kastas.
 */
export async function korProgram<T>(val: Programval & { readonly las: (ut: AsyncIterable<Uint8Array>) => Promise<T> }): Promise<T> {
  const { program, mapp, tid, avbryt, indata, las } = val;
  if (avbryt?.aborted) throw new Stegfel(program, 'avbrutet');
  const barn = starta(val);
  const { pid, stdin, stdout, stderr } = barn;
  if (pid === undefined) {
    const [fel] = (await once(barn, 'error')) as [NodeJS.ErrnoException];
    // En mapp som saknas ger samma kod som ett program som saknas.
    throw new Stegfel(program, fel.code === 'ENOENT' && existsSync(mapp) ? 'saknas' : 'startade_inte');
  }

  let stopp: { readonly skal: Stegskal } | { readonly fel: unknown } | undefined;
  let borta = false;
  let stangt = false;
  let dodat = Promise.resolve();
  let logg = Buffer.alloc(0);
  const stangRoren = (): void => {
    stdout.destroy();
    stderr.destroy();
  };
  // Det första skälet gäller. Rören stängs först när programmet är dött: annars hinner det sluta själv, och Windows
  // hittar då inte det som programmet har startat.
  const stoppa = (varfor: NonNullable<typeof stopp>): void => {
    if (stopp || stangt) return;
    stopp = varfor;
    if (borta) stangRoren();
    else dodat = dodaTradet(barn, pid);
  };
  const vidAvbrott = (): void => stoppa({ skal: 'avbrutet' });
  avbryt?.addEventListener('abort', vidAvbrott, { once: true });
  const klocka = setTimeout(() => stoppa({ skal: 'tid' }), tid);

  // Ett rör som går sönder syns i slutkoden. Utan lyssnare hade det fällt hela workern.
  for (const ror of [barn, stdin, stdout, stderr]) ror.on('error', () => {});
  stderr.on('data', (bit: Buffer) => {
    logg = Buffer.concat([logg, bit]).subarray(-LOGG_HOGST);
  });
  barn.once('exit', () => {
    borta = true;
    // Det som programmet lämnade efter sig håller annars rören öppna.
    if (!WINDOWS) signalera(pid, 'SIGKILL');
    if (stopp) stangRoren();
  });
  const slut = new Promise<void>((klar, nekad) => {
    barn.once('close', (kod: number | null) => {
      stangt = true;
      clearTimeout(klocka);
      avbryt?.removeEventListener('abort', vidAvbrott);
      if (!stopp && kod === 0) return klar();
      const fel = stopp && 'fel' in stopp ? stopp.fel : new Stegfel(program, stopp?.skal ?? 'slutkod', stopp ? null : kod, logg.toString());
      void dodat.then(() => nekad(fel));
    });
  });

  async function* ut(): AsyncGenerator<Uint8Array> {
    try {
      for await (const bit of stdout.iterator({ destroyOnReturn: false })) {
        if (stopp) break;
        yield bit as Buffer;
      }
    } catch (fel) {
      await slut;
      throw fel;
    }
    await slut;
  }
  const svar = (async () => las(ut()))();
  svar.then(() => stdout.resume(), (fel: unknown) => stoppa({ fel }));
  if (indata) mata(indata, stdin).catch((fel: unknown) => stoppa({ fel }));
  else stdin.end();

  const [programmet] = await Promise.allSettled([slut, svar]);
  if (programmet.status === 'rejected') throw programmet.reason;
  return svar;
}

/** Allt programmet skrev, som text. Högst 1 MB. */
export function textUr(val: Programval): Promise<string> {
  return korProgram({
    ...val,
    las: async (ut) => {
      const bitar: Uint8Array[] = [];
      let langd = 0;
      for await (const bit of ut) {
        langd += bit.length;
        if (langd > TEXT_HOGST) throw new Stegfel(val.program, 'for_mycket_ut');
        bitar.push(bit);
      }
      return Buffer.concat(bitar).toString();
    },
  });
}

/**
 * Ger ta en rad i taget, så att minnet inte växer med svaret. hogst är hela svaret i byte: det stoppar ett program som
 * aldrig slutar skriva, också när det aldrig byter rad. På Windows kan en rad sluta med \r.
 */
export function raderUr(val: Programval & { readonly hogst: number; readonly ta: (rad: string) => void }): Promise<void> {
  const { program, hogst, ta } = val;
  return korProgram({
    ...val,
    las: async (ut) => {
      const text = new TextDecoder();
      let langd = 0;
      let rest = '';
      for await (const bit of ut) {
        langd += bit.length;
        if (langd > hogst) throw new Stegfel(program, 'for_manga_rader');
        // En bit slutar var som helst, också mitt i en rad.
        const [forsta = '', ...fler] = text.decode(bit, { stream: true }).split('\n');
        rest += forsta;
        for (const rad of fler) {
          ta(rest);
          rest = rad;
        }
      }
      if (rest) ta(rest);
    },
  });
}

/** cpu är "kvot period" och minne är byte, som cgroup skriver dem. karnor är de som Node räknar med. */
export type Granser = { readonly cpu: string | null; readonly minne: string | null; readonly karnor: number };

const lasText = (fil: string): string | null => {
  try {
    return readFileSync(fil, 'utf8');
  } catch {
    return null;
  }
};

/** Containerns gränser ur cgroup v2, annars v1. */
export function lasGranser(las: (fil: string) => string | null = lasText): Granser {
  const rot = '/sys/fs/cgroup';
  const kvot = las(`${rot}/cpu/cpu.cfs_quota_us`);
  const period = las(`${rot}/cpu/cpu.cfs_period_us`);
  return {
    cpu: las(`${rot}/cpu.max`) ?? (kvot && period && `${kvot.trim()} ${period.trim()}`),
    minne: las(`${rot}/memory.max`) ?? las(`${rot}/memory/memory.limit_in_bytes`),
    karnor: availableParallelism(),
  };
}

/**
 * Trådarna ett program får: containerns kvot avrundad uppåt, högst en per GiB minne och aldrig fler än karnor. Ett
 * program räknar annars med värddatorns alla kärnor, och då tar minnet slut. Node sänker själv karnor efter kvoten men
 * FFmpeg gör det inte, så talet ges också när det är lika med karnor. null: ingen gräns, programmet väljer själv.
 */
export function antalTradar({ cpu, minne, karnor }: Granser = lasGranser()): number | null {
  const [kvot, period] = (cpu ?? '').trim().split(/\s+/).map(Number);
  const andel = (kvot ?? NaN) / (period ?? NaN);
  const byte = Number(minne?.trim() || NaN);
  const tak = [
    // v1 skriver -1 när ingen kvot finns.
    ...(andel > 0 && Number.isFinite(andel) ? [Math.ceil(andel)] : []),
    // v1 skriver ett tal nära 2^63 när ingen gräns finns.
    ...(byte > 0 && byte < 2 ** 40 ? [Math.floor(byte / 2 ** 30)] : []),
  ];
  return tak.length === 0 ? null : Math.max(1, Math.min(...tak, karnor));
}
