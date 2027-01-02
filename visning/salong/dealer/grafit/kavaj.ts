// Kavajen: bålen och ärmarna i ett stycke, knappen, och polon under. Tabellerna är millimeter: x från mitten, y över filten och z framför
// axlarnas linje. Burarna är i meter och i bordets koordinater.
import { ARMRUNT, vaxArm } from './arm.ts';
import { nyBur, punkt, rutnat, stada, vandUtat, vecka, yta, type Bur } from './bur.ts';
import type { Armlage } from './skelett.ts';

type Tre = readonly [x: number, y: number, z: number];
/** Axlarnas linje i bordets koordinater. */
export const AXELDJUP = -1.7;

/**
 * Halva bålen nedifrån och upp. Varje rad går från framkanten, runt sidan under armen och till ryggens mitt. Överst vänder raderna upp
 * över axeln och in mot halsen. Framkanten ligger innanför slagets vikning, så att den aldrig sticker fram. null är armhålet: kanten runt det kommer ur `armhal`.
 */
const BALEN: readonly (readonly (Tre | null)[])[] = [
  [[-22, -500, 46], [23, -500, 46], [67, -500, 41], [111, -500, 21], [147, -500, -13], [167, -500, -57], [158, -500, -109], [119, -500, -147], [62, -500, -165], [0, -500, -170]],
  [[-22, -90, 53], [20, -90, 53], [60, -90, 47], [94, -90, 30], [122, -90, 0], [136, -90, -39], [127, -90, -81], [95, -90, -112], [50, -90, -128], [0, -90, -132]],
  [[-20, 10, 61], [20, 10, 61], [58, 10, 56], [91, 10, 38], [117, 10, 7], [130, 10, -31], [122, 10, -71], [93, 10, -102], [49, 10, -118], [0, 10, -122]],
  [[-12, 62, 69], [24, 62, 69], [62, 62, 63], [95, 62, 45], [122, 62, 12], [136, 62, -27], [128, 62, -68], [98, 62, -99], [51, 62, -116], [0, 62, -119]],
  [[14, 110, 79], [43, 110, 78], [75, 110, 70], [106, 110, 50], [133, 110, 15], [147, 110, -26], [140, 110, -69], [107, 110, -103], [56, 110, -120], [0, 110, -124]],
  [[30, 155, 85], [56, 155, 83], [87, 155, 73], [118, 156, 51], [143, 158, 14], [155, 160, -24], [149, 158, -66], [116, 156, -100], [61, 155, -118], [0, 155, -122]],
  [[42, 200, 82.5], [68, 200, 81], [100, 201, 69], null, null, null, null, null, [66, 200, -113], [0, 200, -118]],
  [[48, 226, 76.5], [74, 226, 75], [107, 227, 63], null, null, null, null, null, [69, 226, -109], [0, 226, -114]],
  [[53, 250, 68.5], [79, 250, 67], [112, 252, 55], null, null, null, null, null, [72, 251, -103], [0, 251, -109]],
  [[58, 276, 53.5], [83, 277, 53], [115, 280, 42], null, null, null, null, null, [75, 279, -94], [0, 279, -101]],
  [[61, 302, 34], [83, 304, 34], [114, 308, 26], null, null, null, null, null, [74, 308, -82], [0, 308, -90]],
  [[62, 326, 13], [76, 328, 13], [94, 331, 11], [110, 333, 6], [122, 335, 0], [128, 335, -11], [121, 334, -28], [104, 331, -46], [60, 331, -68], [0, 333, -77]],
  [[60, 342, -6], [64, 343, -6], [68, 345, -8], [71, 346, -10], [73, 347, -13], [73, 348, -17], [70, 349, -28], [60, 349, -44], [34, 351, -58], [0, 352, -63]],
];
const RYGG = BALEN[0]!.length - 1;
/** Från den här raden ligger framkanten dold under slaget och behöver ingen tjocklek. */
const UNDER_SLAGET = 4;
const HAL = { nederst: 6, overst: 10, fram: 3, bak: 7 } as const;

