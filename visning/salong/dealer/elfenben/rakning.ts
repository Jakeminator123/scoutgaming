// Räkningen bakom skulpturen: mjuka övergångar, kurvor genom stödpunkter och avstånd till enkla former.
// Inget här vet vad som formas. Funktionerna körs hundratusentals gånger när dealern byggs, så de skapar inga objekt.

/** Två former som smälter ihop: den närmaste av dem, med en rundad skarv som är `k` bred. */
export function mjukmin(a: number, b: number, k: number): number {
  const h = k - Math.abs(a - b);
  const lagst = a < b ? a : b;
  return h <= 0 ? lagst : lagst - (h * h * h) / (6 * k * k);
}

/** Där båda formerna finns, med en rundad kant som är `k` bred. */
export function mjukmax(a: number, b: number, k: number): number {
  return -mjukmin(-a, -b, k);
}

/** 0 under a, 1 över b och mjukt däremellan. Går också baklänges, med a större än b. */
export function steg(a: number, b: number, x: number): number {
  const t = (x - a) / (b - a);
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

/** En mjuk kulle: 1 i mitten och nästan 0 två bredder bort. */
export function kulle(x: number, bredd: number): number {
  const t = x / bredd;
  return Math.exp(-t * t);
}

/** Avståndet till en stav från a till b som är `ra` tjock i början och `rb` i slutet. */
export function stav(
  x: number, y: number, z: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, ra: number, rb: number,
): number {
  const ux = bx - ax, uy = by - ay, uz = bz - az;
  const px = x - ax, py = y - ay, pz = z - az;
  let t = (px * ux + py * uy + pz * uz) / (ux * ux + uy * uy + uz * uz);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - ux * t, dy = py - uy * t, dz = pz - uz * t;
  return Math.sqrt(dx * dx + dy * dy + dz * dz) - (ra + (rb - ra) * t);
}

/** Ungefärligt avstånd till en ellipsoid i origo. Rätt på ytan, och nog så bra i närheten. */
export function ellips(x: number, y: number, z: number, rx: number, ry: number, rz: number): number {
  const ax = x / rx, ay = y / ry, az = z / rz;
  const k0 = Math.sqrt(ax * ax + ay * ay + az * az);
  const bx = ax / rx, by = ay / ry, bz = az / rz;
  const k1 = Math.sqrt(bx * bx + by * by + bz * bz);
  return k1 < 1e-9 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}

export type Kurva = (x: number) => number;

/**
 * En len kurva genom stödpunkterna, som ligger i stigande ordning. Krökningen har inga hopp, så att ljuset löper utan kanter.
 * Utanför punkterna fortsätter kurvan rakt.
 */
export function kurva(...punkter: readonly (readonly [x: number, y: number])[]): Kurva {
  const n = punkter.length;
  const x = punkter.map((p) => p[0]);
  const y = punkter.map((p) => p[1]);
  // Naturlig kubisk kurva: lös ut andraderivatan i varje punkt.
  const krok = Array.from({ length: n }, () => 0);
  const u = Array.from({ length: n }, () => 0);
  for (let i = 1; i < n - 1; i++) {
    const andel = (x[i]! - x[i - 1]!) / (x[i + 1]! - x[i - 1]!);
    const p = andel * krok[i - 1]! + 2;
    krok[i] = (andel - 1) / p;
    const skillnad = (y[i + 1]! - y[i]!) / (x[i + 1]! - x[i]!) - (y[i]! - y[i - 1]!) / (x[i]! - x[i - 1]!);
    u[i] = ((6 * skillnad) / (x[i + 1]! - x[i - 1]!) - andel * u[i - 1]!) / p;
  }
  krok[n - 1] = 0;
  for (let i = n - 2; i >= 0; i--) krok[i] = krok[i]! * krok[i + 1]! + u[i]!;
  const rakna = (v: number): number => {
    let lag = 0;
    let hog = n - 1;
    while (hog - lag > 1) {
      const mitt = (hog + lag) >> 1;
      if (x[mitt]! > v) hog = mitt;
      else lag = mitt;
    }
    const h = x[hog]! - x[lag]!;
    const a = (x[hog]! - v) / h;
    const b = 1 - a;
    return a * y[lag]! + b * y[hog]! + (((a * a * a - a) * krok[lag]! + (b * b * b - b) * krok[hog]!) * h * h) / 6;
  };
  // En tabell med värde och lutning går mycket fortare att läsa än själva kurvan.
  const STEG = 160;
  const forst = x[0]!;
  const sist = x[n - 1]!;
  const h = (sist - forst) / STEG;
  const varde = new Float64Array(STEG + 1);
  const lutning = new Float64Array(STEG + 1);
  for (let i = 0; i <= STEG; i++) varde[i] = rakna(forst + h * i);
  for (let i = 1; i < STEG; i++) lutning[i] = (varde[i + 1]! - varde[i - 1]!) / 2;
  lutning[0] = (-3 * varde[0]! + 4 * varde[1]! - varde[2]!) / 2;
  lutning[STEG] = (3 * varde[STEG]! - 4 * varde[STEG - 1]! + varde[STEG - 2]!) / 2;
  return (v) => {
    const s = (v - forst) / h;
    if (s <= 0) return varde[0]! + lutning[0]! * s;
    if (s >= STEG) return varde[STEG]! + lutning[STEG]! * (s - STEG);
    const i = Math.floor(s);
    const t = s - i;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * varde[i]! + (t3 - 2 * t2 + t) * lutning[i]! + (3 * t2 - 2 * t3) * varde[i + 1]! + (t3 - t2) * lutning[i + 1]!;
  };
}
