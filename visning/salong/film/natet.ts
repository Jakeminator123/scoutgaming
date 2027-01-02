// Ansiktsnätet: några hundra punkter på huvudets framsida, och trianglarna mellan dem. Ren räkning utan three.

/** Trianglar mellan punkter i planet, så att ingen triangels cirkel rymmer en fjärde punkt (Delaunay, Bowyer och Watsons sätt). */
export function trianglar(x: ArrayLike<number>, y: ArrayLike<number>): number[] {
  const n = x.length;
  const px = Float64Array.from(x);
  const py = Float64Array.from(y);
  // En triangel som rymmer allt. Dess hörn har numren n, n + 1 och n + 2.
  const vid = 1e3;
  const hx = [...px, -vid, vid, 0];
  const hy = [...py, -vid, -vid, vid];
  type Tri = { a: number; b: number; c: number; mx: number; my: number; r2: number };
  const gor = (a: number, b: number, c: number): Tri | null => {
    const [ax, ay, bx, by, cx, cy] = [hx[a]!, hy[a]!, hx[b]!, hy[b]!, hx[c]!, hy[c]!];
    const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
    if (Math.abs(d) < 1e-14) return null;
    const mx = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
    const my = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
    return { a, b, c, mx, my, r2: (ax - mx) ** 2 + (ay - my) ** 2 };
  };
  let natet: Tri[] = [gor(n, n + 1, n + 2)!];
  for (let i = 0; i < n; i++) {
    const kvar: Tri[] = [];
    const kanter = new Map<number, [number, number]>();
    for (const t of natet) {
      if ((hx[i]! - t.mx) ** 2 + (hy[i]! - t.my) ** 2 >= t.r2) {
        kvar.push(t);
        continue;
      }
      // Kanter som två borttagna trianglar delar ligger inne i hålet och ska bort.
      for (const [p, q] of [[t.a, t.b], [t.b, t.c], [t.c, t.a]] as const) {
        const nyckel = Math.min(p, q) * (n + 3) + Math.max(p, q);
        if (!kanter.delete(nyckel)) kanter.set(nyckel, [p, q]);
      }
    }
    for (const [p, q] of kanter.values()) {
      const ny = gor(p, q, i);
      if (ny) kvar.push(ny);
    }
    natet = kvar;
  }
  return natet.filter((t) => t.a < n && t.b < n && t.c < n).flatMap((t) => [t.a, t.b, t.c]);
}

/** Väljer ut så många punkter som ligger jämnt fördelade: nästa är alltid den som är längst från alla som redan är valda. */
export function glesa(x: ArrayLike<number>, y: ArrayLike<number>, antal: number): number[] {
  const n = x.length;
  const avstand = new Float64Array(n).fill(Infinity);
  const valda: number[] = [];
  let nasta = 0;
  for (let varv = 0; varv < Math.min(antal, n); varv++) {
    valda.push(nasta);
    let langst = -1;
    const fran = nasta;
    for (let i = 0; i < n; i++) {
      const d = (x[i]! - x[fran]!) ** 2 + (y[i]! - y[fran]!) ** 2;
      if (d < avstand[i]!) avstand[i] = d;
      if (avstand[i]! > langst) {
        langst = avstand[i]!;
        nasta = i;
      }
    }
  }
  return valda;
}

/** Trianglarnas kanter, var och en en gång. */
export function kanter(hornen: readonly number[]): number[] {
  const sedda = new Set<number>();
  const ut: number[] = [];
  for (let i = 0; i < hornen.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const a = Math.min(hornen[i + k]!, hornen[i + ((k + 1) % 3)]!);
      const b = Math.max(hornen[i + k]!, hornen[i + ((k + 1) % 3)]!);
      const nyckel = a * 65536 + b;
      if (sedda.has(nyckel)) continue;
      sedda.add(nyckel);
      ut.push(a, b);
    }
  }
  return ut;
}
