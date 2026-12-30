// Den bakade filens form: en rörelse som ledvridningar för en docka, packningen, läsningen och ställningen vid en viss tid.
//
// Dockspelaren läser filen i webbläsaren. Därför varken three eller Node här.
import type { HandNr, Plats } from '@scout/innehall-bord/format';
import { arPost } from '@scout/innehall-bord/kontroll';
import type { Ankare } from '@scout/innehall-rorelser/format';

/** `docka` är den neutrala dockan. `person` är en docka med en persons längd. */
export type Lage = 'docka' | 'person';

/** En leds vridning (x, y, z, w), läge (meter) eller skala, som ändras under rörelsen. Leden '' är dockans rot. */
export type Kanal = {
  readonly led: string;
  readonly slag: 'vridning' | 'lage' | 'skala';
  /** Kanalens minsta värde och spann, ett per tal. Heltalet -32768 är `minst` och 32767 är `minst + spann`. */
  readonly minst: readonly number[];
  readonly spann: readonly number[];
};

export type Bakhuvud = {
  readonly form: 1;
  readonly nyckel: string;
  readonly handling: string;
  readonly plats: Plats | null;
  readonly hand: HandNr | null;
  readonly kort: number | null;
  readonly riktning: 'ut' | 'in' | null;
  readonly fran: Ankare;
  readonly till: Ankare;
  readonly bilderPerSekund: number;
  /** Samma rutnummer som i spåret. Slå upp det i `tider`: med extra rutor är det inte platsen i listan. */
  readonly landning: number | null;
  readonly handbyte: number | null;
  /** Basdockans avtryck. */
  readonly docka: string;
  readonly lage: Lage;
  readonly kodversion: string;
  /** Rutornas tid, räknad i källans rutor och stigande. En extra ruta har ett tal med decimaler. */
  readonly tider: readonly number[];
  readonly kanaler: readonly Kanal[];
  /** Det som är detsamma i alla rutor. */
  readonly stilla: readonly { readonly led: string; readonly slag: Kanal['slag']; readonly varde: readonly number[] }[];
  /** Ansiktsformernas namn. */
  readonly former: readonly string[];
};

/** Talen ligger serie för serie: alla rutor av kanalens första tal, sedan av det andra. `bakningUr` skriver dem och `stallningVid` läser dem. */
export type Bakning = {
  readonly huvud: Bakhuvud;
  readonly varden: Int16Array;
  /** Elva serier: `c`, `l`, `n` och `b`. Saknas `b` står det NaN. */
  readonly kort: Float32Array;
  /** Ett tal per ruta: 1 när kortet syns. */
  readonly synligt: Uint8Array;
  /** Från 0 till 255. */
  readonly former: Uint8Array;
};

export type Stallning = {
  readonly leder: Readonly<Record<string, { vridning?: number[]; lage?: number[]; skala?: number[] }>>;
  /** Null när inget kort syns. */
  readonly kort: { c: number[]; l: number[]; n: number[]; b?: number[] } | null;
  readonly former: Readonly<Record<string, number>>;
};

type Slag = Kanal['slag'];
type Tal = Uint8Array | Uint16Array | Uint32Array;

const SLAG: readonly Slag[] = ['vridning', 'lage', 'skala'];
const bredd = (slag: Slag): number => (slag === 'vridning' ? 4 : 3);
/** Kortets serier: `c`, `l` och `n` med tre tal var, och `b` med två. */
const KORTTAL = 11;
/** Skiljer en kanal sig mindre än så här i alla rutor (meter, eller del av 1) står den som stilla. */
const STILLA = 1e-6;
/**
 * Flyttar sig kortet längre än så här i ett steg är det ett annat kort: det förra ligger kvar och nästa tar över i skon. I ett
 * inspelat drag går kortet aldrig så långt på en ruta, och ingen plats på bordet ligger så nära skon.
 */
