// Läser ett uppackat rörelsepaket till minnet: manifestet, underlaget, spåret och styrkodens avtryck. Filmerna öppnas inte här.
//
// `Paket` bär paketets egna id:n, sökvägar och bildnummer. Därför når ingenting härifrån en dörr i package.json, och inget
// av det får skrivas ut. Fel från JSON.parse och filsystemet bär text ur källan och görs alltid om till ett Paketfel.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import type { HandNr, Plats } from '@scout/innehall-bord/format';
import type { Ruta } from '../format.ts';
import { foljerTeckenregeln, rutaUr, type Kvitto, type Sedda, type Slag } from './format.ts';

/** Det som behövs för att peka ut en film i ett fel. */
export type Filmpekare = { readonly sha256: string; readonly kategori: string; readonly fran: string; readonly till: string };

/**
 * Paketet går inte att ta in. Felet är en mening som går att visa som den är: den har ingen text ur paketet, och en film
 * pekas ut med de tolv första tecknen i sitt avtryck. Kategorin och ställningarna finns i `film`, för den som har prövat dem
 * mot namnlistan.
 */
export class Paketfel extends Error {
  readonly film: Filmpekare | undefined;
  constructor(mening: string, film?: Filmpekare) {
    super(film ? `Filmen ${film.sha256.slice(0, 12)}: ${mening}` : mening);
    this.name = 'Paketfel';
    // Bara de fyra fälten: den som anropar kan lämna en hel Paketfilm, som bär sökvägen och id:t.
    this.film = film && { sha256: film.sha256, kategori: film.kategori, fran: film.fran, till: film.till };
  }
}

/** Manifestets egna ord om en film. De är en kontroll av tolka.ts, aldrig en källa: listan skrivs ur det som id:t säger. */
export type Filmuppgifter = {
  readonly handling?: string;
  readonly plats?: number;
  readonly hand?: number;
  readonly kort?: number;
  readonly riktning?: string;
  readonly variant?: string;
};

export type Paketfilm = Filmpekare & {
  /** Sökvägen i paketet, och hela sökvägen på datorn. Skrivs aldrig ut. */
  readonly fil: string;
  readonly sokvag: string;
  readonly id?: string;
  /** Första ledet i `fil`. En del har källans mapp. */
  readonly mapp: string;
  readonly rutor: number;
  /** Manifestets uppgift om första och sista bilden. Att den stämmer med `bilder` och med posen prövas i kontroll.ts. */
  readonly franId: number;
  readonly tillId: number;
  /** Manifestets uppgift om vilken hand en delning tar kortet från, när den finns. Att id:t säger samma sak prövas i kontroll.ts. */
  readonly franHand?: number;
  /** Bara de uppgifter som manifestet har. Att de säger samma sak som id:t prövas i kontroll.ts. */
  readonly uppgifter: Filmuppgifter;
  /** Bildens nummer i spåret, ett per ruta. */
  readonly bilder: readonly number[];
  /** För en del: avtrycket av filmen den är kapad ur, och rutan där den börjar. */
  readonly ur?: string;
  readonly start?: number;
};

/** `mal` finns när ställningen är ett lagt kort. Dealerns kort har bara `kort`. */
export type Paketpos = { readonly bild: number; readonly mal?: { readonly plats?: Plats; readonly hand?: HandNr; readonly kort: number } };

export type Paketpost = { readonly ruta: Ruta; readonly synlig: boolean };

/** Det som manifestet säger om hur paketet är gjort: commiten i games, dockans höjd i scenen och hållningens version. */
export type Ursprung = Pick<Kvitto, 'gamesCommit' | 'scenCm' | 'hallningsversion'>;

