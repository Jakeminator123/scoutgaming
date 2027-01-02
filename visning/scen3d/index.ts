// Dörren: bordet med bakgrund, kort och film, ritat på en yta som sidan äger. Se LAS-MIG.md.
import type { Bord, Plats } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import { skapaBakgrund } from './bakgrund.ts';
import { laddaBord } from './bord.ts';
import { laddaDocka } from './docka.ts';
import { type Dockbord, type Dockspelare, overKorten, skapaDockspelare } from './dockspelare.ts';
import { lasPunkter } from './filmkalla.ts';
import { kravLed, skapaFilmspelare } from './filmspelare.ts';
import { skapaFilmyta } from './filmyta.ts';
import { ritaKortbild } from './kortbild.ts';
import { placera, skapaKortlager } from './kortlager.ts';
import { matGront } from './nyckel.ts';
import { skarmpunkt, tillSkarm } from './platser.ts';
import { NIVAER, skapaGrund } from './scen.ts';
import { taStillbild } from './stillbild.ts';
import { skapaStudio } from './studio.ts';
import { skapaTillbehor } from './tillbehor.ts';
import {
  type Bordsbild,
  type Bordsdel,
  type Docka,
  type Dockval,
  type Egetbord,
  type Egetbordsval,
  type Film,
  type Filmval,
  type Gronmatt,
  type Modell,
  type Modellval,
  type Platspunkt,
  type Scendel,
  type Tillbehorsval,
  type Uppspelare,
  type Uppspelarval,
  webb,
  type Posedel,
} from './typer.ts';

export type {
  Bordsbild,
  Bordskort,
  Docka,
  Dockled,
  Dockval,
  Film,
  Filmhuvud,
  Filmklipp,
  Filmled,
  Filmval,
  Gronmatt,
  Kortmotiv,
  Lostkort,
  Niva,
  Platspunkt,
  Rityta,
  Uppspelare,
  Uppspelarval,
  Tillbehorsval,
  Pose,
  Posedel,
  Skarmpunkt,
  Modell,
  Modellval,
  Narbild,
  Bordsplats,
  Egetbord,
  Egetbordsval,
} from './typer.ts';
export { lasPunkter, videohuvud } from './filmkalla.ts';
export { insamling, vandning } from './kortbana.ts';
export { matGront, matMask, TOLERANS } from './nyckel.ts';
export { type Filmdealer, type Filmdealerled, filmlandningar, type Filmrorelse, skapaFilmdealer } from './filmdealer.ts';
export { arTom } from './stillbild.ts';

/** Läggs en gång före filmens eller dockans start, så att det första kortet inte får bilden att hacka. */
const PROVKORT: Bordsbild = { kort: [{ id: 'DC1', motiv: null }] };
/** Den enkla nivån ritar dockan högst 30 gånger i sekunden. Skärmens bilder kommer inte exakt i takt, så en ms räknas av. */
const GLESAST = 1000 / 30 - 1;
/** Så långt går en egen modells rörelse högst fram mellan två bilder, i ms. */
const LANGSTA_STEG = 100;
/** Lederna som en hand och en armbåge läses ur. */
const POSELEDER: Readonly<Record<Exclude<Posedel, 'blick'>, Readonly<Record<'R' | 'L', string>>>> = {
  hand: { R: 'RightHand', L: 'LeftHand' },
  armbage: { R: 'RightForeArm', L: 'LeftForeArm' },
};

function kravForm({ namn, form }: Bord): void {
  if (form !== MATT.form) throw new Error(`Bordet ${namn} har formen ${form}, och scenen är byggd för formen ${MATT.form}.`);
}

