// Dörren: bordet med bakgrund, kort och film, ritat på en yta som sidan äger. Se LAS-MIG.md.
import type { Bord, Plats } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import { skapaBakgrund } from './bakgrund.ts';
import { laddaBord } from './bord.ts';
import { lasPunkter } from './filmkalla.ts';
import { kravLed, skapaFilmspelare } from './filmspelare.ts';
import { skapaFilmyta } from './filmyta.ts';
import { ritaKortbild } from './kortbild.ts';
import { placera, skapaKortlager } from './kortlager.ts';
import { matGront } from './nyckel.ts';
import { tillSkarm } from './platser.ts';
import { NIVAER, skapaGrund } from './scen.ts';
import { skapaStudio } from './studio.ts';
import { type Bordsbild, type Film, type Filmval, type Gronmatt, type Platspunkt, type Uppspelare, type Uppspelarval, webb } from './typer.ts';

export type {
  Bordsbild,
  Bordskort,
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
} from './typer.ts';
export { videohuvud } from './filmkalla.ts';
export { insamling, vandning } from './kortbana.ts';
export { matGront, TOLERANS } from './nyckel.ts';

/** Läggs en gång före filmens start, så att det första kortet inte får bilden att hacka. */
const PROVKORT: Bordsbild = { kort: [{ id: 'DC1', motiv: null }] };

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
  try {
    studio = skapaStudio(grund.ritare, grund.scen, NIVAER[val.niva].skugga);
    bakgrund = skapaBakgrund(grund.scen, studio);
    bakgrund.byt(val.scen.bakgrund);
  } catch (fel) {
    studio?.slapp();
    grund.stang();
    throw fel;
  }

  let bord = val.scen.bord;
  let bordet: Awaited<ReturnType<typeof laddaBord>> | null = null;
  let stangd = false;

  let sparad: Bordsbild | null = null;
  let kortbild: ReturnType<typeof ritaKortbild> | null = null;
  let kortlager: ReturnType<typeof skapaKortlager> | null = null;
  const visaKort = (bild: Bordsbild): void => {
    // Ett bord som aldrig får kort tar inget minne för dem.
    if (!kortlager && bild.kort.length + (bild.losa?.length ?? 0) > 0) {
      kortbild = ritaKortbild();
      kortlager = skapaKortlager(grund.scen, kortbild);
    }
    kortlager?.lagg(bild);
  };

  const klar = laddaBord(grund.scen, val.filer.bord, bord).then((del) => {
    if (stangd) {
      del.slapp();
      throw new Error('Scenen stängdes innan bordet var klart.');
    }
    bordet = del;
    // Bordet kan ha bytts medan filen hämtades.
    if (bord !== val.scen.bord) del.byt(bord);
    if (sparad) visaKort(sparad);
    sparad = null;
    grund.nySkugga();
    grund.rita();
  });

  let filmen: Film | null = null;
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
        const gront = matta.get(klipp.adress) ?? matGront(lasPunkter(bild));
        if (!gront) return false;
        matta.set(klipp.adress, gront);
        filmyta.forbered(nr, bild, klipp, gront);
        return true;
      },
      visa(nr, ledet, ruta) {
        if (nr !== null) filmyta.visa(nr);
        const forst = lagda === null;
        if (forst) {
          visaKort(PROVKORT);
          grund.nySkugga();
          grund.rita();
        }
        const bild = kort(ledet, ruta);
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
    const slapp = (): void => {
      if (nasta !== null) webb.cancelAnimationFrame(nasta);
      spelare.stang();
      filmyta.slapp();
      grund.rita();
    };
    let redo: Promise<void>;
    try {
      redo = Promise.resolve(spelare.forbered());
    } catch (fel) {
      slapp();
      throw fel;
    }
    const film: Film = {
      redo,
      spela() {
        spelare.spela();
        if (nasta === null && spelare.gar()) nasta = webb.requestAnimationFrame(slinga);
      },
      stall: spelare.stall,
      stang() {
        if (filmen !== film) return;
        filmen = null;
        slapp();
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
      grund.rita();
    },
    bytBakgrund(visning) {
      if (stangd) return;
      bakgrund.byt(visning);
      grund.rita();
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
      filmen?.stang();
      return startaFilm(filmval);
    },
    stang() {
      if (stangd) return;
      filmen?.stang();
      stangd = true;
      lyssnare.clear();
      // Den som stänger väntar inte längre på bordet, så nekandet ska inte bli ett fel som ingen fångar.
      klar.catch(() => {});
      kortlager?.slapp();
      kortbild?.dispose();
      bordet?.slapp();
      studio.slapp();
      grund.stang();
    },
  };
}