export type Paket = {
  /** SHA-256 av manifest.json. */
  readonly avtryck: string;
  readonly schema: number;
  readonly version: string;
  readonly bilderPerSekund: number;
  readonly bild: { readonly bredd: number; readonly hojd: number };
  /** Manifestets `antal`, och längden på varje lista i manifestet. */
  readonly antal: Readonly<Record<string, number>>;
  readonly langder: Readonly<Record<string, number>>;
  /** Nycklarna i `antal` vars värde inte är ett heltal från 0, med värdets slag. Värdet självt lämnas. */
  readonly antalOtolkat: Readonly<Record<string, Slag>>;
  /** I manifestets ordning. */
  readonly filmer: readonly Paketfilm[];
  readonly poser: ReadonlyMap<string, Paketpos>;
  /** Spåret, med bildens nummer som nyckel. */
  readonly spar: ReadonlyMap<number, Paketpost>;
  readonly hoft: readonly number[];
  readonly poster: { readonly uppgivet: number; readonly raknat: number };
  /** Hur många poster som bär varje fält: de som formatet tar emot, och de som lämnas. */
  readonly falt: { readonly medMottagare: Readonly<Record<string, number>>; readonly utanMottagare: Readonly<Record<string, number>> };
  /** `lutning` och `roll` i radianer, som paketet har dem. `ovriga` är kamerans fält som bordets mått inte har. */
  readonly kamera: {
    readonly brannvidd: number;
    readonly lutning: number;
    readonly roll: number;
    readonly hojd: number;
    readonly mitt: { readonly x: number; readonly y: number };
    readonly bild: { readonly bredd: number; readonly hojd: number };
    readonly ovriga: readonly string[];
  };
  readonly basdocka: string;
  /** SHA-256 av varje fil i underlaget, med filens namn som nyckel. */
  readonly underlag: Readonly<Record<string, string>>;
  /** Avtrycken av filerna i mappen styrkod, se `lasStyrkod`. Saknas när paketet inte har mappen. */
  readonly styrkod?: readonly string[];
} & Ursprung;

type Post = Readonly<Record<string, unknown>>;

const arHash = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const arHeltal = (v: unknown, minst = 0): v is number => Number.isSafeInteger(v) && (v as number) >= minst;
const arTal = (v: unknown): v is number => Number.isFinite(v);

function post(v: unknown, vad: string): Post {
  if (typeof v === 'object' && v !== null && !Array.isArray(v)) return v as Post;
  throw new Paketfel(`${vad} saknas eller har fel form.`);
}
function rad(v: unknown, vad: string): readonly unknown[] {
  if (Array.isArray(v)) return v;
  throw new Paketfel(`${vad} saknas eller har fel form.`);
}
function krav<T>(v: unknown, prov: (v: unknown) => v is T, vad: string): T {
  if (prov(v)) return v;
  throw new Paketfel(`${vad} saknas eller har fel form.`);
}
const antalet = (v: unknown, vad: string): number => krav(v, arHeltal, vad);
const minstEtt = (v: unknown, vad: string): number => krav(v, (x): x is number => arHeltal(x, 1), vad);
const talet = (v: unknown, vad: string): number => krav(v, arTal, vad);
/** Kommer med i listan eller kvittot, så det lyder under teckenregeln. */
const kod = (v: unknown, vad: string): string => krav(v, foljerTeckenregeln, vad);

/** SHA-256 av en fil. Den läses i bitar, så storleken spelar ingen roll. */
export async function filavtryck(sokvag: string): Promise<string> {
  const hash = createHash('sha256');
  try {
    await pipeline(createReadStream(sokvag), hash);
  } catch {
    throw new Paketfel('En fil i paketet går inte att läsa.');
  }
  return hash.digest('hex');
}

/** Hela sökvägen till en fil i paketet. Null när den saknas eller leder ut ur mappen, också genom en länk. */
async function hittaFil(rot: string, fil: string): Promise<string | null> {
  if (/[\\:\0]/.test(fil) || fil.split('/').some((led) => led === '' || led === '.' || led === '..')) return null;
  const sokvag = await realpath(join(rot, fil)).catch(() => null);
  return sokvag?.startsWith(rot.endsWith(sep) ? rot : rot + sep) ? sokvag : null;
}

async function lasJson(rot: string, fil: string): Promise<{ innehall: unknown; avtryck: string }> {
  const sokvag = await hittaFil(rot, fil);
  const bytes = sokvag === null ? null : await readFile(sokvag).catch(() => null);
  if (bytes === null) throw new Paketfel(`${fil} saknas i mappen.`);
  try {
    return { innehall: JSON.parse(bytes.toString('utf8')), avtryck: createHash('sha256').update(bytes).digest('hex') };
  } catch {
    throw new Paketfel(`${fil} är inte giltig JSON.`);
  }
}