const ANNAT_KORT = 0.15;
const HALV = 32768;
/**
 * Så många byte får en fil vara uppackad. De bakade korten är omkring 60 000, och en ruta tar knappt 600. Det här räcker till en rörelse
 * på nästan två minuter, och en telefon har alltid plats för det. Utan tak kan en liten fil packas upp till hundratals MB.
 */
const HOGST_UPPACKAD = 2_000_000;
/** Så många byte av filen packas upp i taget. Webbläsaren packar upp en hel bit innan vi ser den, och den blir högst tusen gånger större. */
const BIT = 4096;
/** Namn som varje objekt redan har en egen betydelse för. Med ett sådant kan en fil skriva i alla andra objekt i fliken. */
const OTILLATNA: ReadonlySet<unknown> = new Set(['__proto__', 'constructor', 'prototype']);

const nedat = (x: number): number => Math.floor(x * 1e7) / 1e7;
const uppat = (x: number): number => Math.ceil(x * 1e7) / 1e7;
const langd1 = (v: readonly number[]): number[] => {
  const langd = Math.hypot(...v) || 1;
  return v.map((x) => x / langd);
};
const skalar = (a: readonly number[], b: readonly number[]): number => a.reduce((summa, x, i) => summa + x * b[i]!, 0);
const stiger = (tider: readonly number[]): boolean => tider.length > 0 && tider.every((tid, i) => i === 0 || tid > tider[i - 1]!);

/** Alla rutors värden för en led. En vridning och dess motsatta tal är samma vridning, så de hålls på samma sida genom hela klippet. */
function serien(stallningar: readonly Stallning[], led: string, slag: Slag): number[][] {
  let fore = [0, 0, 0, 1];
  return stallningar.map(({ leder }, ruta) => {
    const varde = leder[led]?.[slag];
    if (varde?.length !== bredd(slag) || !varde.every(Number.isFinite)) throw new Error(`Ruta ${ruta}: leden ${led || 'roten'} saknar ${slag} eller har fel tal.`);
    if (slag !== 'vridning') return varde;
    const q = langd1(varde);
    return (fore = skalar(q, fore) < 0 ? q.map((x) => -x) : q);
  });
}

/** Gör en bakning av ställningarna, en per tid i `tider`. Alla ställningar har samma leder och former som den första. */
export function bakningUr(huvud: Omit<Bakhuvud, 'form' | 'kanaler' | 'stilla' | 'former'>, stallningar: readonly Stallning[]): Bakning {
  const { tider } = huvud;
  const rutor = stallningar.length;
  if (tider.length !== rutor || !stiger(tider)) throw new Error('Bakningen behöver en tid per ställning, och tiderna ska stiga.');
  const former = Object.keys(stallningar[0]!.former);
  const otillatet = [...Object.keys(stallningar[0]!.leder), ...former].find((namn) => OTILLATNA.has(namn));
  if (otillatet) throw new Error(`En led eller en ansiktsform får inte heta ${otillatet}.`);
  const kanaler: Kanal[] = [];
  const stilla: { led: string; slag: Slag; varde: number[] }[] = [];
  const varden: number[] = [];
  for (const [led, forsta] of Object.entries(stallningar[0]!.leder)) {
    for (const slag of SLAG) {
      if (!forsta[slag]) continue;
      const serie = serien(stallningar, led, slag);
      const tal = Array.from({ length: bredd(slag) }, (_, k) => serie.map((v) => v[k]!));
      if (tal.every((x) => Math.max(...x) - Math.min(...x) < STILLA)) {
        stilla.push({ led, slag, varde: serie[0]!.map((x) => Math.round(x * 1e7) / 1e7) });
        continue;
      }
      const minst = tal.map((x) => nedat(Math.min(...x)));
      const spann = tal.map((x, k) => uppat(Math.max(...x) - minst[k]!));
      kanaler.push({ led, slag, minst, spann });
      tal.forEach((x, k) => x.forEach((y) => varden.push(Math.round(((y - minst[k]!) / (spann[k]! || 1)) * (2 * HALV - 1)) - HALV)));
    }
  }
  const kort = new Float32Array(rutor * KORTTAL);
  stallningar.forEach(({ kort: k }, ruta) => {
    if (k) [...k.c, ...k.l, ...k.n, ...(k.b ?? [NaN, NaN])].forEach((x, i) => (kort[i * rutor + ruta] = x));
  });
  return {
    huvud: { form: 1, ...huvud, kanaler, stilla, former },
    varden: Int16Array.from(varden),
    kort,
    synligt: Uint8Array.from(stallningar, (s) => (s.kort ? 1 : 0)),
    former: Uint8Array.from(former.flatMap((namn) => stallningar.map((s) => Math.round(Math.min(1, Math.max(0, s.former[namn] ?? 0)) * 255)))),
  };
}

