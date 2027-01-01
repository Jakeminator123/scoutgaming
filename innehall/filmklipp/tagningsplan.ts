// Lägger uppgifterna i så billiga tagningar som sökningen hittar. Ren räkning: den vet inget om kort, dealrar eller pris, och
// läser varken klocka eller slump. Samma indata i samma ordning ger alltid samma plan.

/** En sak att filma mellan två ankare. `bitar` läses inte här. */
export type Filmuppgift = {
  readonly id: string;
  /** Ankare med version, som text. */
  readonly fran: string;
  readonly till: string;
  /** Båda ändarnas rutor räknas. */
  readonly rutor: number;
  /** Ankarbilderna mitt i uppgiften, utan ändarna. */
  readonly bilder: number;
  readonly bitar: readonly string[];
};
export type Filmregler = {
  /** Rörelsens takt, som `rutor` är räknad i. */
  readonly bilderPerSekund: number;
  /** Takten i filmen som betalas. */
  readonly filmtakt: number;
  readonly minstSekunder: number;
  readonly hogstSekunder: number;
  /** Bilderna mitt i en tagning: varje skarv mellan två led, och uppgifternas egna. */
  readonly hogstBilder: number;
  /** Ankarna där en tagning får börja och sluta. */
  readonly stilla: readonly string[];
  /** Hur många flyttar sökningen prövar. 50 000 räcker för allt som en dealer behöver, och 0 tar uppgifterna i den ordning de kom. */
  readonly forsok: number;
};
/** Leden i ordning. Ett led som är `vag` filmas bara för att komma till nästa uppgift. `sekunder` är de som betalas. */
export type Tagning = { readonly led: readonly { readonly id: string; readonly bara: 'uppgift' | 'vag' }[]; readonly sekunder: number };

/** Så många uppgifter i följd flyttas som mest på en gång. */
const LANGSTA_STYCKE = 4;
/** Ordningen mellan två planer: färre betalda sekunder, sedan färre tagningar, sedan färre rutor. Allt i ett tal, så att det går fort. */
const SEKUND = 1e9;
const TAGNING = 1e6;
/** Så många gånger börjar sökningen om från den bästa planen, med hela ordningen delad på nytt. */
const OMGANGAR = 20;
/** Det dyraste byte som godtas, i början av sökningen: två sekunder. */
const DYRAST = 2 * SEKUND;

/** Tal från 0 upp till men inte med `under`, alltid samma följd. */
function talfoljd(): (under: number) => number {
  let tal = 1;
  return (under) => {
    tal = (tal * 48_271) % 2_147_483_647;
    return tal % under;
  };
}

/**
 * `vagar` är det som redan är filmat men får filmas igen för att komma vidare. De blir aldrig egna uppgifter.
 * `onadda` är uppgifterna som inte går att nå från ett stilla ankare och tillbaka, eller inte ryms i en tagning.
 */
