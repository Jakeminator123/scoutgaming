// Dockans förlopp: leden efter varandra, övergångarna mellan dem, kortet i handen och när varje kort är lagt. Varken three
// eller webbläsare, och tiden skickas in. Förlagan är casino 27cce132d, studion/entre/scen.mjs.
//
// Ställningen kommer alltid ur stallningVid. Här räknas aldrig en egen övergång mellan två av bakningens rutor.
import type { Fyrhorning, Punkt } from '@scout/innehall-bord/format';
import { kortHorn, overlappar } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { type Bakning, type Stallning, stallningVid } from '@scout/innehall-rigg/bakfil';
import type { Bordsbild, Bordskort, Docka, Dockled, Figur, Forlopp, Lostkort, Pose } from './typer.ts';

/** Förloppets rutor per sekund, vad de bakade filerna än har. */
export const PER_SEKUND = 30;
/** Så många rutor tar en övergång: 0,6 s. */
export const OVERGANG = 18;
/** Ligger kortet längre än så här från det som just lades är det nästa kort ur skon, i meter. Samma gräns som i den bakade filen. */
const ANNAT_KORT = 0.15;
/** Längre än så räknas inte mellan två bilder, i ms. Annars hoppar hon när en dold flik visas igen. */
const LANGSTA_STEG = 250;

type Ankare = Bakning['huvud']['fran'];
/** En ställning med ankaret som den hör till. Utan ankare är den en ruta mitt i en rörelse. */
export type Lagan = { readonly stallning: Stallning; readonly ankare: Ankare | null };
export type Vila = Lagan & { readonly ankare: Ankare };
type Kort = NonNullable<Stallning['kort']>;
type Bit = { readonly start: number; vid(ruta: number): { readonly stallning: Stallning; readonly hand: Lostkort | null } };

const mots = (a: Ankare | null, b: Ankare): boolean => a?.namn === b.namn && a.version === b.version;
const forsta = (b: Bakning): number => b.huvud.tider[0]!;
const sista = (b: Bakning): number => b.huvud.tider.at(-1)!;
const borjan = (b: Bakning): Vila => ({ stallning: stallningVid(b, forsta(b)), ankare: b.huvud.fran });
export const slutet = (b: Bakning): Vila => ({ stallning: stallningVid(b, sista(b)), ankare: b.huvud.till });

/** Kastar om två bakade led i följd inte möts i samma ankare och samma version. */
function kravMoten(led: readonly Dockled[]): void {
  for (const [nr, { bakning }] of led.entries()) {
    const nasta = led[nr + 1]?.bakning;
    if (!bakning || !nasta || mots(bakning.huvud.till, nasta.huvud.fran)) continue;
    const par = `Rörelse ${nr + 1} och ${nr + 2} går inte att spela efter varandra`;
    throw new Error(
      bakning.huvud.till.namn === nasta.huvud.fran.namn
        ? `${par}. De är gjorda för olika versioner av samma ställning och behöver bakas om.`
        : `${par}. Den andra börjar inte där den första slutar.`,
    );
  }
}

/**
 * Kortets hörn i kortHorn:s ordning, sett på framsidan. Spårets långsida kan peka åt endera hållet på kortet, och `at` är 1 eller
 * -1 så att valören står rätt när det har landat. Kortet är stelt, så är ett hörn under filten lyfts hela kortet.
 */
function hornen({ c, l, n }: Kort, at: number): Fyrhorning {
  const tvars = [l[1]! * n[2]! - l[2]! * n[1]!, l[2]! * n[0]! - l[0]! * n[2]!, l[0]! * n[1]! - l[1]! * n[0]!];
  const langd = Math.hypot(...tvars) || 1;
  const { bredd, hojd, tjocklek } = MATT.kort;
  const horn = (sida: number, langs: number): [number, number, number] => {
    const axel = (i: 0 | 1 | 2): number => c[i]! + (at * (sida * bredd * tvars[i]!)) / langd / 2 + (at * langs * hojd * l[i]!) / 2;
    // Spåret har kortets mitt, och hörnen är dess undersida.
    return [axel(0), axel(1) - tjocklek / 2, axel(2)];
  };
  return lyft([horn(-1, -1), horn(1, -1), horn(1, 1), horn(-1, 1)], 0);
}

function lyft(horn: Fyrhorning, golv: number): Fyrhorning {
  const mer = Math.max(0, golv - Math.min(...horn.map(([, y]) => y)));
  const upp = ([x, y, z]: Punkt): Punkt => [x, y + mer, z];
  return mer ? [upp(horn[0]), upp(horn[1]), upp(horn[2]), upp(horn[3])] : horn;
}

/** Kortet i handen går aldrig genom ett kort som ligger. `liggande` är korten med sina hörn, ur `placera`. */
export function overKorten({ horn, motiv }: Lostkort, liggande: readonly Lostkort[]): Lostkort {
  const under = liggande.filter((ett) => overlappar(ett.horn, horn)).map((ett) => ett.horn[0][1] + MATT.kort.tjocklek);
  return { horn: lyft(horn, Math.max(0, ...under)), motiv };
}

