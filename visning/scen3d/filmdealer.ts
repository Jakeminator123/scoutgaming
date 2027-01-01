// Filmdealern: en plans led med film, med samma yta mot handen som dockan. Korten räknas ur leden innan filmen startar. Filmen
// avgör bara när de syns, och den som saknas, är trasig eller hänger håller aldrig kvar någon. Tiden skickas in.
import type { Fyrhorning } from '@scout/innehall-bord/format';
import { PER_SEKUND } from './dockspelare.ts';
import type { Bordsbild, Bordskort, Docka, Dockled, Film, Filmhuvud, Filmklipp, Kortmotiv, Lostkort, Uppspelare } from './typer.ts';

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
   */
  spela(led: readonly Filmdealerled[], val?: { readonly bord?: Bordsbild; klar?(): void }): void;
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
  readonly lagger: Bordskort | null; readonly nasta: Kortmotiv | null;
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

function skapaForlopp(led: readonly Filmdealerled[], bas: readonly Bordskort[]): Forlopp {
  const bitar: Filmbit[] = [];
  const landar: (number | null)[] = [];
  const bordet: { readonly vid: number; readonly kort: readonly Bordskort[] }[] = [{ vid: 0, kort: bas }];
  const sistaFilm = led.findLastIndex(({ film }) => film);
  let langd = 0;
  for (const [nr, { film, lagger, tar = [], tidigast = 0 }] of led.entries()) {
    // Filmerna går i ett svep. Från den första till den sista väntar inget på sin egen tid.
    if (bitar.length === 0 || nr > sistaFilm) langd = Math.max(langd, (tidigast * PER_SEKUND) / 1000);
    const fore = bordet.at(-1)!.kort;
    const kvar = tar.length > 0 ? fore.filter(({ id }) => !tar.includes(id)) : fore;
    let ligger = langd;
    if (film) {
      const takt = PER_SEKUND / film.klipp.bilderPerSekund;
      const sista = film.rutor - 1;
      const slapp = Math.min(film.slappruta ?? sista, sista);
      const nasta = led.slice(nr + 1).find((ett) => ett.lagger);
      bitar.push({ film, start: langd, slut: langd + sista * takt, takt, landar: slapp, lagger, nasta: nasta?.film ? nasta.lagger!.motiv : null });
      if (lagger && tar.length > 0) bordet.push({ vid: langd, kort: kvar });
      ligger = langd + slapp * takt;
      langd += sista * takt;
    }
    if (lagger) bordet.push({ vid: ligger, kort: [...kvar, lagger] });
    else if (tar.length > 0) bordet.push({ vid: langd, kort: kvar });
    landar.push(lagger ? ligger : null);
  }
  return {
    bitar, langd, landar,
    kort: (ruta) => bordet.findLast(({ vid }) => vid <= ruta)!.kort,
    nasta: (ruta) => bordet.find(({ vid }) => vid > ruta)?.vid ?? Infinity,
  };
}

/** Rutan i förloppet där varje leds kort ligger, för den som vill låta när det händer. Null för ett led utan kort. */
export const filmlandningar = (led: readonly Filmdealerled[]): readonly (number | null)[] => skapaForlopp(led, []).landar;

const mitten = (horn: Fyrhorning): readonly number[] => [0, 1, 2].map((i) => horn.reduce((summa, punkt) => summa + punkt[i]!, 0) / 4);

/** Kortet som syns i filmens ruta och inte ligger på bordet. */
function kortetI({ film: { spar }, landar, lagger, nasta }: Filmbit, ruta: number): Lostkort | null {
  const horn = spar[ruta];
  if (!horn) return null;
  if (!lagger || ruta < landar) return { horn, motiv: lagger ? lagger.motiv : nasta };
  // Spåret kan fortsätta med kortet som just lades. Det ligger redan på bordet.
  const lagt = spar.slice(0, landar + 1).findLast((ett) => ett);
  const [a, b] = [mitten(horn), lagt && mitten(lagt)];
  return b && Math.hypot(...a.map((x, i) => x - b[i]!)) <= ANNAT_KORT ? null : { horn, motiv: nasta };
}

/** `huvud` är samma som i `Filmval`. `efter` kör `gor` efter så många ms, och svaret avbryter. */
export function skapaFilmdealer({ scen, huvud, efter }: {
  readonly scen: Pick<Uppspelare, 'film' | 'lagg'>;
  readonly huvud: () => Filmhuvud;
  readonly efter: (ms: number, gor: () => void) => () => void;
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
    const plats = iFilmen();
    const hand = !syns ? null : plats ? kortetI(forlopp.bitar[plats.led]!, plats.ruta) : kvar;
    const kort = forlopp.kort(ruta);
    const [forra] = bild.losa ?? [];
    if (kort === bild.kort && hand?.horn === forra?.horn && hand?.motiv === forra?.motiv) return bild;
    return (bild = hand ? { kort, losa: [hand] } : { kort });
  };
  const visa = (): void => {
    const fore = bild;
    if (nuBild(filmens !== null) !== fore) scen.lagg(bild);
  };

  /** Filmen på rutan för nu. Har den inte visat något ännu stängs den, annars hade den lagt korten en gång till när den kom. */
  const stallFilmen = (): void => {
    if (!film) return;
    if (!filmens) {
      film.stang();
      film = null;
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

  return {
    spela(led, val = {}) {
      if (stangd) return;
      avbryt();
      forlopp = skapaForlopp(led, val.bord?.kort ?? forlopp.kort(Infinity));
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
    stall(ny) {
      const mal = Math.min(sista(), Math.max(0, ny));
      if (stangd || (lage === 'still' && ruta === mal)) return;
      avbryt();
      [lage, filmKvar, ruta] = ['still', false, mal];
      stallFilmen();
      visa();
    },
    ruta: () => ruta,
    rutor: () => sista() + 1,
    /** Tar bort filmen. Det som var på väg läggs. Stod hon still rörs inga kort: någon annan kan ha lagt sina sedan dess. */
    stang() {
      if (stangd) return;
      avbryt();
      film?.stang();
      if (lage !== 'still') scen.lagg({ kort: forlopp.kort(Infinity) });
      [stangd, lage, ruta, film] = [true, 'still', sista(), null];
    },
  };
}
