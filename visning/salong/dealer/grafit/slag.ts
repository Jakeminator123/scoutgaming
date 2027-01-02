// Slaget och kragen: ett enda stycke tyg som viks ut längs kavajens öppning och vidare runt halsen. Där slagets spets möter kragen finns ett
// smalt jack. Tabellerna är millimeter i samma mått som kavaj.ts, och buren är i meter.
import { ARMKANAL } from './arm.ts';
import { nyBur, punkt, rutnat, vandUtat, vecka, type Bur, type Yta } from './bur.ts';
import { AXELDJUP } from './kavaj.ts';

type Tre = readonly [x: number, y: number, z: number];

/** Framsidans djup för ett läge på bröstet, avläst på den rundade bålen. Så följer slaget kroppen även när den ändras. */
export function brostdjup(kavaj: Yta): (x: number, y: number) => number {
  const fram: number[] = [], { punkter, bredd } = kavaj;
  for (let i = 0; i < kavaj.antal; i++) {
    const [x, y, z] = [punkter[i * bredd]! * 1000, punkter[i * bredd + 1]! * 1000, (punkter[i * bredd + 2]! - AXELDJUP) * 1000];
    if (x > -30 && x < 175 && y > 40 && y < 350 && z > -40 && punkter[i * bredd + ARMKANAL.langs]! <= 0) fram.push(x, y, z);
  }
  return (x, y) => {
    let vikt = 0, djup = 0;
    for (let i = 0; i < fram.length; i += 3) {
      const v = 1 / (((fram[i]! - x) ** 2 + (fram[i + 1]! - y) ** 2) ** 2 + 20);
      vikt += v;
      djup += v * fram[i + 2]!;
    }
    return djup / vikt;
  };
}

/** Slagets stationer från knappen och upp: vikningen vid öppningen och ytterkanten, x och y. */
const SLAG: readonly { readonly vik: readonly [number, number]; readonly ut: readonly [number, number] }[] = [
  { vik: [-7, 66], ut: [0, 63] },
  { vik: [2, 88], ut: [25, 88] },
  { vik: [14, 118], ut: [52, 119] },
  { vik: [25, 152], ut: [76, 155] },
  { vik: [34, 188], ut: [96, 193] },
  { vik: [42, 222], ut: [113, 229] },
  { vik: [48, 250], ut: [125, 262] },
  // Överkanten: från halsen, förbi jacket och ut till spetsen.
  { vik: [53, 276], ut: [133, 298] },
];
/** Tvärs över slaget: hur stor del av vägen ut, och höjden över bröstet. Först instoppet, sedan vikningens rygg, och ytterst kanten. */
const TVARS: readonly (readonly [del: number, hojd: number])[] = [[0.015, -5], [0, 4.2], [0.34, 7.2], [0.7, 5.4], [1, 4]];
/** Där jacket börjar, räknat i kolumnerna tvärs över. */
const JACK = 2;

/** Kragens stationer från jacket och runt till ryggens mitt: instoppet, vikningen, två på bladet och kanten. Den första delar vikningen med slaget. */
const KRAGHORN: readonly (readonly [number, number])[] = [[94, 294], [100, 308]];
const KRAGE: readonly (readonly [Tre, Tre, Tre, Tre, Tre])[] = [
  [[50, 297, 36], [57, 301, 44], [72, 304, 45], [87, 308, 40.5], [101, 316, 30]],
  [[54, 323, 13], [61, 329, 21], [74, 330.5, 23], [88, 330.5, 20.5], [101, 331.5, 12.5]],
  [[56, 342, -6], [63, 350, -2], [75, 349.5, -1], [88, 345, -2], [101, 337.5, -5]],
  [[55, 352, -23], [63, 363, -22], [74, 361.5, -24.5], [86, 354, -28], [97, 342, -33]],
  [[49, 358, -42], [56, 371, -45], [65, 369, -51.5], [75, 361, -57.5], [85, 347, -64]],
  [[29, 362, -56], [34, 377, -61.5], [39, 375, -70.5], [45, 366, -78], [51, 350, -86]],
  [[0, 364, -62], [0, 380, -68], [0, 377.5, -78], [0, 368, -87], [0, 351, -95]],
];

/** Kanalerna efter läget: avståndet i millimeter till sömmen mellan krage och slag, och till ytterkanten. */
export const SLAGKANAL = { som: 3, kant: 4 } as const;
/** Numret på ytorna i tygets tjocklek, där kanten viks ned. */
export const REMSA = 1;