/** Kastar ett fel som går att visa om webbläsaren saknar 3D eller om scenen inte går att visa. Då är inget kvar att stänga. */
export function skapaUppspelare(val: Uppspelarval): Uppspelare {
  kravForm(val.scen.bord);
  if (val.scen.mattversion !== MATT.version) {
    throw new Error(`Scenen är gjord för måtten ${val.scen.mattversion}, och här gäller ${MATT.version}.`);
  }
  if (val.scen.platsversion !== PLATSVERSION) {
    throw new Error(`Scenen är gjord för kortplatserna ${val.scen.platsversion}, och här gäller ${PLATSVERSION}.`);
  }

  const lyssnare = new Set<(platser: readonly Platspunkt[]) => void>();
  const platser = (): readonly Platspunkt[] => {
    const yta = grund.matt();
    if (!yta) return [];
    return MATT.ringar.mitt.flatMap((mitt, i) => {
      const punkt = tillSkarm(mitt, yta, MATT.kamera);
      return punkt ? [{ plats: (i + 1) as Plats, ...punkt }] : [];
    });
  };
  const grund = skapaGrund({
    yta: val.yta,
    niva: val.niva,
    kamera: MATT.kamera,
    fel: val.fel,
    vidStorlek() {
      const nu = platser();
      for (const cb of lyssnare) cb(nu);
    },
  });

  let studio: ReturnType<typeof skapaStudio> | undefined;
  let bakgrund: ReturnType<typeof skapaBakgrund>;
  /** Färg och studio syns genast. Ett rum ritas när bilden har kommit. */
  const visaBakgrund = async (klart: Promise<boolean>): Promise<void> => {
    if (await klart) grund.rita();
  };
  try {
    studio = skapaStudio(grund.ritare, grund.scen, NIVAER[val.niva].skugga);
    bakgrund = skapaBakgrund(grund.scen, studio);
    const { bakgrund: forst } = val.scen;
    if (forst.slag === 'rum') {
      // Studion syns tills bilden finns, och är kvar om den inte går att visa.
      void bakgrund.byt({ slag: 'studio' });
      visaBakgrund(bakgrund.byt(forst, val.filer.bakgrund)).catch(() => {});
    } else void bakgrund.byt(forst);
  } catch (fel) {
    studio?.slapp();
    grund.stang();
    throw fel;
  }

  let bord = val.scen.bord;
  let bordet: Awaited<ReturnType<typeof laddaBord>> | null = null;
  let stangd = false;
  /** Stoppar det som hämtas när scenen stängs, så att den som väntar får svar genast. */
  const stangning = new AbortController();

  let sparad: Bordsbild | null = null;
  const tillbehor = skapaTillbehor(grund.scen);
  let sparadeTillbehor: Tillbehorsval | null = null;
  let kortbild: ReturnType<typeof ritaKortbild> | null = null;
  let kortlager: ReturnType<typeof skapaKortlager> | null = null;
  /** Den senaste bilden, utan kortet som dockan håller i. */
  let ligger: Bordsbild = { kort: [] };
  const visaKort = (bild: Bordsbild): void => {
    // Ett bord som aldrig får kort tar inget minne för dem.
    if (!kortlager && bild.kort.length + (bild.losa?.length ?? 0) > 0) {
      kortbild = ritaKortbild();
      kortlager = skapaKortlager(grund.scen, kortbild);
    }
    kortlager?.lagg(bild);
    ligger = bild;
  };

  const klar = laddaBord(grund.scen, val.filer.bord, bord, stangning.signal).then((del) => {
    if (stangd) {
      del.slapp();
      throw new Error('Scenen stängdes innan bordet var klart.');
    }
    bordet = del;
    // Bordet kan ha bytts medan filen hämtades.
    if (bord !== val.scen.bord) del.byt(bord);
    if (sparad) visaKort(sparad);
    sparad = null;
    tillbehor.byt(sparadeTillbehor);
    grund.nySkugga();
    grund.rita();
  });

  let dockan: Docka | null = null;
  /** Dockans förlopp, för posen. Den som har dockan når den inte. */
  let dockans: Dockspelare | null = null;
  /** Den egna modellen som provas. Den och dockan står aldrig framme samtidigt. */
  let modellen: Modell | null = null;
  /**
   * Laddar en del som bara finns en gång i scenen. Har scenen stängts, eller har någon valt en annan, släpps den igen och löftet nekas.
   * Valen räknas, så att en del som laddas långsamt inte ersätter en senare.
   */
  const skapaHamtning = (avbruten: string, ersatt: string) => {
    let varv = 0;
    return async <T extends Scendel>(avbryt: AbortSignal | undefined, ladda: (stopp: AbortSignal) => Promise<T>): Promise<T> => {
      const mitt = ++varv;
      let del: T;
      try {
        del = await ladda(avbryt ? AbortSignal.any([stangning.signal, avbryt]) : stangning.signal);
      } catch (fel) {
        throw avbryt?.aborted ? new Error(avbruten) : fel;
      }
      if (stangd || mitt !== varv || avbryt?.aborted) {
        del.slapp();
        throw new Error(stangd ? 'Scenen stängdes innan allt var hämtat.' : avbryt?.aborted ? avbruten : ersatt);
      }
      return del;
    };
  };
  const hamtaDealer = skapaHamtning('Dealern avbröts innan den var klar.', 'En annan docka ställdes fram.');
  const hamtaBord = skapaHamtning('Bordet avbröts innan det var klart.', 'Ett annat bord ställdes fram.');
  /** Spelarens sida når aldrig det som läser en egen fil, och hämtar det därför aldrig. */
  const ingenKod = (fel: unknown): never => {
    throw new Error('Det som visar filen gick inte att hämta. Ladda om sidan och försök igen.', { cause: fel });
  };
  const ritaOm = (): void => {
    grund.nySkugga();
    grund.rita();
  };
  const stallFram = async ({ fil, vila, avbryt }: Dockval): Promise<Docka> => {
    const figur = await hamtaDealer(avbryt, (stopp) => laddaDocka(grund.scen, fil, stopp));
    const fore = ligger;
    visaKort(PROVKORT);
    grund.rita();
    visaKort(fore);
    const bordetNu: Dockbord = {
      ligger: () => ligger,
      prova: placera,
      visa(bild, hand) {
        if (bild) {
          const kortet = hand && overKorten(hand, placera({ kort: bild.kort }));
          visaKort(kortet ? { ...bild, losa: [...(bild.losa ?? []), kortet] } : bild);
          ligger = bild;
        }
        grund.nySkugga();
        grund.rita();
      },
    };
    let spelare: Dockspelare;
    try {
      spelare = skapaDockspelare(figur, vila, bordetNu, val.niva === 'enkel' ? GLESAST : 0);
    } catch (fel) {
      figur.slapp();
      grund.rita();
      throw fel;
    }
    // Först nu, så att den förra dockan står kvar om den nya inte går att ställa fram.
    dockan?.stang();
    modellen?.stang();

    let nasta: number | null = null;
    /** Slingan går bara medan hon rör sig. */
    const starta = (): void => {
      if (nasta === null && spelare.gar()) nasta = webb.requestAnimationFrame(slinga);
    };
    const slinga = (nu: number): void => {
      nasta = null;
      spelare.tick(nu);
      starta();
    };
    const { tick: _tick, gar: _gar, visaPose: _visaPose, pose: _pose, ...styrning } = spelare;
    const denna: Docka = {
      ...styrning,
      spela(led, spelval) {
        spelare.spela(led, spelval);
        starta();
      },
      fortsatt() {
        spelare.fortsatt();
        starta();
      },
      punkt: figur.punkt,
      handhojd: figur.handhojd,
      stang() {
        if (dockan !== denna) return;
        [dockan, dockans] = [null, null];
        if (nasta !== null) webb.cancelAnimationFrame(nasta);
        spelare.stang();
        figur.slapp();
        grund.nySkugga();
        grund.rita();
      },
    };
    [dockan, dockans] = [denna, spelare];
    return denna;
  };

  const stallModell = async ({ fil, spela, avbryt }: Modellval): Promise<Modell> => {
    const figur = await hamtaDealer(avbryt, async (stopp) => {
      const { laddaModell } = await import('./egen-modell.ts').catch(ingenKod);
      return laddaModell(grund.scen, fil, stopp);
    });
    const rorSig = spela && figur.rorelser > 0;
    try {
      // Från den första rutan, så att grundläget aldrig syns först.
      if (rorSig) figur.tick(0);
      // Ritas en gång medan den förra står kvar. Går det inte är den förra orörd.
      figur.visa();
      ritaOm();
    } catch (fel) {
      figur.slapp();
      ritaOm();
      throw new Error('Filen går inte att visa.', { cause: fel });
    }
    dockan?.stang();
    modellen?.stang();

    let nasta: number | null = null;
    let fore: number | null = null;
    const slinga = (nu: number): void => {
      const sedan = nu - (fore ?? nu);
      if (fore === null || val.niva !== 'enkel' || sedan >= GLESAST) {
        fore = nu;
        // En flik som har varit dold ska inte hoppa fram i rörelsen.
        figur.tick(Math.min(sedan, LANGSTA_STEG) / 1000);
        ritaOm();
      }
      nasta = webb.requestAnimationFrame(slinga);
    };
    const denna: Modell = {
      hojd: figur.hojd,
      rorelser: figur.rorelser,
      stang() {
        if (modellen !== denna) return;
        modellen = null;
        if (nasta !== null) webb.cancelAnimationFrame(nasta);
        figur.slapp();
        ritaOm();
      },
    };
    modellen = denna;
    // En modell som står stilla ritar inga nya bilder.
    if (rorSig) nasta = webb.requestAnimationFrame(slinga);
    return denna;
  };

  /** Det egna bordet som provas. Det vanliga är då dolt, och färgas ändå, så att det stämmer när det kommer tillbaka. */
  let egetBordet: Bordsdel | null = null;
  const stallBord = async ({ fil, plats, avbryt }: Egetbordsval): Promise<Egetbord> => {
    const nytt = await hamtaBord(avbryt, async (stopp) => {
      const { laddaEgetBord } = await import('./eget-bord.ts').catch(ingenKod);
      return laddaEgetBord(grund.scen, fil, plats, bord, stopp);
    });
    const forra = egetBordet ?? bordet!;
    try {
      // Bordet kan ha bytts medan filen lästes.
      nytt.byt(bord);
      nytt.visa(true);
      forra.visa(false);
      ritaOm();
    } catch (fel) {
      nytt.slapp();
      forra.visa(true);
      ritaOm();
      throw new Error('Filen går inte att visa.', { cause: fel });
    }
    egetBordet?.slapp();
    egetBordet = nytt;
    return {
      fargas: nytt.fargas,
      stang() {
        if (egetBordet !== nytt) return;
        egetBordet = null;
        nytt.slapp();
        bordet?.visa(true);
        ritaOm();
      },
    };
  };

  let filmen: Film | null = null;
  /** Stoppar filmen som går. Bilden ligger kvar tills nästa film har visat sin första, så att dealern inte blinkar mellan två. */
  let lamnaFilmen = (): void => {};
  /** Ytan med filmbilden som syns. */
  let filmbild: ReturnType<typeof skapaFilmyta> | null = null;
  const slappFilmbilden = (): void => {
    filmbild?.slapp();
    filmbild = null;
  };
  const stangFilmen = (): void => {
    lamnaFilmen();
    slappFilmbilden();
    grund.rita();
  };
  const startaFilm = ({ led, huvud, kort, klar: vidSlutet }: Filmval): Film => {
    kravLed(led);
    const filmyta = skapaFilmyta(grund.scen, MATT.kamera);
    const huvuden = [huvud(), huvud()] as const;
    /** Varje film mäts en gång. En film utan grönt visas inte, och mäts igen nästa gång: bilden kan ha varit tom. */
    const matta = new Map<string, Gronmatt>();
    let lagda: Bordsbild | null = null;
    const spelare = skapaFilmspelare(led, huvuden, {
      framme(nr, klipp) {
        const { bild } = huvuden[nr];
        const mask = klipp.genomskinlighet === 'mask';
        const gront = mask ? null : (matta.get(klipp.adress) ?? matGront(lasPunkter(bild)));
        if (!gront && !mask) return false;
        if (gront) matta.set(klipp.adress, gront);
        filmyta.forbered(nr, bild, klipp, gront);
        return true;
      },
      visa(nr, ledet, ruta) {
        if (nr !== null) {
          filmyta.visa(nr);
          if (filmbild !== filmyta) slappFilmbilden();
          filmbild = filmyta;
        }
        const forst = lagda === null;
        if (forst) {
          visaKort(PROVKORT);
          grund.nySkugga();
          grund.rita();
        }
        const bild = kort(ledet, ruta, nr !== null);
        const nya = bild !== lagda;
        if (nya) {
          lagda = bild;
          visaKort(bild);
          grund.nySkugga();
        }
        if (nya || nr !== null) grund.rita();
      },
      klar: () => vidSlutet?.(),
    });

    let nasta: number | null = null;
    const slinga = (nu: number): void => {
      nasta = spelare.gar() ? webb.requestAnimationFrame(slinga) : null;
      spelare.tick(nu);
    };
    lamnaFilmen = () => {
      if (nasta !== null) webb.cancelAnimationFrame(nasta);
      spelare.stang();
      if (filmbild !== filmyta) filmyta.slapp();
    };
    const redo = Promise.resolve(spelare.forbered());
    const film: Film = {
      redo,
      spela() {
        // Samma klocka som bildernas.
        spelare.spela(performance.now());
        if (nasta === null && spelare.gar()) nasta = webb.requestAnimationFrame(slinga);
      },
      stall: spelare.stall,
      stang() {
        if (filmen !== film) return;
        filmen = null;
        stangFilmen();
      },
    };
    filmen = film;
    return film;
  };

  return {
    klar,
    bytBord(nytt) {
      kravForm(nytt);
      if (stangd) return;
      bord = nytt;
      bordet?.byt(nytt);
      egetBordet?.byt(nytt);
      grund.rita();
    },
    bytBakgrund(visning, bild) {
      if (stangd) return Promise.resolve();
      const klart = bakgrund.byt(visning, bild);
      if (visning.slag !== 'rum') grund.rita();
      return visaBakgrund(klart);
    },
    lagg(bild) {
      if (stangd) return;
      if (!bordet) {
        // Prövas redan nu, så att felet kommer till den som skickade bilden.
        placera(bild);
        sparad = bild;
        return;
      }
      visaKort(bild);
      grund.nySkugga();
      grund.rita();
    },
    vidPlatser(cb) {
      lyssnare.add(cb);
      const nu = platser();
      if (nu.length > 0) cb(nu);
      return () => lyssnare.delete(cb);
    },
    rita: grund.rita,
    minne: grund.minne,
    film(filmval) {
      if (stangd || !bordet) throw new Error('Filmen kan inte starta förrän bordet är klart.');
      if (filmen) lamnaFilmen();
      filmen = null;
      try {
        return startaFilm(filmval);
      } catch (fel) {
        stangFilmen();
        throw fel;
      }
    },
    async docka(dockval) {
      if (stangd || !bordet) throw new Error('Dealern kan inte ställas fram förrän bordet är klart.');
      return stallFram(dockval);
    },
    async modell(modellval) {
      if (stangd || !bordet) throw new Error('Dealern kan inte ställas fram förrän bordet är klart.');
      return stallModell(modellval);
    },
    async egetBord(bordsval) {
      if (stangd || !bordet) throw new Error('Ett eget bord går inte att visa förrän bordet är klart.');
      return stallBord(bordsval);
    },
    ritning: grund.ritning,
    bytTillbehor(nya) {
      if (stangd) return;
      if (!bordet) {
        // Skon och slasken visas med bordet, aldrig före.
        sparadeTillbehor = nya;
        return;
      }
      tillbehor.byt(nya);
      grund.nySkugga();
      grund.rita();
    },
    visaPose(pose) {
      if (stangd) return;
      if (!dockans) throw new Error('Ingen dealer står vid bordet, så posen går inte att visa.');
      dockans.visaPose(pose);
    },
    punkt(del, sida) {
      const yta = grund.matt();
      if (!yta || !dockan) return null;
      const punkt = del === 'blick' ? dockans?.pose()?.blick : sida && dockan.punkt(POSELEDER[del][sida]);
      return punkt ? skarmpunkt(punkt, yta, MATT.kamera) : null;
    },
    stillbild: async (matt) => (stangd || !bordet ? null : taStillbild(grund, MATT.kamera, matt)),
    narbilder: grund.narbilder,
    stang() {
      if (stangd) return;
      filmen?.stang();
      dockan?.stang();
      modellen?.stang();
      egetBordet?.slapp();
      egetBordet = null;
      stangd = true;
      lyssnare.clear();
      // Den som stänger väntar inte längre på bordet, så nekandet ska inte bli ett fel som ingen fångar.
      klar.catch(() => {});
      stangning.abort(new Error('Scenen stängdes innan allt var hämtat.'));
      kortlager?.slapp();
      kortbild?.dispose();
      bordet?.slapp();
      tillbehor.slapp();
      bakgrund.slapp();
      studio.slapp();
      grund.stang();
    },
  };
}
