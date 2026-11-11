// Öppna och pausa på spelbordets kort. Samma skrivväg som gamla Admin (room-state i lib/resource-lifecycle-api.mjs):
// revisionerna läses direkt före skrivningen, och servern avgör behörighet och bolag.
import { labUrl } from '../../lib/lab-url.mjs';

const REJECTED = Object.freeze({ 401: 'Logga in igen för att fortsätta.', 403: 'Du saknar åtkomst till spelbordet.', 409: 'Spelbordet har ändrats. Försök igen.' });
const request = { credentials: 'same-origin', cache: 'no-store' };

export const tableStateAction = open => open
  ? { state: 'pending', label: 'Pausa', consequence: 'Spelbordet döljs från spellobbyn.' }
  : { state: 'live', label: 'Öppna', consequence: 'Spelbordet blir tillgängligt i bolagets spellobby.' };

export async function changeTableState({ operatorId, roomId, state, fetchImpl = fetch }) {
  const read = await fetchImpl(labUrl('/api/admin/resource-lifecycle'), { ...request, headers: { accept: 'application/json' } });
  if (!read.ok) throw Error(REJECTED[read.status] ?? 'Spelbordets läge kunde inte läsas. Försök igen.');
  const snapshot = await read.json();
  const room = snapshot?.rooms?.find(row => row.id === roomId && row.operatorId === operatorId && !row.archivedAt);
  if (!room?.published) throw Error('Spelbordet är inte publicerat hos bolaget än. Spara och publicera under Får använda först.');
  const response = await fetchImpl(labUrl('/api/admin/room-state'), { ...request, method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ operatorId, roomId, state, expectedAdministrationRevision: snapshot.administrationRevision, expectedPackageRevision: room.packageRevision }) });
  const result = await response.json().catch(() => null);
  if (result?.code === 'studio_presentation_runtime_update_required') throw Error('Spelmotorn behöver uppdateras innan spelbord kan ändras.');
  if (!response.ok) throw Error(REJECTED[response.status] ?? 'Spelbordet kunde inte ändras. Läs in sidan och försök igen.');
  if (result?.ok !== true || result.room?.id !== roomId || result.room?.state !== state) throw Error('Ändringen kunde inte bekräftas. Läs in sidan innan du försöker igen.');
}
