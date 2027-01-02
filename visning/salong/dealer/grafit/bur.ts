// Buren: en grov form av plan som rundas till en mjuk yta (Catmull och Clark). Hela figuren huggs så. Planen bestämmer formen, och ett
// veck gör att en kant håller sig tydlig i stället för att rundas bort.

/** Kanten på en yta som inte sitter ihop med något. Den rundas längs sig själv och krymper inte inåt. */
const OPPEN = Infinity;

export type Bur = {
  /** Tal per punkt: x, y och z, och sedan delens egna kanaler. De följer med över den rundade ytan. */
  readonly bredd: number;
  readonly punkter: number[];
  /** Hörnen i varje yta, moturs sett utifrån. */
  readonly ytor: number[][];
  /** Ett nummer per yta som följer med när ytan delas, till exempel vilket finger den hör till. */
  readonly delar: number[];
  /** Skärpan per kant, i antal delningar som den håller. Nyckeln kommer ur `kant`. */
  readonly veck: Map<number, number>;
};

/** Den rundade ytan. Burens punkter ligger först och i samma ordning. */
export type Yta = {
  readonly bredd: number;
  readonly antal: number;
  readonly punkter: Float64Array;
  /** Fyra hörn per yta. */
  readonly fyror: Int32Array;
  readonly delar: Uint8Array;
};

const STORST = 2 ** 21;
const kant = (a: number, b: number): number => (a < b ? a * STORST + b : b * STORST + a);

export const nyBur = (bredd = 3): Bur => ({ bredd, punkter: [], ytor: [], delar: [], veck: new Map() });

/** Lägger till en punkt och svarar med dess nummer. Kanaler som inte anges är 0. */
export function punkt(bur: Bur, ...tal: number[]): number {
  const nummer = bur.punkter.length / bur.bredd;
  for (let k = 0; k < bur.bredd; k++) bur.punkter.push(tal[k] ?? 0);
  return nummer;
}

/** En yta med tre eller fler hörn. Samma hörn två gånger i rad räknas som ett, så att ett rutnät får smalna av till en spets. */
export function yta(bur: Bur, hornen: readonly number[], del = 0): void {
  const horn = hornen.filter((h, i) => h !== hornen[(i + 1) % hornen.length]);
  if (horn.length < 3) return;
  bur.ytor.push(horn);
  bur.delar.push(del);
}

/** Gör en linje genom punkterna skarp. */
export function vecka(bur: Bur, linje: readonly number[], skarpa: number): void {
  for (let i = 1; i < linje.length; i++) bur.veck.set(kant(linje[i - 1]!, linje[i]!), skarpa);
}

/** Ytor mellan rader av punkter. Raderna går moturs sett utifrån när nästa rad ligger ovanför. `runt` syr ihop slutet med början. */
export function rutnat(bur: Bur, rader: readonly (readonly number[])[], val: { runt?: boolean; del?: number | ((rad: number, ruta: number) => number) } = {}): void {
  const { runt = false, del = 0 } = val;
  for (let r = 0; r + 1 < rader.length; r++) {
    const under = rader[r]!, over = rader[r + 1]!;
    const rutor = runt ? under.length : under.length - 1;
    for (let k = 0; k < rutor; k++) {
      const nasta = (k + 1) % under.length;
      yta(bur, [under[k]!, under[nasta]!, over[nasta]!, over[k]!], typeof del === 'function' ? del(r, k) : del);
    }
  }
}

/** En spegelbild av buren i x = 0, hopsydd där punkterna ligger på mittlinjen. `del` ger spegelbildens ytor egna nummer. */
export function spegla(bur: Bur, del: (nummer: number) => number = (nummer) => nummer): Bur {
  const { bredd } = bur;
  const hel: Bur = { bredd, punkter: [...bur.punkter], ytor: bur.ytor.map((horn) => [...horn]), delar: [...bur.delar], veck: new Map(bur.veck) };
  const antal = bur.punkter.length / bredd;
  const tvilling = new Int32Array(antal);
  for (let i = 0; i < antal; i++) {
    const tal = bur.punkter.slice(i * bredd, (i + 1) * bredd);
    if (Math.abs(tal[0]!) < 1e-9) tvilling[i] = i;
    else tvilling[i] = punkt(hel, -tal[0]!, ...tal.slice(1));
  }
  for (const [i, horn] of bur.ytor.entries()) yta(hel, horn.map((h) => tvilling[h]!).reverse(), del(bur.delar[i]!));
  for (const [nyckel, skarpa] of bur.veck) hel.veck.set(kant(tvilling[Math.floor(nyckel / STORST)]!, tvilling[nyckel % STORST]!), skarpa);
  return hel;
}