/** `uppackat` är byte i hela filen, och `rad` är tecken i en rad. */
export type Spargranser = { readonly uppackat: number; readonly rad: number };

/** Säkerhetstak, så att en trasig fil inte fyller minnet. De är satta med god marginal och är inga tal ur ett paket. */
export const SPARGRANSER: Spargranser = { uppackat: 256 * 1024 * 1024, rad: 64 * 1024 };

/**
 * Raderna i en packad textfil, en i taget. Pipeline gör att ett fel i läsningen eller uppackningen når den som anropar.
 * Gränserna prövas för varje bit som packas upp, också mot raden som inte har slutat än.
 */
export async function varjeRad(sokvag: string, gor: (rad: string) => void, granser: Spargranser = SPARGRANSER): Promise<void> {
  // Större bitar än förvalet på 16 KiB: varje bit är en väntan, och ett helt spår blir annars långsamt.
  const packaUpp = createGunzip({ chunkSize: 256 * 1024 });
  packaUpp.setEncoding('utf8');
  await pipeline(createReadStream(sokvag), packaUpp, async (text: AsyncIterable<string>) => {
    let rest = '';
    let uppackat = 0;
    let klara = 0;
    for await (const bit of text) {
      uppackat += Buffer.byteLength(bit);
      if (uppackat > granser.uppackat) throw new Paketfel(`Spåret är större än ${granser.uppackat} byte uppackat.`);
      const rader = (rest + bit).split('\n');
      const lang = rader.findIndex((ett) => ett.length > granser.rad);
      if (lang >= 0) throw new Paketfel(`Rad ${klara + lang + 1} i spåret är längre än ${granser.rad} tecken.`);
      rest = rader.pop()!;
      klara += rader.length;
      rader.forEach(gor);
    }
    gor(rest);
  });
}

/**
 * En post i spåret, med bildens nummer, rutan och uppgiften om kortet syns. Paketets spår och ett klipps spårfil i lagret
 * prövas båda här. `vad` inleder felet. `sedda` samlar fälten som formatet har, och dem som lämnas.
 */
export function lasPost(v: unknown, vad: string, sedda?: Sedda): Paketpost & { readonly bild: number } {
  const { id, f, synlig, ...resten } = post(v, vad);
  const bild = antalet(id, `${vad}: bildens nummer`);
  if (typeof synlig !== 'boolean') throw new Paketfel(`${vad}: uppgiften om kortet syns saknas eller har fel form.`);
  sedda?.med.add('synlig');
  for (const namn of Object.keys(resten)) sedda?.utan.add(foljerTeckenregeln(namn) ? namn : 'annat');
  try {
    return { bild, ruta: rutaUr(f, sedda), synlig };
  } catch (fel) {
    // Felet kommer ur rutaUr och nämner bara formatets egna fält.
    throw new Paketfel(`${vad}: ${fel instanceof TypeError ? fel.message : 'rutan har fel form.'}`);
  }
}

/** `filer` är filer och mappar i mappen styrkod, och `byte` är filernas storlek tillsammans. */
export type Styrkodsgranser = { readonly filer: number; readonly byte: number };

/** Säkerhetstak, som SPARGRANSER: satta med god marginal, och inga tal ur ett paket. */
export const STYRKODSGRANSER: Styrkodsgranser = { filer: 1024, byte: 32 * 1024 * 1024 };

/**
 * Avtrycken av varje fil i paketets mapp styrkod, sorterade, eller undefined när mappen saknas. Ett avtryck är sha256 av
 * filens text med radslutet LF. Det är samma räkning som avtryck() i innehall/rigg/ta-in.ts, så att talen går att jämföra med
 * `fore` i riggens kvitto. Mappen är paketets kopia av koden som ställer dockan. Filernas namn och sökvägar lämnas, och
 * en länk följs aldrig.
 */
