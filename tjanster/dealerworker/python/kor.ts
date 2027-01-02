/**
 * Startar ett steg i byggkedjan i avbilden, alltid utan nät. Dealerworkern har själv nät, för databasen, och mätningens paket
 * skickar annars mätvärden till sin leverantör. Därför går varje steg genom utan_nat.py: går nätet inte att stänga startar
 * inget. Det gäller också på en annan dator än Linux.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import type { Byggsteg } from '@scout/innehall-dockor/byggformat';
import { antalTradar, textUr } from '../steg.ts';
import { KVITTO } from './kvitto.ts';

/** Platserna i avbilden, som Dockerfile lägger dem. */
export const PLATSER = {
  rigg: '/opt/python/rigg/bin/python',
  matning: '/opt/python/matning/bin/python',
  matmodeller: '/opt/matmodeller',
  blender: '/opt/blender/blender',
} as const;

const UTAN_NAT = join(import.meta.dirname, 'utan_nat.py');
const BYGGE = join(import.meta.dirname, 'bygge');
/** Inget ur miljön eller mappen läses, inget skrivs bredvid koden, och all text är UTF-8. */
const PYTHONFLAGGOR = ['-I', '-B', '-X', 'utf8'];
/** Förlagans tider och trådar. */
const LANGSTA_TID = 1_800_000;
const TRADAR = 2;

export type Stegval = {
  /** Filen som körs, från bygge/. */
  readonly skript: string;
  readonly argument: readonly string[];
  /** Jobbets egen mapp, hela sökvägen. */
  readonly mapp: string;
  /** Filen med munnens förval, bara till steget mun. */
  readonly forval?: string;
  readonly tid?: number;
  readonly avbryt?: AbortSignal;
};

/** Kommandot och miljön för ett steg, utan att köra det. */
export function stegetsStart({ skript, argument, forval }: Pick<Stegval, 'skript' | 'argument' | 'forval'>): { program: string; argument: string[]; miljo: Record<string, string> } {
  const tradar = String(Math.min(TRADAR, antalTradar() ?? TRADAR));
  return {
    program: PLATSER.rigg,
    argument: [...PYTHONFLAGGOR, UTAN_NAT, PLATSER.rigg, ...PYTHONFLAGGOR, join(BYGGE, skript), ...argument],
    miljo: {
      MATNINGENS_PYTHON: PLATSER.matning,
      MATMODELLER: PLATSER.matmodeller,
      BLENDER_EXE: PLATSER.blender,
      ...(forval !== undefined && { MUNNENS_FORVAL: forval }),
      // Stegen startar egna Pythonprogram, och de läser inte flaggorna ovan.
      PYTHONUTF8: '1',
      PYTHONDONTWRITEBYTECODE: '1',
      OPENBLAS_NUM_THREADS: tradar,
      OMP_NUM_THREADS: tradar,
    },
  };
}

/** Kör ett steg och ger det som det skrev. Ett steg som inte blir klart kastar Stegfel. */
export function korSteg({ skript, argument, forval, mapp, tid = LANGSTA_TID, avbryt }: Stegval): Promise<string> {
  return textUr({ ...stegetsStart({ skript, argument, forval }), mapp, tid, avbryt });
}

/** Dockans 3D-fil efter ett steg. Nästa steg tar emot den, och nekar den om den har ändrats sedan dess. */
export type Stegfil = { readonly modell: string; readonly sha256: string };
export type Docka = Stegfil & { readonly leder: number; readonly ansiktsformer: number };
/** Skelett, hudvikter, blinkning och mimik, men utan munhåla och utan slutprovet. */
export type Kropp = Docka & {
  /** Mitt emellan ögonen på ytan, i dockans egna meter. */
  readonly oga: readonly [number, number, number];
};
export type Kroppsval = {
  /** Den köpta ytan: en enda nät utan skelett, i stående A-pose. */
  readonly yta: string;
  /** Mappen som resultatet skrivs i. Där ligger också arbete/, med bilder av dockan. */
  readonly ut: string;
  /** Ett neutralt id. Det hamnar i filen, så det är aldrig ett namn. */
  readonly beteckning: string;
  readonly mapp: string;
  readonly avbryt?: AbortSignal;
};

