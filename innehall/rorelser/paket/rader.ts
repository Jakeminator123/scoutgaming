// Räknar fram listan ur ett läst paket: en rad per film och en post per ställning. Jämför också paketets kamera och lagda
// kort med våra mått. Inget här nekar ett paket: det gör kontroll.ts, och en avvikelse från bordet skrivs i kvittot.
import type { HandNr, KortId, Plats } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats, PLATSVERSION } from '@scout/innehall-bord/platser';
import type { Spelkort } from '../format.ts';
import { ankarversion, rutavtryck, type Kortfoljd, type Kvitto, type Lista, type Pos, type Rad, type Skarv } from './format.ts';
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
type Traff = { readonly plats?: KortId; readonly mm: number };

const PLATSER: readonly { readonly id: KortId; readonly x: number; readonly z: number }[] = [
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

/** Den närmaste kortplatsen, och hur långt kortet är från den. Ett kort som inte ligger på filten räknas med sin höjd. */
function narmasteKortplats(kort: Spelkort): Traff {
  const [x, y, z] = kort.c as [number, number, number];
  const hojd = paFilten(kort) ? 0 : y;
  let narmast = Infinity;
  let plats: KortId | undefined;
  for (const p of PLATSER) {
    const mm = Math.hypot(x - p.x, hojd, z - p.z) * 1000;
    if (mm < narmast) [narmast, plats] = [mm, p.id];
  }
  return { mm: narmast, ...(plats && narmast <= GRANS ? { plats } : {}) };
}

/** Kamerans fält som skiljer, med måttens namn. Vinklarna är radianer i paketet och grader med två decimaler hos oss. */
function kameraskillnad({ kamera }: Paket): string[] {
  const grader = (radianer: number): number => Math.round((radianer * 18000) / Math.PI) / 100;
  const matt = MATT.kamera;
  const par: Readonly<Record<string, readonly [paketets: number, vart: number]>> = {
    brannvidd: [kamera.brannvidd, matt.brannvidd],
    lutning: [grader(kamera.lutning), matt.lutning],
    roll: [grader(kamera.roll), matt.roll],
    hojd: [kamera.hojd, matt.hojd],
    'mitt.x': [kamera.mitt.x, matt.mitt.x],
    'mitt.y': [kamera.mitt.y, matt.mitt.y],
    'bild.bredd': [kamera.bild.bredd, matt.bild.bredd],
    'bild.hojd': [kamera.bild.hojd, matt.bild.hojd],
  };
  return [...Object.entries(par).flatMap(([namn, [paketets, vart]]) => (paketets === vart ? [] : [namn])), ...kamera.ovriga];
}

/** Hela listan, och jämförelsen med bordet. Varje bild av ett liggande kort räknas en gång, hur många filmer som än visar den. */
export function raderUr(paket: Paket): { lista: Lista; bordet: Kvitto['bordet'] } {
  const posAv = new Map<number, string>();
  for (const [namn, { bild }] of paket.poser) if (!posAv.has(bild)) posAv.set(bild, namn);

  const traffar = new Map<number, Traff>();
  const platsen = (bild: number, kort: Spelkort): KortId | undefined => {
    const traff = traffar.get(bild) ?? narmasteKortplats(kort);
    traffar.set(bild, traff);
    return traff.plats;
  };

  const kortUr = (bilder: readonly number[]): Kortfoljd[] => {
    const kort = bilder.map((bild) => {
      const { ruta, synlig } = posten(paket, bild);
      return synlig ? (ruta.card ?? undefined) : undefined;
    });
    return intervall(kort.map((k) => (k ? true : undefined))).map(({ forsta, sista }) => {
      const lag = paFilten(kort[forsta]!);
      const tar = lag ? platsen(bilder[forsta]!, kort[forsta]!) : undefined;
      const lagger = sista < bilder.length - 1 ? platsen(bilder[sista]!, kort[sista]!) : undefined;
      return { rutor: [forsta, sista], ...(tar ? { tar } : {}), ...(lagger ? { lagger } : {}) };
    });
  };

  const radUr = (film: Paketfilm): Rad => {
    const { bilder, mapp, ur, start } = film;
    const niva = /^L(\d)$/.exec(mapp)?.[1];
    const tolkad = tolkaFilm(film, paket.poser);
    const skarvar = skarvarUr(bilder, posAv);
    const kort = kortUr(bilder);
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
  const avstand = [...traffar.values()].map(({ mm }) => mm);
  return {
    lista: { bilderPerSekund: paket.bilderPerSekund, bild: paket.bild, poser, rader },
    bordet: {
      matt: MATT.version,
      platser: PLATSVERSION,
      kort: traffar.size,
      utanfor: avstand.filter((mm) => mm > GRANS).length,
      storstaMm: Math.round(Math.max(0, ...avstand) * 100) / 100,
      kamerafalt: kameraskillnad(paket),
    },
  };
}
