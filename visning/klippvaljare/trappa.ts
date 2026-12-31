// Reservtrappan när ett klipp saknas: närmaste variant, sedan ett kast, sist kortet lagt direkt. Och kortets bana i kastet.
// Ren räkning: varken three eller tid. Den som spelar skickar in andelen.
import type { Fyrhorning, KortId, Punkt } from '@scout/innehall-bord/format';
import { kortHorn, skomynning } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import type { Klipprad, Valt } from './valjare.ts';

export type Trappsteg = 'klipp' | 'variant' | 'kast' | 'direkt';

/** Så länge glider ett kastat kort, i ms. */
export const KAST_MS = 600;

/** Hur momentet löses. `kvarMs` är tiden till dess kortet ska ligga på bordet. Farten i ett klipp räknas av den som lägger tidslinjen. */
export function trappsteg({ klipp, variant }: Valt<Klipprad>, kvarMs: number): Trappsteg {
  if (klipp) return variant ? 'variant' : 'klipp';
  return kvarMs >= KAST_MS ? 'kast' : 'direkt';
}

const GRAD = Math.PI / 180;
const mellan = (a: Punkt, b: Punkt, andel: number): Punkt => [a[0] + (b[0] - a[0]) * andel, a[1] + (b[1] - a[1]) * andel, a[2] + (b[2] - a[2]) * andel];
const skalar = (a: Punkt, b: Punkt): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const kryss = (a: Punkt, b: Punkt): Punkt => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const langd1 = (a: Punkt): Punkt => {
  const langd = Math.hypot(...a);
  return [a[0] / langd, a[1] / langd, a[2] / langd];
};

/**
 * Kortets hörn i `kortHorn`:s ordning, sett på framsidan. Andel 0 är nästa kort i skons mynning och 1 är exakt platsen. Kortet
 * är stelt hela vägen och går aldrig under filten.
 */
export function kastbana(id: KortId, andel: number): Fyrhorning {
  const plats = kortplats(id);
  if (andel >= 1) return kortHorn(plats) as Fyrhorning;
  const nu = Math.max(0, andel);
  // Mjukt slut: kortet bromsar in mot platsen.
  const vagen = nu * (2 - nu);
  const sko = skomynning(MATT);
  const langs: Punkt = [Math.sin(plats.vridning * GRAD), 0, Math.cos(plats.vridning * GRAD)];
  // Kortet är likadant åt båda hållen, så det vrider sig den närmaste vägen.
  const fran: Punkt = skalar(sko.lang, langs) < 0 ? [-sko.lang[0], -sko.lang[1], -sko.lang[2]] : sko.lang;
  const lang = langd1(mellan(fran, langs, vagen));
  const lutad = mellan(sko.ut, [0, 1, 0], vagen);
  const upp = langd1(mellan(lutad, [lutad[0] - lang[0], lutad[1] - lang[1], lutad[2] - lang[2]], skalar(lutad, lang)));
  const tvars = kryss(upp, lang);
  const mitt = mellan(sko.mitt, plats.mitt, vagen);
  const skala = 1 + (plats.skala - 1) * vagen;
  const horn = (sida: number, langd: number): Punkt => {
    const [b, h] = [(sida * MATT.kort.bredd * skala) / 2, (langd * MATT.kort.hojd * skala) / 2];
    return [mitt[0] + tvars[0] * b + lang[0] * h, mitt[1] + tvars[1] * b + lang[1] * h, mitt[2] + tvars[2] * b + lang[2] * h];
  };
  const alla: Fyrhorning = [horn(-1, 1), horn(1, 1), horn(1, -1), horn(-1, -1)];
  const mer = Math.max(0, -Math.min(...alla.map(([, y]) => y)));
  const upplyft = ([x, y, z]: Punkt): Punkt => [x, y + mer, z];
  return [upplyft(alla[0]), upplyft(alla[1]), upplyft(alla[2]), upplyft(alla[3])];
}
