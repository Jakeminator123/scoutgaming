// Filmdealern: en plans led med film, med samma yta mot handen som dockan. Korten räknas ur leden innan filmen startar. Filmen
// avgör bara när de syns, och på tid inte ens det: då lägger klockan dem. En film som saknas, är trasig eller hänger håller aldrig
// kvar någon. Tiden skickas in.
import type { Fyrhorning } from '@scout/innehall-bord/format';
import { PER_SEKUND } from './dockspelare.ts';
import type { Bordsbild, Bordskort, Docka, Dockled, Film, Filmhuvud, Filmklipp, Lostkort, Uppspelare } from './typer.ts';

/** Ett klipp, från sin första till sin sista ruta. */
export type Filmrorelse = {
  readonly klipp: Filmklipp;
  readonly rutor: number;
  /** Kortet som syns i filmen, ruta för ruta: det som läggs, och efter det nästa ur skon. Null när inget syns. */
  readonly spar: readonly (Fyrhorning | null)[];
  /** Från den rutan ligger kortet på bordet. Null är klippets sista. */
  readonly slappruta: number | null;
};

/** Som dockans led. Utan film läggs kortet direkt på sin tid. Farten gäller inte: filmen går i sin egen. */
export type Filmdealerled = Omit<Dockled, 'bakning' | 'kast'> & { readonly film: Filmrorelse | null };

export type Filmdealer = Pick<Docka, 'stall' | 'ruta' | 'rutor' | 'stang'> & {
  /**
   * Från början. Den sista bilden står kvar när leden är slut, också under ett steg utan film. Utan `bord` ligger korten som hon
   * själv har lagt. Kastar när scenen inte kan visa filmen, och då har inget lagts.
   *
   * Med `paTid` lägger klockan varje kort på ledets `tidigast` och vägen till släpprutan, och filmen visar bara handen. Leden går då
   * var för sig, och `klar` körs när det sista är slut, vad filmen än gör. Ett stopp lägger bara korten vars tid har gått. Utan ett
   * enda led med film ställs ett klipp som går på sin sista bild.
   */
  spela(led: readonly Filmdealerled[], val?: { readonly bord?: Bordsbild; klar?(): void; readonly paTid?: boolean }): void;
  /** Filmens första bild, stilla. Korten ligger kvar. Nekas med en mening som går att visa när bilden inte går att visa. */
  visa(film: Filmrorelse): Promise<void>;
};

/** Längre än så går klockan aldrig i ett steg, i rutor. Den som vaktar `ruta` ser då att något händer. */
const STEG = 15;
/** Har filmen inte kommit vidare på så länge, i ms, räknas den som slut. Längre än filmens kö väntar på en film och på dess första ruta. */
const VAKT = 7000;
/** Ligger kortet längre än så från det som just lades är det nästa ur skon, i meter. Samma gräns som i dockspelaren. */
const ANNAT_KORT = 0.15;
/** Mot avrundningen när en ruta i förloppet blir en ruta i filmen. */
const HARSMAN = 1e-6;

/** Ett led med film. `start`, `landar` och `slut` är rutor i förloppet, och `takt` är förloppets rutor per ruta i filmen. */
type Filmbit = {
  readonly film: Filmrorelse; readonly start: number; readonly slut: number; readonly takt: number;
  /** Filmens ruta där kortet ligger. */
  readonly landar: number;
  /** Kortet som ledet lägger, och nästa. Nästa kort visar framsidan bara när filmen fortsätter med det. */
  readonly lagger: Bordskort | null; readonly nasta: Bordskort | null;
};

type Forlopp = {
  readonly bitar: readonly Filmbit[];
  readonly langd: number;
  /** Rutan där varje leds kort ligger, null för ett led utan kort. */
  readonly landar: readonly (number | null)[];
  /** Korten på bordet. Samma lista tills något händer. */
  kort(ruta: number): readonly Bordskort[];
  /** När nästa sak händer på bordet. */
  nasta(ruta: number): number;
};

