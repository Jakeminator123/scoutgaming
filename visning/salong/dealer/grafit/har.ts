// Håret: en enda form med bena, kammat snett över huvudet och bakåt. Buren bär bara volymen. Slingorna graveras i ytan av materialet, för
// där kan de vara skarpa på nära håll utan att kosta trianglar. Måtten är millimeter från huvudets mitt, som i huvud.ts.
import { nyBur, punkt, rutnat, vandUtat, vecka, type Bur, type Yta } from './bur.ts';

type Tre = readonly [x: number, y: number, z: number];

/** Hårfästet på pannan, från mitten ut till polisongen. Punkterna ligger på huden. */
const FASTE: readonly Tre[] = [
  [0, 79, 71], [12, 79.5, 70.2], [24, 78.5, 65.8], [34, 75.3, 59.2], [39.2, 71.8, 54.2], [43.6, 67.8, 49], [47.6, 62.8, 43.4], [52.3, 54, 35], [57.8, 38.5, 26.5], [63, 17.5, 19.4], [68.4, -6, 8],
];
/**
 * Bågar tvärs över huvudet, framifrån och bakåt: mittens höjd och djup, kantens läge över och bakom örat, hur kantig bågen är, och hur
 * mycket luft håret har på den långa sidan av benan.
 */
const BAGAR: readonly { readonly mitt: readonly [y: number, z: number]; readonly kant: Tre; readonly kantig: number; readonly luft: number }[] = [
  { mitt: [89, 74], kant: [73, -4, 6.5], kantig: 2.5, luft: 3 },
  { mitt: [103.5, 68.5], kant: [74.5, 2, 0], kantig: 2.45, luft: 7.5 },
  { mitt: [113.5, 53], kant: [76, 5, -7], kantig: 2.4, luft: 9.5 },
  { mitt: [118.5, 32], kant: [77.5, 6, -14.5], kantig: 2.35, luft: 9 },
  { mitt: [120, 7], kant: [78, 3, -22], kantig: 2.3, luft: 7 },
  { mitt: [118, -20], kant: [77.5, -5, -29], kantig: 2.25, luft: 5 },
  { mitt: [109.5, -46], kant: [77, -13, -34.5], kantig: 2.2, luft: 3.5 },
  { mitt: [94, -70], kant: [74.5, -21, -38], kantig: 2.2, luft: 2 },
  { mitt: [72, -88], kant: [71, -30, -41], kantig: 2.15, luft: 1 },
  { mitt: [45, -98.5], kant: [67, -39, -43.5], kantig: 2.15, luft: 0 },
  { mitt: [14, -101], kant: [62.5, -48, -45.5], kantig: 2.1, luft: 0 },
  { mitt: [-18, -96], kant: [57, -56.5, -47.5], kantig: 2.1, luft: 0 },
  { mitt: [-45, -87], kant: [51, -64, -50], kantig: 2.1, luft: 0 },
  { mitt: [-70, -75], kant: [44.5, -70.5, -53], kantig: 2.1, luft: 0 },
];
const KOLUMNER = 22;

/** En punkt mellan tabellens punkter, mjukt genom alla. */
function langs(tabell: readonly Tre[], t: number): Tre {
  const s = Math.min(tabell.length - 1, Math.max(0, t * (tabell.length - 1))), i = Math.min(tabell.length - 2, Math.floor(s)), u = s - i;
  const [a, b, c, d] = [tabell[Math.max(0, i - 1)]!, tabell[i]!, tabell[i + 1]!, tabell[Math.min(tabell.length - 1, i + 2)]!];
  return [0, 1, 2].map((k) => {
    const [pa, pb, pc, pd] = [a[k]!, b[k]!, c[k]!, d[k]!];
    return 0.5 * (2 * pb + (pc - pa) * u + (2 * pa - 5 * pb + 4 * pc - pd) * u * u + (3 * pb - pa - 3 * pc + pd) * u ** 3);
  }) as unknown as Tre;
}
const puckel = (x: number, mitt: number, bredd: number): number => Math.exp(-(((x - mitt) / bredd) ** 2));

