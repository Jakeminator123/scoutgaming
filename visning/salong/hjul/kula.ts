// Kulans väg: ur facket, ut i spåret och runt mot hjulets riktning, ned över slänten, mot en diamant, över skotten och ned i rätt fack.
// Allt är bestämt när kulan kastas, och platsen är en ren funktion av tiden. Därför går den att prova utan webbläsare.
//
// Vägen räknas spegelvänd, så att kulan alltid går åt plus och hjulet mot henne. `hall` vänder den rätt på slutet.
import { andel, klamp, mellan, mjuk } from '../rum/tal.ts';
import { type Hjullage, hjuletOm, hjuletsHall } from './fart.ts';
import { FACK, fackFor } from './ordning.ts';
import { DIAMANT, KULRADIE, liggerLangs, skottetsHojd, vila } from './profil.ts';

const VARV = Math.PI * 2;

/** Kulans mitt: vinkeln medurs uppifrån, avståndet från axeln och höjden över filten. */
export type Kullage = { vinkel: number; radie: number; hojd: number };

/** Ett kast på kortare tid än så spelas upp fortare. Tiderna nedan är sekunder i ett kast som är så långt eller längre. */
const KORTAST = 3.2;
const UTKAST = 0.6;
const NEDFARD = 0.75;
const LUFTFARD = 0.225;
const SKALLER = 0.62;
/** Kulan studsar tre gånger mellan skotten, lägre och kortare för varje gång. Den första hoppar över fler eller färre fack. */
const HOPP = [0.195, 0.155, 0.115] as const;
const FORSTA_KLIVET = [3, 2, 4, 5] as const;
/** Så många fack är det kvar till målet vid varje nedslag. Före det första hoppet kommer det första klivet till. */
const KVAR = [3, 3, 1, 0] as const;
/** Avståndet från axeln vid varje nedslag på ett skott, i fallet ned i facket och i vila. */
const NEDSLAG = [0.251, 0.247, 0.243, 0.24] as const;
const FALLET = 0.2385;
export const VILORADIE = 0.235;
export const SPARET = 0.4018;
/** Lite lägre än jordens, så att ögat hinner med studsarna. */
const TYNGD = 7.2;

/** Farten i spåret när kulan kastas och när den lämnar det, i radianer per sekund. Den första justeras så att vägen går jämnt ut. */
const KASTFART = 2 * VARV;
const SLUTFART = 0.55 * VARV;
/** Så här snabbt avtar farten i början. Högre är snabbare. */
const AVTAR = 1.6;
/** Vinkeln som kulan helst flyger efter diamanten. */
const FLYKT = 0.54;
/** Lyftet ur facket, högt nog för att gå fri från skott och diamanter. */
const LYFT = 0.075;
/** Farten ned i facket, i fack per sekund. Långsammare än så, och kulan rullar in i skottet i stället för över det. */
const FALLFART = 6.65;
/** Så långt från fackets mitt kan kulan komma innan den nuddar skottet, i fack. */
const VAGG = 0.222;
const STUDSAR = [0.085, 0.055, 0.035] as const;

const falltid = Math.sqrt((2 * (skottetsHojd(NEDSLAG[3]) + KULRADIE - vila(FALLET))) / TYNGD);
const NEDSLAGSTIDER = HOPP.reduce<number[]>((tider, langd) => [...tider, tider.at(-1)! + langd], [LUFTFARD]);
/** Från diamanten tills kulan ligger still. */
const EFTER_DIAMANTEN = NEDSLAGSTIDER[3]! + falltid + SKALLER;

export type Bana = {
  readonly nummer: number;
  readonly sekunder: number;
  /** Kulans håll: 1 är medurs uppifrån. */
  readonly hall: 1 | -1;
  /** Banans sekunder på en riktig sekund. 1 utom för korta kast. */
  readonly takt: number;
  /** Efter så många riktiga sekunder lämnar kulan spåret. Innan dess går det att räkna om banan utan att det syns. */
  readonly lamnar: number;
  /** Resten är i banans egen tid och spegelvänt. */
  readonly traff: number;
  readonly start: Readonly<Kullage>;
  readonly startfart: number;
  readonly kastfart: number;
  readonly diamant: number;
  readonly flykt: number;
  readonly klivet: number;
  readonly fack: number;
  readonly hjul: Readonly<Hjullage>;
};

const hela = (vinkel: number): number => ((vinkel % VARV) + VARV) % VARV;
const halvt = (vinkel: number): number => hela(vinkel + Math.PI) - Math.PI;
const hjulet: Hjullage = { vinkel: 0, fart: 0, knuff: 0 };

