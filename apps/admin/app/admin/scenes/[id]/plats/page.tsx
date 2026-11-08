import { notFound } from 'next/navigation';
import { sceneFor } from '@/components/admin/scene-edit.mjs';
import { sceneRows } from '@/components/admin/scene-list.mjs';
import { ScenePlaceLoader } from '@/components/admin/scene-place-loader';
import { readAdminCatalog, readAdminDealerStudios, readAdminSaved } from '@/lib/admin-pages';

export const dynamic = 'force-dynamic';

// Bordets plats för en scen. Namnet och bordsstandarden räknas som på Scener och scenens sida (sceneRows).
export default async function AdminScenePlacePage({ params }: { params: Promise<{ id: string }> }) {
  const [{ administration }, { project }, { states }] = await Promise.all([readAdminCatalog(), readAdminSaved(), readAdminDealerStudios()]);
  const lane = sceneFor(project, (await params).id);
  if (!lane) notFound();
  const { used, unused } = sceneRows({ states, project, rooms: administration.rooms });
  const row = [...used, ...unused].find(item => item.key === lane.id);
  return <ScenePlaceLoader sceneId={lane.id} name={row?.name ?? lane.label} standard={row?.follows === true} sameMeasures={row?.sameMeasures === true} />;
}
