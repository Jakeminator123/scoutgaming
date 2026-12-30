// Dörren: bordet med bakgrund och kort, ritat på en yta som sidan äger. Se LAS-MIG.md.
import type { Bord, Plats } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { PLATSVERSION } from '@scout/innehall-bord/platser';
import { skapaBakgrund } from './bakgrund.ts';
import { laddaBord } from './bord.ts';
import { ritaKortbild } from './kortbild.ts';
import { placera, skapaKortlager } from './kortlager.ts';
import { tillSkarm } from './platser.ts';
import { NIVAER, skapaGrund } from './scen.ts';
import { skapaStudio } from './studio.ts';
import type { Bordsbild, Platspunkt, Uppspelare, Uppspelarval } from './typer.ts';

export type { Bordsbild, Bordskort, Kortmotiv, Lostkort, Niva, Platspunkt, Rityta, Uppspelare, Uppspelarval } from './typer.ts';
export { insamling, vandning } from './kortbana.ts';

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
    stang() {
      if (stangd) return;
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
