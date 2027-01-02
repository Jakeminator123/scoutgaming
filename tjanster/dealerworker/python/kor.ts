/**
 * Startar ett steg i byggkedjan i avbilden, alltid utan nät. Dealerworkern har själv nät, för databasen, och mätningens paket
 * skickar annars mätvärden till sin leverantör. Därför går varje steg genom utan_nat.py: går nätet inte att stänga startar
 * inget. Det gäller också på en annan dator än Linux.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { antalTradar, textUr } from '../steg.ts';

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
  readonly tid?: number;
  readonly avbryt?: AbortSignal;
};

/** Kommandot och miljön för ett steg, utan att köra det. */
export function stegetsStart({ skript, argument }: Pick<Stegval, 'skript' | 'argument'>): { program: string; argument: string[]; miljo: Record<string, string> } {
  const tradar = String(Math.min(TRADAR, antalTradar() ?? TRADAR));
  return {
    program: PLATSER.rigg,
    argument: [...PYTHONFLAGGOR, UTAN_NAT, PLATSER.rigg, ...PYTHONFLAGGOR, join(BYGGE, skript), ...argument],
    miljo: {
      MATNINGENS_PYTHON: PLATSER.matning,
      MATMODELLER: PLATSER.matmodeller,
      BLENDER_EXE: PLATSER.blender,
      // Stegen startar egna Pythonprogram, och de läser inte flaggorna ovan.
      PYTHONUTF8: '1',
      PYTHONDONTWRITEBYTECODE: '1',
      OPENBLAS_NUM_THREADS: tradar,
      OMP_NUM_THREADS: tradar,
    },
  };
}

/** Kör ett steg och ger det som det skrev. Ett steg som inte blir klart kastar Stegfel. */
export function korSteg({ skript, argument, mapp, tid = LANGSTA_TID, avbryt }: Stegval): Promise<string> {
  return textUr({ ...stegetsStart({ skript, argument }), mapp, tid, avbryt });
}

export type Kropp = {
  /** Dockans 3D-fil med skelett, hudvikter, blinkning och mimik, men utan munhåla och utan slutprovet. */
  readonly modell: string;
  readonly sha256: string;
  readonly leder: number;
  readonly ansiktsformer: number;
  /** Mitt emellan ögonen på ytan, i dockans egna meter. */
  readonly oga: readonly [number, number, number];
};
export type Kroppsval = {
  /** Den köpta ytan: en enda nät utan skelett, i stående A-pose. */
  readonly yta: string;
  /** Mappen som resultatet skrivs i. Där ligger också arbete/, med bilder av dockan, som nästa steg läser. */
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

/** Det som steget kropp lämnade i mappen. Ett kvitto som inte stämmer med sin modell nekas. */
export async function lasKroppen(ut: string): Promise<Kropp> {
  const las = async (namn: string): Promise<Record<string, unknown>> => JSON.parse(await readFile(join(ut, namn), 'utf8')) as Record<string, unknown>;
  const { modell, sha256, leder, ansiktsformer } = await las('grundperson.json');
  const { eye_pivot_mesh: oga } = await las('ogonpunkt.json');
  const fil = join(ut, 'grundperson.glb');
  const arAntal = (varde: unknown): varde is number => Number.isInteger(varde) && (varde as number) > 0;
  const arPunkt = (varde: unknown): varde is [number, number, number] => Array.isArray(varde) && varde.length === 3 && varde.every(Number.isFinite);
  if (modell !== 'grundperson.glb' || createHash('sha256').update(await readFile(fil)).digest('hex') !== sha256 || !arAntal(leder) || !arAntal(ansiktsformer) || !arPunkt(oga)) {
    throw new Error('Steget kropp lämnade ett kvitto som inte stämmer med sin modell.');
  }
  return { modell: fil, sha256, leder, ansiktsformer, oga };
}
