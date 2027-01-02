// Paketlistans och kvittots format, och de tre räkningar som listan bygger på: vilka fält en ruta har, en ställnings version
// och ett segments rutavtryck. Här står också hur namnlistans fil läses, för intaget och mätningen av dockan läser samma lista.
//
// Här finns inget som pekar tillbaka in i paketet: inga id:n, filnamn eller bildnummer. Filen läser node:crypto, så kod i
// webbläsaren hämtar bara typerna härifrån.
import { createHash } from 'node:crypto';
import type { HandNr, KortId, Plats } from '@scout/innehall-bord/format';
import type { Arm, Kallhand, Ruta, Sak, Spelkort } from '../format.ts';

/** Vad en film eller en ställning gäller. Dealerns kort har bara `kort`. */
export type Mal = {
  readonly plats?: Plats;
  readonly hand?: HandNr;
  readonly kort?: number;
  readonly riktning?: 'ut' | 'in';
  /** Bara på en delning som tar kortet från en annan hand än den närmast före `hand`. Läs den med `kallhand` i delning.ts. */
  readonly franHand?: Kallhand;
};

/** En ställning som filmer möts i. `version` är `ankarversion` av rutan. */
export type Pos = { readonly ankare: string; readonly mal?: Mal; readonly version: string };

/** Rutorna mitt i en film där bilden står i en ställning. Står den still i flera rutor är det ett intervall. */
export type Skarv = readonly [forsta: number, sista: number, pos: string];

/**
 * Rutor i följd där filmen visar ett kort. `tar` är kortplatsen där kortet redan låg i följdens första ruta, och `lagger` den
 * där det ligger i den sista. Kortet landar alltså i följdens sista ruta när `lagger` finns.
 */
export type Kortfoljd = { readonly rutor: readonly [forsta: number, sista: number]; readonly tar?: KortId; readonly lagger?: KortId };

/** En film i paketet. */
export type Rad = {
  /** Filens SHA-256, och det enda som pekar ut filmen. */
  readonly avtryck: string;
  readonly kategori: string;
  /** Första ledet i sökvägen. En del har mappen hos filmen den är kapad ur. */
  readonly mapp: string;
  /** Siffran i en mapp som heter L och en siffra. Andra mappar har ingen nivå. */
  readonly niva?: number;
  /** Nycklar i listans `poser`. */
  readonly fran: string;
  readonly till: string;
  readonly rutor: number;
  /** Saknas på en film som inte gick att tolka. */
  readonly handling?: string;
  readonly mal?: Mal;
  /** För en del: avtrycket av filmen den är kapad ur, och rutan där den börjar. */
  readonly ur?: string;
  readonly start?: number;
  readonly skarvar?: readonly Skarv[];
  /** Ett rutavtryck för varje bit mellan skarvarna. */
  readonly segment: readonly string[];
  readonly kort?: readonly Kortfoljd[];
};

export type Lista = {
  readonly bilderPerSekund: number;
  readonly bild: { readonly bredd: number; readonly hojd: number };
  readonly poser: Readonly<Record<string, Pos>>;
  readonly rader: readonly Rad[];
};

/** Vad ett värde är när vi inte vet vad det betyder. `tal` är negativt, har decimaler eller är för stort, och `tomt` är null. */
export type Slag = 'tal' | 'text' | 'ja-nej' | 'lista' | 'post' | 'tomt';