export async function lasStyrkod(rot: string, granser: Styrkodsgranser = STYRKODSGRANSER): Promise<readonly string[] | undefined> {
  const nej = (): never => {
    throw new Paketfel('Mappen styrkod i paketet går inte att läsa.');
  };
  const slag = await lstat(join(rot, 'styrkod')).catch((fel: NodeJS.ErrnoException) => (fel.code === 'ENOENT' ? null : nej()));
  if (slag === null) return undefined;
  if (!slag.isDirectory()) throw new Paketfel('styrkod i paketet är ingen mapp.');
  const avtryck: string[] = [];
  let [antal, storlek] = [0, 0];
  const mappar = [join(rot, 'styrkod')];
  for (let mapp = mappar.pop(); mapp !== undefined; mapp = mappar.pop()) {
    for (const sak of await readdir(mapp, { withFileTypes: true }).catch(nej)) {
      antal += 1;
      if (antal > granser.filer) throw new Paketfel(`Mappen styrkod har fler än ${granser.filer} filer och mappar.`);
      const sokvag = join(mapp, sak.name);
      if (sak.isDirectory()) mappar.push(sokvag);
      else if (!sak.isFile()) throw new Paketfel('Mappen styrkod har något som varken är en fil eller en mapp.');
      else {
        // Storleken prövas innan filen läses, så att en enda stor fil aldrig når minnet.
        storlek += (await lstat(sokvag).catch(nej)).size;
        if (storlek > granser.byte) throw new Paketfel(`Mappen styrkod är större än ${granser.byte} byte.`);
        const text = await readFile(sokvag, 'utf8').catch(nej);
        avtryck.push(createHash('sha256').update(text.replaceAll('\r\n', '\n')).digest('hex'));
      }
    }
  }
  return avtryck.sort();
}

async function lasSparet(rot: string, fil: string): Promise<Pick<Paket, 'spar' | 'falt'> & { raknat: number; avtryck: string }> {
  const sokvag = await hittaFil(rot, fil);
  if (sokvag === null) throw new Paketfel(`${fil} saknas i mappen.`);
  const spar = new Map<number, Paketpost>();
  const med = new Map<string, number>();
  const utan = new Map<string, number>();
  const rakna = (antal: Map<string, number>, falt: Iterable<string>): void => {
    for (const namn of falt) antal.set(namn, (antal.get(namn) ?? 0) + 1);
  };
  let nr = 0;
  const lasRad = (text: string): void => {
    nr += 1;
    if (text.trim() === '') return;
    const vad = `Rad ${nr} i spåret`;
    let v: unknown;
    try {
      v = JSON.parse(text);
    } catch {
      throw new Paketfel(`${vad} är inte giltig JSON.`);
    }
    const sedda: Sedda = { med: new Set(), utan: new Set() };
    const { bild, ...lastPost } = lasPost(v, vad, sedda);
    if (spar.has(bild)) throw new Paketfel(`${vad}: bilden har redan en post.`);
    spar.set(bild, lastPost);
    rakna(med, sedda.med);
    rakna(utan, sedda.utan);
  };
  try {
    await varjeRad(sokvag, lasRad);
  } catch (fel) {
    throw fel instanceof Paketfel ? fel : new Paketfel('Spåret går inte att packa upp.');
  }
  const iOrdning = (antal: Map<string, number>) => Object.fromEntries([...antal].sort(([a], [b]) => (a < b ? -1 : 1)));
  return { spar, falt: { medMottagare: iOrdning(med), utanMottagare: iOrdning(utan) }, raknat: spar.size, avtryck: await filavtryck(sokvag) };
}

function lasPoser(poses: unknown, a3s: unknown, spar: Paket['spar']): Paket['poser'] {
  const poser = new Map<string, Paketpos>();
  const lagda = new Map(Object.entries(post(a3s, 'Listan över lagda kort')));
  for (const [namn, bild] of Object.entries(post(poses, 'Listan över ställningar'))) {
    const vad = `Ställning ${poser.size + 1}`;
    kod(namn, `${vad}: namnet`);
    if (!spar.has(antalet(bild, `${vad}: bildens nummer`))) throw new Paketfel(`${vad} saknar post i spåret.`);
    const lagt = lagda.get(namn);
    lagda.delete(namn);
    if (lagt === undefined) {
      poser.set(namn, { bild: bild as number });
      continue;
    }
    const { plats, hand, kort } = post(lagt, `${vad}: kortet`);
    // Dealerns kort har varken plats eller hand. Finns bara det ena är uppgiften trasig, och nekas nedan.
    if ((plats ?? hand ?? null) === null) {
      poser.set(namn, { bild: bild as number, mal: { kort: minstEtt(kort, `${vad}: kortets nummer`) } });
      continue;
    }
    if (minstEtt(plats, `${vad}: platsen`) > 7 || minstEtt(hand, `${vad}: handen`) > 4) throw new Paketfel(`${vad}: platsen eller handen finns inte på bordet.`);
    poser.set(namn, { bild: bild as number, mal: { plats: plats as Plats, hand: hand as HandNr, kort: minstEtt(kort, `${vad}: kortets nummer`) } });
  }
  if (lagda.size > 0) throw new Paketfel('Ett lagt kort hör till en ställning som inte finns.');
  return poser;
}

