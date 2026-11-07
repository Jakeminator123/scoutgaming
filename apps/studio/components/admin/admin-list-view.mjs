// Vylogik som nya Admins listor delar: bildadresser, namn och dealernas uppmätta underlag. Inga anrop här.
import { backgroundFitsBand, SCENE_STANDARD } from '../../../../packages/presentation/contracts/scene-standard.mjs';

const STUDIO = '/studio';

/** Admin ligger alltid under /studio; gamla Admins vylogik ger adressen utan den. */
export const studioPath = path => path.startsWith(`${STUDIO}/`) ? path : STUDIO + path;

/** Bilden i kortstorlek för en fil i materialbiblioteket (lib/admin-media-response.mjs). */
export const layerAssetImage = id => `${STUDIO}/api/layer-assets/${encodeURIComponent(id)}/preview`;

export const isImage = asset => String(asset?.contentType ?? '').startsWith('image/');

// En bakgrundsbild ska vara minst spelbildens 1920 × 1080 (16:9, 4:3-ramen eller ett bredare panorama, scene-standard.mjs);
// en mindre bild blir suddig i spelet. Den visas med etiketten i stället för att filtreras bort tyst.
export { backgroundFitsBand };
export const SMALL_BACKGROUND = `Avviker: för liten (minst ${SCENE_STANDARD.frame.band.width} × ${SCENE_STANDARD.frame.band.height})`;
/** Etiketten för en bakgrundsbild som är för liten, annars null. Filmer och andra roller bedöms inte här. */
export const backgroundSizeGap = row => isImage(row) && row.role === 'background' && !backgroundFitsBand(row) ? SMALL_BACKGROUND : null;

export const byName = (a, b) => a.name.localeCompare(b.name, 'sv');

/** Sparade namn kan bära standardens beteckning ("Kevin V3 · stabil vila"); den visas inte i Admin. */
export const displayName = (value, fallback = '') => String(value ?? '').replace(/\s*\bV[23]\b\s*/gi, ' ')
  .replace(/^[\s·|–—-]+|[\s·|–—-]+$/g, '').replace(/\s{2,}/g, ' ') || fallback;

/** "Spelbord: A, B, C och 2 till", eller att inget spelbord använder det. */
export function tablesText(names) {
  if (!names.length) return 'Inget spelbord';
  return `Spelbord: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` och ${names.length - 3} till` : ''}`;
}

/** Dealernas uppmätta scener och material ur deras profiler. En trasig profil hör till `failed`, inte till sidans fel. */
export function dealerStudioStates(dealers, profiles, validate) {
  const saved = new Map(profiles.map(row => [row.dealerId, row.profile])), states = [], failed = [];
  for (const { id, label } of dealers) {
    try {
      const profile = validate(saved.get(id) ?? {});
      states.push({ dealer: { id, label }, versions: profile.studioVersions ?? [], materials: profile.studioMaterials ?? [] });
    } catch { failed.push({ id, label }); }
  }
  return { states, failed };
}