export function planeraTagningar(uppgifter: readonly Filmuppgift[], regler: Filmregler, vagar: readonly Filmuppgift[] = []): {
  readonly tagningar: readonly Tagning[]; readonly onadda: readonly string[];
} {
  const { bilderPerSekund, filmtakt, minstSekunder, hogstSekunder, hogstBilder, stilla, forsok } = regler;
  const bagar = [...uppgifter, ...vagar];
  const nummer = new Map([...new Set([...stilla, ...bagar.flatMap(({ fran, till }) => [fran, till])])].map((namn, i) => [namn, i]));
  const antal = nummer.size;
  const fran = bagar.map((en) => nummer.get(en.fran)!);
  const till = bagar.map((en) => nummer.get(en.till)!);
  /** Rutorna utan den första, som är samma som den sista i ledet före. */
  const steg = bagar.map(({ rutor }) => rutor - 1);
  /** Uppgiftens egna bilder och skarven efter den. En hel tagning har alltså en för mycket, och den ryms i `flest`. */
  const vikt = bagar.map(({ bilder }) => bilder + 1);
  const flest = hogstBilder + 1;

  /** Det som betalas för så många rutor. Filmen har en ruta mer än stegen, så precis åtta sekunder betalas som nio. */
  const betalas: number[] = [];
  for (let sekunder = minstSekunder; sekunder <= hogstSekunder;) {
    sekunder = Math.max(minstSekunder, Math.ceil((Math.round((betalas.length / bilderPerSekund) * filmtakt) + 1) / filmtakt));
    if (sekunder <= hogstSekunder) betalas.push(sekunder);
  }

  // Kortaste vägen mellan alla ankare, för varje antal bilder: den snabbaste vägen kan ha fler bilder än som ryms.
  const vag: { readonly steg: Float64Array; readonly via: Int32Array }[] = [];
  for (let b = 0; b <= flest; b += 1) {
    const forra = vag[b - 1];
    const har = { steg: forra ? forra.steg.slice() : new Float64Array(antal * antal).fill(Infinity), via: new Int32Array(antal * antal).fill(-1) };
    if (!forra) for (let i = 0; i < antal; i += 1) har.steg[i * antal + i] = 0;
    for (const [i, kostar] of vikt.entries()) {
      if (kostar > b) continue;
      for (let u = 0; u < antal; u += 1) {
        const langd = vag[b - kostar]!.steg[u * antal + fran[i]!]! + steg[i]!;
        if (langd >= har.steg[u * antal + till[i]!]!) continue;
        har.steg[u * antal + till[i]!] = langd;
        har.via[u * antal + till[i]!] = i;
      }
    }
    vag.push(har);
  }
  /** Vägarna från något av `ur` till något av `mal`, som [bilder, steg, från, till]: varje väg är kortare än de med färre bilder. */
  type Val = readonly [bilder: number, steg: number, ur: number, mal: number];
  const valen = (ur: readonly number[], mal: readonly number[]): readonly Val[] => {
    const val: Val[] = [];
    for (const [b, { steg: langder }] of vag.entries()) {
      for (const u of ur) for (const m of mal) if (langder[u * antal + m]! < (val.at(-1)?.[1] ?? Infinity)) val.push([b, langder[u * antal + m]!, u, m]);
    }
    return val;
  };
  const alla = Array.from({ length: antal }, (_, i) => i);
  const lugna = [...new Set(stilla)].map((namn) => nummer.get(namn)!);
  const mellan = alla.map((u) => alla.map((m) => valen([u], [m])));
  const ut = alla.map((m) => valen(lugna, [m]));
  const hem = alla.map((u) => valen([u], lugna));
  const vagenTill = (foljd: readonly number[], i: number): readonly Val[] =>
    i === 0 ? ut[fran[foljd[0]!]!]! : i === foljd.length ? hem[till[foljd[i - 1]!]!]! : mellan[till[foljd[i - 1]!]!]![fran[foljd[i]!]!]!;

  let nu = new Float64Array(flest + 1);
  let sedan = new Float64Array(flest + 1);
  /** Priset för en tagning med uppgifterna i den här ordningen och de kortaste vägarna emellan. Oändligt när den inte går. */
  const kostar = (foljd: readonly number[]): number => {
    if (foljd.length === 0) return 0;
    nu.fill(Infinity);
    nu[0] = 0;
    for (let i = 0; i <= foljd.length; i += 1) {
      // Sist kommer bara vägen hem.
      const egnaBilder = i < foljd.length ? vikt[foljd[i]!]! : 0;
      const egnaSteg = i < foljd.length ? steg[foljd[i]!]! : 0;
      sedan.fill(Infinity);
      for (const val of vagenTill(foljd, i)) {
        const bilder = val[0] + egnaBilder;
        const langd = val[1] + egnaSteg;
        for (let b = 0; b + bilder <= flest; b += 1) if (nu[b]! + langd < sedan[b + bilder]!) sedan[b + bilder] = nu[b]! + langd;
      }
      [nu, sedan] = [sedan, nu];
    }
    let kortast = Infinity;
    for (const langd of nu) if (langd < kortast) kortast = langd;
    return kortast < betalas.length ? betalas[kortast]! * SEKUND + TAGNING + kortast : Infinity;
  };

  /** Delar en ordning i tagningar så billigt det går. */
  const dela = (ordning: readonly number[]): number[][] => {
    const bast = [0];
    const delning = [0];
    for (let slut = 1; slut <= ordning.length; slut += 1) {
      bast[slut] = Infinity;
      for (let borjan = slut - 1; borjan >= 0 && slut - borjan <= flest; borjan -= 1) {
        const pris = bast[borjan]! + kostar(ordning.slice(borjan, slut));
        if (pris < bast[slut]!) [bast[slut], delning[slut]] = [pris, borjan];
      }
    }
    const delar: number[][] = [];
    for (let slut = ordning.length; slut > 0; slut = delning[slut]!) delar.unshift(ordning.slice(delning[slut]!, slut));
    return delar;
  };

  const gar = uppgifter.flatMap((_, i) => (kostar([i]) < Infinity ? [i] : []));
  const plan = sok(gar, { kostar, dela, forsok });

  /** Det som filmas längs en väg, i ordning. */
  const langs = ([bilder, , ur, mal]: Val): readonly number[] => {
    const led: number[] = [];
    for (let [kvar, har] = [bilder, mal]; har !== ur || kvar > 0;) {
      const via = vag[kvar]!.via[ur * antal + har]!;
      if (via >= 0) led.unshift(via);
      [kvar, har] = via < 0 ? [kvar - 1, har] : [kvar - vikt[via]!, fran[via]!];
    }
    return led;
  };
  /** Leden i en tagning. Samma räkning som i `kostar`, men den minns vilken väg som valdes före varje uppgift och sist. */
  const leden = (foljd: readonly number[]): Tagning['led'] => {
    type Lage = { readonly steg: number; readonly val: readonly Val[] };
    let lagen = new Map<number, Lage>([[0, { steg: 0, val: [] }]]);
    for (let i = 0; i <= foljd.length; i += 1) {
      const nasta = new Map<number, Lage>();
      for (const val of vagenTill(foljd, i)) {
        for (const [b, fore] of lagen) {
          const bilder = b + val[0] + (vikt[foljd[i]!] ?? 0);
          const langd = fore.steg + val[1] + (steg[foljd[i]!] ?? 0);
          if (bilder <= flest && langd < (nasta.get(bilder)?.steg ?? Infinity)) nasta.set(bilder, { steg: langd, val: [...fore.val, val] });
        }
      }
      lagen = nasta;
    }
    const kortast = [...lagen.values()].reduce((a, b) => (b.steg < a.steg ? b : a));
    return kortast.val.flatMap((val, i) => [
      ...langs(val).map((via) => ({ id: bagar[via]!.id, bara: 'vag' as const })),
      ...(i < foljd.length ? [{ id: bagar[foljd[i]!]!.id, bara: 'uppgift' as const }] : []),
    ]);
  };
  return {
    tagningar: plan.map((foljd) => ({ led: leden(foljd), sekunder: Math.floor(kostar(foljd) / SEKUND) })),
    onadda: uppgifter.flatMap(({ id }, i) => (gar.includes(i) ? [] : [id])),
  };
}

