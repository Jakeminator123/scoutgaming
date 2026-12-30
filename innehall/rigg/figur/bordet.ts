// Bordets mått med de namn som de speglade filerna läser. Filen är skriven för hand och ersätter två filer i games,
// standarden/space.ts och standarden/table-live.ts. Bara de fält som läses finns här.
//
// Talen kommer ur @scout/innehall-bord, så att bordet har ett enda ställe för sina mått. Två tal är riggens egna och står
// här: SITS_OVER_GOLVET och AXLARNAS_MITT. prov/gor-facit.ts jämför dem med games.
//
// Meter. x går mot bildens höger (dealerns vänster), y upp från filten och z mot spelarna.
import { skomynning } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';

export type Vec3 = [number, number, number];

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Vec3): Vec3 => mul(a, 1 / (length(a) || 1));

/** Sitsens höjd över golvet. Den hör till hur figuren sitter, inte till bordet. */
const SITS_OVER_GOLVET = 0.67;
/** Punkten mitt emellan axlarna, som medelvärde av de mätningar som ligger bakom games grunddocka. */
const AXLARNAS_MITT: Vec3 = [0.0395, 0.314, -1.738];

const { kort, kamera, filt, sarg, golv } = MATT;

export const CARD = { width: kort.bredd, height: kort.hojd, thickness: kort.tjocklek, corner: kort.horn };

export const LIVE_CAMERA = { height: kamera.hojd };

export const LIVE = {
  /** En punkt på filtens raka kant mot dealern. */
  edge: [0, 0, filt.bakkant] as Vec3,
  felt: { centre: [...filt.mitt] as Vec3, radius: filt.radie, edgeZ: filt.bakkant, widthAtEdge: filt.bredd },
  rail: { width: sarg.bredd, above: sarg.over },
  // doll.ts räknar medelvärdet över alla poster i `styles`. Här finns bara en, och den är redan medelvärdet.
  dealer: { styles: { medel: { shouldersMiddle: AXLARNAS_MITT } } },
  floor: { feltOverFloor: golv.underFilten, seatOverFloor: SITS_OVER_GOLVET },
};

/** Nästa kort i skon: dess mitt, långsidans och kortsidans riktning, och riktningen rakt ut ur skon. */
export function liveShoeCard(): { centre: Vec3; long: Vec3; short: Vec3; out: Vec3 } {
  const { mitt, lang, kort: kortsida, ut } = skomynning(MATT);
  return { centre: [...mitt], long: [...lang], short: [...kortsida], out: [...ut] };
}