/** Ett nät utan lägen: hörnen i varje yta, och skärpan per kant. */
type Nat = { readonly antal: number; readonly start: Int32Array; readonly horn: Int32Array; readonly delar: Uint8Array; readonly veck: Map<number, number> };
/** En delning av ett nät. Den beror inte på var punkterna ligger, så den räknas en gång även när buren flyttas flera varv. */
type Delning = Nat & { readonly kanter: number; readonly andar: Int32Array; readonly sidor: Int32Array; readonly skarpor: Float64Array };

/** Varje yta blir en fyrhörning per hörn. De gamla punkterna ligger först, sedan en per kant och sist en per yta. */
function dela(nat: Nat): { readonly delning: Delning; readonly nasta: Nat } {
  const { antal, start, horn, delar, veck } = nat, ytor = delar.length;
  // Kanterna, och vilka ytor som möts i var och en.
  const nummer = new Map<number, number>(), kantAv = new Int32Array(horn.length);
  const andar = new Int32Array(horn.length * 2), sidor = new Int32Array(horn.length * 2), skarpor = new Float64Array(horn.length);
  let kanter = 0;
  for (let y = 0; y < ytor; y++) {
    const fran = start[y]!, till = start[y + 1]!;
    for (let h = fran; h < till; h++) {
      const a = horn[h]!, b = horn[h + 1 < till ? h + 1 : fran]!, nyckel = kant(a, b);
      let k = nummer.get(nyckel);
      if (k === undefined) {
        k = kanter++;
        nummer.set(nyckel, k);
        andar[k * 2] = a;
        andar[k * 2 + 1] = b;
        sidor[k * 2] = y;
        sidor[k * 2 + 1] = -1;
        skarpor[k] = veck.get(nyckel) ?? 0;
      } else sidor[k * 2 + 1] = y;
      kantAv[h] = k;
    }
  }
  for (let k = 0; k < kanter; k++) if (sidor[k * 2 + 1] === -1) skarpor[k] = OPPEN;

  const nyaHorn = new Int32Array(horn.length * 4), nyaDelar = new Uint8Array(horn.length), nyaVeck = new Map<number, number>();
  for (let y = 0; y < ytor; y++) {
    const fran = start[y]!, till = start[y + 1]!;
    for (let h = fran; h < till; h++) {
      nyaHorn[h * 4] = horn[h]!;
      nyaHorn[h * 4 + 1] = antal + kantAv[h]!;
      nyaHorn[h * 4 + 2] = antal + kanter + y;
      nyaHorn[h * 4 + 3] = antal + kantAv[h > fran ? h - 1 : till - 1]!;
      nyaDelar[h] = delar[y]!;
    }
  }
  for (let k = 0; k < kanter; k++) {
    const kvar = skarpor[k]! - 1;
    if (kvar > 0 && kvar !== OPPEN) for (let ande = 0; ande < 2; ande++) nyaVeck.set(kant(andar[k * 2 + ande]!, antal + k), kvar);
  }
  return {
    delning: { ...nat, kanter, andar, sidor, skarpor },
    nasta: { antal: antal + kanter + ytor, start: Int32Array.from({ length: horn.length + 1 }, (_, i) => i * 4), horn: nyaHorn, delar: nyaDelar, veck: nyaVeck },
  };
}