/** 1 när spårets långsida pekar mot kortets överkant på platsen där det landar, annars -1. */
function hallet({ bakning, lagger }: Dockled): number {
  const landning = bakning?.huvud.landning;
  const kort = bakning && landning != null ? stallningVid(bakning, landning).kort : null;
  if (!kort || !lagger) return 1;
  const [a, , , d] = kortHorn(kortplats(lagger.id));
  return kort.l[0]! * (d![0] - a![0]) + kort.l[2]! * (d![2] - a![2]) < 0 ? -1 : 1;
}

/** Kastar en mening som går att visa om två led i följd inte möts. Det prövas först, innan någon övergång räknas. */
export function skapaForlopp(
  led: readonly Dockled[],
  { fran, vila, overgang }: { readonly fran: Lagan; readonly vila: Vila | null; readonly overgang: Figur['overgang'] },
): Forlopp {
  kravMoten(led);
  const bitar: Bit[] = [];
  const laggs: { readonly vid: number; readonly kort: Bordskort }[] = [];
  let langd = 0;
  let nu = fran;
  const gaTill = (mal: Vila): void => {
    if (mots(nu.ankare, mal.ankare)) return;
    const vagen = overgang(nu.stallning, mal.stallning);
    bitar.push({ start: langd, vid: (ruta) => ({ stallning: vagen(ruta / OVERGANG), hand: null }) });
    langd += OVERGANG;
  };

  for (const [nr, ledet] of led.entries()) {
    const { bakning: b, lagger } = ledet;
    if (!b) {
      if (lagger) laggs.push({ vid: langd, kort: lagger });
      continue;
    }
    gaTill(borjan(b));
    const { landning, bilderPerSekund } = b.huvud;
    const takt = PER_SEKUND / bilderPerSekund;
    const landat = landning === null ? null : stallningVid(b, landning).kort;
    // Kortet hör till ledet som lägger det. Ett draget kort läggs av ett senare led, och har redan i skon det ledets framsida.
    const nasta = led.slice(nr + 1).find((ett) => ett.lagger);
    const fore = landning === null && !lagger ? nasta : ledet;
    const agare = [fore, nasta].map((ett) => ({ motiv: ett?.lagger?.motiv ?? null, at: ett ? hallet(ett) : 1 }));
    bitar.push({
      start: langd,
      vid(ruta) {
        const tid = forsta(b) + ruta / takt;
        const stallning = stallningVid(b, tid);
        const { kort } = stallning;
        const efter = landning !== null && tid >= landning;
        if (!kort || (efter && landat && Math.hypot(...kort.c.map((x, i) => x - landat.c[i]!)) <= ANNAT_KORT)) return { stallning, hand: null };
        const { motiv, at } = agare[efter ? 1 : 0]!;
        return { stallning, hand: { horn: hornen(kort, at), motiv } };
      },
    });
    const vidRutan = (tid: number): number => langd + (Math.min(sista(b), Math.max(forsta(b), tid)) - forsta(b)) * takt;
    if (lagger) laggs.push({ vid: vidRutan(landning ?? sista(b)), kort: lagger });
    langd = vidRutan(sista(b));
    nu = slutet(b);
  }
  if (vila) gaTill(vila);

  /** Samma lista så länge inget nytt kort har lagts. */
  const lagda = [[], ...laggs.map((_, i) => laggs.slice(0, i + 1).map(({ kort }) => kort))];
  const slut = nu.stallning;
  return {
    rutor: Math.ceil(langd) + 1,
    vid(ruta) {
      const tid = Math.min(langd, Math.max(0, ruta));
      // I skarven gäller det senare ledet, så att rutan som de delar visas en gång.
      const biten = bitar.findLast(({ start }) => start <= tid);
      const { stallning, hand } = biten?.vid(tid - biten.start) ?? { stallning: slut, hand: null };
      return { stallning, hand, lagda: lagda[laggs.filter(({ vid }) => vid <= tid).length]! };
    },
  };
}

/** Det spelaren behöver av bordet. */
export type Dockbord = {
  /** Allt som ligger på bordet nu. */
  ligger(): Bordsbild;
  /** Kastar om bilden inte går att lägga. */
  prova(bild: Bordsbild): void;
  /** Dockan är ställd. Utan `bild` är korten som förut. */
  visa(bild: Bordsbild | null, hand: Lostkort | null): void;
};

export type Dockspelare = Omit<Docka, 'punkt' | 'handhojd'> & {
  /** Körs före varje bild på skärmen, med tiden i ms. */
  tick(nu: number): void;
  gar(): boolean;
  /** Stannar och visar posen, tills `spela`, `stall` eller `fortsatt` körs. Kastar innan något har ändrats. */
  visaPose(pose: Pose): void;
  /** Posen som syns, eller null när förloppet syns. */
  pose(): Pose | null;
};

