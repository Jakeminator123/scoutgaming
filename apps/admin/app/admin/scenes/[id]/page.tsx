import { notFound } from 'next/navigation';
import { sceneFor, sceneTables } from '@/components/admin/scene-edit.mjs';
import { SceneEditor } from '@/components/admin/scene-editor';
import { sceneRows, tableManifests } from '@/components/admin/scene-list.mjs';
import { readAdminCatalog, readAdminDealerStudios, readAdminSaved } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

export default async function AdminScenePage({ params }: { params: Promise<{ id: string }> }) {
  const [{ administration }, { project }, { states }] = await Promise.all([readAdminCatalog(), readAdminSaved(), readAdminDealerStudios()]);
  const lane = sceneFor(project, (await params).id);
  if (!lane) notFound();
  // Märket och avvikelserna räknas som på listan, så sidan och kortet säger samma sak.
  const { used, unused } = sceneRows({ states, project, rooms: administration.rooms });
  const row = [...used, ...unused].find(item => item.key === lane.id);
  // Borden som går att välja: de uppmätta för scenens dealers filmbank, ur alla dealers bordsmanifest (servern har dem, sidan inte).
  const tables = sceneTables(project, lane, tableManifests(states));
  return <SceneEditor sceneId={lane.id} name={row?.name ?? lane.label} badge={row?.badge ?? { label: 'Avviker', tone: 'warn' }} gaps={row?.gaps ?? null} sameMeasures={row?.sameMeasures === true} tables={tables} />;
}