function skapaForlopp(led: readonly Filmdealerled[], bas: readonly Bordskort[], paTid = false): Forlopp {
  const bitar: Filmbit[] = [];
  const landar: (number | null)[] = [];
  const bordet: { readonly vid: number; readonly kort: readonly Bordskort[] }[] = [{ vid: 0, kort: bas }];
  const sistaFilm = led.findLastIndex(({ film }) => film);
  let langd = 0;
  let slut = 0;
  /** Det som händer på bordet kommer alltid i ledens ordning. */
  const hander = (vid: number, kort: readonly Bordskort[]): void => void bordet.push({ vid: Math.max(vid, bordet.at(-1)!.vid), kort });
  for (const [nr, { film, lagger, tar = [], tidigast = 0 }] of led.entries()) {
    const egen = (tidigast * PER_SEKUND) / 1000;
    if (paTid) langd = egen;
    // Filmerna går i ett svep. Från den första till den sista väntar inget på sin egen tid.
    else if (bitar.length === 0 || nr > sistaFilm) langd = Math.max(langd, egen);
    const fore = bordet.at(-1)!.kort;
    const kvar = tar.length > 0 ? fore.filter(({ id }) => !tar.includes(id)) : fore;
    let ligger = langd;
    if (film) {
      const takt = PER_SEKUND / film.klipp.bilderPerSekund;
      const sista = film.rutor - 1;
      const slapp = Math.min(film.slappruta ?? sista, sista);
      const nasta = led.slice(nr + 1).find((ett) => ett.lagger);
      bitar.push({ film, start: langd, slut: langd + sista * takt, takt, landar: slapp, lagger, nasta: nasta?.film ? nasta.lagger : null });
      if (lagger && tar.length > 0) hander(langd, kvar);
      ligger = langd + slapp * takt;
      langd += sista * takt;
    }
    if (lagger) hander(ligger, [...kvar, lagger]);
    else if (tar.length > 0) hander(langd, kvar);
    landar.push(lagger ? ligger : null);
    slut = Math.max(slut, langd);
  }
  return {
    bitar, landar,
    langd: slut,
    kort: (ruta) => bordet.findLast(({ vid }) => vid <= ruta + HARSMAN)!.kort,
    nasta: (ruta) => bordet.find(({ vid }) => vid > ruta + HARSMAN)?.vid ?? Infinity,
  };
}

/** Rutan i förloppet där varje leds kort ligger, för den som vill låta när det händer. Null för ett led utan kort. */
export const filmlandningar = (led: readonly Filmdealerled[]): readonly (number | null)[] => skapaForlopp(led, []).landar;

const mitten = (horn: Fyrhorning): readonly number[] => [0, 1, 2].map((i) => horn.reduce((summa, punkt) => summa + punkt[i]!, 0) / 4);

/** Kortets sista läge i filmen innan det ligger på bordet. */
const lagtI = (spar: Filmrorelse['spar'], landar: number): Fyrhorning | null => spar.slice(0, landar + 1).findLast((ett) => ett) ?? null;

/** Kortet som syns i filmens ruta och inte ligger på bordet. */
function kortetI({ film: { spar }, landar, lagger, nasta }: Filmbit, ruta: number): Lostkort | null {
  const horn = spar[ruta];
  if (!horn) return null;
  if (!lagger || ruta < landar) return { horn, motiv: lagger ? lagger.motiv : (nasta?.motiv ?? null) };
  // Spåret kan fortsätta med kortet som just lades. Det ligger redan på bordet.
  const lagt = lagtI(spar, landar);
  const [a, b] = [mitten(horn), lagt && mitten(lagt)];
  return b && Math.hypot(...a.map((x, i) => x - b[i]!)) <= ANNAT_KORT ? null : { horn, motiv: nasta?.motiv ?? null };
}