/** Vilket paket listan är gjord ur, och vad intaget räknade och jämförde. */
export type Kvitto = {
  /** SHA-256 av paketets manifest, som bär varje films avtryck. Det är paketets identitet. */
  readonly paket: string;
  readonly schema: number;
  /** Paketets egen uppgift. Den ändras inte när filmerna ändras. */
  readonly version: string;
  readonly underlag: Readonly<Record<string, string>>;
  readonly basdocka: string;
  /**
   * Avtrycken av varje fil i paketets mapp `styrkod`, sorterade och utan sökvägar. Ett avtryck är sha256 av filens text med
   * radslutet LF, som `fore` i riggens kvitto. Ett prov i innehall/rigg kräver att varje speglad fil har ett av dem: så är
   * riggen och listan ur samma version av games. Ett paket utan mappen ger ett kvitto utan fältet, och det går inte in i main.
   */
  readonly styrkod: readonly string[];
  /** Commiten i games som paketet är gjort ur, 40 tecken. Den och de två nästa skrivs bara när manifestet säger dem. */
  readonly gamesCommit?: string;
  /** Höjden i centimeter som dockan har i scenen i paketets filmer. */
  readonly scenCm?: number;
  /** Versionen av hållningen som rörelserna är gjorda med, från 1. */
  readonly hallningsversion?: number;
  readonly bilderPerSekund: number;
  readonly bild: { readonly bredd: number; readonly hojd: number };
  readonly kodning: { readonly profil: number; readonly niva: number };
  readonly farg: { readonly primarer: number; readonly overforing: number; readonly matris: number; readonly fulltOmfang: boolean };
  readonly filmer: number;
  readonly perKategori: Readonly<Record<string, number>>;
  readonly perMapp: Readonly<Record<string, number>>;
  readonly otolkade: number;
  /** Paketets egna antal, avskrivna. */
  readonly uppgivet: Readonly<Record<string, number>>;
  /** Paketets antal som inte är ett heltal från 0: hur många de är, och varje nyckel med värdets slag. Värdet skrivs aldrig. */
  readonly uppgivetOtolkat: { readonly antal: number; readonly slag: Readonly<Record<string, Slag>> };
  /** `utanFilm` är poster som ingen film visar. Fälten räknas i antal poster som bär dem. */
  readonly spar: {
    readonly poster: number;
    readonly utanFilm: number;
    readonly medMottagare: Readonly<Record<string, number>>;
    readonly utanMottagare: Readonly<Record<string, number>>;
  };
  /** Jämförelsen med våra mått och kortplatser: antal jämförda kort, antal utanför gränsen och det största avståndet. */
  readonly bordet: {
    /** Vilka mått och vilka kortplatser korten är jämförda med: `MATT.version` och `PLATSVERSION`. */
    readonly matt: string;
    readonly platser: string;
    /** `bordsavtryck` i rader.ts: de tal ur måtten och de kortplatser som jämförelsen använde. */
    readonly avtryck: string;
    readonly kort: number;
    readonly utanfor: number;
    readonly storstaMm: number;
    readonly kamerafalt: readonly string[];
  };
  /** Om namnlistan kördes. */
  readonly namnlista: boolean;
};

/** Teckenregeln för varje sträng ur paketet som skrivs i listan eller kvittot. */
export const foljerTeckenregeln = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9._-]{1,40}$/.test(v);

/**
 * Namnlistans fil som text, eller null när den inte är hel text i UTF-8. En annan teckenkodning får aldrig godtas: då träffar
 * raderna inget, och listan ser ändå ut att ha körts. UTF-16 med bara a till z är giltig UTF-8, men har nolltecken.
 */
export function namnlisttext(fil: Uint8Array): string | null {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(fil);
    return text.includes('\0') ? null : text;
  } catch {
    return null;
  }
}

/** Vilka fält en ruta bar, som `R.s` eller `card.c`: de som formatet har, och de som lämnades. */
export type Sedda = { readonly med: Set<string>; readonly utan: Set<string> };

type Lasare<T> = (v: unknown, vag: string, sedda?: Sedda) => T;
type Tabell<T> = { readonly [K in keyof T]-?: readonly [las: Lasare<Exclude<T[K], undefined>>, kravs: object extends Pick<T, K> ? false : true] };

/** Felet säger bara vilket av formatets fält det gäller, aldrig värdet. */
function nej(vag: string): never {
  throw new TypeError(`Fältet ${vag} i en ruta saknas eller har fel form.`);
}

