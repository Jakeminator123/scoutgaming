// Huvudet och halsen: en halva huggen som en tabell av konturer, speglad och rundad. Måtten i tabellen är millimeter från huvudets mitt.
// Det är ingen människa: inga drag är tagna från någon, och ansiktet har bara de plan som behövs för att ljuset ska få något att falla på.
import { Vector3 } from 'three';
import { nyBur, punkt, rutnat, spegla, vecka, yta, type Bur } from './bur.ts';

type Tre = readonly [x: number, y: number, z: number];

/** Huvudets mitt i vila, i bordets meter. */
export const HUVUDMITT = new Vector3(0, 0.475, -1.665);
/** Ögats mitt och storlek, i samma mått som tabellen. */
export const OGA = { mitt: [31.6, -0.6, 52.4] as Tre, radie: 12.6 } as const;

/**
 * Ansiktet uppifrån och ned. Varje rad är en kontur från mittlinjen och ut till örat, och kolumnerna är samma linjer hela vägen:
 * mitt, näsrygg, näsans sida, inre kind, yttre kind, ögonhålans kant, kindben, tinning, framför örat, bakom örat.
 * '=' är samma punkt som raden ovanför, där raderna går ihop mot örat, och null är hålet för ögat.
 */
const ANSIKTET = {
  hjassa: [[0, 90, 59], [9.5, 90, 58.5], [22, 89, 55.5], [34, 85.5, 48.5], [44.5, 79, 38], [53, 71, 26], [59.5, 61, 12.5], [65.5, 49, -1], [70, 37, -14], [71.5, 24, -32]],
  harfaste: [[0, 80, 70.5], [9.5, 80, 70], [22.5, 79, 66.5], [34.5, 76, 59], [45, 70, 48.5], [53, 62, 36.5], [60, 52, 23], [66.5, 41, 10], [72, 30, -4], [75, 18, -22]],
  panna: [[0, 57, 84], [9, 57.2, 83.5], [21, 57, 80], [33, 55.5, 72.5], [43.5, 52, 61], [52, 46, 47], [59, 38, 32], [65, 29, 17], [70.5, 20, 1], [75.5, 9, -22]],
  pannben: [[0, 35, 88.5], [8, 36, 88], [18.5, 37.5, 86], [30.5, 39, 80], [42, 39, 69.5], [51.5, 35, 55.5], [59, 27, 39], [65, 18, 22], [70, 10, 5], [75.5, 1, -20]],
  ogonbryn: [[0, 24, 88], [7, 24.2, 87], [16.5, 25.2, 83.8], [29, 27, 79.6], [41, 26.4, 71.6], [51.5, 20.2, 59], [59.5, 12.5, 42], [65, 6, 24], [69, -2, 8], [75, -7, -18]],
  ogonhala: [[0, 9.5, 86.2], [4.8, 9, 85.2], [11.4, 9.5, 77.5], null, null, [50.8, 11, 56.5], [59.3, 5.5, 41], [65.5, -0.5, 23], [69.5, -7, 8], [74, -12, -17]],
  oga: [[0, 1, 86.5], [4.2, 0, 85.5], [11, 0, 74.5], null, null, [51.5, 1.5, 55.5], [60.3, -2.5, 40.5], [67, -6.5, 22.5], [70.5, -11, 7.5], [73.5, -16, -17]],
  underOgat: [[0, -12, 93.5], [4.4, -12, 91.5], [12.5, -11, 76], null, null, [53.5, -8, 54.5], [62.4, -9.5, 40], [68.5, -12, 22.5], [71.1, -15.5, 7.5], [73, -20, -17]],
  kindben: [[0, -24, 101], [4.8, -24, 98.5], [14.5, -23, 79.5], [27.5, -24, 75], [41.5, -23, 69.5], [55.2, -18.5, 55.5], [64.2, -16.5, 39.5], [69.2, -17.5, 22], [71.2, -20, 7.5], [72.5, -24, -17]],
  nasspets: [[0, -36.5, 108.5], [7, -37, 103.5], [15.8, -38.5, 87.5], [25, -37, 77.5], [39, -36, 71], [52.8, -32, 56], [62.2, -28.5, 39], [67.8, -26.5, 21.5], [70.5, -26, 7], [71.9, -29, -17]],
  underNasan: [[0, -47, 97.2], [6.2, -46.8, 96.6], [13, -47.5, 87.5], [23.2, -48, 80.5], [36.2, -48, 71], [49.5, -45, 55], [58.8, -41, 38], [65, -36.5, 20.5], [69, -32.5, 6], [71, -34.5, -17.5]],
  overlappskant: [[0, -56.4, 97], [5.4, -55.6, 96.9], [13.5, -57.2, 93.8], [22.6, -61.2, 85.2], [34.5, -59, 70.6], [46.8, -55.5, 53.5], [56, -51.5, 36.5], [62.5, -45.5, 19.5], [67.5, -38, 4], [69.5, -39.5, -18]],
  overlapp: [[0, -62.2, 99.2], [5, -61.3, 99.2], [13.5, -62.5, 95.4], [23.9, -62.9, 85.3], [34.2, -62.4, 70.3], [45.8, -60, 52.5], [55, -56, 35.5], [61.5, -49, 18.5], '=', '='],
  mun: [[0, -67.4, 95.2], [5.5, -67, 95], [14, -66.6, 91.8], [24.8, -64.5, 84.4], [34, -65.8, 70], [45, -64.6, 51.5], [54, -60, 34.5], [60.5, -52.5, 17.5], [66, -43.5, 1], [68.5, -44.5, -19]],
  underlapp: [[0, -73, 99], [5.5, -73, 98.8], [13.5, -72.4, 95.2], [23.8, -66.8, 84.7], [33.4, -70.2, 69.7], [44, -69.4, 50.5], [53, -64.5, 33.5], [59.5, -56, 16.5], '=', '='],
  underlappskant: [[0, -80.8, 94], [5.5, -80.8, 93.7], [13.5, -79, 91], [22.3, -75, 84], [32.2, -77.5, 69.5], [43, -75.5, 50], [51.5, -69, 32], [58.5, -59.5, 14], [64.5, -48.5, -2], [67.5, -48.5, -20.5]],
  hakgrop: [[0, -85, 88.5], [5, -85, 88.3], [12, -84, 86], [20.5, -84, 80], [30.2, -84.5, 68], [41, -82, 48.5], [50, -74.5, 30], [57, -64, 11.5], '=', '='],
  haka: [[0, -98.5, 91.5], [5, -98.5, 91], [11, -97.5, 89], [18.8, -96, 82], [28, -94, 67.5], [38.8, -89.5, 47], [48, -80.5, 27.5], [55.5, -68.5, 8.5], [62.5, -53, -6], [66, -52.5, -22.5]],
  kaklinje: [[0, -111.5, 85], [5, -111.5, 84.5], [11, -110.5, 81.5], [18, -108.5, 75], [26.8, -103.5, 62.5], [37, -96.5, 44], [46, -87, 24.5], [53.5, -73.5, 5.5], [60.5, -57, -9], [64, -56, -24]],
  underKaken: [[0, -112, 65], [5, -112, 64.5], [10.5, -111, 62], [17, -109.5, 55.5], [24, -105.5, 45], [32, -99.5, 31], [40, -90.5, 15], [49.5, -79.5, -1], [57.3, -67, -15], [61.8, -66.5, -29]],
} satisfies Record<string, readonly (Tre | '=' | null)[]>;