/** Där kulans mitt är när den nuddar diamanten, räknat i radianer före diamantens mitt. */
function fore(nr: number): number {
  const ut = liggerLangs(nr) ? DIAMANT.langd : DIAMANT.bredd;
  return (ut + Math.sqrt(KULRADIE ** 2 - (KULRADIE - DIAMANT.kant) ** 2)) / DIAMANT.radie;
}

/** Hur långt kulan har gått i spåret efter `t` sekunder. Farten går mjukt från den som kulan redan hade. */
function spar({ traff, startfart, kastfart }: Pick<Bana, 'traff' | 'startfart' | 'kastfart'>, t: number): number {
  const u = Math.min(1, t / UTKAST);
  const rullat = SLUTFART * t + ((kastfart - SLUTFART) * traff * (1 - (1 - t / traff) ** (AVTAR + 1))) / (AVTAR + 1);
  return rullat - (kastfart - startfart) * UTKAST * (u - u ** 3 + u ** 4 / 2);
}

/**
 * Räknar ut ett kast som slutar i numrets fack efter `sekunder`. `hjul` är hjulets läge nu, och `kula` är var kulan är och hur fort den
 * går runt, i radianer per sekund. Kulan går alltid mot hjulets riktning. Kastar för ett nummer som inte finns.
 */
export function planera(nummer: number, sekunder: number, hjul: Readonly<Hjullage>, kula: Readonly<Kullage>, kulfart: number): Bana {
  const hall = hjuletsHall(hjul.fart) === 1 ? -1 : 1;
  const langd = Math.max(sekunder, KORTAST);
  const takt = langd / sekunder;
  const traff = langd - EFTER_DIAMANTEN;
  const fack = hall * fackFor(nummer) * FACK;
  hjuletOm(hjul, (traff + LUFTFARD) / takt, hjulet);
  const hjulDa = hall * hjulet.vinkel;

  // Diamanterna står still och facken rör sig. Ett av de få sätten att para ihop dem ger en flykt som ser naturlig ut.
  let bast = { pris: Infinity, diamant: 0, flykt: 0, klivet: 0 };
  for (let nr = 0; nr < DIAMANT.antal; nr++) {
    const diamant = hall * (DIAMANT.vinkel + (nr * VARV) / DIAMANT.antal) - fore(nr);
    for (const klivet of FORSTA_KLIVET) {
      const flykt = hela(hjulDa + fack + skott(klivet, 0) * FACK - diamant);
      const pris = ((flykt - FLYKT) / 0.2) ** 2 + ((klivet - FORSTA_KLIVET[0]) / 1.5) ** 2;
      if (pris < bast.pris) bast = { pris, diamant, flykt, klivet };
    }
  }

  // Kulan ska vara framme vid diamanten på sekunden. Hela varv läggs till eller dras ifrån så att kastfarten blir nära den vanliga.
  const start = { ...kula, vinkel: hall * kula.vinkel };
  const vanlig = { traff, startfart: (hall * kulfart) / takt, kastfart: KASTFART };
  const perFart = traff / (AVTAR + 1) - UTKAST / 2;
  const fattas = halvt(bast.diamant - start.vinkel - spar(vanlig, traff));
  return {
    nummer, sekunder, hall, takt, traff, start, fack,
    lamnar: (traff - NEDFARD) / takt,
    startfart: vanlig.startfart,
    kastfart: KASTFART + fattas / perFart,
    diamant: bast.diamant, flykt: bast.flykt, klivet: bast.klivet,
    hjul: { ...hjul },
  };
}

/** Skottet där kulan slår ned för `nr`:te gången, i fack räknat från målets mitt. Det sista är skottet närmast före målet. */
const skott = (klivet: number, nr: number): number => -0.5 - KVAR[nr]! - (nr === 0 ? klivet : 0);

/** Höjden i ett kast från `a` till `b` på `langd` sekunder. */
function bage(a: number, b: number, langd: number, t: number): number {
  return a + ((b - a) * t) / langd + (TYNGD / 2) * t * (langd - t);
}