/** Rutan före tiden, rutan efter, och hur långt mellan dem tiden är. Utanför klippet gäller den första eller sista rutan. */
function steget(tider: readonly number[], tid: number): readonly [fore: number, efter: number, del: number] {
  const sist = tider.length - 1;
  if (!(tid > tider[0]!)) return [0, 0, 0];
  if (tid >= tider[sist]!) return [sist, sist, 0];
  let [lag, hog] = [0, sist];
  while (hog - lag > 1) {
    const mitt = (lag + hog) >> 1;
    if (tider[mitt]! <= tid) lag = mitt;
    else hog = mitt;
  }
  return [lag, hog, (tid - tider[lag]!) / (tider[hog]! - tider[lag]!)];
}

const mellan = (a: readonly number[], b: readonly number[], del: number): number[] => a.map((x, i) => x + (b[i]! - x) * del);

/**
 * Ställningen vid en tid, räknad i källans rutor. Bakningen och dockspelaren använder den här, och ingen räknar en egen övergång.
 * Annars gäller inte bakningens prov av handen mellan rutorna.
 */
export function stallningVid(b: Bakning, ruta: number): Stallning {
  const { tider, kanaler, stilla, former } = b.huvud;
  const rutor = tider.length;
  const [fore, efter, del] = steget(tider, ruta);
  // Utan prototyp är varje namn bara ett namn, vad leden än heter.
  const leder: Record<string, { vridning?: number[]; lage?: number[]; skala?: number[] }> = Object.create(null);
  for (const { led, slag, varde } of stilla) (leder[led] ??= {})[slag] = slag === 'vridning' ? langd1(varde) : [...varde];
  let plats = 0;
  for (const { led, slag, minst, spann } of kanaler) {
    const start = plats;
    const vid = (n: number): number[] => minst.map((m, k) => m + ((b.varden[start + k * rutor + n]! + HALV) / (2 * HALV - 1)) * spann[k]!);
    const [fran, till] = [vid(fore), vid(efter)];
    // Kortaste vägen. Mellan två rutor är vridningen så liten att den raka övergången räcker.
    const slut = slag === 'vridning' && skalar(fran, till) < 0 ? till.map((x) => -x) : till;
    const varde = mellan(fran, slut, del);
    (leder[led] ??= {})[slag] = slag === 'vridning' ? langd1(varde) : varde;
    plats += minst.length * rutor;
  }
  const form = (i: number, n: number): number => b.former[i * rutor + n]! / 255;
  return {
    leder,
    kort: kortetVid(b, fore, efter, del),
    former: Object.fromEntries(former.map((namn, i) => [namn, form(i, fore) + (form(i, efter) - form(i, fore)) * del])),
  };
}

/** Saknas böjningen i bara den ena av två rutor är kortet plant där. Saknas den i båda finns ingen på vägen heller. */
const planat = (a: readonly number[], b: readonly number[]): number[] => a.map((x, i) => (Number.isNaN(x) && !Number.isNaN(b[i]) ? 0 : x));