type Rad = keyof typeof ANSIKTET;
const RADER = Object.keys(ANSIKTET) as Rad[];

/** Bakhuvudets mittlinje för varje rad: höjd och djup. Håret döljer det mesta. */
const BAK: Record<Rad, readonly [y: number, z: number]> = {
  hjassa: [38, -90], harfaste: [30, -91], panna: [22, -91.5], pannben: [14, -91], ogonbryn: [6, -90], ogonhala: [0, -89.5], oga: [-6, -88.5], underOgat: [-12, -87],
  kindben: [-18, -86], nasspets: [-25, -84], underNasan: [-32, -82], overlappskant: [-38, -80.5], overlapp: [-42, -79], mun: [-46, -78],
  underlapp: [-50, -77], underlappskant: [-54, -76], hakgrop: [-59, -75], haka: [-64, -74], kaklinje: [-70, -73], underKaken: [-77, -72.5],
};

/** Halsens ringar: mitten, halva bredden, halva djupet och hur mycket framsidan ligger lägre än baksidan. */
const HALSEN: readonly { y: number; z: number; bredd: number; djup: number; lut: number }[] = [
  { y: -101, z: -17, bredd: 52.5, djup: 56, lut: 17 },
  { y: -125, z: -23, bredd: 51.5, djup: 55, lut: 18 },
  { y: -149, z: -29, bredd: 53, djup: 55.5, lut: 19 },
  { y: -173, z: -34, bredd: 57, djup: 58, lut: 20 },
];
/** Vinkeln runt halsen för varje kolumn, 0 rakt fram. */
const RUNT = [0, 6, 13, 22, 33, 47, 62, 78, 95, 113, 130, 147, 164, 180];
const KOLUMNER = RUNT.length;
const GRAD = Math.PI / 180;

