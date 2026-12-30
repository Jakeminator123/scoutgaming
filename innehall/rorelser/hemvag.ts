// Söker hur länge handen får bära med sig flytten på vägen hem, utan att gå genom skon eller vänster hand. Intern: används
// av harled.ts, och måtten också av handgrans.ts.
import type { Bordsmatt } from '@scout/innehall-bord/format';
import { skomynning } from '@scout/innehall-bord/geometri';
import type { Ruta } from './format.ts';
import { mjuk } from './omvag.ts';

/** Minst så här långt mellan händernas ben, i meter. Ett finger är knappt 2 cm tjockt, så då är det 1 cm luft. */
export const MELLAN_HANDERNA = 0.03;
/** Minst så här långt från handens ben till skons yta. Då är det omkring 1 cm luft. */
export const FRAN_SKON = 0.02;
/** Flytten får inte tonas bort på färre rutor än så här. Då rycker handen. */
const KORTAST = 8;

type Vektor = readonly number[];

/** Handens ben, som par av punkter: från handleden ut i tummen och de fyra fingrarna. */
const BEN = [1, 5, 9, 13, 17].flatMap((rot) => [
  [0, rot] as const,
  ...[rot, rot + 1, rot + 2].map((p) => [p, p + 1] as const),
]);

const minus = (a: Vektor, b: Vektor): Vektor => a.map((x, i) => x - b[i]!);
const skalar = (a: Vektor, b: Vektor): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
const inom = (u: number): number => Math.min(1, Math.max(0, u));

/** Kortaste vägen mellan två raka ben, från `a` till `b` och från `c` till `d`. */
export function mellanBen(a: Vektor, b: Vektor, c: Vektor, d: Vektor): number {
  const [ab, cd, ca] = [minus(b, a), minus(d, c), minus(a, c)];
  const [A, B, C, D, E] = [skalar(ab, ab), skalar(ab, cd), skalar(cd, cd), skalar(ab, ca), skalar(cd, ca)];
  const snett = A * C - B * B;
  let u = snett > 1e-14 ? inom((B * E - C * D) / snett) : 0;
  const v = inom((B * u + E) / (C || 1));
  // Närmaste punkten på det första benet, när den på det andra är vald.
  u = inom((B * v - D) / (A || 1));
  return Math.hypot(...ca.map((x, i) => x + ab[i]! * u - cd[i]! * v));
}

/** Kortaste vägen mellan händernas ben. */
export const mellanHanderna = (R: readonly Vektor[], L: readonly Vektor[]): number =>
  Math.min(...BEN.flatMap(([a, b]) => BEN.map(([c, d]) => mellanBen(R[a]!, R[b]!, L[c]!, L[d]!))));

/** Hur långt utanför skon en punkt är. Aldrig mer än det riktiga avståndet, och mindre än noll inne i skon. */
export function utanforSkon(matt: Bordsmatt): (p: Vektor) => number {
  const { fot, langd, bredd, hojdBak, hojdFram, framlutning } = matt.sko;
  const { lang, ut } = skomynning(matt);
  const bakat = [-lang[2], 0, lang[0]];
  // Taket stiger från framsidans överkant till skons bakre kant.
  const framkant = hojdFram / Math.tan((framlutning * Math.PI) / 180);
  const stiger = (hojdBak - hojdFram) / (langd - framkant);
  return (p) => {
    const q = minus(p, fot.motSpelarna);
    const [djup, tvars] = [skalar(q, bakat), skalar(q, lang)];
    const tak = (q[1]! - hojdFram - (djup - framkant) * stiger) / Math.hypot(1, stiger);
    return Math.max(skalar(q, ut), tak, djup - langd, -tvars, tvars - bredd);
  };
}

/** Hur nära skon handens ben går. Benens mitt prövas också, så att skons hörn inte går in mellan två punkter. */
export const franSkon = (p: readonly Vektor[], utanfor: (p: Vektor) => number): number =>
  Math.min(...BEN.flatMap(([a, b]) => [utanfor(p[b]!), utanfor(p[a]!.map((x, i) => (x + p[b]![i]!) / 2))]), utanfor(p[0]!));

/** Hur stor del av flytten som är kvar i en ruta efter landningen. Den är borta i rutan `hemma`. */
export const kvarHem = (n: number, landning: number, hemma: number): number => 1 - mjuk(n, landning + 1, hemma);

/**
 * Rutan där flytten ska vara borta: så sent som möjligt, men aldrig efter `senast`. Där källan själv går närmare än gränsen
 * räcker det att handen inte kommer närmare än så. Null när handen går för nära också med den kortaste tiden.
 */
export function sokHemvag(frames: readonly Ruta[], flytt: Vektor, landning: number, senast: number, matt: Bordsmatt): number | null {
  const utanfor = utanforSkon(matt);
  const krav = frames.map(({ R, L }, n) =>
    n <= landning || n >= senast ? null : ([Math.min(MELLAN_HANDERNA, mellanHanderna(R.p, L.p)), Math.min(FRAN_SKON, franSkon(R.p, utanfor))] as const),
  );
  const fri = (hemma: number): boolean =>
    krav.every((k, n) => {
      if (!k || n >= hemma) return true;
      const kvar = kvarHem(n, landning, hemma);
      const R = frames[n]!.R.p.map((p) => p.map((x, i) => x + flytt[i]! * kvar));
      return franSkon(R, utanfor) >= k[1] && mellanHanderna(R, frames[n]!.L.p) >= k[0];
    });
  for (let hemma = senast; hemma >= Math.min(senast, landning + 1 + KORTAST); hemma--) if (fri(hemma)) return hemma;
  return null;
}
