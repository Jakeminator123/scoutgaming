// /scen/stol?model=<sökväg i workspace/media>&size=1024: renderar en stolsmodell på genomskinlig
// bakgrund, så att stolens bild med alfa kan sparas (se coordinates/chairs, media.recipe).
import { isSafeMediaPath } from '../../../lib/coordinates/validate.mjs';
import { ChairRender } from '../../../scene/ChairRender';

export const dynamic = 'force-dynamic';

export default async function ChairPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const model = typeof params.model === 'string' ? params.model : 'chairs/lounge-chair-v1.gltf.json';
  const size = Math.max(64, Math.min(4096, Number(params.size) || 1024));
  if (!isSafeMediaPath(model)) return <p>Ogiltig modellsökväg.</p>;
  return <ChairRender model={model} size={size} />;
}