/** Kortet byter eller försvinner i rutan efter, aldrig på vägen dit. På en exakt ruta gäller bara den rutans tal. */
function kortetVid({ huvud, kort, synligt }: Bakning, fore: number, efter: number, del: number): Stallning['kort'] {
  if (!synligt[fore]) return null;
  const vid = (n: number): number[] => Array.from({ length: KORTTAL }, (_, i) => kort[i * huvud.tider.length + n]!);
  const [fran, till] = [vid(fore), vid(efter)];
  const samma = synligt[efter] && Math.hypot(...[0, 1, 2].map((i) => till[i]! - fran[i]!)) < ANNAT_KORT;
  const tal = samma && del > 0 ? mellan(planat(fran, till), planat(till, fran), del) : fran;
  const bojning = tal.slice(9);
  return { c: tal.slice(0, 3), l: langd1(tal.slice(3, 6)), n: langd1(tal.slice(6, 9)), ...(bojning.some(Number.isNaN) ? {} : { b: bojning }) };
}

/** Talens skillnader i följd, med alla låga byte först. Serierna rör sig långsamt, så då blir de höga nästan bara nollor. */
function skillnader(tal: Tal): Uint8Array {
  const ut = new Uint8Array(tal.byteLength);
  tal.forEach((x, i) => {
    const steg = x - (i ? tal[i - 1]! : 0);
    for (let k = 0; k < tal.BYTES_PER_ELEMENT; k++) ut[k * tal.length + i] = steg >> (8 * k);
  });
  return ut;
}

/** Skriver talen ur `skillnader` i `tal`. */
function summera(byte: Uint8Array, tal: Tal): void {
  let summa = 0;
  for (let i = 0; i < tal.length; i++) {
    for (let k = 0; k < tal.BYTES_PER_ELEMENT; k++) summa += byte[k * tal.length + i]! * 2 ** (8 * k);
    tal[i] = summa = summa % 2 ** (8 * tal.BYTES_PER_ELEMENT);
  }
}

/** Bakningens fyra listor som heltal utan tecken, i filens ordning. */
const listor = ({ varden, kort, synligt, former }: Omit<Bakning, 'huvud'>): readonly Tal[] => [
  new Uint16Array(varden.buffer, varden.byteOffset, varden.length),
  new Uint32Array(kort.buffer, kort.byteOffset, kort.length),
  synligt,
  former,
];

/** Huvudets längd som fyra byte med den lägsta först, huvudet som JSON och sedan talen. Allt packas med gzip. */
export async function packaBakning(b: Bakning): Promise<Uint8Array> {
  const huvud = new TextEncoder().encode(JSON.stringify(b.huvud));
  const langd = new Uint8Array(4);
  new DataView(langd.buffer).setUint32(0, huvud.length, true);
  const hel = new Blob([langd, huvud, ...listor(b).map(skillnader)] as Uint8Array<ArrayBuffer>[]);
  if (hel.size > HOGST_UPPACKAD) throw new Error('Rörelsen är för lång. Den bakade filen hade inte gått att läsa.');
  return new Uint8Array(await new Response(hel.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}

const trasig = (orsak?: unknown): Error => new Error('Den bakade filen är avklippt eller trasig.', { cause: orsak });

/** Packar upp filen bit för bit, och slutar så fort den är större än den får vara. */
async function packaUpp(fil: Uint8Array): Promise<Uint8Array> {
  let last = 0;
  const bitar = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(ut) {
      if (last >= fil.length) return ut.close();
      ut.enqueue(fil.slice(last, last + BIT));
      last += BIT;
    },
  });
  const lasare = bitar.pipeThrough(new DecompressionStream('gzip')).getReader();
  const delar: Uint8Array<ArrayBuffer>[] = [];
  let byte = 0;
  for (let del = await lasare.read(); !del.done; del = await lasare.read()) {
    byte += del.value.length;
    if (byte > HOGST_UPPACKAD) {
      await lasare.cancel();
      throw new Error('Filen är för stor uppackad.');
    }
    delar.push(del.value);
  }
  return new Uint8Array(await new Blob(delar).arrayBuffer());
}

