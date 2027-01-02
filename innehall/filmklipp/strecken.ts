// Strecken på remsan: var ett snitt delar filmen, hur långt ett streck får flyttas, och snittet med flyttade streck. Sist samma
// sak för rutan där kortet landar. Ren kod som också körs i webbläsaren, så rörelselistan kommer som argument.
import type { Lista, Rad } from '@scout/innehall-rorelser/paket/format';
import { foreslaSnitt, provaSnitt, type Snitt, type Snittled } from './tagning.ts';

export type Ledkant = {
  readonly forsta: number;
  readonly sista: number;
  /** Minsta avstånd mellan rutorna. */
  readonly minst: number;
};

/** `ruta` är första rutan i ledet efter, och för det sista strecket filmens sista ruta i snittet. Null vid filmens kant. */
export type Streck = {
  readonly ruta: number;
  /** De två rutor som hoppet mäts mellan. */
  readonly fore: number | null;
  readonly efter: number | null;
  /** Så långt strecket får flyttas medan de andra står där de står. */
  readonly lagst: number;
  readonly hogst: number;
};

/** Knutarna ska öka i varje ruta, så ett led behöver minst ett steg mellan två knutar. */
export const ledkanter = ({ led }: Snitt): readonly Ledkant[] =>
  led.map(({ forsta, sista, knutar }) => ({ forsta, sista, minst: Math.max(1, knutar.length - 1) }));

/** Ledens nya ändar. Luckan mellan två led behåller sin bredd. Null när antalet är fel, ett led blir för kort eller en ruta saknas i filmen. */
function flyttade(led: readonly Ledkant[], rutor: number, rutorna: readonly number[]): readonly Ledkant[] | null {
  if (led.length === 0 || rutorna.length !== led.length + 1 || !rutorna.every(Number.isSafeInteger)) return null;
  const nya = led.map(({ sista, minst }, i) => {
    const nasta = led[i + 1];
    return { forsta: rutorna[i]!, sista: rutorna[i + 1]! - (nasta ? nasta.forsta - sista : 0), minst };
  });
  const ryms = nya.every(({ forsta, sista, minst }) => sista - forsta >= minst) && nya[0]!.forsta >= 0 && nya.at(-1)!.sista < rutor;
  return ryms ? nya : null;
}

/** Strecken som de står nu, ett fler än leden. `rutorna` är flyttade streck, annars ledens egna. Null när de inte ryms. */
export function strecken(led: readonly Ledkant[], rutor: number, rutorna?: readonly number[]): readonly Streck[] | null {
  const egna = [...led.map(({ forsta }) => forsta), led.at(-1)?.sista ?? 0];
  const nu = flyttade(led, rutor, rutorna ?? egna);
  if (!nu) return null;
  const inne = (ruta: number): number | null => (ruta >= 0 && ruta < rutor ? ruta : null);
  return Array.from({ length: nu.length + 1 }, (_, i): Streck => {
    const [fore, efter] = [nu[i - 1], nu[i]];
    const ruta = efter?.forsta ?? fore!.sista;
    const lucka = fore ? ruta - fore.sista : 0;
    const granser = {
      lagst: fore ? fore.forsta + fore.minst + lucka : 0,
      hogst: efter ? efter.sista - efter.minst : rutor - 1,
    };
    if (!fore) return { ruta, fore: inne(ruta - 1), efter: ruta, ...granser };
    if (!efter) return { ruta, fore: ruta, efter: inne(ruta + 1), ...granser };
    // Delar leden rutan är den en och samma bild, och hoppet syns mellan rutorna bredvid.
    return lucka === 0 ? { ruta, fore: ruta - 1, efter: ruta + 1, ...granser } : { ruta, fore: fore.sista, efter: ruta, ...granser };
  });
}

/** Rutan dit strecket kommer när det flyttas `steg` rutor. Ett längre steg än det får gå stannar vid gränsen. */
export const flyttat = ({ ruta, lagst, hogst }: Pick<Streck, 'ruta' | 'lagst' | 'hogst'>, steg: number): number => Math.min(hogst, Math.max(lagst, ruta + steg));

/**
 * Snittet med strecken på nya rutor. Räkna alltid ur den sparade versionen, så att ingen avrundning växer när ett streck flyttas
 * många gånger. Knutarna i ändarna följer ledet och de inre i proportion. Rörelsens rutor ändras aldrig. Null som i `strecken`.
 */
export function medStrecken(snitt: Snitt, rutorna: readonly number[], rutor: number): Snitt | null {
  const nya = flyttade(ledkanter(snitt), rutor, rutorna);
  if (!nya) return null;
  const led = snitt.led.map((ett, i) => {
    const { forsta, sista } = nya[i]!;
    const skala = (ruta: number): number => forsta + Math.round(((ruta - ett.forsta) * (sista - forsta)) / (ett.sista - ett.forsta));
    let forra = forsta - 1;
    const knutar = ett.knutar.map(({ filmruta, rorelseruta }, nr) => {
      // Knutarna efter den här behöver var sin ruta.
      forra = Math.min(Math.max(skala(filmruta), forra + 1), sista - (ett.knutar.length - 1 - nr));
      return { filmruta: forra, rorelseruta };
    });
    return { ...ett, forsta, sista, knutar };
  });
  return { form: 1, led };
}