/** Punkternas nya lägen efter en delning. */
function flytta({ antal, kanter, start, horn, delar, andar, sidor, skarpor }: Delning, bredd: number, punkter: Float64Array): Float64Array {
  const ytor = delar.length, nytt = new Float64Array((antal + kanter + ytor) * bredd);
  const kantplats = antal * bredd, ytplats = (antal + kanter) * bredd;
  for (let y = 0; y < ytor; y++) {
    const fran = start[y]!, till = start[y + 1]!, del = 1 / (till - fran), plats = ytplats + y * bredd;
    for (let h = fran; h < till; h++) for (let k = 0, i = horn[h]! * bredd; k < bredd; k++) nytt[plats + k]! += punkter[i + k]! * del;
  }
  for (let k = 0; k < kanter; k++) {
    const a = andar[k * 2]! * bredd, b = andar[k * 2 + 1]! * bredd, skarpa = Math.min(1, skarpor[k]!), plats = kantplats + k * bredd;
    const f = ytplats + sidor[k * 2]! * bredd, g = ytplats + sidor[k * 2 + 1]! * bredd;
    for (let t = 0; t < bredd; t++) {
      const mitt = (punkter[a + t]! + punkter[b + t]!) / 2;
      nytt[plats + t] = skarpa === 1 ? mitt : skarpa * mitt + (1 - skarpa) * (mitt + (nytt[f + t]! + nytt[g + t]!) / 2) / 2;
    }
  }

  // De gamla punkterna: medelvärdet av grannarna i en slät yta, och bara längs vecket där två vecklinjer möts.
  const grannar = new Int32Array(antal), veckgrannar = new Int32Array(antal), skarpsumma = new Float64Array(antal);
  const slat = new Float64Array(antal * bredd), langs = new Float64Array(antal * bredd);
  for (let k = 0; k < kanter; k++) {
    const skarpa = skarpor[k]!;
    for (let ande = 0; ande < 2; ande++) {
      const jag = andar[k * 2 + ande]!, a = jag * bredd, b = andar[k * 2 + 1 - ande]! * bredd;
      grannar[jag]!++;
      for (let t = 0; t < bredd; t++) slat[a + t]! += punkter[a + t]! + punkter[b + t]!;
      if (skarpa === 0) continue;
      veckgrannar[jag]!++;
      skarpsumma[jag]! += Math.min(8, skarpa);
      for (let t = 0; t < bredd; t++) langs[a + t]! += punkter[b + t]!;
    }
  }
  for (let y = 0; y < ytor; y++) for (let h = start[y]!, f = ytplats + y * bredd; h < start[y + 1]!; h++) for (let t = 0, i = horn[h]! * bredd; t < bredd; t++) slat[i + t]! += nytt[f + t]!;
  for (let i = 0; i < antal; i++) {
    const n = grannar[i]!, v = veckgrannar[i]!, plats = i * bredd;
    if (n === 0) continue;
    if (n === 2 && punkter[plats] === 0) {
      // Hörnet på en halva, på mittlinjen: rundas det glider halvorna isär.
      for (let t = 0; t < bredd; t++) nytt[plats + t] = punkter[plats + t]!;
      continue;
    }
    const skarpa = v < 2 ? 0 : Math.min(1, skarpsumma[i]! / v);
    for (let t = 0; t < bredd; t++) {
      const har = punkter[plats + t]!, mjukt = skarpa === 1 ? 0 : (slat[plats + t]! / n + (n - 3) * har) / n, vasst = v === 2 ? (langs[plats + t]! + 6 * har) / 8 : har;
      nytt[plats + t] = mjukt * (1 - skarpa) + vasst * skarpa;
    }
  }
  return nytt;
}

function planera(bur: Bur, ganger: number): { readonly delningar: readonly Delning[]; readonly sist: Nat } {
  const start = [0];
  for (const horn of bur.ytor) start.push(start.at(-1)! + horn.length);
  let sist: Nat = { antal: bur.punkter.length / bur.bredd, start: Int32Array.from(start), horn: Int32Array.from(bur.ytor.flat()), delar: Uint8Array.from(bur.delar), veck: bur.veck };
  const delningar: Delning[] = [];
  for (let gang = 0; gang < ganger; gang++) {
    const { delning, nasta } = dela(sist);
    delningar.push(delning);
    sist = nasta;
  }
  return { delningar, sist };
}

/** Delar buren så många gånger. Varje gång blir ytorna fyra gånger så många. */
export function runda(bur: Bur, ganger: number): Yta {
  const { delningar, sist } = planera(bur, ganger), { bredd } = bur;
  let punkter: Float64Array = Float64Array.from(bur.punkter);
  for (const delning of delningar) punkter = flytta(delning, bredd, punkter);
  return { bredd, antal: sist.antal, punkter, fyror: sist.horn, delar: sist.delar };
}

