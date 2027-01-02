// Tagningens format: en lång film delad i led, med snitten emellan. Här prövas en version av snitten, och här räknas det första
// förslaget fram ur rörelselistan. Bara räkning, och listan kommer alltid som argument.
import { arPost, provaPost, text, type Falt, type Prov } from '@scout/innehall-bord/kontroll';
import { sparadKallhand } from '@scout/innehall-rorelser/paket/delning';
import type { Lista, Rad } from '@scout/innehall-rorelser/paket/format';
import { ANKARE, BILD, FILMEN, heltal, MAL, nagot, provaKallhand, provaKvalitet, RUTOR, tomt } from './falt.ts';
import type { Filmklipp } from './format.ts';
import type { RentGront } from './frilagg.ts';
import type { Stodpunkt } from './kortspar.ts';

/** Vilken film i listan ledet följer, och rutorna i den. Avtrycket är filmens SHA-256 med små bokstäver. */
export type Ledrorelse = { readonly avtryck: string; readonly forsta: number; readonly sista: number };

export type Snittled = Pick<Filmklipp, 'plats' | 'hand' | 'franHand' | 'kort' | 'riktning' | 'fran' | 'till'> & {
  /** Null när ingen vet vad biten visar. Då blir den inget klipp. */
  readonly handling: string | null;
  /** Rutorna i tagningen, båda med. */
  readonly forsta: number;
  readonly sista: number;
  readonly rorelse: Ledrorelse | null;
  /** Filmrutan räknas i tagningen, inte i ledet. Tom när ledet inte följer någon rörelse. */
  readonly knutar: readonly Stodpunkt[];
};

/** En version av snitten: det som sparas i film_take_cuts.cuts. Ledets nummer (cut_position) är platsen i listan, från 1. */
export type Snitt = { readonly form: 1; readonly led: readonly Snittled[] };

/** Den största listan ryms med de här taken i databasens 200 000 tecken, också med mellanslagen som jsonb lägger till. */
const FLEST_LED = 150;
const FLEST_KNUTAR = 8;

/** Vad tagningen är, utan dealern och filerna. Det som sparas i film_takes. */
export type Tagningsuppgift = Pick<Filmklipp, 'metod' | 'kvalitet' | 'kamera' | 'bordsform' | 'rutor' | 'bilderPerSekund' | 'bild'> & {
  /** Om filmen visar kort. */
  readonly kort: 'syns' | 'syns-inte';
  /** Null när filmen inte har någon grön bakgrund. */
  readonly gront: RentGront | null;
};

const TAGNING: Falt = { ...FILMEN, kort: ['korten', nagot('syns', 'syns-inte')] };
const GRONT: Falt = {
  form: ['formen', (form) => (form === 1 ? null : 'ska vara 1')],
  kolumner: ['antalet kolumner', heltal(1)],
  rader: ['antalet rader', heltal(1)],
};

/** Så många fält ryms i databasens 65 536 tecken. Mätningen ger 32 kolumner, så det räcker till en bild som är fyra gånger så hög som bred. */
const FLEST_FALT = 4096;
const arFarg = heltal(0, 255);

/** Det gröna får bara bära tal, så att ingen text följer med in i databasen. */
function provaGront(v: unknown): readonly string[] {
  if (!arPost(v)) return provaPost(v, 'Det gröna', {});
  const { farger, ...resten } = v;
  const brister = provaPost(resten, 'Det gröna', GRONT);
  if (brister.length > 0) return brister;
  const antal = (v.kolumner as number) * (v.rader as number);
  if (antal > FLEST_FALT) return [`Det gröna: högst ${FLEST_FALT} fält får plats.`];
  // Array.from fyller hål i listan med undefined, så att de också prövas.
  const duger = Array.isArray(farger) && farger.length === antal * 3 && Array.from<unknown>(farger).every((tal) => arFarg(tal) === null);
  return duger ? [] : ['Det gröna: färgerna ska vara tre heltal från 0 till 255 för varje fält.'];
}

/** Prövar det som ska sparas om en tagning. Varje brist är en mening, och en tom lista betyder godkänt. Kastar aldrig. */
export function provaTagning(v: unknown): readonly string[] {
  if (!arPost(v)) return provaPost(v, 'Tagningen', {});
  const { bild, gront, ...resten } = v;
  const brister = [
    ...provaPost(resten, 'Tagningen', TAGNING),
    ...provaPost(bild, 'Bilden', BILD),
    ...(gront === null ? [] : provaGront(gront)),
  ];
  // Varje fält är prövat ovan, så här är värdet en hel uppgift.
  return brister.length > 0 ? brister : provaKvalitet(v as unknown as Tagningsuppgift, 'Tagningen');
}