/** Bildnumren per film: hela filmer ur rorelser.json och delar ur delar.json. */
function lasBilder(...listor: readonly unknown[]): ReadonlyMap<unknown, unknown> {
  return new Map(
    listor.flatMap((v) => rad(v, 'Underlagets lista över filmer')).map((v) => {
      const { path, ids } = post(v, 'En film i underlaget');
      return [path, ids];
    }),
  );
}

/** Uppgiften som den är, eller undefined när den saknas. Null är detsamma som ingen uppgift. */
function frivillig<T>(v: unknown, prov: (v: unknown) => v is T, nej: () => never): T | undefined {
  if (v === undefined || v === null) return undefined;
  return prov(v) ? v : nej();
}

const arNummer = (v: unknown): v is number => arHeltal(v, 1);

/** Manifestets sex egna uppgifter om en film. Här prövas bara formen: vad de får säga avgörs i kontroll.ts. */
function lasUppgifter(v: Post, nej: (mening: string) => never): Filmuppgifter {
  const las = <T>(namn: keyof Filmuppgifter, prov: (v: unknown) => v is T) => {
    const varde = frivillig(v[namn], prov, () => nej(`fältet ${namn} i manifestet har fel form.`));
    return varde === undefined ? {} : { [namn]: varde };
  };
  return {
    ...las('handling', foljerTeckenregeln), ...las('plats', arNummer), ...las('hand', arNummer), ...las('kort', arNummer),
    ...las('riktning', foljerTeckenregeln), ...las('variant', foljerTeckenregeln),
  };
}

/** Manifestets rad för en film, prövad för sig. `kalla` är sökvägen till filmen en del är kapad ur. */
async function lasFilm(v: unknown, vad: string, rot: string, bildnummer: ReadonlyMap<unknown, unknown>) {
  const { fil, id, kategori, fran, till, rutor, franId, tillId, franHand, sha256, kalla, start, ...resten } = post(v, vad);
  const film: Filmpekare = {
    sha256: krav(sha256, arHash, `${vad}: avtrycket`),
    kategori: kod(kategori, `${vad}: kategorin`),
    fran: kod(fran, `${vad}: ställningen i början`),
    till: kod(till, `${vad}: ställningen i slutet`),
  };
  const nej = (mening: string): never => {
    throw new Paketfel(mening, film);
  };
  if (typeof fil !== 'string') return nej('sökvägen saknas.');
  const [mapp, ...under] = fil.split('/');
  // Utan den här regeln blir filnamnet en mapp i listan.
  if (under.length === 0 || !foljerTeckenregeln(mapp)) return nej('filen ligger inte i en mapp med ett giltigt namn.');
  const sokvag = (await hittaFil(rot, fil)) ?? nej('filen saknas, eller så leder sökvägen ut ur mappen.');
  const bilder = bildnummer.get(fil);
  if (!Array.isArray(bilder) || !bilder.every((bild) => arHeltal(bild))) return nej('bildernas nummer saknas i underlaget.');
  if (!arHeltal(rutor, 1) || rutor !== bilder.length) return nej('antalet rutor är inte detsamma i manifestet och underlaget.');
  if (!arHeltal(franId) || !arHeltal(tillId)) return nej('numret på första eller sista bilden saknas.');
  // Null är detsamma som ingen uppgift.
  if ((franHand ?? null) !== null && !arHeltal(franHand, 1)) return nej('uppgiften om handen som kortet tas från har fel form.');
  if (kalla !== undefined && (typeof kalla !== 'string' || !arHeltal(start))) return nej('uppgiften om var delen är kapad har fel form.');
  return {
    film: {
      ...film, fil, sokvag, ...(typeof id === 'string' ? { id } : {}), mapp, rutor, franId, tillId, bilder,
      ...(arHeltal(franHand) ? { franHand } : {}), uppgifter: lasUppgifter(resten, nej),
    } as Paketfilm,
    kalla: kalla as string | undefined,
    start: start as number,
  };
}

