// V3-manifest för v6-materialen med studions egen kod (apps/studio/lib/v3: mätning ur filens bytes, produktens kontrakt
// media-standard-v3.mjs) och bordets placering för Standard 2 (filmbanken kevin-astrid2-99d6447b). Placeringen utgår från
// bord A:s Standard 2-placering och flyttar dealern lodrätt så att dealerplanets rad 737 (relingens överkant i filmen)
// möter bordets kontur i dealerns mittkolumn, i båda layouterna. Ett förslag: method "förslag", ingen visuell acceptans.
import { buildManifestV3, checkManifestV3 } from '../../../apps/studio/lib/v3/manifest.mjs';
import { measureFile } from '../../../apps/studio/lib/v3/measure.mjs';
import { validateMediaStandardV3 } from '../../../packages/presentation/contracts/media-standard-v3.mjs';
import { TABLE_STANDARD } from '../../../packages/presentation/contracts/table-standard.mjs';
import { glapp } from './kontroll.mjs';

export const FILMBANK = 'kevin-astrid2-99d6447b';
const r6 = v => Math.round(v * 1e6) / 1e6;
const LAYOUTS = ['desktop', 'mobile'];

/**
 * Placeringen med dealerns y satt så att glappet (konturens rad minus kroppens nederkant, rad rail) i mittkolumnen blir 0.
 * base: en placering (bord A:s Standard 2), contour: bordets kontur i bråk, tableSize: {width, height}.
 * Returnerar {placement, flytt: {desktop, mobile} i bandets px, glapp: {desktop, mobile} efter flytten}.
 */
export function passaPlacering(base, { contour = TABLE_STANDARD.contour, tableSize, rail = TABLE_STANDARD.rail.row, measuredAt, note }) {
  const placement = structuredClone(base), flytt = {}, efter = {};
  for (const layout of LAYOUTS) {
    const fore = glapp({ contour, placement, layout, tableSize, rail });
    const band = fore.planer.band[1];
    placement[layout].dealer.y = r6(placement[layout].dealer.y + fore.glappPx / band);
    const g = glapp({ contour, placement, layout, tableSize, rail });
    flytt[layout] = Math.round(fore.glappPx * 100) / 100; efter[layout] = Math.round(g.glappPx * 1000) / 1000;
  }
  placement.filmBank = FILMBANK; placement.method = 'förslag'; placement.measuredAt = measuredAt;
  if (note) placement.note = note; else delete placement.note;
  return { placement, flytt, glapp: efter };
}

/** Manifestet för en fil: mätt ur filen, giltigt V3, med placements för bord. Kastar om kontrollen underkänner något. */
export async function manifestFor(file, { kind, assetVersion, recipeId, sourceSha256, placements, ffprobe }) {
  const { measured } = await measureFile(file, { ffprobe });
  const built = buildManifestV3({ kind, measured, assetVersion, provenance: { recipeId, recipeVersion: 1, ...(sourceSha256 ? { sourceSha256 } : {}) } });
  const manifest = validateMediaStandardV3(placements ? { ...built, placements } : built);
  const check = checkManifestV3(manifest, measured, placements ? { filmBank: FILMBANK, filmBankLabel: 'Standard 2' } : {});
  const failed = check.checks.filter(row => row.status === 'failed');
  if (failed.length) throw new Error(`${file}: V3-kontrollen underkände ${failed.map(row => row.id).join(', ')}`);
  return { manifest, check: check.checks.map(row => `${row.id}:${row.status}`) };
}
