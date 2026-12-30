// Var varje kort ligger på filten: sju platser med fyra händer var, och dealerns rad. 208 lägen är utskrivna.
//
// Talen mellan BÖRJAN och SLUT skrivs av ta-in.ts och ändras aldrig för hand:
//   node innehall/bord/ta-in.ts <mapp med games> --skriv
// Hand 1, hand 2 och dealerns kort 1 till 7 kommer ur games. Dealerns kort 8 till 12 fortsätter raden. Hand 3 och 4 är
// sökta av delade-hander.ts, och deras kort är mindre för att alla platser ska kunna dela till fyra händer
// samtidigt, med 3 mm luft till allt annat.
import type { KortId, Kortlage } from './format.ts';

/** En rad kort med samma vridning och skala. `mitt` är x och z för varje kort, det första först. */
export type Rad = {
  readonly vridning: number;
  readonly skala: number;
  readonly mitt: readonly (readonly [x: number, z: number])[];
};

/** Från det här kortet ligger en spelares alla kort på varandra. */
const SPELARENS_MEST = 11;
/** Kort 8 till 11 får inte plats med hela steg. De förskjuts så här långt var, gånger skalan. */
const KORT_STEG = 0.002;

// BÖRJAN
export const PLATSVERSION: string = 'giv-2-ccf75a79';
export const HANDER: Readonly<Record<string, Rad>> = {
  P1H1: { vridning: 51.3, skala: 1, mitt: [[0.4165, -1.1706], [0.4253, -1.1815], [0.434, -1.1925], [0.4247, -1.2016], [0.4153, -1.2107], [0.406, -1.2199], [0.3967, -1.229]] },
  P1H2: { vridning: 51.3, skala: 1, mitt: [[0.5636, -1.1798], [0.5712, -1.1916], [0.5788, -1.2035], [0.5686, -1.2116], [0.5585, -1.2197], [0.5484, -1.2279], [0.5382, -1.236]] },
  P1H3: { vridning: 51.3, skala: 0.6, mitt: [[0.4466, -1.2592], [0.4512, -1.2671], [0.4557, -1.275], [0.4603, -1.2829], [0.4648, -1.2908], [0.4694, -1.2987], [0.474, -1.3066]] },
  P1H4: { vridning: 51.3, skala: 0.6, mitt: [[0.6041, -1.2517], [0.6087, -1.2596], [0.6132, -1.2675], [0.6178, -1.2754], [0.6223, -1.2833], [0.6269, -1.2912], [0.6315, -1.2991]] },
  P2H1: { vridning: 30, skala: 1, mitt: [[0.3003, -1.0937], [0.3124, -1.1007], [0.3245, -1.1077], [0.318, -1.1189], [0.3115, -1.1302], [0.305, -1.1414], [0.2985, -1.1527]] },
  P2H2: { vridning: 30, skala: 1, mitt: [[0.3967, -1.0408], [0.4032, -1.0295], [0.4097, -1.0182], [0.4193, -1.0296], [0.4289, -1.0409], [0.4385, -1.0522], [0.4477, -1.0644]] },
  P2H3: { vridning: 30, skala: 0.6, mitt: [[0.2463, -1.2188], [0.2417, -1.2267], [0.2372, -1.2346], [0.2326, -1.2425], [0.2281, -1.2504], [0.2235, -1.2583], [0.2189, -1.2662]] },
  P2H4: { vridning: 30, skala: 0.6, mitt: [[0.1788, -1.2413], [0.1742, -1.2492], [0.1697, -1.2571], [0.1651, -1.265], [0.1606, -1.2729], [0.156, -1.2808], [0.1514, -1.2887]] },
  P3H1: { vridning: 13.9, skala: 1, mitt: [[0.1575, -1.0402], [0.1642, -1.0591], [0.171, -1.0779], [0.1777, -1.0968], [0.1845, -1.1156], [0.1912, -1.1345], [0.198, -1.1533]] },
  P3H2: { vridning: 13.9, skala: 1, mitt: [[0.255, -0.941], [0.255, -0.9535], [0.255, -0.966], [0.255, -0.9785], [0.255, -0.991], [0.255, -1.0035], [0.255, -1.016]] },
  P3H3: { vridning: 13.9, skala: 0.6, mitt: [[0.1205, -1.177], [0.1205, -1.1861], [0.1205, -1.1952], [0.1205, -1.2044], [0.1205, -1.2135], [0.1205, -1.2226], [0.1205, -1.2317]] },
  P3H4: { vridning: 13.9, skala: 0.6, mitt: [[0.0605, -1.192], [0.0605, -1.2011], [0.0605, -1.2102], [0.0605, -1.2194], [0.0605, -1.2285], [0.0605, -1.2376], [0.0605, -1.2467]] },
  P4H1: { vridning: -5.6, skala: 1, mitt: [[0.0114, -1.0225], [0.0191, -1.036], [0.0267, -1.0494], [0.0344, -1.0629], [0.042, -1.0763], [0.0497, -1.0898], [0.0573, -1.1032]] },
  P4H2: { vridning: -5.6, skala: 1, mitt: [[0.092, -0.897], [0.092, -0.9095], [0.092, -0.922], [0.092, -0.9345], [0.092, -0.947], [0.092, -0.9595], [0.092, -0.972]] },
  P4H3: { vridning: -5.6, skala: 0.6, mitt: [[-0.0596, -0.9149], [-0.0642, -0.907], [-0.0687, -0.8991], [-0.0733, -0.8912], [-0.0778, -0.8833], [-0.0824, -0.8754], [-0.087, -0.8675]] },
  P4H4: { vridning: -5.6, skala: 0.6, mitt: [[0.0004, -1.1549], [0.0004, -1.164], [0.0004, -1.1731], [0.0004, -1.1823], [0.0004, -1.1914], [0.0004, -1.2005], [0.0004, -1.2096]] },
  P5H1: { vridning: -13.3, skala: 1, mitt: [[-0.1563, -1.0385], [-0.15, -1.0516], [-0.1438, -1.0647], [-0.1375, -1.0778], [-0.1313, -1.0909], [-0.125, -1.104], [-0.1188, -1.1171]] },
  P5H2: { vridning: -13.3, skala: 1, mitt: [[-0.071, -0.996], [-0.0678, -1.0096], [-0.0646, -1.0232], [-0.0613, -1.0369], [-0.0581, -1.0505], [-0.0549, -1.0641], [-0.0517, -1.0777]] },
  P5H3: { vridning: -13.3, skala: 0.6, mitt: [[-0.2311, -0.9279], [-0.2311, -0.937], [-0.2311, -0.9461], [-0.2311, -0.9553], [-0.2311, -0.9644], [-0.2311, -0.9735], [-0.2311, -0.9826]] },
  P5H4: { vridning: -13.3, skala: 0.6, mitt: [[-0.1036, -1.1979], [-0.0957, -1.2025], [-0.0878, -1.207], [-0.0799, -1.2116], [-0.072, -1.2161], [-0.0641, -1.2207], [-0.0562, -1.2253]] },
  P6H1: { vridning: -29.4, skala: 1, mitt: [[-0.2695, -1.0586], [-0.2816, -1.0655], [-0.2938, -1.0723], [-0.2875, -1.0837], [-0.2811, -1.095], [-0.2747, -1.1063], [-0.2683, -1.1176]] },
  P6H2: { vridning: -29.4, skala: 1, mitt: [[-0.3778, -1.068], [-0.3842, -1.0567], [-0.3906, -1.0453], [-0.3969, -1.034], [-0.4033, -1.0227], [-0.4155, -1.0296], [-0.4277, -1.0364]] },
  P6H3: { vridning: -29.4, skala: 0.6, mitt: [[-0.3272, -1.1253], [-0.3226, -1.1332], [-0.3181, -1.1411], [-0.3135, -1.149], [-0.309, -1.1569], [-0.3044, -1.1648], [-0.2998, -1.1727]] },
  P6H4: { vridning: -29.4, skala: 0.6, mitt: [[-0.2072, -1.1103], [-0.2026, -1.1182], [-0.1981, -1.1261], [-0.1935, -1.134], [-0.189, -1.1419], [-0.1844, -1.1498], [-0.1798, -1.1577]] },
  P7H1: { vridning: -50.7, skala: 1, mitt: [[-0.4146, -1.1658], [-0.4235, -1.1766], [-0.4323, -1.1875], [-0.4231, -1.1967], [-0.4139, -1.206], [-0.4046, -1.2152], [-0.3954, -1.2244]] },
  P7H2: { vridning: -50.7, skala: 1, mitt: [[-0.5561, -1.1792], [-0.5638, -1.191], [-0.5715, -1.2028], [-0.5614, -1.211], [-0.5514, -1.2193], [-0.5413, -1.2275], [-0.5313, -1.2357]] },
  P7H3: { vridning: -50.7, skala: 0.6, mitt: [[-0.5942, -1.2535], [-0.5942, -1.2626], [-0.5942, -1.2717], [-0.5942, -1.2809], [-0.5942, -1.29], [-0.5942, -1.2991], [-0.5942, -1.3082]] },
  P7H4: { vridning: -50.7, skala: 0.6, mitt: [[-0.3317, -1.276], [-0.3238, -1.2714], [-0.3159, -1.2669], [-0.308, -1.2623], [-0.3001, -1.2578], [-0.2922, -1.2532], [-0.2843, -1.2486]] },
};
export const DEALERN: Rad = { vridning: 0.5, skala: 1, mitt: [[-0.0272, -1.3601], [0.0398, -1.3605], [-0.0752, -1.3598], [-0.1232, -1.3596], [-0.1712, -1.3593], [-0.2192, -1.3591], [-0.2672, -1.3588], [-0.3152, -1.3585], [-0.3632, -1.3582], [-0.4112, -1.3579], [-0.4592, -1.3576], [-0.5072, -1.3573]] };
// SLUT