/** Halva slaget och kragen, som speglas i ryggen, och ytterkanten runt dem som en linje på tyget under, i meter. */
export function slagbur(djup: (x: number, y: number) => number): { readonly bur: Bur; readonly kant: readonly Tre[] } {
  const bur = nyBur(5);
  /** `som` är minus på slaget och plus på kragen, så att sömmen mellan dem blir en enda linje. */
  const lagg = (x: number, y: number, z: number, kant: number, som: number): number => punkt(bur, x / 1000, y / 1000, z / 1000 + AXELDJUP, som, kant);
  const slag = SLAG.map(({ vik, ut }, r) => TVARS.map(([t, hojd]) => {
    // Ytterkanten är lite rundad.
    const buk = Math.sin(Math.PI * t) * Math.sin((Math.PI * r) / (SLAG.length - 1));
    const x = vik[0] + (ut[0] - vik[0]) * t, y = vik[1] + (ut[1] - vik[1]) * t - buk;
    return lagg(x, y, djup(x, y) + hojd, (1 - t) * Math.hypot(ut[0] - vik[0], ut[1] - vik[1]), -60);
  }));
  const topp = slag.at(-1)!;
  const krage = [
    [...topp.slice(0, JACK + 1), ...KRAGHORN.map(([x, y], i) => lagg(x, y, djup(x, y) + [5.5, 4.2][i]!, (1 - i) * 17, 60))],
    ...KRAGE.map((rad) => rad.map(([x, y, z], k) => lagg(x, y, z, [60, 48, 34, 17, 0][k]!, 60))),
  ];
  rutnat(bur, slag);
  rutnat(bur, krage);
  // Sömmen går från vikningen till jacket.
  const somnad = (rad: readonly number[], mm: readonly number[]): void => { for (const [k, i] of rad.entries()) bur.punkter[i * 5 + SLAGKANAL.som] = mm[k]!; };
  somnad(slag.at(-2)!, [-26, -26, -27, -30, -34]);
  somnad(krage[1]!, [25, 25, 26, 30, 36]);
  somnad(krage[0]!, [0, 0, 0, 15, 30]);
  somnad(topp, [0, 0, 0, -24, -52]);

  // Kanten viks ned mot kavajen hela vägen runt: upp längs slaget, in i jacket, ut igen och runt halsen.
  const kant = [...slag.map((rad) => rad.at(-1)!), topp[3]!, topp[JACK]!, krage[0]![3]!, ...krage.map((rad) => rad.at(-1)!)];
  const ned = kant.map((i, nr) => {
    const [x, y, z] = [bur.punkter[i * 5]!, bur.punkter[i * 5 + 1]!, bur.punkter[i * 5 + 2]!];
    // Framtill ligger kavajen innanför, och på axeln ligger den under. Slagets ytterkant är fasad, för en underskuren kant blir ett svart streck.
    const upp = Math.min(1, Math.max(0, (y - 0.3) / 0.035)), fas = nr > 0 && nr < SLAG.length ? 0.0022 : -0.0012;
    return punkt(bur, x + fas * (1 - upp) - Math.sign(x) * 0.002 * upp, y - 0.006 * upp, z - 0.0066 * (1 - upp) - Math.sign(z - AXELDJUP) * 0.002 * upp, bur.punkter[i * 5 + SLAGKANAL.som]!, -3);
  });
  rutnat(bur, [kant, ned], { del: REMSA });
  vecka(bur, kant, 1.6);
  vandUtat(bur, [0.06, 0.25, AXELDJUP - 0.05]);
  return { bur, kant: kant.map((i) => [bur.punkter[i * 5]!, bur.punkter[i * 5 + 1]!, bur.punkter[i * 5 + 2]! - TVARS.at(-1)![1] / 1000]) };
}

/** Avståndet i millimeter från en punkt på kavajen till kanten, mindre än noll framtill där slaget och kragen täcker den. */
export function tillKanten(kant: readonly Tre[], x: number, y: number, z: number): number {
  let narmast = Infinity, tackt = false;
  for (let i = 1; i < kant.length; i++) {
    const [ax, ay, az] = kant[i - 1]!, [bx, by, bz] = kant[i]!, dx = bx - ax, dy = by - ay, dz = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy + (z - az) * dz) / (dx * dx + dy * dy + dz * dz)));
    narmast = Math.min(narmast, Math.hypot(x - ax - dx * t, y - ay - dy * t, z - az - dz * t));
    // Varje gång kanten korsar höjden till höger om punkten byter den sida.
    if (ay > y !== by > y && x < ax + (dx * (y - ay)) / dy) tackt = !tackt;
  }
  return narmast * (tackt && z > AXELDJUP ? -1000 : 1000);
}
