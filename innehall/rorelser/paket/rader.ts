// Räknar fram listan ur ett läst paket: en rad per film och en post per ställning. Jämför också paketets kamera och lagda
// kort med våra mått. Inget här nekar ett paket: det gör kontroll.ts, och en avvikelse från bordet skrivs i kvittot.
import { createHash } from 'node:crypto';
import type { Bordsmatt, HandNr, KortId, Plats } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats, PLATSVERSION } from '@scout/innehall-bord/platser';
import type { Spelkort } from '../format.ts';
import { ankarversion, rutavtryck, type Kortfoljd, type Kvitto, type Lista, type Mal, type Pos, type Rad, type Skarv } from './format.ts';
import { Paketfel, type Paket, type Paketfilm, type Paketpost } from './las.ts';
import { tolkaFilm } from './tolka.ts';

/** Så långt från sin kortplats får ett lagt kort ligga, i millimeter. Platserna är avrundade till en tiondels millimeter. */
const GRANS = 0.1;
/** Ett kort ligger på filten när dess mitt är högst så här högt, i meter, och det är plant. */
const LAGT = 0.001;
const PLANT = 0.999;
/** Högsta kortnummer som `kortplats` svarar på. */
const HOGSTA_KORT = 99;

type Intervall = { readonly forsta: number; readonly sista: number };
type Kortpunkt = { readonly id: KortId; readonly x: number; readonly z: number };
type Traff = { readonly plats?: KortId; readonly mm: number };

/** Varje kortplats som jämförelsen söker bland. */
export const PLATSER: readonly Kortpunkt[] = [
  ...([1, 2, 3, 4, 5, 6, 7] satisfies Plats[]).flatMap((p) => ([1, 2, 3, 4] satisfies HandNr[]).map((h) => `P${p}H${h}` as const)),
  'D' as const,
].flatMap((rad) =>
  Array.from({ length: HOGSTA_KORT }, (_, i) => {
    const id: KortId = `${rad}C${i + 1}`;
    const [x, , z] = kortplats(id).mitt;
    return { id, x, z };
  }),
);

export function posten({ spar }: Pick<Paket, 'spar'>, bild: number): Paketpost {
  const post = spar.get(bild);
  if (!post) throw new Paketfel('En bild i paketet saknar sin post i spåret.');
  return post;
}

/** Rutor i följd med samma värde blir ett intervall. Rutor utan värde hoppas över. */
function intervall<T>(varden: readonly (T | undefined)[]): (Intervall & { readonly varde: T })[] {
  const alla: { forsta: number; sista: number; varde: T }[] = [];
  for (const [n, varde] of varden.entries()) {
    if (varde === undefined) continue;
    const forra = alla.at(-1);
    if (forra && forra.sista === n - 1 && forra.varde === varde) forra.sista = n;
    else alla.push({ forsta: n, sista: n, varde });
  }
  return alla;
}

/** Bara det som är mitt i filmen: ett intervall som når filmens första eller sista ruta hör till dess egen start eller slut. */
function skarvarUr(bilder: readonly number[], posAv: ReadonlyMap<number, string>): Skarv[] {
  return intervall(bilder.map((bild) => posAv.get(bild)))
    .filter(({ forsta, sista }) => forsta > 0 && sista < bilder.length - 1)
    .map(({ forsta, sista, varde }) => [forsta, sista, varde]);
}

/** Bitarna mellan skarvarna. En skarvruta hör till båda sidor, så att en bit är samma rutor som filmen kapad där. */
function segmentUr(bilder: readonly number[], skarvar: readonly Skarv[]): string[] {
  const starter = [0, ...skarvar.map(([, sista]) => sista)];
  const slut = [...skarvar.map(([forsta]) => forsta), bilder.length - 1];
  return starter.map((start, i) => rutavtryck(bilder.slice(start, slut[i]! + 1)));
}

const paFilten = ({ c, n }: Spelkort): boolean => c[1]! <= LAGT && Math.abs(n[1]!) >= PLANT;

/** Den närmaste av kortplatserna, och hur långt kortet är från den. Ett kort som inte ligger på filten räknas med sin höjd. */
function narmasteKortplats(kort: Spelkort, platser: readonly Kortpunkt[] = PLATSER): Traff {
  const [x, y, z] = kort.c as [number, number, number];
  const hojd = paFilten(kort) ? 0 : y;
  let narmast = Infinity;
  let plats: KortId | undefined;
  for (const p of platser) {
    const mm = Math.hypot(x - p.x, hojd, z - p.z) * 1000;
    if (mm < narmast) [narmast, plats] = [mm, p.id];
  }
  return { mm: narmast, ...(plats && narmast <= GRANS ? { plats } : {}) };
}

/** Kortplatserna som stämmer med målets fält. Dealerns kort har bara `kort`. Ett mål utan fälten gäller alla. */
function malplatser({ plats, hand, kort }: Mal): readonly Kortpunkt[] {
  if (plats === undefined && hand === undefined && kort === undefined) return PLATSER;
  const rad = plats === undefined && hand === undefined ? 'D' : `P${plats ?? '\\d'}H${hand ?? '\\d'}`;
  const monster = new RegExp(`^${rad}C${kort ?? '\\d+'}$`);
  return PLATSER.filter(({ id }) => monster.test(id));
}

