// En film som ritas i stället för att hämtas: en form som rör sig med rutan, på grönt eller med en mask under bilden. Med den
// startar scenen utan paketet.
import type { Filmhuvud } from '@scout/visning-scen3d';
import { fonster } from './webbtyper.ts';

const [BREDD, HOJD] = [192, 108];

/** Formens plats i rutan, i andelar av bilden från övre vänstra hörnet. Den går fram och tillbaka ovanför bordet. */
export function formen(ruta: number): { readonly x: number; readonly y: number; readonly bredd: number; readonly hojd: number } {
  const vag = (ruta % 120) / 60;
  return { x: 0.25 + 0.35 * (vag < 1 ? vag : 2 - vag), y: 0.05, bredd: 0.15, hojd: 0.35 };
}

/** Eget grönt för varje film, räknat ur adressen. */
function gront(adress: string): string {
  let tal = 7;
  for (const tecken of adress) tal = (tal * 31 + tecken.charCodeAt(0)) % 9973;
  return `rgb(${20 + (tal % 40)}, ${150 + (tal % 90)}, ${30 + (tal % 35)})`;
}

export function ritadFilm(): Filmhuvud {
  const duk = fonster.document.createElement('canvas');
  duk.width = BREDD;
  duk.height = HOJD;
  const pensel = duk.getContext('2d', { willReadFrequently: true });
  if (!pensel) throw new Error('Webbläsaren kan inte rita.');

  let farg = '';
  let mask = false;
  let takt = 1;
  /** Rutan där bilden står, eller där den började gå. */
  let fran: number | null = null;
  let sedan: number | null = null;
  let ritad = -1;
  const rutan = (): number | null => {
    if (fran === null || sedan === null) return fran;
    return fran + Math.floor(((performance.now() - sedan) / 1000) * takt);
  };
  const rita = (ruta: number): void => {
    if (ruta === ritad) return;
    ritad = ruta;
    pensel.fillStyle = farg;
    pensel.fillRect(0, 0, BREDD, HOJD);
    const { x, y, bredd, hojd } = formen(ruta);
    pensel.fillStyle = 'rgb(205, 190, 200)';
    pensel.fillRect(x * BREDD, y * HOJD, bredd * BREDD, hojd * HOJD);
    if (!mask) return;
    pensel.fillStyle = 'black';
    pensel.fillRect(0, HOJD, BREDD, HOJD);
    pensel.fillStyle = 'white';
    pensel.fillRect(x * BREDD, (1 + y) * HOJD, bredd * BREDD, hojd * HOJD);
  };

  return {
    bild: duk,
    ladda(klipp, ruta) {
      mask = klipp.genomskinlighet === 'mask';
      farg = mask ? 'black' : gront(klipp.adress);
      duk.height = mask ? 2 * HOJD : HOJD;
      takt = klipp.bilderPerSekund;
      fran = ruta;
      sedan = null;
      ritad = -1;
      rita(ruta);
    },
    spela() {
      sedan = performance.now();
    },
    stanna() {
      fran = rutan();
      sedan = null;
    },
    ruta() {
      const ruta = rutan();
      if (ruta !== null) rita(ruta);
      return ruta;
    },
    slapp() {
      fran = null;
      sedan = null;
    },
  };
}
