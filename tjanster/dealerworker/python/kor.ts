/**
 * Startar ett steg i byggkedjan i avbilden, alltid utan nät. Dealerworkern har själv nät, för databasen, och mätningens paket
 * skickar annars mätvärden till sin leverantör. Därför går varje steg genom utan_nat.py: går nätet inte att stänga startar
 * inget. Det gäller också på en annan dator än Linux.
 */
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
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
  /** Miljön som filen körs i: byggets, eller mätningens. */
  readonly python?: 'rigg' | 'matning';
  /** Filen som körs, från bygge/. */
  readonly skript: string;
  readonly argument: readonly string[];
  /** Jobbets egen mapp, hela sökvägen. */
  readonly mapp: string;
  /** Filen med munnens förval, bara till steget mun. */
  readonly forval?: string;
  /** Mappen med mätmodellerna. Bara proven anger en annan än avbildens. */
  readonly modeller?: string;
  readonly tid?: number;
  readonly avbryt?: AbortSignal;
};

/** Kommandot och miljön för ett steg, utan att köra det. */
export function stegetsStart({ python = 'rigg', skript, argument, forval, modeller = PLATSER.matmodeller }: Omit<Stegval, 'mapp' | 'tid' | 'avbryt'>): { program: string; argument: string[]; miljo: Record<string, string> } {
  const tradar = String(Math.min(TRADAR, antalTradar() ?? TRADAR));
  return {
    program: PLATSER.rigg,
    argument: [...PYTHONFLAGGOR, UTAN_NAT, PLATSER[python], ...PYTHONFLAGGOR, join(BYGGE, skript), ...argument],
    miljo: {
      MATNINGENS_PYTHON: PLATSER.matning,
      MATMODELLER: modeller,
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
export function korSteg({ mapp, tid = LANGSTA_TID, avbryt, ...val }: Stegval): Promise<string> {
  return textUr({ ...stegetsStart(val), mapp, tid, avbryt });
}

const avtryckUr = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex');
const avtryckAv = async (fil: string): Promise<string> => avtryckUr(await readFile(fil));

/** Modellerna som mätningen läser, med de avtryck som Dockerfile hämtar dem med. */
export const MATMODELLER: Readonly<Record<string, string>> = {
  'face_landmarker.task': '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
  'pose_landmarker_heavy.task': '64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b',
};

export type Personval = {
  /** Mappen med personens bilder och filmer, och inget annat. Varje fil heter som ett id, aldrig som personen: svaret nämner filerna. */
  readonly underlag: string;
  /** En egen, ny mapp för svaret: de valda bilderna och matning.json. */
  readonly ut: string;
  readonly mapp: string;
  readonly avbryt?: AbortSignal;
  readonly modeller?: string;
};
export type Matbild = {
  /** Hela sökvägen till bilden, som PNG. Den är punkt för punkt den som mättes. */
  readonly fil: string;
  readonly sha256: string;
  /** Filen i underlaget, och vilken bild i den. `tid` är sekunder in i filmen, och null för ett foto. */
  readonly kalla: string;
  readonly bild: number;
  readonly tid: number | null;
  /** Huvudets vridning, nickning och lutning i grader. Åt personens egen högra sida är yaw större än noll. */
  readonly yaw: number;
  readonly pitch: number;
  readonly roll: number;
  /** Från näsroten till hakan, i bildpunkter. */
  readonly ansiktshojd: number;
  readonly skarpa: number;
  /** Det som gör bilden sämre än den kunde vara: vinkel, utsnitt, ljus, bakgrund, uttryck, blick. */
  readonly anmarkningar: readonly string[];
};
export type Matkalla = {
  readonly fil: string;
  readonly sha256: string;
  readonly bilder: number;
  /** Bilder med precis ett ansikte. Bara de kan väljas. */
  readonly medAnsikte: number;
  /** Bilder med två ansikten eller fler. Är det här talet och medAnsikte 0 hittades inget ansikte i filen. */
  readonly flerAnsikten: number;
};
export type Matning = {
  /** matning.json med avtrycket. Det är uppgifter om personen: filen går bara till det privata lagret. */
  readonly fil: string;
  readonly sha256: string;
  readonly metod: string;
  /** Avtrycket av programmen, modellerna och inställningarna som mätte. */
  readonly profil: string;
  /** Varje fil som gick att läsa. */
  readonly kallor: readonly Matkalla[];
  /** Filerna som inte gick att läsa. Ett fel på datorn är inte filens: då faller steget. */
  readonly olasta: readonly { readonly fil: string; readonly skal: string }[];
  /** Alla vinklar, med högst tre bilder var och den bästa först. Saknas vinkeln i underlaget är listan tom. */
  readonly vinklar: readonly { readonly vinkel: string; readonly grader: number; readonly bilder: readonly Matbild[] }[];
  /** Personens egna miner, en bild per min. Tom när ingen syns, eller när en bild rakt fram saknas att jämföra med. */
  readonly miner: readonly (Matbild & { readonly min: Min })[];
};

/** Mäter personens bilder och filmer, och väljer den bästa bilden per vinkel och personens egna miner till munnen. */
export async function matPersonen({ underlag, ut, mapp, avbryt, modeller = PLATSER.matmodeller }: Personval): Promise<Matning> {
  const filer = await readdir(underlag, { withFileTypes: true });
  const arId = (namn: string): boolean => /^[a-z\d]+(?:-[a-z\d]+)*\.[a-z\d]{2,4}$/.test(namn);
  if (filer.length === 0 || !filer.every((fil) => fil.isFile() && arId(fil.name))) throw new Error('Underlaget ska vara en mapp med bara bilder och filmer, och varje fil ska heta som ett id: a-z, 0-9 och bindestreck.');
  for (const [modell, sha256] of Object.entries(MATMODELLER)) {
    if ((await avtryckAv(join(modeller, modell)).catch(() => null)) !== sha256) throw new Error(`Mätmodellen ${modell} saknas eller har fel avtryck. Avbilden hämtar den, se Dockerfile.`);
  }
  await mkdir(ut, { recursive: true });
  await korSteg({ python: 'matning', skript: '../mat_person.py', argument: [underlag, ut], modeller, mapp, avbryt });
  return lasMatningen(ut);
}

/** Det som mätningen lämnade i mappen. Ett svar med en annan form, eller som inte stämmer med sina bilder, nekas. */
export async function lasMatningen(ut: string): Promise<Matning> {
  const fil = join(ut, 'matning.json');
  try {
    const data = await readFile(fil);
    const { metod, profil, kallor, olasta, vinklar, miner } = JSON.parse(data.toString()) as Omit<Matning, 'fil' | 'sha256'>;
    const krav = (ja: boolean): void => {
      if (!ja) throw new Error('fel form');
    };
    const arTal = (...varden: unknown[]): boolean => varden.every(Number.isFinite);
    const arText = (...varden: unknown[]): boolean => varden.every((varde) => typeof varde === 'string' && varde !== '');
    const bilden = async <B extends Matbild>(bild: B, namn: string): Promise<B> => {
      const plats = join(ut, namn);
      krav(bild.fil === namn && (await avtryckAv(plats)) === bild.sha256);
      krav(arAntal(bild.bild) && kallor.some((kalla) => kalla.fil === bild.kalla && bild.bild <= kalla.bilder));
      krav((bild.tid === null || arTal(bild.tid)) && arTal(bild.yaw, bild.pitch, bild.roll, bild.ansiktshojd, bild.skarpa) && arText(...bild.anmarkningar));
      return { ...bild, fil: plats };
    };
    krav(arText(metod, profil, ...olasta.flatMap((en) => [en.fil, en.skal]), ...kallor.flatMap((en) => [en.fil, en.sha256])));
    krav(kallor.every((en) => arAntal(en.bilder) && arTal(en.medAnsikte, en.flerAnsikten) && en.medAnsikte + en.flerAnsikten <= en.bilder));
    krav(vinklar.length > 0 && vinklar.every((en) => /^[a-z\d-]{1,40}$/.test(en.vinkel) && arTal(en.grader)) && miner.every((en) => MINER.includes(en.min)));
    return {
      fil, sha256: avtryckUr(data), metod, profil, kallor, olasta,
      vinklar: await Promise.all(vinklar.map(async (en) => ({ ...en, bilder: await Promise.all(en.bilder.map((bild, nr) => bilden(bild, `${en.vinkel}-${nr + 1}.png`))) }))),
      miner: await Promise.all(miner.map((en) => bilden(en, `${en.min}.png`))),
    };
  } catch {
    // Skälet kan bära en sökväg, så det följer inte med.
    throw new Error('Mätningen lämnade ett svar som inte stämmer med sina bilder.');
  }
}

/** Bilderna av en persons ansikte som steget mun mäter. Mätningen ger sju av dem, och kamerans session de andra. */
export const MINER = ['rakt-fram', 'mimik-neutral', 'mimik-leende', 'mimik-leende-tander', 'mimik-oppen-mun', 'mimik-ogonbryn', 'mimik-slutna-ogon', 'blick-upp', 'blick-ner', 'blick-vanster', 'blick-hoger'] as const;
export type Min = (typeof MINER)[number];
export type Minbild = { readonly min: Min; readonly fil: string; readonly sha256: string };

/** Läser bilderna. Kastar innan något har startat när en saknas, är ändrad eller okänd, eller när ansiktet i vila saknas. */
async function lasMinbilderna(minbilder: readonly Minbild[] = []): Promise<ReadonlyMap<Min, Buffer>> {
  const bilder = new Map<Min, Buffer>();
  for (const { min, fil, sha256 } of minbilder) {
    const data = await readFile(fil).catch(() => null);
    if (!MINER.includes(min) || bilder.has(min) || data === null || avtryckUr(data) !== sha256) throw new Error('En minbild saknas, är ändrad, är dubbel eller visar en okänd min.');
    bilder.set(min, data);
  }
  if (bilder.size > 0 && !bilder.has('rakt-fram') && !bilder.has('mimik-neutral')) throw new Error('Minbilderna saknar ansiktet i vila: rakt-fram eller mimik-neutral.');
  return bilder;
}

/** Lägger bilderna i en egen mapp så som steget mun läser dem: som en session från kameran, där varje min är bekräftad. */
async function skrivSessionen(bilder: ReadonlyMap<Min, Buffer>, session: string): Promise<void> {
  await mkdir(session, { recursive: true });
  for (const [min, data] of bilder) await writeFile(join(session, `${min}.png`), data);
  const poster = [...bilder.keys()].map((min) => ({
    steg: min.replaceAll('-', '_'),
    fil: `${min}.png`,
    ...(min.startsWith('blick-') && { blick: { bekraftad_i_bilden: true, huvudet_rakt_i_bilden: true } }),
    ...(min.startsWith('mimik-') && { uttryck: { bekraftat_i_bilden: true } }),
  }));
  await writeFile(join(session, 'manifest.json'), JSON.stringify({ bilder: poster }));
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

/**
 * Andra steget: läpparna skiljs åt, och dockan får munhåla, tänder, käke, blick och leenden. Minerna får den storlek som personens
 * egna minbilder visar. En min utan bild, eller där inget ansikte hittas, får den förvalda storleken.
 */
export async function byggMunnen(val: Vidareval & { readonly forval: Forval; readonly minbilder?: readonly Minbild[] }): Promise<Stegfil> {
  const forval = await provaForvalen(val.forval);
  const bilder = await lasMinbilderna(val.minbilder);
  const session = join(val.ut, 'minbilder');
  if (bilder.size > 0) await skrivSessionen(bilder, session);
  await korVidare('miner/mun_blick.py', val, ['--in', val.fran.modell, '--ut', join(val.ut, 'mun.glb'), ...(bilder.size > 0 ? ['--session', session] : [])], forval);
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
  /** Personens egna miner, ur `matPersonen`. Utan dem har alla miner den förvalda storleken. */
  readonly minbilder?: readonly Minbild[];
  /** Ett steg som redan är klart. Bygget börjar på nästa. */
  readonly efter?: Stegfil & { readonly steg: Exclude<Byggsteg, 'slut'> };
  /** Efter varje steg, innan nästa startar: här sparas filen. */
  readonly klart?: (steg: Byggsteg, fil: Stegfil) => void | Promise<void>;
};

/** Hela vägen från den köpta ytan till en färdig docka. Varje steg får en egen mapp i `ut`, med stegets namn. */
export async function byggDockan({ efter, klart, yta, ut, beteckning, forval, minbilder, mapp, avbryt }: Dockval): Promise<Docka> {
  const redan = (...steg: Byggsteg[]): Stegfil | undefined => (efter && steg.includes(efter.steg) ? efter : undefined);
  const vidare = (steg: Byggsteg, fran: Stegfil): Vidareval => ({ fran, ut: join(ut, steg), mapp, avbryt });
  const spara = async <Fil extends Stegfil>(steg: Byggsteg, fil: Fil): Promise<Fil> => {
    await klart?.(steg, fil);
    return fil;
  };
  // Steget kropp tar flera minuter. Förvalen och minbilderna prövas före det, och en gång till när munnen ska göras.
  if (!redan('mun', 'tal')) await Promise.all([provaForvalen(forval), lasMinbilderna(minbilder)]);
  const kropp = redan('kropp', 'mun', 'tal') ?? (await spara('kropp', await byggKroppen({ yta, ut: join(ut, 'kropp'), beteckning, mapp, avbryt })));
  const mun = redan('mun', 'tal') ?? (await spara('mun', await byggMunnen({ ...vidare('mun', kropp), forval, minbilder })));
  const tal = redan('tal') ?? (await spara('tal', await byggMunformerna(vidare('tal', mun))));
  return spara('slut', await gorFardig(vidare('slut', tal)));
}