async function lasFilmer(v: unknown, rot: string, bildnummer: ReadonlyMap<unknown, unknown>, poser: Paket['poser']): Promise<readonly Paketfilm[]> {
  const lasta: Awaited<ReturnType<typeof lasFilm>>[] = [];
  for (const [i, film] of rad(v, 'Manifestets lista över filmer').entries()) lasta.push(await lasFilm(film, `Film ${i + 1} i manifestet`, rot, bildnummer));
  const perFil = new Map(lasta.map((last) => [last.film.fil, last]));
  const avtryck = new Set<string>();
  return lasta.map(({ film, kalla, start }) => {
    if (avtryck.has(film.sha256)) throw new Paketfel('en annan film i manifestet har samma avtryck.', film);
    avtryck.add(film.sha256);
    if (perFil.get(film.fil)!.film !== film) throw new Paketfel('en annan film i manifestet har samma sökväg.', film);
    if (!poser.has(film.fran) || !poser.has(film.till)) throw new Paketfel('ställningen i början eller slutet finns inte i underlaget.', film);
    if (kalla === undefined) return film;
    const ur = perFil.get(kalla);
    if (!ur || ur.kalla !== undefined) throw new Paketfel('filmen som delen är kapad ur finns inte, eller är själv en del.', film);
    if (!film.bilder.every((bild, n) => bild === ur.film.bilder[start + n])) throw new Paketfel('delen har andra bilder än filmen den är kapad ur.', film);
    return { ...film, mapp: ur.film.mapp, ur: ur.film.sha256, start };
  });
}

function lasKamera(v: unknown): Paket['kamera'] {
  const { focalPx, pitch, roll, height, centre, film, ...ovriga } = post(v, 'Kameran');
  const mitt = post(centre, 'Kamerans mitt');
  const bild = post(film, 'Kamerans bild');
  return {
    brannvidd: talet(focalPx, 'Kamerans brännvidd'),
    lutning: talet(pitch, 'Kamerans lutning'),
    roll: talet(roll, 'Kamerans roll'),
    hojd: talet(height, 'Kamerans höjd'),
    mitt: { x: talet(mitt['x'], 'Kamerans mitt'), y: talet(mitt['y'], 'Kamerans mitt') },
    bild: { bredd: minstEtt(bild['width'], 'Kamerans bildbredd'), hojd: minstEtt(bild['height'], 'Kamerans bildhöjd') },
    ovriga: Object.keys(ovriga).map((namn) => (foljerTeckenregeln(namn) ? namn : 'annat')),
  };
}

function slagAv(v: unknown): Slag {
  if (v === null) return 'tomt';
  if (Array.isArray(v)) return 'lista';
  if (typeof v === 'object') return 'post';
  if (typeof v === 'boolean') return 'ja-nej';
  return typeof v === 'string' ? 'text' : 'tal';
}

/** Manifestets egna antal. Ett värde som inte är ett antal stoppar bara när nyckeln är en av manifestets listor. */
function lasAntal(manifest: Post): Pick<Paket, 'antal' | 'antalOtolkat' | 'langder'> {
  const langder = Object.fromEntries(Object.entries(manifest).flatMap(([namn, v]) => (Array.isArray(v) ? [[namn, v.length] as const] : [])));
  const alla = Object.entries(post(manifest['antal'], 'Manifestets antal')).map(([namn, v]) => [kod(namn, 'Ett namn i manifestets antal'), v] as const);
  const otolkade = alla.filter(([, v]) => !arHeltal(v));
  if (otolkade.some(([namn]) => Object.hasOwn(langder, namn))) throw new Paketfel('Manifestets antal för en av dess listor är inte ett heltal från 0.');
  return {
    antal: Object.fromEntries(alla.flatMap(([namn, v]) => (arHeltal(v) ? [[namn, v] as const] : []))),
    antalOtolkat: Object.fromEntries(otolkade.map(([namn, v]) => [namn, slagAv(v)])),
    langder,
  };
}