const arText = (x: unknown): boolean => typeof x === 'string';
const arTal = (x: unknown): x is number => Number.isFinite(x);
const arNamn = (x: unknown): boolean => arText(x) && !OTILLATNA.has(x);
const arLista = (x: unknown, ett: (y: unknown) => boolean, langd?: number): boolean => Array.isArray(x) && (langd ?? x.length) === x.length && x.every(ett);
const arAnkare = (x: unknown): boolean => arPost(x) && arText(x.namn) && arText(x.version);
/** En led med ett slag, och med lika många tal i vart och ett av fälten som slaget har. */
const arLed = (...falt: readonly string[]) => (x: unknown): boolean =>
  arPost(x) && arNamn(x.led) && SLAG.includes(x.slag as Slag) && falt.every((namn) => arLista(x[namn], arTal, bredd(x.slag as Slag)));

/** Om det lästa huvudet har allt som `Bakhuvud` lovar. Filen kan vara gjord av någon annan, så inget tas för givet. */
const arHuvud = (h: Readonly<Record<string, unknown>>): boolean =>
  [h.nyckel, h.handling, h.docka, h.kodversion].every(arText) &&
  [h.plats, h.hand, h.kort, h.landning, h.handbyte].every((x) => x === null || arTal(x)) &&
  [null, 'ut', 'in'].includes(h.riktning as null) &&
  ['docka', 'person'].includes(h.lage as Lage) &&
  arAnkare(h.fran) && arAnkare(h.till) &&
  arTal(h.bilderPerSekund) && h.bilderPerSekund > 0 &&
  arLista(h.tider, arTal) && stiger(h.tider as number[]) &&
  arLista(h.kanaler, arLed('minst', 'spann')) && arLista(h.stilla, arLed('varde')) && arLista(h.former, arNamn);

function lasHuvud(byte: Uint8Array): Bakhuvud {
  let huvud: unknown;
  try {
    huvud = JSON.parse(new TextDecoder().decode(byte));
  } catch (orsak) {
    throw trasig(orsak);
  }
  if (!arPost(huvud) || !arTal(huvud.form)) throw trasig();
  if (huvud.form !== 1) throw new Error('Den bakade filen har en annan form än den som går att läsa här. Baka om rörelsen.');
  if (!arHuvud(huvud)) throw trasig();
  return huvud as Bakhuvud;
}

export async function lasBakning(fil: Uint8Array): Promise<Bakning> {
  const hel = await packaUpp(fil).catch((orsak: unknown) => {
    throw trasig(orsak);
  });
  if (hel.length < 4) throw trasig();
  let plats = 4 + new DataView(hel.buffer).getUint32(0, true);
  if (plats > hel.length) throw trasig();
  const huvud = lasHuvud(hel.subarray(4, plats));
  const rutor = huvud.tider.length;
  const perRuta = huvud.kanaler.reduce((summa, { slag }) => summa + bredd(slag), 0);
  // Prövas innan listorna görs: ett huvud kan be om mycket mer minne än filen har tal.
  if (hel.length - plats !== rutor * (perRuta * 2 + KORTTAL * 4 + 1 + huvud.former.length)) throw trasig();
  const bakning: Bakning = {
    huvud,
    varden: new Int16Array(rutor * perRuta),
    kort: new Float32Array(rutor * KORTTAL),
    synligt: new Uint8Array(rutor),
    former: new Uint8Array(rutor * huvud.former.length),
  };
  for (const tal of listor(bakning)) {
    summera(hel.subarray(plats, plats + tal.byteLength), tal);
    plats += tal.byteLength;
  }
  return bakning;
}