/** Armhålet: en skiva som står lodrätt och böjer av utåt över axeln. Materialet ritar sömmen där tyget skär den. Millimeter. */
export const ARMHAL = { ut: 151, hojd: 246, upp: 63, ned: 50, axel: 34, kurva: 1.6 } as const;
/** Armhålet sett från sidan, 0 överst och sedan framåt: en oval som går in mot kroppen fram och bak. */
function armhal(varv: number): Tre {
  const upp = Math.cos(varv), fram = Math.sin(varv), { ut, hojd, axel, kurva } = ARMHAL;
  return [ut + axel * Math.max(0, upp) ** kurva, hojd + upp * (upp > 0 ? ARMHAL.upp : ARMHAL.ned), -13 + fram * (fram > 0 ? 48 : 54)];
}
/** Vilken plats runt armhålet en punkt i rutnätet har. null om den inte sitter på kanten. */
function paKanten(rad: number, k: number): number | null {
  const { nederst, overst, fram, bak } = HAL;
  if (rad < nederst || rad > overst || k < fram || k > bak) return null;
  if (rad === overst) return (ARMRUNT + (fram + 2 - k)) % ARMRUNT;
  if (rad === nederst) return 8 + (k - fram - 2);
  return k === fram ? 4 + (HAL.nederst + 2 - rad) : k === bak ? 12 + (rad - HAL.nederst - 2) : null;
}

/** Halva kavajen med ärm, för dealerns vänstra sida. Den andra halvan är en spegelbild som möter den i ryggen. */
export function kavajbur(lage: Armlage): Bur {
  const bur = nyBur(6);
  const hal = Array.from({ length: ARMRUNT }, () => -1);
  const rader = BALEN.map((rad, r) => {
    const punkter = rad.map((plats, k) => {
      const varv = paKanten(r, k);
      if (varv === null) return plats ? punkt(bur, plats[0] / 1000, plats[1] / 1000, plats[2] / 1000 + AXELDJUP, -1) : -1;
      const [x, y, z] = armhal((varv / ARMRUNT) * 2 * Math.PI), runt = (varv / ARMRUNT) * 2 * Math.PI + Math.PI / 2;
      // Ärmen räknar varvet bakifrån, så den börjar ett kvarts varv tidigare.
      return (hal[(varv + ARMRUNT / 4) % ARMRUNT] = punkt(bur, x / 1000, y / 1000, z / 1000 + AXELDJUP, 0, Math.cos(runt), Math.sin(runt)));
    });
    // Framkanten viks in, så att tyget har en tjocklek.
    const [x, y, z] = rad[0]!;
    return [punkt(bur, (x + 1.5) / 1000, y / 1000, (z - 8) / 1000 + AXELDJUP, -1), ...punkter];
  });
  for (let r = 0; r + 1 < rader.length; r++) {
    for (let k = 0; k <= RYGG; k++) {
      const hornen = [rader[r]![k]!, rader[r]![k + 1]!, rader[r + 1]![k + 1]!, rader[r + 1]![k]!];
      const iHalet = r >= HAL.nederst && r < HAL.overst && k > HAL.fram && k <= HAL.bak;
      if (!iHalet && (k > 0 || r < UNDER_SLAGET)) yta(bur, hornen);
    }
  }
  vaxArm(bur, hal, lage);
  stada(bur);
  vandUtat(bur, [0.08, 0.05, AXELDJUP - 0.04]);
  return bur;
}

/** Hur långt den högra framkanten ligger under den vänstra, i meter. */
export function omlott(x: number, y: number): number {
  const ned = Math.min(1, Math.max(0, (0.09 - y) / 0.03)), mitt = Math.min(1, Math.max(0, (0.06 - Math.abs(x)) / 0.03));
  return 0.006 * ned * mitt;
}