/** Tar bort punkter som ingen yta använder, till exempel där ett finger växer ut. */
export function stada(bur: Bur): void {
  const { bredd, punkter, ytor, veck } = bur;
  const ny = new Int32Array(punkter.length / bredd).fill(-1);
  for (const horn of ytor) for (const h of horn) ny[h] = 0;
  let antal = 0;
  for (let i = 0; i < ny.length; i++) {
    if (ny[i] === -1) continue;
    for (let k = 0; k < bredd; k++) punkter[antal * bredd + k] = punkter[i * bredd + k]!;
    ny[i] = antal++;
  }
  punkter.length = antal * bredd;
  for (const horn of ytor) for (let h = 0; h < horn.length; h++) horn[h] = ny[horn[h]!]!;
  const gamla = [...veck];
  veck.clear();
  for (const [nyckel, skarpa] of gamla) {
    const a = ny[Math.floor(nyckel / STORST)]!, b = ny[nyckel % STORST]!;
    if (a >= 0 && b >= 0) veck.set(kant(a, b), skarpa);
  }
}

/**
 * Flyttar burens punkter så att den rundade ytan går genom platserna där de stod. Annars krymper formen när den rundas, mest där den är
 * smal. Några få varv räcker: de tar formen och lämnar det som annars blir vågor. Bara de första `kanaler` talen per punkt hålls.
 */
export function* hall(bur: Bur, varv: number, kanaler = bur.bredd): Generator<void, void> {
  const { bredd, punkter } = bur, antal = punkter.length / bredd, mal = new Float64Array(antal * kanaler);
  for (let i = 0; i < antal; i++) for (let k = 0; k < kanaler; k++) mal[i * kanaler + k] = punkter[i * bredd + k]!;
  const nu = mal.slice(), [forsta, andra] = planera(bur, 2).delningar as [Delning, Delning];
  yield;
  for (let gang = 0; gang < varv; gang++) {
    const blev = flytta(andra, kanaler, flytta(forsta, kanaler, nu));
    for (let i = 0; i < mal.length; i++) nu[i]! += mal[i]! - blev[i]!;
    yield;
  }
  for (let i = 0; i < antal; i++) for (let k = 0; k < kanaler; k++) punkter[i * bredd + k] = nu[i * kanaler + k]!;
}

/** Vänder ytorna åt samma håll, utåt från `mitt`. Då spelar det ingen roll i vilken ordning hörnen skrevs. Delar som inte sitter ihop vänds var för sig. */
export function vandUtat(bur: Bur, mitt: readonly [number, number, number]): void {
  const { ytor, punkter, bredd } = bur;
  const vid = new Map<number, number[]>();
  for (const [y, horn] of ytor.entries()) {
    for (let i = 0; i < horn.length; i++) {
      const nyckel = kant(horn[i]!, horn[(i + 1) % horn.length]!);
      const lista = vid.get(nyckel);
      if (lista) lista.push(y);
      else vid.set(nyckel, [y]);
    }
  }
  const gar = (horn: readonly number[], a: number, b: number): boolean => horn[(horn.indexOf(a) + 1) % horn.length] === b;
  const klar = new Uint8Array(ytor.length);
  for (let start = 0; start < ytor.length; start++) {
    if (klar[start]) continue;
    const bit = [start];
    klar[start] = 1;
    let utat = 0;
    for (let n = 0; n < bit.length; n++) {
      const y = bit[n]!, horn = ytor[y]!;
      for (let i = 0; i < horn.length; i++) {
        const a = horn[i]!, b = horn[(i + 1) % horn.length]!;
        for (const granne of vid.get(kant(a, b))!) {
          if (klar[granne]) continue;
          klar[granne] = 1;
          bit.push(granne);
          // Två grannar går åt var sitt håll längs kanten de delar.
          if (gar(ytor[granne]!, a, b)) ytor[granne]!.reverse();
        }
      }
      const [a, b, c] = [horn[0]!, horn[1]!, horn[2]!].map((h) => punkter.slice(h * bredd, h * bredd + 3)) as [number[], number[], number[]];
      const [ux, uy, uz] = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!], [vx, vy, vz] = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
      utat += (uy! * vz! - uz! * vy!) * (a[0]! - mitt[0]) + (uz! * vx! - ux! * vz!) * (a[1]! - mitt[1]) + (ux! * vy! - uy! * vx!) * (a[2]! - mitt[2]);
    }
    if (utat < 0) for (const y of bit) ytor[y]!.reverse();
  }
}
