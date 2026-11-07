// /scen?export=1&scene=<id>: exportläget, bara scenen i exportens mått med window.__videoStudio.
// Det är ingen sida för människor: scripts/export-video.mjs (lib/export/render.mjs) och snabblägets
// stillbilder (services/studio-worker, stills.mjs) öppnar den i headless Chromium på 127.0.0.1 och läser
// koordinatfilerna i appens coordinates/ (dit snabblägets steg 7 lägger dem). Den manuella studion som
// låg på /scen är borttagen; på webben finns exportläget inte, och /scen utan export=1 leder till /studio
// (next.config.mjs). Renderaren (ExportView → StudioScene, three.js) laddas bara i exportgrenen, så att
// sidan med texten aldrig drar in den.
import { listAll } from '../../lib/coordinates/store.mjs';
import { readMediaIndex } from '../../lib/coordinates/media.mjs';
import { isValidId } from '../../lib/coordinates/validate.mjs';
import type { SceneDoc } from '../../lib/coordinates/types.mjs';
import { studioUrl } from '../../lib/base-path.mjs';
import { runsOnVercel } from '../../lib/platform.mjs';
import { docsOf, find } from '../../scene/model';

export const dynamic = 'force-dynamic';

export default async function ScenePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? null;
  if (one(params.export) !== '1' || runsOnVercel()) {
    return <main className="vs-overview vs-overview-body">
      <h1>Scenen finns inte längre här</h1>
      <p>Den manuella videostudion är borttagen. En ny dealer görs på <a href={studioUrl('/snabb')}>Ny dealer</a>; bakgrund, bord och stol ändras i Admin.</p>
      {!runsOnVercel() && <p className="vs-note">Exportläget för skripten finns kvar lokalt: <code>/scen?export=1&amp;scene=&lt;id&gt;</code>.</p>}
    </main>;
  }
  const sceneParam = one(params.scene), sceneId = sceneParam && isValidId(sceneParam) ? sceneParam : null;
  const [lists, index] = await Promise.all([listAll(), readMediaIndex()]);
  const scene = find(docsOf(lists, 'scene'), sceneId) as SceneDoc | null;
  if (!scene) return <p data-export-mode="" data-export-error="">Scenen {sceneId ?? '(ingen)'} finns inte i coordinates/scenes.</p>;
  const parts = {
    background: find(docsOf(lists, 'background'), scene.background), table: find(docsOf(lists, 'table'), scene.table),
    chair: find(docsOf(lists, 'chair'), scene.chair), dealer: find(docsOf(lists, 'dealer'), scene.dealer),
  };
  const viewParam = one(params.view), view = viewParam === 'mobile' || viewParam === 'desktop' ? viewParam : undefined;
  const { ExportView } = await import('../../scene/ExportView');
  return <ExportView scene={scene} parts={parts} index={index} view={view} />;
}