const mjukt = (x: number, a: number, b: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Härifrån mäts hur långt ut huden ligger åt ett håll. */
const KARNA: Tre = [0, 15, -10];
/** Närmaste platsen på huden åt samma håll som `p`, och `ut` millimeter utanför den. Avläst på det rundade huvudet, så att håret följer med när det ändras. */
function utanforHuden(huvud: Yta): (p: Tre, ut: number) => Tre {
  const { punkter, bredd, antal } = huvud, huden: number[] = [];
  for (let i = 0; i < antal; i++) {
    const x = punkter[i * bredd]! - KARNA[0], y = punkter[i * bredd + 1]! - KARNA[1], z = punkter[i * bredd + 2]! - KARNA[2], langd = Math.hypot(x, y, z);
    // Ansiktets undersida och halsens framsida är inte med, för de ligger åt samma håll som nacken eller längre in.
    if (y > -45 || (z < -18 && y > -100)) huden.push(x / langd, y / langd, z / langd, langd);
  }
  return (p, ut) => {
    const d = [p[0] - KARNA[0], p[1] - KARNA[1], p[2] - KARNA[2]] as const, langd = Math.hypot(...d);
    let vikt = 0, summa = 0;
    for (let i = 0; i < huden.length; i += 4) {
      const isar = 1 - (huden[i]! * d[0] + huden[i + 1]! * d[1] + huden[i + 2]! * d[2]) / langd;
      if (isar > 0.02) continue;
      const v = 1 / (isar + 2e-4) ** 3;
      vikt += v;
      summa += v * huden[i + 3]!;
    }
    const radie = summa / vikt + ut;
    return [KARNA[0] + (d[0] / langd) * radie, KARNA[1] + (d[1] / langd) * radie, KARNA[2] + (d[2] / langd) * radie];
  };
}
/** Den första bågen som bär håret själv. Framför den växer det ut från hårfästet, tätt efter tinningen. */
const BARANDE = 4;

/** `tvars` går från -1 till 1 över huvudet, och `rad` 0 är hårfästet. Benan sitter vid -0.3. */
function pa(tvars: number, rad: number, utanfor: (p: Tre, ut: number) => Tre): Tre {
  const sida = Math.sign(tvars) || 1, t = Math.abs(tvars);
  if (rad === 0) {
    // Hårfästet är högst vid benan och faller över pannan på den långa sidan.
    const [x, y, z] = langs(FASTE, t), upp = 3.5 * puckel(tvars, -0.3, 0.13) - 4.5 * puckel(tvars, 0.34, 0.24);
    return utanfor([x * sida, y + upp, z - upp * 0.62], 0.4);
  }
  const vidTinningen = rad < BARANDE ? mjukt(t, 0.2, 0.62) : 0;
  const bagen = pabagen(tvars, rad);
  if (rad >= NACKEN && t > 0.4) {
    const minst = utanfor(bagen, 1.8);
    return fran(minst) > fran(bagen) ? minst : bagen;
  }
  if (vidTinningen === 0) return bagen;
  const fast = pa(tvars, 0, utanfor), till = pabagen(tvars, BARANDE), s = rad / BARANDE;
  const tjock = (2 + 1.7 * rad) * (1 - 0.55 * mjukt(t, 0.72, 1)) * (tvars < 0 ? 0.85 : 1);
  const ute = utanfor([fast[0] + (till[0] - fast[0]) * s, fast[1] + (till[1] - fast[1]) * s, fast[2] + (till[2] - fast[2]) * s], tjock);
  return [0, 1, 2].map((k) => bagen[k]! + (ute[k]! - bagen[k]!) * vidTinningen) as unknown as Tre;
}

/** Från den här bågen ligger håret an mot nacken och får aldrig sjunka in i den. */
const NACKEN = 8;
const fran = (p: Tre): number => Math.hypot(p[0] - KARNA[0], p[1] - KARNA[1], p[2] - KARNA[2]);

/** En punkt på en av bågarna tvärs över huvudet. */
function pabagen(tvars: number, rad: number): Tre {
  const sida = Math.sign(tvars) || 1, t = Math.abs(tvars);
  const { mitt: [my, mz], kant: [kx, ky, kz], kantig, luft } = BAGAR[rad - 1]!;
  const sin = Math.sin((t * Math.PI) / 2) ** (2 / kantig), cos = Math.max(0, Math.cos((t * Math.PI) / 2)) ** (2 / kantig);
  // Luften ligger på den långa sidan och böjer av nedåt innan den når örat. Vid benan ligger håret an.
  const ut = luft * (puckel(tvars, 0.26, 0.4) - 0.45 * puckel(tvars, -0.34, 0.14));
  const fram = rad <= 3 ? ut * 0.5 : 0;
  return [kx * sin * sida + ut * sin * sida * 0.7, ky + (my - ky) * cos + ut * cos, kz + (mz - kz) * cos + fram * cos];
}

/** Hårets bur. Fjärde talet är avståndet i millimeter från kanten, där slingorna tonar in. */
export function harbur(huvud: Yta): Bur {
  const bur = nyBur(4), utanfor = utanforHuden(huvud);
  const rader: number[][] = [];
  for (let r = 0; r <= BAGAR.length; r++) {
    rader.push(Array.from({ length: KOLUMNER + 1 }, (_, k) => {
      const tvars = (k / KOLUMNER) * 2 - 1, [x, y, z] = pa(tvars, r, utanfor);
      return punkt(bur, x, y, z, Math.min(r * 15, (1 - Math.abs(tvars)) * 110 + 4));
    }));
  }
  // Kanten viks in mot huden runt om, så att håret har en tjocklek.
  const inat = (rad: readonly number[], andel: number): number[] => rad.map((i) => {
    const [x, y, z] = bur.punkter.slice(i * 4, i * 4 + 3) as [number, number, number];
    return punkt(bur, x * andel, y - (y > 60 ? 3 : 0), z * andel - 2, -3);
  });
  const alla = [inat(rader[0]!, 0.91), ...rader, inat(rader.at(-1)!, 0.84)];
  rutnat(bur, alla);
  // Sidorna ovanför och bakom örat viks in på samma sätt.
  for (const k of [0, KOLUMNER]) {
    const kant = rader.slice(1).map((rad) => rad[k]!);
    const inre = kant.map((i) => {
      const [x, y, z] = bur.punkter.slice(i * 4, i * 4 + 3) as [number, number, number];
      return punkt(bur, x * 0.86, y + 1, z - 2, -3);
    });
    rutnat(bur, [kant, inre]);
    vecka(bur, kant, 1);
  }
  vandUtat(bur, [0, 20, -10]);
  vecka(bur, rader[0]!, 1.2);
  return bur;
}

/** Slingornas riktning, som materialet graverar efter. En slinga är alla punkter där `langs` har samma värde, och `bena` är planet där håret delar sig. */
export const SLINGOR = { langs: [0.35, -0.35, 0.87], bena: [0.85, 0.1, 0.13], benanPlats: 7.2 } as const;
