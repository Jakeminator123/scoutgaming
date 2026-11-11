// Arkivet i Admin: Ta bort en sparad scen, Töm arkivet och Ta bort ett material som är sparat hos en dealer. Kontrollen och
// raderingen ligger på dealerns adress (lib/dealers/dealer-studio-service.mjs); här finns bara förfrågningarna och texterna.
import { labUrl } from '../../lib/lab-url.mjs';

async function post(path, body, fetchImpl, failure = 'Det kunde inte tas bort. Läs in sidan och försök igen.') {
  const response = await fetchImpl(labUrl(`/api/forge/${path}`), { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) });
  const value = await response.json().catch(() => null);
  if (!response.ok) throw Error(value?.message || failure);
  return value;
}
const scenePath = ({ dealerId, versionId }, action) => `${encodeURIComponent(dealerId)}/studio/${encodeURIComponent(versionId)}/${action}`;
const materialPath = ({ dealerId, materialId }, action) => `${encodeURIComponent(dealerId)}/studio/materials/${encodeURIComponent(materialId)}/${action}`;
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

/** Vad som händer, en rad var. */
export function removalConsequences(plan) {
  return [plan.keeps.length ? `Materialet ligger kvar: ${plan.keeps.join(', ')}.` : '',
    plan.source === 'video' ? 'Filmen ligger kvar bland dealerns klipp.' : '',
    'Dealerns övriga scener i arkivet får nya nummer.'].filter(Boolean);
}

export const checkSceneRemoval = (scene, fetchImpl = fetch) => post(scenePath(scene, 'delete-check'), {}, fetchImpl, 'Scenen kunde inte tas bort. Läs in sidan och försök igen.');
export const removeScene = (scene, token, fetchImpl = fetch) => post(scenePath(scene, 'delete'), { token }, fetchImpl, 'Scenen kunde inte tas bort. Läs in sidan och försök igen.');

/** Töm arkivet: kontrollen listar det som tas bort och det som blir kvar; raderingen kräver kontrollens token. */
export const checkArchiveClear = (fetchImpl = fetch) => post('studio/archive/delete-check', {}, fetchImpl, 'Arkivet kunde inte tömmas. Läs in sidan och försök igen.');
export const clearArchive = (token, fetchImpl = fetch) => post('studio/archive/delete', { token }, fetchImpl, 'Arkivet kunde inte tömmas. Läs in sidan och försök igen.');

/** Dialogen för Töm arkivet: sammanfattningen och raderna för det som blir kvar, med varför. */
export function archiveClearView(plan) {
  const removed = plan?.removed ?? [], kept = plan?.kept ?? [];
  return {
    summary: !plan ? '' : removed.length ? `${plural(removed.length, 'sparad scen', 'sparade scener')} tas bort när du bekräftar. Det går inte att ångra.`
      : 'Inget i arkivet kan tas bort just nu.',
    consequences: removed.length ? ['Materialet och filmerna ligger kvar.', 'Inget spelbord påverkas.'] : [],
    kept: kept.map(row => `${row.title} (${row.dealerName}): ${row.requires.map(item => item.text).join(' ')}`),
    ready: removed.length > 0,
  };
}

/** Ta bort ett material som är sparat hos en dealer: kontrollen säger vilka sparade scener som följer med. */
export const checkDealerMaterialRemoval = (target, fetchImpl = fetch) => post(materialPath(target, 'delete-check'), {}, fetchImpl, 'Materialet kunde inte tas bort. Läs in sidan och försök igen.');
export const removeDealerMaterial = (target, token, fetchImpl = fetch) => post(materialPath(target, 'delete'), { token }, fetchImpl, 'Materialet kunde inte tas bort. Läs in sidan och försök igen.');

/** Det dialogen för ett dealermaterial säger: vilka sparade scener som tas bort eller blir kvar utan materialet. */
export function dealerMaterialConsequences(plan) {
  const named = action => (plan?.archive ?? []).filter(row => row.action === action).map(row => row.name);
  const removed = named('remove'), stripped = named('strip');
  return [removed.length ? `Sparade scener i Arkivet som tas bort med materialet: ${removed.join(', ')}.` : '',
    stripped.length ? `Blir kvar utan materialet, eftersom de bär Standardbordets uppmätta plats: ${stripped.join(', ')}.` : '',
    !removed.length && !stripped.length ? 'Ingen scen och inget spelbord använder materialet.' : ''].filter(Boolean);
}