type Del = { readonly foljd: readonly number[]; readonly pris: number };
type Sokning = { readonly kostar: (foljd: readonly number[]) => number; readonly dela: (ordning: readonly number[]) => number[][]; readonly forsok: number };

/**
 * Börjar med uppgifterna i den ordning de kom. Varje försök flyttar ett stycke till en annan plats eller tagning, ibland bakvänt
 * och ibland i byte mot ett stycke därifrån. Ett dyrare byte godtas ibland, allt mer sällan, så att sökningen kommer vidare.
 */
function sok(ordning: readonly number[], { kostar, dela, forsok }: Sokning): number[][] {
  const tal = talfoljd();
  const med = (foljder: readonly (readonly number[])[]): Del[] => foljder.map((foljd) => ({ foljd, pris: kostar(foljd) }));
  const summan = (delar: readonly Del[]): number => delar.reduce((summa, { pris }) => summa + pris, 0);
  let plan = med(dela(ordning));
  let pris = summan(plan);
  let bast = { plan, pris };
  const omgang = Math.max(1, Math.floor(forsok / OMGANGAR));
  for (let nr = 0; nr < forsok && ordning.length > 1; nr += 1) {
    if (nr % omgang === 0) {
      plan = med(dela(bast.plan.flatMap(({ foljd }) => foljd)));
      pris = summan(plan);
    } else {
      let plats = tal(ordning.length);
      let ur = 0;
      while (plats >= plan[ur]!.foljd.length) plats -= plan[ur++]!.foljd.length;
      const mot = tal(plan.length + 1);
      const fran = [...plan[ur]!.foljd];
      const till = mot === ur ? fran : [...(plan[mot]?.foljd ?? [])];
      const stycke = fran.splice(plats, 1 + tal(LANGSTA_STYCKE));
      if (tal(2) === 0) stycke.reverse();
      const tillbaka = till.splice(tal(till.length + 1), mot === ur || tal(2) === 0 ? 0 : 1 + tal(LANGSTA_STYCKE), ...stycke);
      fran.splice(plats, 0, ...tillbaka);
      const nya = med(mot === ur ? [fran] : [fran, till]);
      const dyrare = summan(nya) - plan[ur]!.pris - (mot === ur ? 0 : (plan[mot]?.pris ?? 0));
      if (dyrare > DYRAST * (1 - nr / forsok) * (tal(1000) / 1000) ** 3) continue;
      plan = [...plan.filter((_, i) => i !== ur && i !== mot), ...nya].filter(({ foljd }) => foljd.length > 0);
      pris += dyrare;
    }
    if (pris < bast.pris) bast = { plan, pris };
  }
  return dela(bast.plan.flatMap(({ foljd }) => foljd));
}