/** Tecken som jsonb skriver som flera, eller inte kan spara, får inte finnas. Då är textens längd också längden i databasen. */
const enkel = (hogst: number): Prov => (v) =>
  text(hogst)(v) ?? (/["\\\p{Cc}\p{Cs}]/u.test(v as string) ? 'får inte ha citattecken, omvänt snedstreck eller osynliga tecken' : null);

const LED: Falt = { ...RUTOR, handling: ['handlingen', tomt(enkel(80))], ...MAL };
const LEDANKARE: Falt = { namn: [ANKARE.namn![0], enkel(40)], version: [ANKARE.version![0], enkel(100)] };
const RORELSE: Falt = {
  ...RUTOR,
  avtryck: ['avtrycket', (v) => (typeof v === 'string' && /^[0-9a-f]{64}$/.test(v) ? null : 'ska vara 64 tecken, 0 till 9 och a till f')],
};
const KNUT: Falt = { filmruta: ['filmens ruta', heltal(0)], rorelseruta: ['rörelsens ruta', heltal(0)] };

const sammaAnkare = (a: Filmklipp['fran'], b: Filmklipp['fran']): boolean => a.namn === b.namn && a.version === b.version;

/** Varje fält för sig. */
function provaFalt(v: unknown, vad: string): readonly string[] {
  if (!arPost(v)) return provaPost(v, vad, {});
  const { fran, till, rorelse, knutar, ...resten } = v;
  const brister = [
    ...provaPost(resten, vad, LED),
    ...provaPost(fran, `${vad}, ankaret i början`, LEDANKARE),
    ...provaPost(till, `${vad}, ankaret i slutet`, LEDANKARE),
    ...(rorelse === null ? [] : provaPost(rorelse, `${vad}, rörelsen`, RORELSE)),
  ];
  if (!Array.isArray(knutar)) brister.push(`${vad}: knutarna ska vara en lista.`);
  else if (knutar.length > FLEST_KNUTAR) brister.push(`${vad}: högst ${FLEST_KNUTAR} knutar får plats.`);
  // Array.from fyller hål i listan med undefined, så att de också prövas.
  else brister.push(...Array.from(knutar).flatMap((knut: unknown, i) => provaPost(knut, `${vad}, knut ${i + 1}`, KNUT)));
  return brister;
}

/** Hur ledets fält hänger ihop. Körs bara när varje fält för sig är rätt. */
function provaLed(led: Snittled, vad: string, rutor: number): readonly string[] {
  const { forsta, sista, rorelse, knutar } = led;
  const brister = [...provaKallhand(led, vad)];
  if (sista <= forsta) brister.push(`${vad}: ledet ska ha minst två rutor, med den första först.`);
  if (forsta >= rutor || sista >= rutor) brister.push(`${vad}: rutorna finns inte i filmen.`);
  if (!rorelse) {
    if (knutar.length > 0) brister.push(`${vad}: ett led utan rörelse har inga knutar.`);
    return brister;
  }
  const [start, slut] = [knutar[0], knutar.at(-1)];
  if (start?.filmruta !== forsta || slut?.filmruta !== sista) brister.push(`${vad}: knutarna ska börja och sluta i ledets ändar.`);
  if (start?.rorelseruta !== rorelse.forsta || slut?.rorelseruta !== rorelse.sista) {
    brister.push(`${vad}: knutarna ska börja och sluta i rörelsens ändar.`);
  }
  const okar = knutar.every((knut, i) => {
    const forra = knutar[i - 1];
    return !forra || (knut.filmruta > forra.filmruta && knut.rorelseruta > forra.rorelseruta);
  });
  if (!okar) brister.push(`${vad}: knutarna ska öka i både film och rörelse.`);
  return brister;
}

/** Två led i följd. De får dela skarvrutan, och då är det en och samma bild. */
function provaSkarv(fore: Snittled, efter: Snittled, nr: number): readonly string[] {
  if (efter.forsta < fore.sista) return [`Led ${nr} och ${nr + 1} går in i varandra eller ligger i fel ordning.`];
  if (efter.forsta > fore.sista || sammaAnkare(fore.till, efter.fran)) return [];
  return [`Led ${nr} och ${nr + 1} delar en ruta men inte ankare och version.`];
}

/** Prövar en version mot tagningens antal rutor. Varje brist är en mening, och en tom lista betyder godkänt. Kastar aldrig. */
export function provaSnitt(v: unknown, tagning: { readonly rutor: number }): readonly string[] {
  if (!arPost(v)) return provaPost(v, 'Snittet', {});
  const { led, ...resten } = v;
  const brister = [...provaPost(resten, 'Snittet', { form: ['formen', (form) => (form === 1 ? null : 'ska vara 1')] })];
  if (!Array.isArray(led) || led.length === 0) return [...brister, 'Snittet: leden ska vara en lista med minst ett led.'];
  if (led.length > FLEST_LED) return [...brister, `Snittet: högst ${FLEST_LED} led får plats.`];
  let fore: Snittled | null = null;
  for (const [i, ett] of Array.from<unknown>(led).entries()) {
    const vad = `Led ${i + 1}`;
    const fel = provaFalt(ett, vad);
    brister.push(...fel);
    // Varje fält är prövat ovan, så här är värdet ett helt led.
    const helt: Snittled | null = fel.length === 0 ? (ett as Snittled) : null;
    if (helt) brister.push(...provaLed(helt, vad, tagning.rutor));
    if (helt && fore) brister.push(...provaSkarv(fore, helt, i));
    fore = helt;
  }
  return brister;
}

type Malet = Pick<Snittled, 'handling' | 'plats' | 'hand' | 'franHand' | 'kort' | 'riktning'>;
const maletUr = ({ handling, mal = {} }: Pick<Rad, 'handling' | 'mal'>): Malet => {
  const franHand = sparadKallhand(mal);
  return {
    handling: handling ?? null, plats: mal.plats ?? null, hand: mal.hand ?? null, kort: mal.kort ?? null, riktning: mal.riktning ?? null,
    ...(franHand !== null && { franHand }),
  };
};

type Poser = Lista['poser'];
const ankaretUr = (poser: Poser, nyckel: string): Filmklipp['fran'] | null => {
  const pos = poser[nyckel];
  return pos ? { namn: pos.ankare, version: pos.version } : null;
};

/** En bit av en film i följden: rutorna den tar i filmen, ställningarna i ändarna, och raden och rutan där dess rörelse börjar. */
type Bit = { readonly forsta: number; readonly sista: number; readonly fran: string; readonly till: string; readonly rad: Rad; readonly start: number };

/** En film med handling är en bit. En serie delas vid sina skarvar, och en skarv i flera rutor blir samma lucka mellan två bitar. */
function bitarUr(rad: Rad, visar: ReadonlyMap<string, Rad>): readonly Bit[] {
  const skarvar = rad.handling === undefined ? (rad.skarvar ?? []) : [];
  return Array.from({ length: skarvar.length + 1 }, (_, i) => {
    const [fore, efter] = [skarvar[i - 1], skarvar[i]];
    const [forsta, sista] = [fore?.[1] ?? 0, efter?.[0] ?? rad.rutor - 1];
    const delen = rad.handling === undefined ? visar.get(rad.segment[i] ?? '') : undefined;
    return { forsta, sista, fran: fore?.[2] ?? rad.fran, till: efter?.[2] ?? rad.till, rad: delen ?? rad, start: delen ? 0 : forsta };
  });
}

/** Knutarna i ändarna och där kortet landar. En landning som inte får en egen ruta i filmen utgår. */
function knutarUr({ forsta, sista, rad, start }: Bit, filmrutan: (ruta: number) => number): readonly Stodpunkt[] {
  const knut = (ruta: number): Stodpunkt => ({ filmruta: filmrutan(forsta + ruta), rorelseruta: start + ruta });
  const slut = knut(sista - forsta);
  const knutar = [knut(0)];
  for (const { lagger, rutor } of rad.kort ?? []) {
    const landning = knut(rutor[1] - start);
    if (lagger && landning.filmruta > knutar.at(-1)!.filmruta && landning.filmruta < slut.filmruta) knutar.push(landning);
  }
  return [...knutar, slut];
}

/**
 * `foljd` är filmernas avtryck i ordning. `film` är rutorna som följden tar, oftast hela filmen. Följdens rutor läggs jämnt
 * mellan den första och den sista, så ingen bildtakt behövs. Snittet är null när något brister.
 */
export function foreslaSnitt(
  lista: Pick<Lista, 'poser' | 'rader'>,
  foljd: readonly string[],
  film: { readonly forsta: number; readonly sista: number },
): { readonly snitt: Snitt | null; readonly brister: readonly string[] } {
  if (foljd.length === 0) return { snitt: null, brister: ['Följden är tom.'] };
  const { poser } = lista;
  const { rader } = lista;
  const filmer = new Map(rader.map((rad) => [rad.avtryck, rad]));
  /** Filmen som visar precis ett segment och har en handling. Har flera det går en med nivå före en parkerad, och sedan den första i listan. */
  const visar = new Map<string, Rad>();
  for (const rad of rader) {
    const [segment] = rad.segment;
    if (rad.handling === undefined || rad.segment.length !== 1) continue;
    const vald = visar.get(segment!);
    if (!vald || (vald.niva === undefined && rad.niva !== undefined)) visar.set(segment!, rad);
  }

  const brister: string[] = [];
  const bitar: (Bit & { readonly nr: number; readonly fore: number })[] = [];
  let langd = 0;
  let forra: Rad | undefined;
  for (const [i, avtryck] of foljd.entries()) {
    const rad = filmer.get(avtryck);
    if (!rad) brister.push(`Film ${i + 1} i följden finns inte i listan.`);
    else {
      const [slutar, borjar] = [forra && ankaretUr(poser, forra.till), ankaretUr(poser, rad.fran)];
      if (forra && !(slutar && borjar && sammaAnkare(slutar, borjar))) brister.push(`Film ${i} och ${i + 1} i följden möts inte.`);
      const fore = langd;
      bitar.push(...bitarUr(rad, visar).map((bit) => ({ ...bit, nr: i + 1, fore })));
      // Två filmer i följd delar en ruta.
      langd += rad.rutor - 1;
    }
    forra = rad;
  }
  if (brister.length > 0) return { snitt: null, brister };

  const filmrutan = (ruta: number): number => film.forsta + Math.round((ruta * (film.sista - film.forsta)) / langd);
  const forKorta = new Set<number>();
  const led = bitar.flatMap((bit): readonly Snittled[] => {
    const [fran, till] = [ankaretUr(poser, bit.fran), ankaretUr(poser, bit.till)];
    if (!fran || !till) {
      brister.push(`Film ${bit.nr} i följden har en ställning som inte finns i listan.`);
      return [];
    }
    const knutar = knutarUr(bit, (ruta) => filmrutan(bit.fore + ruta));
    const [forsta, sista] = [knutar[0]!.filmruta, knutar.at(-1)!.filmruta];
    if (!(sista > forsta)) forKorta.add(bit.nr);
    const rorelse = { avtryck: bit.rad.avtryck, forsta: bit.start, sista: bit.start + bit.sista - bit.forsta };
    return [{ forsta, sista, ...maletUr(bit.rad), fran, till, rorelse, knutar }];
  });
  for (const nr of forKorta) brister.push(`Filmen har för få rutor: film ${nr} i följden får inte plats.`);
  if (brister.length > 0) return { snitt: null, brister };
  const snitt: Snitt = { form: 1, led };
  const fel = provaSnitt(snitt, { rutor: film.sista + 1 });
  return fel.length > 0 ? { snitt: null, brister: fel } : { snitt, brister: [] };
}

/** Rörelsens ruta som filmens ruta visar, rakt emellan knutarna. Kan ha decimaler. Null utanför dem. */
export function rorelserutaVid(knutar: readonly Stodpunkt[], filmruta: number): number | null {
  const i = knutar.findIndex((knut) => knut.filmruta >= filmruta);
  const [a, b] = [knutar[i - 1], knutar[i]];
  if (b?.filmruta === filmruta) return b.rorelseruta;
  if (!a || !b) return null;
  return a.rorelseruta + ((b.rorelseruta - a.rorelseruta) * (filmruta - a.filmruta)) / (b.filmruta - a.filmruta);
}

export type Listlage = 'passar' | 'aldre-rorelse' | 'annat-ankare' | 'utan-plats';

/**
 * Om det ledet visar fortfarande passar i en lista, till exempel när ägaren har bytt nivåer eller lämnat ett nytt paket. En film
 * utan nivå är parkerad och ger ingen plats, och det gör inte heller ett led utan handling.
 */
export function lageMotListan(
  led: Malet & Pick<Snittled, 'fran' | 'till' | 'rorelse'>,
  { poser, rader }: Pick<Lista, 'poser' | 'rader'>,
): Listlage {
  const sammaMal = (rad: Rad): boolean => {
    const { handling, plats, hand, franHand = null, kort, riktning } = maletUr(rad);
    return handling === led.handling && plats === led.plats && hand === led.hand && franHand === sparadKallhand(led) && kort === led.kort && riktning === led.riktning;
  };
  const platser = rader.filter((rad) => rad.niva !== undefined && rad.handling !== undefined && sammaMal(rad));
  if (platser.length === 0) return 'utan-plats';
  const motande = platser.filter((rad) => {
    const [fran, till] = [ankaretUr(poser, rad.fran), ankaretUr(poser, rad.till)];
    return fran !== null && till !== null && sammaAnkare(fran, led.fran) && sammaAnkare(till, led.till);
  });
  if (motande.length === 0) return 'annat-ankare';
  return !led.rorelse || motande.some(({ avtryck }) => avtryck === led.rorelse!.avtryck) ? 'passar' : 'aldre-rorelse';
}