/** Väljer tabellens fält ur en post. Det som inte står i tabellen lämnas och räknas. */
const post = <T>(tabell: Tabell<T>): Lasare<T> => (v, vag, sedda) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return nej(vag || 'f');
  const under = (nyckel: string): string => (vag ? `${vag}.${nyckel}` : nyckel);
  const vald: Record<string, unknown> = {};
  for (const [nyckel, [las, kravs]] of Object.entries(tabell) as [string, readonly [Lasare<unknown>, boolean]][]) {
    if (!Object.hasOwn(v, nyckel) || (v as Record<string, unknown>)[nyckel] === undefined) {
      if (kravs) nej(under(nyckel));
      continue;
    }
    vald[nyckel] = las((v as Record<string, unknown>)[nyckel], under(nyckel), sedda);
    sedda?.med.add(under(nyckel));
  }
  if (sedda) {
    for (const nyckel of Object.keys(v)) {
      if (!Object.hasOwn(tabell, nyckel)) sedda.utan.add(foljerTeckenregeln(under(nyckel)) ? under(nyckel) : 'annat');
    }
  }
  return vald as T;
};
const tal: Lasare<number> = (v, vag) => (Number.isFinite(v) ? (v as number) : nej(vag));
const jaNej: Lasare<boolean> = (v, vag) => (typeof v === 'boolean' ? v : nej(vag));
const text: Lasare<string> = (v, vag) => (typeof v === 'string' ? v : nej(vag));
const lista = <T>(las: Lasare<T>, langd?: number): Lasare<T[]> => (v, vag, sedda) =>
  Array.isArray(v) && (langd === undefined || v.length === langd) ? Array.from(v, (x) => las(x, vag, sedda)) : nej(vag);
const ellerNull = <T>(las: Lasare<T>): Lasare<T | null> => (v, vag, sedda) => (v === null ? null : las(v, vag, sedda));
const ansikte: Lasare<Record<string, number>> = (v, vag) => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return nej(vag);
  return Object.fromEntries(Object.entries(v).map(([form, x]) => [form, tal(x, vag)]));
};

const punkt = lista(tal, 3);
// Ett nytt fält ställs sist och är valfritt. Då skrivs en ruta utan fältet som förut, byte för byte.
const ARM: Tabell<Arm> = { s: [punkt, true], e: [punkt, true], w: [punkt, true], p: [lista(punkt, 21), true], kantstod: [tal, false] };
const KORT: Tabell<Spelkort> = {
  c: [punkt, true], l: [punkt, true], n: [punkt, true], b: [lista(tal, 2), false], tumfas: [tal, false], stack: [tal, false], pinch: [tal, false],
  oppningsgrepp: [tal, false], tumgrepp: [tal, false], langgrepp: [tal, false],
};
const SAK: Tabell<Sak> = { slag: [text, true], plats: [text, false], yaw: [tal, false], antal: [tal, true], c: [punkt, true], tumgrepp: [tal, false] };
const RUTA: Tabell<Ruta> = {
  R: [post(ARM), true],
  L: [post(ARM), true],
  h: [punkt, true],
  g: [punkt, true],
  hv: [punkt, false],
  hvSen: [punkt, false],
  ht: [tal, false],
  a: [ellerNull(ansikte), false],
  card: [ellerNull(post(KORT)), false],
  bord: [lista(post(SAK)), false],
  mjukOppning: [jaNej, false],
};

/** En ny ruta med bara formatets fält. Kastar när ett fält som krävs saknas eller har fel form. */
export const rutaUr = (f: unknown, sedda?: Sedda): Ruta => post(RUTA)(f, '', sedda);

/** Fyra decimaler (0,1 mm) och nycklarna i ordning. JSON skriver -0 som 0. */
function ordnad(v: unknown): unknown {
  if (typeof v === 'number') return Math.round(v * 1e4) / 1e4;
  if (Array.isArray(v)) return v.map(ordnad);
  if (typeof v !== 'object' || v === null) return v;
  return Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([nyckel, x]) => [nyckel, ordnad(x)]));
}

const avtryck = (v: unknown, tecken: number): string => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, tecken);

/** Ställningens version: 16 tecken. Den ändras bara när ett fält i formatet flyttar sig så att det syns i fjärde decimalen. */
export const ankarversion = (ruta: Ruta): string => avtryck(ordnad(rutaUr(ruta)), 16);

/** Avtrycket av bilderna i ett segment, i följd: 12 tecken. Lika avtryck är samma bilder, inom samma paket. */
export const rutavtryck = (bilder: readonly number[]): string => avtryck(bilder, 12);