/** Kort nummer `nr` i en rad, räknat från 1. Kort efter det sista utskrivna fortsätter i radens sista riktning. */
export function radkort({ vridning, skala, mitt }: Rad, nr: number): Kortlage {
  const plats = Math.min(nr, Math.max(mitt.length, SPELARENS_MEST));
  const utskrivet = mitt[plats - 1];
  if (utskrivet) return { mitt: [utskrivet[0], 0, utskrivet[1]], vridning, skala };
  const [[x0, z0], [x, z]] = [mitt.at(-2)!, mitt.at(-1)!];
  const andel = ((plats - mitt.length) * KORT_STEG * skala) / Math.hypot(x - x0, z - z0);
  return { mitt: [x + (x - x0) * andel, 0, z + (z - z0) * andel], vridning, skala };
}

/** Var ett kort ligger. Handen skrivs alltid ut: `P2H1C1`, och `DC1` för dealern. Kastar vid ett okänt id. */
export function kortplats(id: KortId): Kortlage {
  const [, hand = '', nr] = /^(P[1-7]H[1-4]|D)C([1-9]\d?)$/.exec(id) ?? [];
  const rad = hand === 'D' ? DEALERN : HANDER[hand];
  if (!rad) throw Error(`Kortplatsen ${id} finns inte.`);
  return radkort(rad, Number(nr));
}