/** Ögonlocken: från inre till yttre ögonvrån, `s` från 0 till 1. */
function lock(s: number, over: boolean): Tre {
  const x = 17.4 + 28.8 * s;
  const mitt = -2.4 + 1.8 * s;
  const y = over ? mitt + 5.1 * Math.sin(Math.PI * s ** 0.84) : mitt - 4.7 * Math.sin(Math.PI * s ** 1.15);
  const [ox, oy, oz] = OGA.mitt;
  const ute = (OGA.radie + 1.2) ** 2 - (x - ox) ** 2 - (y - oy) ** 2;
  return [x, y, Math.max(oz + Math.sqrt(Math.max(0, ute)), 61 - 6.5 * s)];
}

/** Ringarna runt ögat, med 14 ekrar var: vecket ovanför locket, lockets kant, och kanten in mot ögat. */
function ogonringar(bur: Bur): { veck: number[]; kant: number[]; in: number[] } {
  const veck: number[] = [], kanten: number[] = [], inat: number[] = [];
  for (let e = 0; e < 14; e++) {
    const over = e > 0 && e < 7;
    const s = e <= 7 ? e / 7 : (14 - e) / 7;
    const [x, y, z] = lock(s, over);
    const mitt = Math.sin(Math.PI * s);
    const foljer = over ? 0.4 + 0.6 * mitt : 0;
    if (e === 0) veck.push(punkt(bur, 13.8, y + 0.6, 68.5));
    else if (e === 7) veck.push(punkt(bur, 49.6, y + 0.2, 55));
    else if (over) veck.push(punkt(bur, x + (s - 0.5) * 2.4, y + 2.6 + 3 * mitt, z - 0.4 + 1.6 * (1 - mitt), 0.3 * mitt));
    else veck.push(punkt(bur, x + (s - 0.5) * 3, y - 2.6 - 3.2 * mitt, z + 1));
    kanten.push(punkt(bur, x, y, z, foljer));
    const [ox, oy] = OGA.mitt;
    inat.push(punkt(bur, x + (ox - x) * 0.05, y + (oy - y) * 0.1, z - 2.6, foljer));
  }
  return { veck, kant: kanten, in: inat };
}

/** Ur vilken kolumn raderna räknas som bakhuvud. */
const BAKOM = ANSIKTET.panna.length;

/** Kanalerna efter läget: hur mycket punkten följer ögonlocket, och hur långt ned på halsen den sitter, 0 till 1. */
export const HUVUDKANAL = { lock: 3, hals: 4 } as const;
/** Undersidan av käken hör till huvudet, men märks ut så att skarven längs käken inte ritas en gång till där. */
const UNDER_KAKEN = 0.05;