/** Gränserna i centimeter är bara ett skydd mot fel enhet och trasiga tal. */
const arHojd = (v: unknown): v is number => arTal(v) && v >= 100 && v <= 250;
const arCommit = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{40}$/.test(v);

function lasUrsprung(manifest: Post): Ursprung {
  const las = <T>(namn: keyof Ursprung, prov: (v: unknown) => v is T, vad: string) => {
    const varde = frivillig(manifest[namn], prov, () => {
      throw new Paketfel(`${vad} har fel form.`);
    });
    return varde === undefined ? {} : { [namn]: varde };
  };
  return {
    ...las('gamesCommit', arCommit, 'Manifestets commit i games'),
    ...las('scenCm', arHojd, 'Manifestets höjd i scenen'),
    ...las('hallningsversion', arNummer, 'Manifestets hållningsversion'),
  };
}

type Manifest = { readonly innehall: Post; readonly avtryck: string };

async function lasSchema1(rot: string, { innehall: manifest, avtryck }: Manifest): Promise<Paket> {
  const [hela, delar, profiler] = await Promise.all(['rorelser.json', 'delar.json', 'profiler.json'].map((fil) => lasJson(rot, `underlag/${fil}`)));
  const { poses, a3s, hip, antal, filmer } = post(hela!.innehall, 'Underlagets rorelser.json');
  const { kamera, grundmodellSha256 } = post(profiler!.innehall, 'Underlagets profiler.json');
  const { raknat, avtryck: sparetsAvtryck, ...sparet } = await lasSparet(rot, 'underlag/rorelser.ndjson.gz');
  const poser = lasPoser(poses, a3s, sparet.spar);
  const styrkod = await lasStyrkod(rot);
  return {
    avtryck,
    schema: 1,
    version: krav(manifest['version'], (v): v is string => typeof v === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(v), 'Manifestets version'),
    bilderPerSekund: minstEtt(manifest['fps'], 'Manifestets bildfrekvens'),
    bild: { bredd: minstEtt(manifest['bredd'], 'Manifestets bildbredd'), hojd: minstEtt(manifest['hojd'], 'Manifestets bildhöjd') },
    ...lasAntal(manifest),
    filmer: await lasFilmer(manifest['filmer'], rot, lasBilder(filmer, delar!.innehall), poser),
    poser,
    ...sparet,
    hoft: krav(hip, (v): v is number[] => Array.isArray(v) && v.length === 3 && v.every(arTal), 'Höftens punkt'),
    poster: { uppgivet: antalet(antal, 'Spårets uppgivna antal poster'), raknat },
    kamera: lasKamera(kamera),
    basdocka: krav(grundmodellSha256, arHash, 'Basdockans avtryck'),
    underlag: {
      'delar.json': delar!.avtryck,
      'profiler.json': profiler!.avtryck,
      'rorelser.json': hela!.avtryck,
      'rorelser.ndjson.gz': sparetsAvtryck,
    },
    ...(styrkod ? { styrkod } : {}),
    ...lasUrsprung(manifest),
  };
}

/** En läsare per värde i manifestets `schema`. Ett nytt schema får en ny rad här. */
const LASARE: ReadonlyMap<unknown, (rot: string, manifest: Manifest) => Promise<Paket>> = new Map([[1, lasSchema1]]);

export async function lasPaket(mapp: string): Promise<Paket> {
  const rot = await realpath(mapp).catch(() => null);
  if (rot === null) throw new Paketfel('Mappen med paketet finns inte.');
  const { innehall, avtryck } = await lasJson(rot, 'manifest.json');
  const manifest = post(innehall, 'Manifestet');
  const las = LASARE.get(manifest['schema']);
  if (!las) throw new Paketfel('Manifestets schema är okänt. Det behöver en ny läsare i paket/las.ts.');
  return las(rot, { innehall: manifest, avtryck });
}