/** Som `kortetI` när klockan lägger korten och filmen kan vara före eller efter den. Ett kort i `kort` syns aldrig också i handen. */
function kortetITid(biten: Filmbit, ruta: number, kort: readonly Bordskort[]): Lostkort | null {
  const { film: { spar }, landar, lagger, nasta } = biten;
  const ligger = (ett: Bordskort | null): boolean => kort.some(({ id }) => id === ett?.id);
  if (lagger && ruta >= landar && !ligger(lagger)) {
    // Filmen är före. Handen har släppt, och kortet syns där tills klockan lägger det.
    const horn = lagtI(spar, landar);
    return horn ? { horn, motiv: lagger.motiv } : null;
  }
  return ligger(lagger && ruta < landar ? lagger : nasta) ? null : kortetI(biten, ruta);
}

/** `huvud` är samma som i `Filmval`. `efter` kör `gor` efter så många ms, och svaret avbryter. `nu` är klockan som `efter` går på. */
export function skapaFilmdealer({ scen, huvud, efter, nu = () => performance.now() }: {
  readonly scen: Pick<Uppspelare, 'film' | 'lagg'>;
  readonly huvud: () => Filmhuvud;
  readonly efter: (ms: number, gor: () => void) => () => void;
  readonly nu?: () => number;
}): Filmdealer {
  let forlopp = skapaForlopp([], []);
  let ruta = 0;
  /** `klocka`: korten läggs på sin tid. `film`: filmen säger rutan. */
  let lage: 'still' | 'klocka' | 'film' = 'still';
  let filmKvar = false;
  let film: Film | null = null;
  /** Det som filmen senast fick visa. Null tills dess första bild syns. */
  let filmens: Bordsbild | null = null;
  /** Kortet i handen på bilden som står kvar från ett tidigare steg. */
  let kvar: Lostkort | null = null;
  let bild: Bordsbild = { kort: [] };
  let avbryt = (): void => {};
  let vidSlutet: (() => void) | undefined;
  let stangd = false;
  /** På tid lägger klockan korten, och de två här nedanför säger vad filmen visar. */
  let paTid = false;
  /** Ledet och rutan som syns. Null tills filmen har visat sin första, och till dess står den förra filmens bild kvar. */
  let sedd: { readonly led: number; readonly ruta: number } | null = null;
  /** Filmen har visat någon bild alls. */
  let visad = false;
  let filmenGar = false;

  const sista = (): number => Math.ceil(forlopp.langd);
  /** Filmen och rutan i den som hör till `ruta`. Före filmen är det den första bilden, och efter den sista. */
  const iFilmen = (): { readonly led: number; readonly ruta: number } | null => {
    const led = Math.max(0, forlopp.bitar.findLastIndex(({ start }) => start <= ruta));
    const biten = forlopp.bitar[led];
    if (!biten) return null;
    return { led, ruta: Math.min(biten.film.rutor - 1, Math.max(0, Math.floor((ruta - biten.start) / biten.takt + HARSMAN))) };
  };
  /** Bordet nu. Samma objekt när inget har ändrats. */
  const nuBild = (syns: boolean): Bordsbild => {
    const kort = forlopp.kort(ruta);
    const plats = paTid ? sedd : iFilmen();
    const hand = !syns ? null : !plats ? kvar : paTid ? kortetITid(forlopp.bitar[plats.led]!, plats.ruta, kort) : kortetI(forlopp.bitar[plats.led]!, plats.ruta);
    const [forra] = bild.losa ?? [];
    if (kort === bild.kort && hand?.horn === forra?.horn && hand?.motiv === forra?.motiv) return bild;
    return (bild = hand ? { kort, losa: [hand] } : { kort });
  };
  const visa = (): void => {
    const fore = bild;
    if (nuBild(paTid || filmens !== null) !== fore) scen.lagg(bild);
  };

  /** Filmen på rutan för nu. Har den inte visat något ännu stängs den, annars hade den lagt korten en gång till när den kom. */
  const stallFilmen = (): void => {
    if (!film) return;
    if (!filmens) {
      film.stang();
      film = kvar = null;
      return;
    }
    const plats = iFilmen();
    if (plats) Promise.resolve(film.stall(plats.led, plats.ruta)).catch(() => {});
  };

  const stega = (): void => {
    const slut = filmKvar ? forlopp.bitar[0]!.start : forlopp.langd;
    if (ruta >= slut) return filmKvar ? spelaFilmen() : slutfor();
    const nasta = Math.min(slut, forlopp.nasta(ruta), ruta + STEG);
    avbryt = efter(((nasta - ruta) * 1000) / PER_SEKUND, () => {
      ruta = nasta;
      visa();
      stega();
    });
  };
  const spelaFilmen = (): void => {
    [lage, filmKvar] = ['film', false];
    const vakta = (sedd: number): void => {
      avbryt = efter(VAKT, () => (ruta === sedd ? efterFilmen(false) : vakta(ruta)));
    };
    vakta(ruta);
    film!.spela();
  };
  /** Resten av leden läggs på sin tid, räknad från filmens slut. */
  const efterFilmen = (framme: boolean): void => {
    avbryt();
    [lage, ruta] = ['klocka', forlopp.bitar.at(-1)!.slut];
    if (!framme) stallFilmen();
    visa();
    stega();
  };
  const slutfor = (): void => {
    [lage, ruta] = ['still', sista()];
    vidSlutet?.();
  };

  /** Filmen till förloppet, på tid. Den förra filmens bild står kvar tills den här har visat sin första. `vilar` är en stilla bild utan plan. */
  const filmITid = (vilar = false): Film => {
    const mitt = forlopp;
    [film, filmens, sedd, visad, filmenGar] = [null, null, null, false, false];
    film = scen.film({
      led: mitt.bitar.map(({ film: { klipp, rutor }, start }) => ({ klipp, forsta: 0, sista: rutor - 1, tidigast: (start * 1000) / PER_SEKUND })),
      huvud,
      kort(led, filmruta, syns = true) {
        visad ||= syns;
        // En ny plan utan film har tagit över korten. Kortet i handen är här alltid nästa ur skon, med baksidan, så det kan inte ligga.
        if (forlopp !== mitt) {
          const biten = mitt.bitar[led]!;
          if (syns && (vilar || filmruta === biten.film.rutor - 1)) kvar = kortetI({ ...biten, nasta: null }, filmruta);
          return nuBild(true);
        }
        if (syns) sedd = { led, ruta: filmruta };
        const nya = nuBild(true);
        if (syns) filmens = nya;
        return nya;
      },
      klar() {
        if (forlopp === mitt) filmenGar = false;
      },
    });
    film.redo.catch(() => {});
    return film;
  };
  const spelaITid = (led: readonly Filmdealerled[], fran: readonly Bordskort[], klar: (() => void) | undefined): void => {
    const borjade = nu();
    // Kortet i handen hör till bilden som står kvar. Avbröts den mitt i ett kort är det kortet redan med i planen.
    kvar = lage === 'still' && !filmenGar ? (bild.losa?.[0] ?? null) : null;
    const ledet = sedd?.led ?? 0, avbruten = filmenGar ? forlopp.bitar[ledet] : undefined;
    [forlopp, ruta, lage, filmKvar, paTid, vidSlutet] = [skapaForlopp(led, fran, true), 0, 'still', false, true, klar];
    let nya: Film | null = null;
    if (forlopp.bitar.length > 0) {
      try {
        nya = filmITid();
      } catch (fel) {
        kvar = null;
        throw fel;
      }
    } else {
      sedd = null;
      // Klippets sista bild, där handen är framme. Annars hade hon stått mitt i rörelsen tills nästa klipp.
      if (film && avbruten) Promise.resolve(film.stall(ledet, avbruten.film.rutor - 1)).catch(() => {});
      filmenGar = false;
    }
    lage = 'klocka';
    nuBild(true);
    scen.lagg(bild);
    const ga = (): void => {
      ruta = Math.min(sista(), Math.max(ruta, ((nu() - borjade) * PER_SEKUND) / 1000));
      visa();
      if (ruta >= forlopp.langd - HARSMAN) return slutfor();
      vanta();
    };
    const vanta = (): void => {
      const ms = ((Math.min(forlopp.langd, forlopp.nasta(ruta), ruta + STEG) - ruta) * 1000) / PER_SEKUND;
      avbryt = efter(Math.max(1, Math.ceil(ms - HARSMAN)), ga);
    };
    avbryt = efter(0, ga);
    if (!nya) return;
    filmenGar = true;
    nya.spela();
  };

  return {
    spela(led, val = {}) {
      if (stangd) return;
      avbryt();
      const fran = val.bord?.kort ?? forlopp.kort(paTid ? ruta : Infinity);
      if (val.paTid) return spelaITid(led, fran, val.klar);
      paTid = false;
      forlopp = skapaForlopp(led, fran);
      [ruta, lage, filmKvar, vidSlutet] = [0, 'still', forlopp.bitar.length > 0, val.klar];
      if (filmKvar) {
        // Scenen stänger den förra filmen.
        [film, filmens, kvar] = [null, null, null];
        film = scen.film({
          led: forlopp.bitar.map(({ film: { klipp, rutor } }) => ({ klipp, forsta: 0, sista: rutor - 1 })),
          huvud,
          kort(nr, filmruta) {
            // Ett svar som kommer när hon står still ändrar inga kort: någon annan kan ha lagt sina.
            if (lage === 'still' && filmens) return filmens;
            if (lage === 'film') {
              const { start, takt } = forlopp.bitar[nr]!;
              ruta = start + filmruta * takt;
            }
            return (filmens = nuBild(true));
          },
          klar() {
            if (lage === 'film') efterFilmen(true);
          },
        });
        // Går den inte att förbereda märks det på att ingen ruta kommer.
        film.redo.catch(() => {});
      } else kvar = filmens && (bild.losa?.[0] ?? null);
      lage = 'klocka';
      nuBild(filmens !== null);
      scen.lagg(bild);
      // Aldrig i samma stund: den som spelar ska ha hunnit börja vänta på `klar`.
      avbryt = efter(0, stega);
    },
    async visa(rorelse) {
      if (stangd) return;
      avbryt();
      [forlopp, ruta, lage, filmKvar, paTid, vidSlutet] = [skapaForlopp([{ film: rorelse, lagger: null }], bild.kort, true), 0, 'still', false, true, undefined];
      kvar = null;
      const min = filmITid(true);
      await min.redo;
      // Har en annan film börjat under tiden är det den som gäller.
      if (stangd || film !== min || visad) return;
      min.stang();
      film = null;
      throw new Error('Filmens första bild går inte att visa.');
    },
    stall(ny) {
      const mal = Math.min(sista(), Math.max(0, ny));
      if (stangd || (lage === 'still' && ruta === mal)) return;
      avbryt();
      [lage, filmKvar, ruta] = ['still', false, mal];
      if (paTid) filmenGar = false;
      stallFilmen();
      visa();
    },
    ruta: () => ruta,
    rutor: () => sista() + 1,
    /** Tar bort filmen. Det som var på väg läggs, och på tid bara det vars tid har gått. Stod hon still rörs inga kort: någon annan kan ha lagt sina sedan dess. */
    stang() {
      if (stangd) return;
      avbryt();
      film?.stang();
      if (lage !== 'still') scen.lagg({ kort: forlopp.kort(paTid ? ruta : Infinity) });
      [stangd, lage, ruta, film] = [true, 'still', sista(), null];
    },
  };
}
