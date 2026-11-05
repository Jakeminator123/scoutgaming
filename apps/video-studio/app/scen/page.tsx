// /scen: studion (bibliotek, scen med lager, inspektör, tidslinje).
// /scen?export=1&scene=<id>: bara scenen i exportens mått, med window.__videoStudio.
import { listAll } from '../../lib/coordinates/store.mjs';
import { readMediaIndex } from '../../lib/coordinates/media.mjs';
import { isValidId } from '../../lib/coordinates/validate.mjs';
import type { SceneDoc } from '../../lib/coordinates/types.mjs';
import { skapaUrl } from '../../lib/base-path.mjs';
import { runsOnVercel } from '../../lib/platform.mjs';
import { StudioWorkspace } from '../../scene/StudioWorkspace';
import { ExportView } from '../../scene/ExportView';
import { docsOf, find } from '../../scene/model';
import { runwayStatus } from '../../lib/env.mjs';

// Länkar visas bara till sidor som fungerar här (R3): på webben finns ännu ingen serverexport (export i
// webbläsaren är en egen leverans). Runway-status anger bara om nyckeln finns, aldrig värdet; på webben
// läses den bara ur tjänstens miljö.
function route(path: 'katalog' | 'generera' | 'export', web: boolean) {
  return web && path === 'export' ? null : skapaUrl(`/${path}`);
}
function runway(web: boolean) { try { return { configured: runwayStatus({ envOnly: web }).configured }; } catch { return null; } }

export const dynamic = 'force-dynamic';

export default async function ScenePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? null;
  const sceneParam = one(params.scene), sceneId = sceneParam && isValidId(sceneParam) ? sceneParam : null;
  const [lists, index] = await Promise.all([listAll(), readMediaIndex()]);
  if (one(params.export) === '1') {
    const scene = find(docsOf(lists, 'scene'), sceneId) as SceneDoc | null;
    if (!scene) return <p data-export-mode="" data-export-error="">Scenen {sceneId ?? '(ingen)'} finns inte i coordinates/scenes.</p>;
    const parts = {
      background: find(docsOf(lists, 'background'), scene.background), table: find(docsOf(lists, 'table'), scene.table),
      chair: find(docsOf(lists, 'chair'), scene.chair), dealer: find(docsOf(lists, 'dealer'), scene.dealer),
    };
    const viewParam = one(params.view), view = viewParam === 'mobile' || viewParam === 'desktop' ? viewParam : undefined;
    return <ExportView scene={scene} parts={parts} index={index} view={view} />;
  }
  const web = runsOnVercel();
  return <StudioWorkspace lists={lists} index={index} initialScene={sceneId} runway={runway(web)} web={web}
    links={{ catalog: route('katalog', web), generate: route('generera', web), export: route('export', web) }} />;
}
