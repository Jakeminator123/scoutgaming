// Material i nya Admin: filtren och korten. Uppmätt material sparas per dealer, äldre ligger i biblioteket.
import { materialHref } from '../../../../packages/navigation/admin-navigation.mjs';
import { v3Materials } from '../../client/admin/lib/scenes/v3-environments.mjs';
import { byName, displayName, isImage, layerAssetImage, studioPath } from './admin-list-view.mjs';
import { ADMIN_BASE } from './admin-menu.mjs';

export const materialFilters = Object.freeze([
  { id: 'bakgrund', label: 'Bakgrund', role: 'background', oldFilter: 'bakgrund', none: 'Inga bakgrunder än' },
  { id: 'bord', label: 'Bord', role: 'table', oldFilter: 'bordsgrafik', none: 'Inga bord än' },
  { id: 'stol', label: 'Stol', role: 'chair', oldFilter: 'stol', none: 'Inga stolar än' },
]);

/** Filtret i adressen; okänt eller saknat värde ger det första. */
export function materialFilter(value) {
  const id = Array.isArray(value) ? value[0] : value;
  return materialFilters.find(row => row.id === id) ?? materialFilters[0];
}
export const materialFilterHref = filter => `${ADMIN_BASE}/material?filter=${filter.id}`;
export const materialUploadHref = filter => materialHref(filter.oldFilter);

/** Kortstorlek finns genom scenen som använder filen; annars originalet, som sidan laddar först när det syns. */
function measuredImage(row) {
  if (!isImage(row)) return null;
  const use = row.uses[0];
  return studioPath(use ? `/api/forge/${encodeURIComponent(row.dealerId)}/studio/${encodeURIComponent(use.id)}/${row.role}/preview` : row.url);
}

/** Stolar finns bara som uppmätt material. */
export function materialRows({ filter, states, assets }) {
  const measured = v3Materials(states, filter.role).map(row => ({ key: `${row.dealerId}:${row.id}`, name: displayName(row.label, 'Namnlöst material'), dealer: row.dealerLabel,
    measured: true, image: measuredImage(row) })).sort(byName);
  const older = assets.filter(row => row.role === filter.role).map(row => ({ key: row.id, name: displayName(row.label, 'Namnlöst material'), dealer: null,
    measured: false, image: isImage(row) ? layerAssetImage(row.id) : null })).sort(byName);
  return [...measured, ...older];
}