/** Knappen vid slagens möte: en låg skål med kant. Meter. */
export function knappbur(djup: (x: number, y: number) => number): Bur {
  const bur = nyBur(3), [mx, my] = [-1, 55], mz = djup(8, my) + 3.5;
  const ring = (radie: number, ut: number): number[] => Array.from({ length: 10 }, (_, k) => {
    const v = (k / 10) * 2 * Math.PI;
    return punkt(bur, (mx + Math.cos(v) * radie) / 1000, (my + Math.sin(v) * radie) / 1000, (mz + ut) / 1000 + AXELDJUP);
  });
  const rader = [ring(8, -4), ring(9.4, 0), ring(8.4, 2.1), ring(6, 1.1)];
  rutnat(bur, rader, { runt: true });
  yta(bur, rader.at(-1)!);
  vandUtat(bur, [mx / 1000, my / 1000, (mz - 6) / 1000 + AXELDJUP]);
  return bur;
}

/** Polon under kavajen: en krage som smiter åt runt halsen, och bröstet som syns i öppningen. Halva, som speglas. */
const HALSRUNT = [0, 20, 42, 66, 90, 114, 138, 160, 180] as const;
/** Ringarna runt halsen uppifrån: mitten, halva bredden och djupet, hur mycket framsidan ligger lägre, och avståndet till kragens kant. */
const POLORINGAR = [
  { y: 352, z: 12.5, bredd: 51, djup: 54.5, lut: 18, mm: -9 },
  { y: 360, z: 14.5, bredd: 53, djup: 56.8, lut: 18, mm: -1.5 },
  { y: 358.5, z: 14.5, bredd: 55, djup: 58.8, lut: 18, mm: 1 },
  { y: 343, z: 9.5, bredd: 55.2, djup: 59, lut: 18, mm: 16 },
  { y: 322, z: 4.5, bredd: 57, djup: 60.5, lut: 18, mm: 36 },
] as const;
/** Bröstet nedanför halsen, från mitten och ut under slaget: höjd, och punkter med x och djup. */
const POLOBROST: readonly (readonly Tre[])[] = [
  [[0, 276, 68], [24, 278, 65], [46, 284, 53], [64, 295, 31], [74, 308, 2], [70, 318, -28], [50, 324, -48], [25, 327, -58], [0, 328, -61]],
  [[0, 246, 75], [26, 247, 72], [52, 250, 62], [78, 258, 43]],
  [[0, 212, 80], [27, 212, 77], [54, 213, 69], [80, 216, 55]],
  [[0, 170, 82], [26, 170, 79], [52, 170, 72], [78, 172, 60]],
  [[0, 125, 76], [24, 125, 73], [48, 125, 67], [72, 126, 57]],
  [[0, 70, 63], [20, 70, 60], [40, 70, 54], [60, 70, 45]],
];

/** Kanalen efter läget är avståndet i millimeter från polokragens kant. */
export function polobur(): Bur {
  const bur = nyBur(4);
  const GRAD = Math.PI / 180;
  const halsen = POLORINGAR.map((ring) => HALSRUNT.map((grader) => {
    const sin = grader % 180 === 0 ? 0 : Math.sin(grader * GRAD), cos = Math.cos(grader * GRAD);
    return punkt(bur, (sin * ring.bredd) / 1000, (ring.y - ring.lut * cos) / 1000, (ring.z + cos * ring.djup) / 1000 + AXELDJUP, ring.mm);
  }));
  const brost = POLOBROST.map((rad) => rad.map(([x, y, z]) => punkt(bur, x / 1000, y / 1000, z / 1000 + AXELDJUP, 60)));
  rutnat(bur, [...halsen, brost[0]!]);
  rutnat(bur, brost.map((rad) => rad.slice(0, 4)));
  vandUtat(bur, [0, 0.25, AXELDJUP]);
  vecka(bur, halsen[1]!, 0.6);
  return bur;
}