/** Ur facket och runt i spåret, tills slänten tar den. */
function iSparet(bana: Bana, t: number, ut: Kullage): void {
  const { start, traff } = bana;
  const u = Math.min(1, t / UTKAST);
  const ned = andel(t, traff - NEDFARD, traff);
  ut.vinkel = start.vinkel + spar(bana, t);
  ut.radie = mellan(start.radie, SPARET, mjuk((u - 0.22) / 0.78)) - (SPARET - DIAMANT.radie) * ned ** 3;
  // Lyftet är litet om kulan redan är ute i spåret när den kastas om.
  const lyft = LYFT * andel(SPARET - start.radie, 0, 0.03) * (mjuk(u / 0.3) - mjuk((u - 0.3) / 0.7));
  const kvar = (start.hojd - vila(start.radie)) * (1 - mjuk(u / 0.5));
  ut.hojd = vila(ut.radie) + lyft + kvar;
}

/** Från diamanten till det första skottet. Har någon ändrat hjulets fart sedan kastet rättar flykten till det. */
function iLuften(bana: Bana, t: number, avvikelse: number, ut: Kullage): void {
  const u = t / LUFTFARD;
  ut.vinkel = bana.diamant + bana.flykt * u + halvt(avvikelse) * mjuk(u);
  ut.radie = mellan(DIAMANT.radie, NEDSLAG[0], u);
  ut.hojd = bage(vila(DIAMANT.radie), skottetsHojd(NEDSLAG[0]) + KULRADIE, LUFTFARD, t);
}

/** Ligger i facket och slår mot skotten tills den är stilla. Svarar med läget i fack från mitten. */
function skaller(t: number, ut: Kullage): number {
  ut.radie = mellan(FALLET, VILORADIE, mjuk(t / 0.3));
  ut.hojd = vila(ut.radie);
  let borjar = 0;
  for (let nr = 0; nr < STUDSAR.length; nr++) {
    const langd = STUDSAR[nr]!;
    if (t > borjar && t < borjar + langd) ut.hojd += bage(0, 0, langd, t - borjar);
    borjar += langd;
  }
  const in0 = FALLFART * falltid - 0.5;
  const bort = (VAGG - in0) / FALLFART;
  const ater = bort + (2 * VAGG) / (FALLFART * 0.52);
  if (t < bort) return in0 + FALLFART * t;
  if (t < ater) return mellan(VAGG, -VAGG, (t - bort) / (ater - bort));
  return -VAGG * (1 - andel(t, ater, SKALLER)) ** 2;
}

/** Var kulan är `t` sekunder efter kastet, skrivet i `ut`. `hjulvinkel` är var hjulet är just då. Efter kastet följer kulan med hjulet. */
export function kulanVid(bana: Bana, t: number, hjulvinkel: number, ut: Kullage): void {
  const { hall, klivet } = bana;
  const tid = klamp(t, 0, bana.sekunder) * bana.takt - bana.traff;
  if (tid < 0) iSparet(bana, tid + bana.traff, ut);
  else if (tid < LUFTFARD) {
    hjuletOm(bana.hjul, t, hjulet);
    iLuften(bana, tid, hall * (hjulvinkel - hjulet.vinkel), ut);
  } else {
    let lage: number;
    const nr = tid < NEDSLAGSTIDER[1]! ? 0 : tid < NEDSLAGSTIDER[2]! ? 1 : 2;
    const sedan = tid - NEDSLAGSTIDER[nr]!;
    if (tid < NEDSLAGSTIDER[3]!) {
      const u = sedan / HOPP[nr]!;
      lage = mellan(skott(klivet, nr), skott(klivet, nr + 1), u);
      ut.radie = mellan(NEDSLAG[nr]!, NEDSLAG[nr + 1]!, u);
      ut.hojd = bage(skottetsHojd(NEDSLAG[nr]!) + KULRADIE, skottetsHojd(NEDSLAG[nr + 1]!) + KULRADIE, HOPP[nr]!, sedan);
    } else {
      const fallit = tid - NEDSLAGSTIDER[3]!;
      if (fallit < falltid) {
        lage = FALLFART * fallit - 0.5;
        ut.radie = mellan(NEDSLAG[3], FALLET, fallit / falltid);
        ut.hojd = skottetsHojd(NEDSLAG[3]) + KULRADIE - (TYNGD / 2) * fallit ** 2;
      } else lage = skaller(fallit - falltid, ut);
    }
    ut.vinkel = hall * hjulvinkel + bana.fack + lage * FACK;
  }
  ut.vinkel *= hall;
}

/** Kulan i vila i numrets fack. */
export function kulanIFack(nummer: number, hjulvinkel: number, ut: Kullage): void {
  ut.vinkel = hjulvinkel + fackFor(nummer) * FACK;
  ut.radie = VILORADIE;
  ut.hojd = vila(VILORADIE);
}
