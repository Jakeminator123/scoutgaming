// Ta bort en scen ur arkivet: kontrollen och raderingen på dealerns adress (lib/dealers/dealer-studio-service.mjs).
import { labUrl } from '../../lib/lab-url.mjs';

async function post({ dealerId, versionId }, action, body, fetchImpl) {
  const url = labUrl(`/api/forge/${encodeURIComponent(dealerId)}/studio/${encodeURIComponent(versionId)}/${action}`);
  const response = await fetchImpl(url, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) });
  const value = await response.json().catch(() => null);
  if (!response.ok) throw Error(value?.message || 'Scenen kunde inte tas bort. Läs in sidan och försök igen.');
  return value;
}

/** Vad som händer, en rad var. */
export function removalConsequences(plan) {
  return [plan.keeps.length ? `Materialet ligger kvar: ${plan.keeps.join(', ')}.` : '',
    plan.source === 'video' ? 'Filmen ligger kvar bland dealerns klipp.' : '',
    'Dealerns övriga scener i arkivet får nya nummer.'].filter(Boolean);
}

export const checkSceneRemoval = (scene, fetchImpl = fetch) => post(scene, 'delete-check', {}, fetchImpl);
export const removeScene = (scene, token, fetchImpl = fetch) => post(scene, 'delete', { token }, fetchImpl);