/** Huvudets bur. Måtten är millimeter. */
export function huvudbur(): Bur {
  const bur = nyBur(5);
  const rader: (number | null)[][] = [];
  for (const namn of RADER) {
    const fram = ANSIKTET[namn] as readonly (Tre | '=' | null)[];
    const forra = rader.at(-1);
    const under = namn === 'underKaken' ? UNDER_KAKEN : 0;
    const rad = fram.map((p, k) => (p === '=' ? forra![k]! : p ? punkt(bur, ...p, 0, under) : null));
    const ny = fram.at(-1) !== '=';
    const [x, y, z] = ny ? (fram.at(-1) as Tre) : [0, 0, 0];
    const [yBak, zBak] = BAK[namn];
    for (let k = BAKOM; k < KOLUMNER; k++) {
      const v = (k - BAKOM + 1) / (KOLUMNER - BAKOM);
      const sin = Math.sin(v * 90 * GRAD) ** 0.92, cos = k === KOLUMNER - 1 ? 0 : Math.cos(v * 90 * GRAD) ** 0.92;
      rad.push(ny ? punkt(bur, x * cos, y + (yBak - y) * v, z + (zBak - z) * sin, 0, under) : forra![k]!);
    }
    rader.push(rad);
  }
  for (const [nr, ring] of HALSEN.entries()) {
    rader.push(RUNT.map((grader) => {
      const sin = nara0(Math.sin(grader * GRAD)), cos = Math.cos(grader * GRAD);
      // Halsmusklerna från bakom örat till halsgropen: två mjuka åsar, och strupen ligger lite innanför.
      const as = Math.exp(-(((grader - 50) / 17) ** 2)) * 2.2 - Math.exp(-(((grader - 24) / 13) ** 2)) * 1.6;
      return punkt(bur, sin * (ring.bredd + as), ring.y - ring.lut * cos, ring.z + cos * (ring.djup + as), 0, (nr + 1) / HALSEN.length);
    }));
  }

  // Raderna går nedåt, så varje ruta tas nedifrån och upp för att vändas utåt. Rutorna där ögat sitter lämnas tomma.
  for (let r = rader.length - 1; r > 0; r--) {
    const under = rader[r]!, over = rader[r - 1]!;
    for (let k = 0; k + 1 < KOLUMNER; k++) {
      const horn = [under[k], under[k + 1], over[k + 1], over[k]];
      if (horn.every((h) => h !== null && h !== undefined)) yta(bur, horn as number[]);
    }
  }
  const rad = (namn: Rad): number[] => rader[RADER.indexOf(namn)] as number[];
  const kolumn = (k: number, fran: Rad, till: Rad): number[] => rader.slice(RADER.indexOf(fran), RADER.indexOf(till) + 1).map((r) => r[k]!);

  // Ögat: ramen i rutnätet, från inre ögonvrån över ögonbrynet och runt.
  const bryn = rad('ogonbryn'), kind = rad('kindben');
  const ram = [
    rad('oga')[2]!, rad('ogonhala')[2]!, bryn[2]!, bryn[3]!, bryn[4]!, bryn[5]!, rad('ogonhala')[5]!,
    rad('oga')[5]!, rad('underOgat')[5]!, kind[5]!, kind[4]!, kind[3]!, kind[2]!, rad('underOgat')[2]!,
  ];
  const oga = ogonringar(bur);
  rutnat(bur, [oga.in, oga.kant, oga.veck, ram], { runt: true });

  // De få linjer som får vara tydliga.
  const runt = (ring: number[]): number[] => [...ring, ring[0]!];
  vecka(bur, bryn.slice(1, 7), 0.5);
  vecka(bur, kolumn(1, 'ogonhala', 'nasspets'), 0.9);
  vecka(bur, kolumn(2, 'underOgat', 'underNasan'), 0.7);
  vecka(bur, rad('nasspets').slice(0, 3), 0.6);
  vecka(bur, rad('underNasan').slice(1, 3), 0.6);
  vecka(bur, rad('overlappskant').slice(0, 4), 0.55);
  vecka(bur, rad('mun').slice(0, 3), 2);
  vecka(bur, rad('mun').slice(2, 4), 0.9);
  vecka(bur, rad('underlappskant').slice(0, 3), 0.6);
  vecka(bur, rad('kaklinje').slice(2, 7), 0.6);
  vecka(bur, runt(oga.kant), 2);
  vecka(bur, oga.veck.slice(0, 8), 1);
  return spegla(bur);
}

/** Sinus av 180 grader blir inte riktigt noll. Mittlinjen måste vara det för att halvorna ska sys ihop. */
const nara0 = (tal: number): number => (Math.abs(tal) < 1e-9 ? 0 : tal);