/**
 * Första snittet när ägaren säger vad dealern gör, i ordning. `foljd` är filmernas avtryck. Möts två filmer inte läggs en skarv
 * där: led med olika ankare får inte dela ruta, så nästa börjar på rutan efter. Styckena får rutor efter hur många filmer de har.
 * Null för en okänd eller tom följd, och för en film som är för kort.
 */
export function snittForHand(lista: Pick<Lista, 'poser' | 'rader'>, foljd: readonly string[], rutor: number): Snitt | null {
  const filmer = new Map(lista.rader.map((rad) => [rad.avtryck, rad]));
  const mots = (fore: Rad | undefined, efter: Rad | undefined): boolean => {
    const [slutar, borjar] = [lista.poser[fore?.till ?? ''], lista.poser[efter?.fran ?? '']];
    return slutar !== undefined && slutar.ankare === borjar?.ankare && slutar.version === borjar.version;
  };
  const stycken: string[][] = [];
  for (const [i, avtryck] of foljd.entries()) {
    if (i > 0 && mots(filmer.get(foljd[i - 1]!), filmer.get(avtryck))) stycken.at(-1)!.push(avtryck);
    else stycken.push([avtryck]);
  }
  /** Stegen mellan rutorna som blir kvar när varje skarv har tagit sitt. */
  const steg = rutor - stycken.length;
  const fram = (antal: number): number => Math.round((steg * antal) / foljd.length);
  const led: Snittled[] = [];
  let fore = 0;
  for (const [nr, stycke] of stycken.entries()) {
    const { snitt } = foreslaSnitt(lista, stycke, { forsta: fram(fore) + nr, sista: fram(fore + stycke.length) + nr });
    if (!snitt) return null;
    led.push(...snitt.led);
    fore += stycke.length;
  }
  const hela: Snitt = { form: 1, led };
  return provaSnitt(hela, { rutor }).length === 0 ? hela : null;
}

/**
 * Hur mycket bilden får hoppa vid ett streck: `bild` ur `hoppMellan` i matning.ts, 0 till 255, med bilden 160 punkter bred. Mätt på
 * 36 gamla filmer. Vid deras 275 snitt var hoppet 0,47 i median och högst 2,67, och vid 648 andra rutor 1,09 och högst 6,67. Så är
 * 78 % av snitten gröna och inget rött. Talet säger bara hur lika bilderna är: 60 % av de andra rutorna är också gröna.
 */
export const HOPPGRANSER = { gront: 1.5, gult: 3 } as const;

/** Båda gränserna är med i den lägre färgen. */
export function hoppfarg(hopp: number): 'gront' | 'gult' | 'rott' {
  if (hopp <= HOPPGRANSER.gront) return 'gront';
  return hopp <= HOPPGRANSER.gult ? 'gult' : 'rott';
}

/** Filmens ruta där kortet landar, räknad i tagningen, och hur långt den får flyttas, båda med. */
export type Landning = { readonly ruta: number; readonly lagst: number; readonly hogst: number };

/**
 * `nr` är ledets nummer, från 1. `landning` är rutan i rörelsen som ledet följer, som i `kortUrFilm`: snittet säger inte vilken knut
 * som är landningen, och ett led kan ha två kort. Null för ett led som saknas eller inte har något kort, och när ingen knut inne i
 * ledet har rutan. En knut i änden är ledets gräns och flyttas med strecket.
 */
export function landningen({ led }: Snitt, nr: number, landning: number): Landning | null {
  const ett = led[nr - 1];
  if (!ett || ett.kort === null) return null;
  const i = ett.knutar.findIndex(({ rorelseruta }) => rorelseruta === landning);
  const [fore, knut, efter] = [ett.knutar[i - 1], ett.knutar[i], ett.knutar[i + 1]];
  return fore && knut && efter ? { ruta: knut.filmruta, lagst: fore.filmruta + 1, hogst: efter.filmruta - 1 } : null;
}

/** Snittet med bara den knuten flyttad till `ruta`. Räkna ur den sparade versionen. Null som i `landningen`, och utanför gränserna. */
export function medLandningen(snitt: Snitt, nr: number, landning: number, ruta: number): Snitt | null {
  const nu = landningen(snitt, nr, landning);
  if (!nu || !Number.isSafeInteger(ruta) || ruta < nu.lagst || ruta > nu.hogst) return null;
  const led = snitt.led.map((ett, i) => {
    if (i !== nr - 1) return ett;
    return { ...ett, knutar: ett.knutar.map((knut) => (knut.rorelseruta === landning ? { ...knut, filmruta: ruta } : knut)) };
  });
  return { form: 1, led };
}