/** Första steget: skelettet och huden, blinkningen, mimiken och armbågarna på den köpta ytan. */
export async function byggKroppen({ yta, ut, beteckning, mapp, avbryt }: Kroppsval): Promise<Kropp> {
  if (!/^[a-z\d]+(?:-[a-z\d]+)*$/.test(beteckning) || beteckning.length > 64) throw new Error('Beteckningen ska vara ett id: a-z, 0-9 och bindestreck.');
  await korSteg({ skript: 'grundperson/grundperson.py', argument: [yta, ut, beteckning], mapp, avbryt });
  return lasKroppen(ut);
}

const avtryckAv = async (fil: string): Promise<string> => createHash('sha256').update(await readFile(fil)).digest('hex');
const arAntal = (varde: unknown): varde is number => Number.isInteger(varde) && (varde as number) > 0;
const lasKvitto = async (fil: string): Promise<Record<string, unknown>> => JSON.parse(await readFile(fil, 'utf8')) as Record<string, unknown>;
const felKvitto = (steg: Byggsteg): Error => new Error(`Steget ${steg} lämnade ett kvitto som inte stämmer med sin modell.`);

/** Det som steget kropp lämnade i mappen. Ett kvitto som inte stämmer med sin modell nekas. */
export async function lasKroppen(ut: string): Promise<Kropp> {
  const { modell, sha256, leder, ansiktsformer } = await lasKvitto(join(ut, 'grundperson.json'));
  const { eye_pivot_mesh: oga } = await lasKvitto(join(ut, 'ogonpunkt.json'));
  const fil = join(ut, 'grundperson.glb');
  const arPunkt = (varde: unknown): varde is [number, number, number] => Array.isArray(varde) && varde.length === 3 && varde.every(Number.isFinite);
  if (modell !== 'grundperson.glb' || (await avtryckAv(fil)) !== sha256 || !arAntal(leder) || !arAntal(ansiktsformer) || !arPunkt(oga)) throw felKvitto('kropp');
  return { modell: fil, sha256, leder, ansiktsformer, oga };
}

/**
 * Munnens förval: hela sökvägen till filen, som aldrig ligger i Git. Bara filen med kvittots avtryck duger. Proven har inte filen
 * och säger med `pahittade` att de har gjort en egen. Den vägen är stängd i produktionen.
 */
export type Forval = string | { readonly pahittade: string };

/** Prövar förvalen och ger sökvägen. Kastar innan något har startat. */
async function provaForvalen(forval: Forval): Promise<string> {
  const pahittade = typeof forval !== 'string';
  if (pahittade && process.env.NODE_ENV === 'production') throw new Error('Påhittade förval duger bara i proven.');
  const fil = pahittade ? forval.pahittade : forval;
  const sha256 = await avtryckAv(fil).catch(() => null);
  if (sha256 === null) throw new Error('Munnens förval saknas eller går inte att läsa. De ligger utanför Git, se LAS-MIG.md.');
  if (!pahittade && sha256 !== KVITTO.utanforGit['forval.json']?.efter) throw new Error('Munnens förval har inte det avtryck som står i kvittot.');
  return fil;
}

export type Vidareval = {
  /** Filen från steget före. */
  readonly fran: Stegfil;
  /** En egen, ny mapp för stegets filer. */
  readonly ut: string;
  readonly mapp: string;
  readonly avbryt?: AbortSignal;
};

/** Gör ett steg på filen från steget före. En fil som har ändrats sedan dess stoppar innan något startas. */
async function korVidare(skript: string, { fran, ut, mapp, avbryt }: Vidareval, argument: readonly string[], forval?: string): Promise<void> {
  if ((await avtryckAv(fran.modell)) !== fran.sha256) throw new Error('Filen från steget före är ändrad.');
  await mkdir(ut, { recursive: true });
  await korSteg({ skript, argument, forval, mapp, avbryt });
}