/** Kamerans tal som jämförs, med måttens namn. */
const kameratal = ({ brannvidd, lutning, roll, hojd, mitt, bild }: Bordsmatt['kamera']): Readonly<Record<string, number>> => ({
  brannvidd,
  lutning,
  roll,
  hojd,
  'mitt.x': mitt.x,
  'mitt.y': mitt.y,
  'bild.bredd': bild.bredd,
  'bild.hojd': bild.hojd,
});

/** Kamerans fält som skiljer. Vinklarna är radianer i paketet och grader med två decimaler hos oss. */
function kameraskillnad({ kamera }: Paket): string[] {
  const grader = (radianer: number): number => Math.round((radianer * 18000) / Math.PI) / 100;
  const paketets = kameratal({ ...kamera, lutning: grader(kamera.lutning), roll: grader(kamera.roll) });
  return [...Object.entries(kameratal(MATT.kamera)).flatMap(([namn, vart]) => (paketets[namn] === vart ? [] : [namn])), ...kamera.ovriga];
}

/**
 * Avtrycket av det som jämförelsen använder av bordet: kamerans tal och kortplatserna. 16 tecken. Talen avrundas till en
 * miljondel, så att alla datorer räknar lika.
 */
export function bordsavtryck(kamera: Bordsmatt['kamera'] = MATT.kamera, platser: readonly Kortpunkt[] = PLATSER): string {
  const jamnt = (tal: number): number => Math.round(tal * 1e6) / 1e6;
  const tal = [Object.values(kameratal(kamera)).map(jamnt), platser.map(({ id, x, z }) => [id, jamnt(x), jamnt(z)])];
  return createHash('sha256').update(JSON.stringify(tal)).digest('hex').slice(0, 16);
}

/**
 * Hela listan, och jämförelsen med bordet. Varje bild av ett liggande kort räknas en gång, hur många filmer som än visar den.
 * Ett kort som en film med mål lägger mäts mot målets kortplats, och det största avståndet gäller.
 */
export function raderUr(paket: Paket): { lista: Lista; bordet: Kvitto['bordet'] } {
  const posAv = new Map<number, string>();
  // Har två ställningar samma bild gäller den första i namnordning, inte den som står först i filen.
  const iNamnordning = [...paket.poser].sort(([a], [b]) => (a < b ? -1 : 1));
  for (const [namn, { bild }] of iNamnordning) if (!posAv.has(bild)) posAv.set(bild, namn);

  /** Det största avståndet för varje bild av ett liggande kort, i millimeter. */
  const matta = new Map<number, number>();
  /** Var kortet faktiskt ligger. Avståndet räknas till målets kortplats när det finns ett mål. */
  const platsen = (bild: number, kort: Spelkort, mal?: Mal): KortId | undefined => {
    const { plats, mm } = narmasteKortplats(kort);
    matta.set(bild, Math.max(matta.get(bild) ?? 0, mal ? narmasteKortplats(kort, malplatser(mal)).mm : mm));
    return plats;
  };

  const kortUr = (bilder: readonly number[], mal?: Mal): Kortfoljd[] => {
    const kort = bilder.map((bild) => {
      const { ruta, synlig } = posten(paket, bild);
      return synlig ? (ruta.card ?? undefined) : undefined;
    });
    return intervall(kort.map((k) => (k ? true : undefined))).map(({ forsta, sista }) => {
      const lag = paFilten(kort[forsta]!);
      const tar = lag ? platsen(bilder[forsta]!, kort[forsta]!) : undefined;
      const lagger = sista < bilder.length - 1 ? platsen(bilder[sista]!, kort[sista]!, mal) : undefined;
      return { rutor: [forsta, sista], ...(tar ? { tar } : {}), ...(lagger ? { lagger } : {}) };
    });
  };

  const radUr = (film: Paketfilm): Rad => {
    const { bilder, mapp, ur, start } = film;
    const niva = /^L(\d)$/.exec(mapp)?.[1];
    const tolkad = tolkaFilm(film, paket.poser);
    const skarvar = skarvarUr(bilder, posAv);
    const kort = kortUr(bilder, tolkad?.mal);
    return {
      avtryck: film.sha256,
      kategori: film.kategori,
      mapp,
      ...(niva ? { niva: Number(niva) } : {}),
      fran: film.fran,
      till: film.till,
      rutor: film.rutor,
      ...(tolkad ? { handling: tolkad.handling, ...(tolkad.mal ? { mal: tolkad.mal } : {}) } : {}),
      ...(ur === undefined ? {} : { ur }),
      ...(start === undefined ? {} : { start }),
      ...(skarvar.length ? { skarvar } : {}),
      segment: segmentUr(bilder, skarvar),
      ...(kort.length ? { kort } : {}),
    };
  };

  const poser = Object.fromEntries(
    [...paket.poser].map(([namn, { bild, mal }]): [string, Pos] => [
      namn,
      { ankare: mal ? 'A3' : namn, ...(mal ? { mal } : {}), version: ankarversion(posten(paket, bild).ruta) },
    ]),
  );
  const rader = paket.filmer.map(radUr);
  const avstand = [...matta.values()];
  return {
    lista: { bilderPerSekund: paket.bilderPerSekund, bild: paket.bild, poser, rader },
    bordet: {
      matt: MATT.version,
      platser: PLATSVERSION,
      avtryck: bordsavtryck(),
      kort: matta.size,
      utanfor: avstand.filter((mm) => mm > GRANS).length,
      storstaMm: Math.round(Math.max(0, ...avstand) * 100) / 100,
      kamerafalt: kameraskillnad(paket),
    },
  };
}
