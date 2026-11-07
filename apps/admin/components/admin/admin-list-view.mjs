// Vylogik som nya Admins listor delar: bildadresser, namn och dealernas uppmätta underlag. Inga anrop här.
const STUDIO = '/admin-app';

/** Admin ligger alltid under /admin-app; gamla Admins vylogik ger adressen utan den. */
export const studioPath = path => path.startsWith(`${STUDIO}/`) ? path : STUDIO + path;

/** Bilden i kortstorlek för en fil i materialbiblioteket (lib/admin-media-response.mjs). */
export const layerAssetImage = id => `${STUDIO}/api/layer-assets/${encodeURIComponent(id)}/preview`;

export const isImage = asset => String(asset?.contentType ?? '').startsWith('image/');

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