/** De två stegen för munnen skriver samma slags kvitto: filen in, filen ut och stegets egna kontroller. */
export async function lasMunsteget(steg: 'mun' | 'tal', ut: string, fran: Stegfil): Promise<Stegfil> {
  const kvitto = await lasKvitto(join(ut, steg === 'mun' ? 'mun.mun-blick.json' : 'tal.lappformer.json'));
  const [inn, utfil] = [kvitto['in'], kvitto['ut']] as ({ sha256?: unknown } | undefined)[];
  const kontroller = kvitto['kontroller'];
  const modell = join(ut, `${steg}.glb`);
  const sha256 = await avtryckAv(modell);
  const godkand = Array.isArray(kontroller) && kontroller.length > 0 && kontroller.every((en: { ok?: unknown } | null) => en?.ok === true);
  if (inn?.sha256 !== fran.sha256 || utfil?.sha256 !== sha256 || !godkand) throw felKvitto(steg);
  return { modell, sha256 };
}

/** Andra steget: läpparna skiljs åt, och dockan får munhåla, tänder, käke, blick och leenden. Minerna har förlagans förvalda storlek. */
export async function byggMunnen(val: Vidareval & { readonly forval: Forval }): Promise<Stegfil> {
  const forval = await provaForvalen(val.forval);
  await korVidare('miner/mun_blick.py', val, ['--in', val.fran.modell, '--ut', join(val.ut, 'mun.glb')], forval);
  return lasMunsteget('mun', val.ut, val.fran);
}

/** Tredje steget: munformerna för tal, och resten av ansiktets uttryck. */
export async function byggMunformerna(val: Vidareval): Promise<Stegfil> {
  await korVidare('lappsynk/lappformer.py', val, ['--in', val.fran.modell, '--ut', join(val.ut, 'tal.glb')]);
  return lasMunsteget('tal', val.ut, val.fran);
}

/** Sista steget: underarmens vridleder, axlar, hals och höft. Dockan prövas mot standardskelettet och mimikens ordning i innehall/rigg. */
export async function gorFardig(val: Vidareval): Promise<Docka> {
  await korVidare('grundperson/export.py', val, [val.fran.modell, val.ut]);
  return lasDockan(val.ut);
}

/** Det som steget slut lämnade i mappen. */
export async function lasDockan(ut: string): Promise<Docka> {
  const { sha256, leder, former } = await lasKvitto(join(ut, 'anatomi.json'));
  const modell = join(ut, 'grundperson.glb');
  if ((await avtryckAv(modell)) !== sha256 || !arAntal(leder) || !arAntal(former)) throw felKvitto('slut');
  return { modell, sha256, leder, ansiktsformer: former };
}

export type Dockval = Kroppsval & {
  /** Läses bara när steget mun är kvar att göra. */
  readonly forval: Forval;
  /** Ett steg som redan är klart. Bygget börjar på nästa. */
  readonly efter?: Stegfil & { readonly steg: Exclude<Byggsteg, 'slut'> };
  /** Efter varje steg, innan nästa startar: här sparas filen. */
  readonly klart?: (steg: Byggsteg, fil: Stegfil) => void | Promise<void>;
};

/** Hela vägen från den köpta ytan till en färdig docka. Varje steg får en egen mapp i `ut`, med stegets namn. */
export async function byggDockan({ efter, klart, yta, ut, beteckning, forval, mapp, avbryt }: Dockval): Promise<Docka> {
  const redan = (...steg: Byggsteg[]): Stegfil | undefined => (efter && steg.includes(efter.steg) ? efter : undefined);
  const vidare = (steg: Byggsteg, fran: Stegfil): Vidareval => ({ fran, ut: join(ut, steg), mapp, avbryt });
  const spara = async <Fil extends Stegfil>(steg: Byggsteg, fil: Fil): Promise<Fil> => {
    await klart?.(steg, fil);
    return fil;
  };
  // Steget kropp tar flera minuter. Förvalen prövas före det, och en gång till när munnen ska göras.
  if (!redan('mun', 'tal')) await provaForvalen(forval);
  const kropp = redan('kropp', 'mun', 'tal') ?? (await spara('kropp', await byggKroppen({ yta, ut: join(ut, 'kropp'), beteckning, mapp, avbryt })));
  const mun = redan('mun', 'tal') ?? (await spara('mun', await byggMunnen({ ...vidare('mun', kropp), forval })));
  const tal = redan('tal') ?? (await spara('tal', await byggMunformerna(vidare('tal', mun))));
  return spara('slut', await gorFardig(vidare('slut', tal)));
}