/** Visar vilan genast. Utan `vilan` syns hon först när en rörelse börjar. `glesast` är den kortaste tiden mellan två bilder, i ms. */
export function skapaDockspelare(figur: Figur, vilan: Bakning | null, bord: Dockbord, glesast = 0): Dockspelare {
  let vila = vilan && slutet(vilan);
  let forlopp: Forlopp = skapaForlopp([], {
    fran: vila ?? { stallning: { leder: {}, kort: null, former: {} }, ankare: null },
    vila,
    overgang: figur.overgang,
  });
  let bas: Bordsbild = { kort: [] };
  let laggs: readonly Bordskort[] = [];
  let vidSlutet: (() => void) | undefined;
  let ruta = 0;
  let gar = false;
  let slut = false;
  /** Hon har gått till slutet, eller ställts där. Ett förlopp på en enda ruta är framme från början men inte klart. */
  let klart = true;
  let forra: number | null = null;
  let ritad = -Infinity;
  /** Det som ligger på bordet efter den förra bilden. Null när hela bilden ska skickas igen. */
  let lagda: readonly Bordskort[] | null = forlopp.vid(0).lagda;
  let hadeKort = false;
  /** Posen som syns i stället för förloppets ruta. */
  let posen: Pose | null = null;

  const framme = (): boolean => ruta >= forlopp.rutor - 1;
  const medAlla = (bild: Bordsbild, kort: readonly Bordskort[]): Bordsbild => ({ ...bild, kort: [...bild.kort, ...kort] });
  const visa = (): void => {
    const nu = forlopp.vid(ruta);
    figur.stall(nu.stallning);
    const nytt = nu.hand !== null || hadeKort || nu.lagda !== lagda;
    // Efter en pose vid samma kort gäller det som ligger: i vila kan det ha lagts av någon annan.
    const bild = posen && nu.lagda === lagda ? bord.ligger() : medAlla(bas, nu.lagda);
    [lagda, hadeKort, posen] = [nu.lagda, nu.hand !== null, null];
    bord.visa(nytt ? bild : null, nu.hand);
  };
  const synlig = (): Stallning => posen?.stallning ?? forlopp.vid(ruta).stallning;
  /** Bordet när allt i förloppet är lagt. Ett avbrutet led lägger också sitt kort. */
  const klartBord = (): Bordsbild => (framme() ? bord.ligger() : medAlla(bas, laggs));
  visa();

  return {
    spela(led, val = {}) {
      if (slut) return;
      const nyBas = val.bord ?? klartBord();
      const nyaKort = led.flatMap(({ lagger }) => lagger ?? []);
      const forst = led.find(({ bakning }) => bakning)?.bakning;
      const nyVila = vila ?? (forst ? borjan(forst) : null);
      const fran = framme() && nyVila && !posen ? nyVila : { stallning: synlig(), ankare: null };
      let nytt: Forlopp;
      try {
        bord.prova(medAlla(nyBas, nyaKort));
        // En rörelse för en annan docka stoppas här och inte mitt i bilden.
        for (const { bakning } of led) if (bakning) figur.stall(borjan(bakning).stallning);
        nytt = skapaForlopp(led, { fran, vila: nyVila, overgang: figur.overgang });
      } catch (fel) {
        figur.stall(synlig());
        throw fel;
      }
      [forlopp, vila, bas, laggs, vidSlutet] = [nytt, nyVila, nyBas, nyaKort, val.klar];
      [ruta, gar, klart, forra, lagda] = [0, true, false, null, null];
      visa();
    },
    forbered(led) {
      if (!slut && vila) skapaForlopp(led, { fran: vila, vila, overgang: figur.overgang });
    },
    pausa() {
      gar = false;
    },
    fortsatt() {
      if (slut || gar) return;
      if (posen) visa();
      if (klart) return;
      [gar, forra] = [true, null];
    },
    stall(ny) {
      if (slut) return;
      gar = false;
      ruta = Math.min(forlopp.rutor - 1, Math.max(0, ny));
      klart = framme();
      visa();
    },
    ruta: () => ruta,
    rutor: () => forlopp.rutor,
    tick(nu) {
      if (!gar) return;
      const steg = forra === null ? 0 : Math.min(LANGSTA_STEG, nu - forra);
      forra = nu;
      ruta = Math.min(forlopp.rutor - 1, ruta + (steg * PER_SEKUND) / 1000);
      if (!framme() && nu - ritad < glesast) return;
      ritad = nu;
      klart = framme();
      gar = !klart;
      visa();
      if (klart) vidSlutet?.();
    },
    gar: () => gar,
    visaPose(ny) {
      if (slut) return;
      const { kort } = ny.stallning;
      figur.stall(ny.stallning);
      [gar, posen, hadeKort] = [false, ny, kort !== null];
      bord.visa(bord.ligger(), kort && { horn: hornen(kort, 1), motiv: null });
    },
    pose: () => posen,
    stang() {
      if (slut) return;
      [slut, gar] = [true, false];
      if (posen || !framme()) bord.visa(klartBord(), null);
    },
  };
}
