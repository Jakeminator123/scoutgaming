// Dörren: bordet med bakgrund, ritat på en yta som sidan äger. Se LAS-MIG.md.
import type { Bord, Plats } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { skapaBakgrund } from './bakgrund.ts';
import { laddaBord } from './bord.ts';
import { tillSkarm } from './platser.ts';
import { NIVAER, skapaGrund } from './scen.ts';
import { skapaStudio } from './studio.ts';
import type { Platspunkt, Uppspelare, Uppspelarval } from './typer.ts';

export type { Niva, Platspunkt, Rityta, Uppspelare, Uppspelarval } from './typer.ts';

function kravForm({ namn, form }: Bord): void {
  if (form !== MATT.form) throw new Error(`Bordet ${namn} har formen ${form}, och scenen är byggd för formen ${MATT.form}.`);
}

/** Kastar ett fel som går att visa om webbläsaren saknar 3D eller om scenen inte går att visa. Då är inget kvar att stänga. */
export function skapaUppspelare(val: Uppspelarval): Uppspelare {
  kravForm(val.scen.bord);
  if (val.scen.mattversion !== MATT.version) {
    throw new Error(`Scenen är gjord för måtten ${val.scen.mattversion}, och här gäller ${MATT.version}.`);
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
  const klar = laddaBord(grund.scen, val.filer.bord, bord).then((del) => {
    if (stangd) {
      del.slapp();
      throw new Error('Scenen stängdes innan bordet var klart.');
    }
    bordet = del;
    // Bordet kan ha bytts medan filen hämtades.
    if (bord !== val.scen.bord) del.byt(bord);
    grund.nySkugga();
    grund.rita();
  });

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
    vidPlatser(cb) {
      lyssnare.add(cb);
      const nu = platser();
      if (nu.length > 0) cb(nu);
      return () => lyssnare.delete(cb);
    },
    rita: grund.rita,
    minne: grund.minne,
    stang() {
      if (stangd) return;
      stangd = true;
      lyssnare.clear();
      // Den som stänger väntar inte längre på bordet, så nekandet ska inte bli ett fel som ingen fångar.
      klar.catch(() => {});
      bordet?.slapp();
      studio.slapp();
      grund.stang();
    },
  };
}
